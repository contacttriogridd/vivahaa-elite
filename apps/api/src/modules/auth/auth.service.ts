import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger,
  ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, type BusinessType, type Role, type TokenPurpose, type User } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';
import {
  SERVICE_CATEGORIES, type RegisterCustomerInput, type RegisterDealerInput, type RegisterVendorInput,
} from '@vivahaa/shared';
import { AppConfig } from '../../config/app-config';
import { type ClientMeta } from '../../common/decorators';
import { hashSecret, hmacSha256Hex, randomToken, safeEqual, sha256, sixDigitCode, slugify, verifySecret } from '../../common/crypto';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { AuditService } from '../audit/audit.service';
import { emailLayout } from '../notifications/providers';
import { NotificationsService } from '../notifications/notifications.service';
import { SessionCache } from './session-cache';

export const TERMS_VERSION = '2026-12';
const ACCESS_TTL_SECONDS = 15 * 60;
const OTP_TTL_MS = 10 * 60_000;
const OTP_MAX_ATTEMPTS = 5;
const ROTATION_GRACE_MS = 30_000;

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  refreshExpiresAt: Date;
  rememberMe: boolean;
  user: PublicUser;
}

export type PublicUser = Pick<User, 'id' | 'email' | 'fullName' | 'role' | 'status' | 'mobile' | 'preferredLanguage'> & {
  emailVerified: boolean;
  mobileVerified: boolean;
  hasPassword: boolean;
};

export const toPublicUser = (u: User): PublicUser => ({
  id: u.id,
  email: u.email,
  fullName: u.fullName,
  role: u.role,
  status: u.status,
  mobile: u.mobile,
  preferredLanguage: u.preferredLanguage,
  emailVerified: !!u.emailVerifiedAt,
  mobileVerified: !!u.mobileVerifiedAt,
  hasPassword: !!u.passwordHash,
});

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');
  private google?: OAuth2Client;
  /** real Argon2id hash used to equalise timing when the email is unknown */
  private readonly dummyHash = hashSecret(randomToken(16));

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
    private readonly settings: SettingsService,
    private readonly sessions: SessionCache,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {
    if (config.env.GOOGLE_CLIENT_ID) this.google = new OAuth2Client(config.env.GOOGLE_CLIENT_ID);
  }

  // ─────────────────────────────── Registration ───────────────────────────────

  async registerCustomer(input: RegisterCustomerInput, meta: ClientMeta): Promise<IssuedSession> {
    await this.assertEmailAndMobileFree(input.email, input.mobile);
    let dealerId: string | undefined;
    if (input.dealerCode) {
      const dealer = await this.prisma.business.findFirst({ where: { code: input.dealerCode, type: 'DEALER', status: 'APPROVED' } });
      if (!dealer) throw new BadRequestException({ message: 'That franchise partner code is not valid.', fieldErrors: { dealerCode: 'Unknown partner code' } });
      dealerId = dealer.id;
    }
    const passwordHash = await hashSecret(input.password);
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: input.email,
          mobile: input.mobile,
          passwordHash,
          role: 'CUSTOMER',
          fullName: input.fullName,
          preferredLanguage: input.preferredLanguage,
          referredByDealerId: dealerId,
        },
      });
      await this.recordConsents(tx, u.id, input.marketingConsent, meta.ip);
      await tx.matrimonialProfile.create({
        data: {
          userId: u.id,
          profileCode: await this.nextProfileCode(tx),
          gender: input.gender,
          profileCreatedBy: dealerId && input.profileCreatedBy === 'SELF' ? 'DEALER' : input.profileCreatedBy,
          privacy: { create: {} },
        },
      });
      return u;
    });
    await this.sendOtp(user.email, 'VERIFY_EMAIL', user.id).catch((e) => this.logger.warn(`Verification email failed: ${e}`));
    await this.notifications.notify(user.id, 'REGISTRATION_COMPLETED', {
      title: 'Welcome to Vivahaa Elite',
      body: 'Your account is ready. Complete your profile so our team can review and introduce you to suitable families.',
      link: '/customer/profile',
    });
    return this.issueSession(user, false, meta);
  }

  async registerBusiness(type: BusinessType, input: RegisterVendorInput | RegisterDealerInput, meta: ClientMeta): Promise<IssuedSession> {
    await this.assertEmailAndMobileFree(input.email, input.phone);
    const validSlugs = new Set<string>(SERVICE_CATEGORIES.map((c) => c.slug));
    const categorySlugs = (input.categorySlugs ?? []).filter((s) => validSlugs.has(s));
    if (type === 'VENDOR' && categorySlugs.length === 0) {
      throw new BadRequestException({ message: 'Choose at least one service category.', fieldErrors: { categorySlugs: 'Choose at least one category' } });
    }
    const passwordHash = await hashSecret(input.password);
    const commission = Number(await this.settings.get(type === 'DEALER' ? 'marketplace.defaultDealerCommissionPct' : 'marketplace.defaultVendorCommissionPct'));
    const role: Role = type;

    const user = await this.withUniqueRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: { email: input.email, mobile: input.phone, passwordHash, role, fullName: input.ownerName },
        });
        await this.recordConsents(tx, u.id, input.marketingConsent, meta.ip);
        const categories = await tx.businessCategory.findMany({ where: { slug: { in: categorySlugs } }, select: { id: true, slug: true } });
        const code = await this.nextBusinessCode(tx, type, categorySlugs[0]);
        await tx.business.create({
          data: {
            ownerId: u.id,
            type,
            code,
            slug: `${slugify(input.businessName)}-${code.toLowerCase()}`,
            businessName: input.businessName,
            ownerName: input.ownerName,
            phone: input.phone,
            publicEmail: input.email,
            city: input.city,
            state: input.state,
            commissionPct: commission,
            categories: { connect: categories.map((c) => ({ id: c.id })) },
          },
        });
        return u;
      }),
    );
    await this.sendOtp(user.email, 'VERIFY_EMAIL', user.id).catch((e) => this.logger.warn(`Verification email failed: ${e}`));
    await this.notifications.notify(user.id, 'REGISTRATION_COMPLETED', {
      title: type === 'VENDOR' ? 'Your vendor account is created' : 'Your partner account is created',
      body: 'Complete your business profile and upload verification documents, then submit for review. Our team approves new businesses before they appear on Vivahaa Elite.',
      link: type === 'VENDOR' ? '/vendor/business' : '/dealer/business',
    });
    return this.issueSession(user, false, meta);
  }

  private async assertEmailAndMobileFree(email: string, mobile: string) {
    const [byEmail, byMobile] = await Promise.all([
      this.prisma.user.findUnique({ where: { email }, select: { id: true } }),
      this.prisma.user.findUnique({ where: { mobile }, select: { id: true } }),
    ]);
    const fieldErrors: Record<string, string> = {};
    if (byEmail) fieldErrors.email = 'An account with this email already exists';
    if (byMobile) fieldErrors.mobile = 'An account with this mobile number already exists';
    if (Object.keys(fieldErrors).length) {
      if (byMobile && !byEmail) fieldErrors.phone = fieldErrors.mobile;
      throw new ConflictException({ message: 'An account already exists with these details. Try signing in instead.', fieldErrors });
    }
  }

  private async recordConsents(tx: Tx, userId: string, marketing: boolean | undefined, ip: string | null) {
    await tx.consentRecord.createMany({
      data: [
        { userId, type: 'TERMS', version: TERMS_VERSION, granted: true, ip },
        { userId, type: 'PRIVACY', version: TERMS_VERSION, granted: true, ip },
        { userId, type: 'DATA_PROCESSING', version: TERMS_VERSION, granted: true, ip },
        { userId, type: 'MARKETING', version: TERMS_VERSION, granted: !!marketing, ip },
      ],
    });
  }

  private async nextProfileCode(tx: Tx): Promise<string> {
    const count = await tx.matrimonialProfile.count();
    for (let i = 0; i < 20; i++) {
      const code = `VE${100000 + count + 1 + i + Math.floor(Math.random() * 7)}`;
      const exists = await tx.matrimonialProfile.findUnique({ where: { profileCode: code }, select: { id: true } });
      if (!exists) return code;
    }
    return `VE${Date.now().toString().slice(-8)}`;
  }

  /** reference: vendor IDs are generated from category + sequence; dealers get DEALnnn codes. */
  private async nextBusinessCode(tx: Tx, type: BusinessType, firstCategory?: string): Promise<string> {
    const prefix =
      type === 'DEALER' ? 'DEAL' : `${(firstCategory ?? 'VEN').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase()}`;
    const count = await tx.business.count({ where: { code: { startsWith: prefix } } });
    for (let n = count + 1; n < count + 50; n++) {
      const code = type === 'DEALER' ? `${prefix}${String(n).padStart(3, '0')}` : `${prefix}-${String(n).padStart(4, '0')}`;
      const exists = await tx.business.findUnique({ where: { code }, select: { id: true } });
      if (!exists) return code;
    }
    throw new ConflictException('Could not allocate a business code, please retry');
  }

  private async withUniqueRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (e) {
        const retryable = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && !String(e.meta?.target ?? '').includes('email');
        if (!retryable || i >= attempts - 1) throw e;
      }
    }
  }

  // ─────────────────────────────── Password login ───────────────────────────────

  async login(email: string, password: string, rememberMe: boolean, meta: ClientMeta): Promise<IssuedSession> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const fail = async (reason: string, userId?: string) => {
      await this.prisma.loginAttempt.create({ data: { email, userId, ip: meta.ip, userAgent: meta.userAgent, success: false, reason } });
    };
    if (!user || user.status === 'DELETED') {
      await verifySecret(await this.dummyHash, password); // equalise timing with the real check
      await fail('UNKNOWN_EMAIL');
      throw new UnauthorizedException({ message: 'Invalid email or password', code: 'INVALID_CREDENTIALS' });
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await fail('LOCKED', user.id);
      throw new HttpException({ message: 'Account locked. Please try again later.', code: 'ACCOUNT_LOCKED' }, HttpStatus.LOCKED);
    }
    const ok = !!user.passwordHash && (await verifySecret(user.passwordHash, password));
    if (!ok) {
      const max = Number(await this.settings.get('security.maxLoginAttempts'));
      const lockMinutes = Number(await this.settings.get('security.lockoutMinutes'));
      const count = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: count >= max ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + lockMinutes * 60_000) } : { failedLoginCount: count },
      });
      await fail(user.passwordHash ? 'BAD_PASSWORD' : 'NO_PASSWORD', user.id);
      if (count >= max) {
        await this.notifications.notify(user.id, 'SYSTEM', {
          title: 'Your account was temporarily locked',
          body: `We locked sign-in for ${lockMinutes} minutes after several failed password attempts. If this wasn't you, reset your password.`,
          link: '/forgot-password',
          forceChannels: ['EMAIL'],
        });
      }
      throw new UnauthorizedException({ message: 'Invalid email or password', code: 'INVALID_CREDENTIALS' });
    }
    this.assertCanSignIn(user);
    await this.prisma.loginAttempt.create({ data: { email, userId: user.id, ip: meta.ip, userAgent: meta.userAgent, success: true } });
    return this.issueSession(user, rememberMe, meta);
  }

  private assertCanSignIn(user: User) {
    if (user.status === 'SUSPENDED') throw new ForbiddenException({ message: 'This account is suspended. Please contact support.', code: 'ACCOUNT_SUSPENDED' });
    if (user.status === 'DELETED') throw new UnauthorizedException({ message: 'Invalid email or password', code: 'INVALID_CREDENTIALS' });
  }

  // ─────────────────────────────── Sessions ───────────────────────────────

  async issueSession(user: User, rememberMe: boolean, meta: ClientMeta, familyId = randomToken(12), tx?: Tx): Promise<IssuedSession> {
    const db = tx ?? this.prisma;
    const refreshToken = randomToken(48);
    const hours = rememberMe
      ? Number(await this.settings.get('security.sessionDaysRememberMe')) * 24
      : Number(await this.settings.get('security.sessionHoursDefault'));
    const refreshExpiresAt = new Date(Date.now() + hours * 3_600_000);
    // DEACTIVATED accounts reactivate on sign-in
    const reactivate = user.status === 'DEACTIVATED';
    const [session] = await Promise.all([
      db.session.create({
        data: { userId: user.id, familyId, refreshTokenHash: sha256(refreshToken), userAgent: meta.userAgent, ip: meta.ip, rememberMe, expiresAt: refreshExpiresAt },
      }),
      db.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null, ...(reactivate ? { status: 'ACTIVE' } : {}) },
      }),
    ]);
    if (reactivate) user = { ...user, status: 'ACTIVE' };
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, sid: session.id, role: user.role },
      { secret: this.config.env.JWT_ACCESS_SECRET, expiresIn: ACCESS_TTL_SECONDS, algorithm: 'HS256' },
    );
    return { accessToken, refreshToken, csrfToken: randomToken(24), refreshExpiresAt, rememberMe, user: toPublicUser(user) };
  }

  /** Rotates the refresh token. Presenting an already-rotated token revokes the whole session family. */
  async refresh(refreshToken: string | undefined, meta: ClientMeta): Promise<IssuedSession> {
    if (!refreshToken) throw new UnauthorizedException({ message: 'Session expired. Please sign in again.', code: 'NO_REFRESH' });
    const session = await this.prisma.session.findUnique({ where: { refreshTokenHash: sha256(refreshToken) }, include: { user: true } });
    if (!session) throw new UnauthorizedException({ message: 'Session expired. Please sign in again.', code: 'INVALID_REFRESH' });
    if (session.revokedAt) {
      const withinGrace = session.revokedReason === 'ROTATED' && Date.now() - session.revokedAt.getTime() < ROTATION_GRACE_MS;
      if (!withinGrace) {
        await this.prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'REUSE_DETECTED' } });
        this.sessions.invalidateUser(session.userId);
        await this.audit.log({ actorId: session.userId, action: 'refresh_token_reuse', entityType: 'Session', entityId: session.id, ip: meta.ip, userAgent: meta.userAgent });
      }
      throw new UnauthorizedException({ message: 'Session expired. Please sign in again.', code: 'REFRESH_REVOKED' });
    }
    if (session.expiresAt < new Date()) throw new UnauthorizedException({ message: 'Session expired. Please sign in again.', code: 'REFRESH_EXPIRED' });
    this.assertCanSignIn(session.user);

    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'ROTATED' } });
      if (revoked.count !== 1) throw new UnauthorizedException({ message: 'Session expired. Please sign in again.', code: 'REFRESH_RACE' });
      this.sessions.invalidateSession(session.id);
      return this.issueSession(session.user, session.rememberMe, meta, session.familyId, tx);
    });
  }

  async logout(sessionId?: string, refreshToken?: string) {
    const where = sessionId ? { id: sessionId } : refreshToken ? { refreshTokenHash: sha256(refreshToken) } : null;
    if (!where) return;
    const s = await this.prisma.session.findFirst({ where });
    if (!s) return;
    await this.prisma.session.updateMany({ where: { familyId: s.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'LOGOUT' } });
    this.sessions.invalidateUser(s.userId);
  }

  async revokeAllSessions(userId: string, reason: string, exceptSessionId?: string) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { NOT: { id: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    this.sessions.invalidateUser(userId);
  }

  async listSessions(userId: string, currentSessionId: string) {
    const rows = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true, expiresAt: true, familyId: true },
    });
    const current = rows.find((r) => r.id === currentSessionId)?.familyId;
    return rows.map(({ familyId, ...r }) => ({ ...r, current: familyId === current }));
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        staffPermissions: { select: { permission: true } },
        profile: { select: { id: true, profileCode: true, status: true, completionPct: true, gender: true } },
        business: { select: { id: true, code: true, status: true, businessName: true, type: true, slug: true } },
      },
    });
    return {
      ...toPublicUser(user),
      permissions: user.role === 'SUPER_ADMIN' ? ['*'] : user.staffPermissions.map((p) => p.permission),
      profile: user.profile,
      business: user.business,
    };
  }

  async wsToken(userId: string) {
    return this.jwt.signAsync({ sub: userId, typ: 'ws' }, { secret: this.config.env.WS_TOKEN_SECRET, expiresIn: 60, algorithm: 'HS256' });
  }

  // ─────────────────────────────── Google ───────────────────────────────

  async googleLogin(credential: string, intent: 'login' | 'register', acceptTerms: boolean | undefined, meta: ClientMeta) {
    if (!this.google) throw new ServiceUnavailableException({ message: 'Google sign-in is not configured for this site.', code: 'GOOGLE_NOT_CONFIGURED' });
    let payload;
    try {
      const ticket = await this.google.verifyIdToken({ idToken: credential, audience: this.config.env.GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException({ message: 'Google sign in failed. Please try again.', code: 'GOOGLE_INVALID' });
    }
    if (!payload?.sub || !payload.email || !payload.email_verified) {
      throw new UnauthorizedException({ message: 'Your Google account email is not verified.', code: 'GOOGLE_UNVERIFIED' });
    }
    const email = payload.email.toLowerCase();
    const linked = await this.prisma.oAuthAccount.findUnique({ where: { provider_providerAccountId: { provider: 'google', providerAccountId: payload.sub } }, include: { user: true } });
    if (linked) {
      this.assertCanSignIn(linked.user);
      return this.issueSession(linked.user, true, meta);
    }
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      this.assertCanSignIn(existing);
      await this.prisma.oAuthAccount.create({ data: { userId: existing.id, provider: 'google', providerAccountId: payload.sub, email } });
      if (!existing.emailVerifiedAt) await this.prisma.user.update({ where: { id: existing.id }, data: { emailVerifiedAt: new Date() } });
      return this.issueSession(existing, true, meta);
    }
    if (intent !== 'register' || !acceptTerms) {
      throw new ConflictException({ message: 'No Vivahaa Elite account uses this Google email yet. Accept the terms to create one.', code: 'GOOGLE_NEEDS_REGISTRATION', email, name: payload.name });
    }
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email,
          emailVerifiedAt: new Date(),
          role: 'CUSTOMER',
          fullName: payload!.name ?? email.split('@')[0],
          oauthAccounts: { create: { provider: 'google', providerAccountId: payload!.sub, email } },
        },
      });
      await this.recordConsents(tx, u.id, false, meta.ip);
      return u;
    });
    return this.issueSession(user, true, meta);
  }

  // ─────────────────────────────── OTP (email) ───────────────────────────────

  private codeHash(identifier: string, purpose: TokenPurpose, code: string) {
    return hmacSha256Hex(this.config.env.JWT_ACCESS_SECRET, `${identifier}:${purpose}:${code}`);
  }

  /** Issues a 6-digit code. Throttled to one per minute and five per hour per identifier and purpose. */
  async sendOtp(identifier: string, purpose: TokenPurpose, userId?: string) {
    const since = new Date(Date.now() - 3_600_000);
    const recent = await this.prisma.verificationToken.findMany({ where: { identifier, purpose, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 6 });
    if (recent[0] && Date.now() - recent[0].createdAt.getTime() < 60_000) {
      throw new HttpException({ message: 'Please wait a minute before requesting another code.', code: 'OTP_THROTTLED', retryAfterSeconds: 60 }, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (recent.length >= 5) throw new HttpException({ message: 'Too many codes requested. Try again in an hour.', code: 'OTP_LIMIT' }, HttpStatus.TOO_MANY_REQUESTS);

    const code = sixDigitCode();
    await this.prisma.verificationToken.updateMany({ where: { identifier, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
    await this.prisma.verificationToken.create({
      data: { identifier, purpose, userId, codeHash: this.codeHash(identifier, purpose, code), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
    });

    if (purpose === 'PHONE_LOGIN' || purpose === 'VERIFY_PHONE') {
      const d = await this.notifications.sendSmsNow(identifier, `${code} is your Vivahaa Elite verification code. It expires in 10 minutes.`, this.config.env.MSG91_OTP_TEMPLATE_ID, { otp: code }, userId);
      if (d.status === 'SKIPPED') throw new ServiceUnavailableException({ message: 'Phone verification is not available right now.', code: 'SMS_NOT_CONFIGURED' });
      return;
    }
    const purposeText: Record<string, string> = {
      VERIFY_EMAIL: 'verify your email address',
      LOGIN: 'sign in',
      RESET_PASSWORD: 'reset your password',
    };
    const subject = `${code} is your Vivahaa Elite code`;
    const text = `Use ${code} to ${purposeText[purpose]}. The code expires in 10 minutes. If you did not request it, you can ignore this email.`;
    const html = emailLayout('Your verification code', `<p>Use this code to ${purposeText[purpose]}:</p><p style="font-size:32px;letter-spacing:8px;font-family:Georgia,serif;color:#641C32;margin:18px 0">${code}</p><p>The code expires in 10 minutes. If you did not request it, you can ignore this email.</p>`);
    const d = await this.notifications.sendEmailNow(identifier, subject, text, html, userId);
    if (d.status === 'SKIPPED' && !this.config.isLocal) {
      throw new ServiceUnavailableException({ message: 'Email codes are not set up on this site yet. Please sign in with your password.', code: 'EMAIL_NOT_CONFIGURED' });
    }
    if (d.status === 'FAILED') {
      throw new ServiceUnavailableException({ message: 'We could not send the email right now. Please try again shortly.', code: 'EMAIL_FAILED' });
    }
  }

  /** Verifies and consumes a code. Throws on wrong/expired codes; locks the code after five attempts. */
  async consumeOtp(identifier: string, purpose: TokenPurpose, code: string) {
    const token = await this.prisma.verificationToken.findFirst({ where: { identifier, purpose, consumedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!token || token.expiresAt < new Date()) throw new BadRequestException({ message: 'This code has expired. Request a new one.', code: 'OTP_EXPIRED' });
    if (token.attempts >= OTP_MAX_ATTEMPTS) throw new BadRequestException({ message: 'Too many incorrect attempts. Request a new code.', code: 'OTP_LOCKED' });
    if (!safeEqual(token.codeHash, this.codeHash(identifier, purpose, code))) {
      await this.prisma.verificationToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException({ message: 'That code is incorrect.', code: 'OTP_INVALID', fieldErrors: { code: 'Incorrect code' } });
    }
    const claimed = await this.prisma.verificationToken.updateMany({ where: { id: token.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (claimed.count !== 1) throw new BadRequestException({ message: 'This code was already used.', code: 'OTP_USED' });
    return token;
  }

  /** Public OTP request. Responds identically whether or not the account exists (no enumeration). */
  async requestEmailOtp(email: string, purpose: 'LOGIN' | 'VERIFY_EMAIL' | 'RESET_PASSWORD', currentUserId?: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (purpose === 'VERIFY_EMAIL') {
      if (!user || user.id !== currentUserId) throw new ForbiddenException('You can only verify your own email address.');
      if (user.emailVerifiedAt) return { sent: false, alreadyVerified: true };
    }
    if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') return { sent: true };
    await this.sendOtp(email, purpose, user.id);
    return { sent: true };
  }

  async verifyEmail(userId: string, email: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.email !== email) throw new ForbiddenException('You can only verify your own email address.');
    await this.consumeOtp(email, 'VERIFY_EMAIL', code);
    await this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    await this.notifications.notify(userId, 'EMAIL_VERIFIED', { title: 'Email verified', body: 'Thank you — your email address is confirmed.' });
    return { verified: true };
  }

  async loginWithEmailOtp(email: string, code: string, meta: ClientMeta) {
    await this.consumeOtp(email, 'LOGIN', code);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new UnauthorizedException('Invalid code');
    this.assertCanSignIn(user);
    if (!user.emailVerifiedAt) await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    return this.issueSession(user, false, meta);
  }

  async resetPassword(email: string, code: string, newPassword: string, meta: ClientMeta) {
    await this.consumeOtp(email, 'RESET_PASSWORD', code);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('Invalid code');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashSecret(newPassword), failedLoginCount: 0, lockedUntil: null, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
    });
    await this.revokeAllSessions(user.id, 'PASSWORD_RESET');
    await this.audit.log({ actorId: user.id, action: 'password_reset', entityType: 'User', entityId: user.id, ip: meta.ip, userAgent: meta.userAgent });
    await this.notifications.notify(user.id, 'SYSTEM', {
      title: 'Your password was changed',
      body: 'Your Vivahaa Elite password was reset and other sessions were signed out. If this wasn’t you, contact support immediately.',
      forceChannels: ['EMAIL'],
    });
    return { reset: true };
  }

  async changePassword(userId: string, sessionId: string, current: string, next: string, meta: ClientMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash && !(await verifySecret(user.passwordHash, current))) {
      throw new BadRequestException({ message: 'Your current password is incorrect.', fieldErrors: { currentPassword: 'Incorrect password' } });
    }
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashSecret(next) } });
    await this.revokeAllSessions(userId, 'PASSWORD_CHANGED', sessionId);
    await this.audit.log({ actorId: userId, action: 'password_changed', entityType: 'User', entityId: userId, ip: meta.ip, userAgent: meta.userAgent });
    return { changed: true };
  }

  // ─────────────────────────────── Phone OTP ───────────────────────────────

  async requestPhoneOtp(mobile: string) {
    const user = await this.prisma.user.findUnique({ where: { mobile } });
    if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') return { sent: true };
    await this.sendOtp(mobile, 'PHONE_LOGIN', user.id);
    return { sent: true };
  }

  async loginWithPhoneOtp(mobile: string, code: string, meta: ClientMeta) {
    await this.consumeOtp(mobile, 'PHONE_LOGIN', code);
    const user = await this.prisma.user.findUnique({ where: { mobile } });
    if (!user) throw new UnauthorizedException('Invalid code');
    this.assertCanSignIn(user);
    if (!user.mobileVerifiedAt) await this.prisma.user.update({ where: { id: user.id }, data: { mobileVerifiedAt: new Date() } });
    return this.issueSession(user, false, meta);
  }

  authOptions() {
    return {
      google: this.config.googleConfigured ? { clientId: this.config.env.GOOGLE_CLIENT_ID } : null,
      emailOtp: true,
      phoneOtp: this.config.smsConfigured,
    };
  }
}
