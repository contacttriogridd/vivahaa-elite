import { BadRequestException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, Module, Post, Put, Res } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ClientInfo, CurrentUser, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { PrismaService } from '../../common/prisma.service';
import { addDays } from '../../common/time';
import { ApiZodBody, ZBody } from '../../common/zod';
import { AppConfig } from '../../config/app-config';
import { AuditService } from '../audit/audit.service';
import { TERMS_VERSION } from '../auth/auth.service';
import { SessionCache } from '../auth/session-cache';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Days between a deletion request and erasure, during which signing in and cancelling is possible. */
export const DELETION_GRACE_DAYS = 14;

const marketingSchema = z.object({ granted: z.boolean() });
const deactivateSchema = z.object({ reason: z.string().trim().max(500).optional() });
const deletionSchema = z.object({
  confirm: z.literal('DELETE', { errorMap: () => ({ message: 'Type DELETE to confirm' }) }),
  reason: z.string().trim().max(500).optional(),
});

const OPEN_BOOKING = ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'REFUND_PENDING'] as const;
const OPEN_ORDER = ['PLACED', 'CONFIRMED', 'DISPATCHED'] as const;

/**
 * Data-principal rights under India's DPDP Act: see and change consent, download a copy of one's
 * own data, deactivate, and request erasure. Erasure anonymises the account after a grace period.
 * Financial records (payments, invoices, commissions) are retained, linked only to the anonymised
 * account, because tax law requires them to be kept.
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger('Privacy');
  private purging = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly sessions: SessionCache,
    private readonly config: AppConfig,
  ) {}

  async consents(userId: string) {
    const rows = await this.prisma.consentRecord.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!latest.has(r.type)) latest.set(r.type, r);
    return {
      current: [...latest.values()].map((r) => ({ type: r.type, granted: r.granted, version: r.version, at: r.createdAt })),
      history: rows.map((r) => ({ type: r.type, granted: r.granted, version: r.version, at: r.createdAt })),
      currentTermsVersion: TERMS_VERSION,
    };
  }

  async setMarketing(userId: string, granted: boolean, meta: ClientMeta) {
    await this.prisma.$transaction(async (tx) => {
      await tx.consentRecord.create({ data: { userId, type: 'MARKETING', version: TERMS_VERSION, granted, ip: meta.ip } });
      // Withdrawing marketing consent also switches off every marketing channel.
      if (!granted) {
        for (const channel of ['EMAIL', 'SMS', 'WHATSAPP'] as const) {
          await tx.notificationPreference.upsert({ where: { userId_category_channel: { userId, category: 'MARKETING', channel } }, create: { userId, category: 'MARKETING', channel, enabled: false }, update: { enabled: false } });
        }
      }
    });
    return this.consents(userId);
  }

  /** A machine-readable copy of the requester's own data. Other members' personal data is not included. */
  async exportData(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true, email: true, emailVerifiedAt: true, mobile: true, mobileVerifiedAt: true, role: true, status: true, fullName: true,
        preferredLanguage: true, createdAt: true, lastLoginAt: true, deletionRequestedAt: true,
        consents: { select: { type: true, version: true, granted: true, createdAt: true } },
        oauthAccounts: { select: { provider: true, createdAt: true } },
        notificationPrefs: true,
        sessions: { select: { createdAt: true, lastUsedAt: true, ip: true, userAgent: true, revokedAt: true } },
        loginAttempts: { orderBy: { createdAt: 'desc' }, take: 200, select: { createdAt: true, success: true, ip: true, userAgent: true } },
        subscriptions: { select: { status: true, amount: true, startsAt: true, endsAt: true, createdAt: true, plan: { select: { code: true, name: true } } } },
        payments: { select: { purpose: true, amount: true, status: true, method: true, createdAt: true, verifiedAt: true, providerPaymentId: true, refunds: { select: { amount: true, status: true, processedAt: true } } } },
        invoices: { select: { invoiceNumber: true, billingName: true, billingEmail: true, lineItems: true, subtotal: true, taxAmount: true, total: true, issuedAt: true } },
        enquiries: { select: { enquiryNumber: true, status: true, eventDate: true, eventCity: true, guestCount: true, message: true, createdAt: true, business: { select: { businessName: true } } } },
        bookings: { select: { bookingNumber: true, status: true, eventDate: true, totalAmount: true, paidAmount: true, createdAt: true, business: { select: { businessName: true } } } },
        orders: { select: { orderNumber: true, status: true, totalAmount: true, paidAmount: true, createdAt: true, business: { select: { businessName: true } } } },
        reviews: { select: { rating: true, title: true, comment: true, createdAt: true, business: { select: { businessName: true } } } },
        weddingPlan: { include: { checklist: true, vendors: { select: { note: true, business: { select: { businessName: true } } } } } },
        supportTickets: { select: { ticketNumber: true, subject: true, category: true, status: true, createdAt: true, messages: { where: { isInternal: false, authorId: userId }, select: { body: true, createdAt: true } } } },
        notifications: { orderBy: { createdAt: 'desc' }, take: 500, select: { type: true, title: true, body: true, createdAt: true, readAt: true } },
        messagesSent: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { conversationId: true, body: true, createdAt: true } },
        business: {
          include: {
            categories: { select: { name: true } },
            services: { where: { deletedAt: null }, include: { packages: true } },
            products: { where: { deletedAt: null }, include: { inventory: true } },
            availability: true,
          },
        },
      },
    });

    const profile = await this.prisma.matrimonialProfile.findUnique({
      where: { userId },
      include: {
        education: true, profession: true, family: true, lifestyle: true, horoscope: true, partnerPreference: true, privacy: true,
        photos: { select: { id: true, isPrimary: true, moderationStatus: true, createdAt: true } },
        verifications: { select: { type: true, documentType: true, status: true, createdAt: true } },
        // Counterparts appear only by profile code.
        interestsSent: { select: { status: true, message: true, createdAt: true, toProfile: { select: { profileCode: true } } } },
        interestsReceived: { select: { status: true, createdAt: true, fromProfile: { select: { profileCode: true } } } },
        shortlists: { select: { createdAt: true, targetProfile: { select: { profileCode: true } } } },
        blocks: { select: { createdAt: true, blocked: { select: { profileCode: true } } } },
        reportsMade: { select: { reason: true, details: true, status: true, createdAt: true, reported: { select: { profileCode: true } } } },
        savedSearches: { select: { name: true, filters: true, createdAt: true } },
      },
    });

    return {
      exportedAt: new Date().toISOString(),
      notice:
        'This file contains the personal data Vivahaa Elite holds about you. Other members appear only by profile code. Photos and documents you uploaded are listed but not embedded; you can download them from your account while it is active.',
      account: user,
      matrimonialProfile: profile,
    };
  }

  private async assertNoOpenObligations(userId: string, role: string) {
    const business = role === 'VENDOR' || role === 'DEALER' ? await this.prisma.business.findUnique({ where: { ownerId: userId }, select: { id: true } }) : null;
    const [bookings, orders] = await Promise.all([
      this.prisma.booking.count({ where: { status: { in: [...OPEN_BOOKING] }, OR: [{ customerId: userId }, ...(business ? [{ businessId: business.id }] : [])] } }),
      this.prisma.order.count({ where: { status: { in: [...OPEN_ORDER] }, OR: [{ customerId: userId }, ...(business ? [{ businessId: business.id }] : [])] } }),
    ]);
    if (bookings || orders) {
      throw new BadRequestException({
        message: `You have ${bookings} open booking(s) and ${orders} open order(s). Please complete or cancel them before deleting your account, or contact support.`,
        code: 'OPEN_OBLIGATIONS',
      });
    }
  }

  async deactivate(user: AuthUser, reason: string | undefined, meta: ClientMeta) {
    if (user.role === 'STAFF' || user.role === 'SUPER_ADMIN') throw new ForbiddenException('Staff accounts are managed by a super admin.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { status: 'DEACTIVATED' } });
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'DEACTIVATED' } });
      await this.audit.log({ actorId: user.id, action: 'ACCOUNT_DEACTIVATED', entityType: 'User', entityId: user.id, reason, ...meta }, tx);
    });
    this.sessions.invalidateUser(user.id);
    return { ok: true, message: 'Your account is deactivated and hidden. Sign in again at any time to reactivate it.' };
  }

  async requestDeletion(user: AuthUser, reason: string | undefined, meta: ClientMeta) {
    if (user.role === 'STAFF' || user.role === 'SUPER_ADMIN') throw new ForbiddenException('Staff accounts are managed by a super admin.');
    await this.assertNoOpenObligations(user.id, user.role);
    const eraseOn = addDays(new Date(), DELETION_GRACE_DAYS);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { status: 'DELETION_REQUESTED', deletionRequestedAt: new Date() } });
      await tx.consentRecord.create({ data: { userId: user.id, type: 'DATA_PROCESSING', version: TERMS_VERSION, granted: false, ip: meta.ip } });
      await this.audit.log({ actorId: user.id, action: 'DELETION_REQUESTED', entityType: 'User', entityId: user.id, reason, ...meta }, tx);
      await this.notifications.notify(
        user.id,
        'SYSTEM',
        {
          title: 'Account deletion requested',
          body: `Your account is hidden now and will be permanently erased on ${eraseOn.toISOString().slice(0, 10)}. Sign in and cancel the request before then if you change your mind.`,
          forceChannels: ['IN_APP', 'EMAIL'],
        },
        tx,
      );
    });
    return { ok: true, eraseOn: eraseOn.toISOString().slice(0, 10) };
  }

  async cancelDeletion(user: AuthUser, meta: ClientMeta) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (u.status !== 'DELETION_REQUESTED') throw new BadRequestException('There is no pending deletion request.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { status: 'ACTIVE', deletionRequestedAt: null } });
      await tx.consentRecord.create({ data: { userId: user.id, type: 'DATA_PROCESSING', version: TERMS_VERSION, granted: true, ip: meta.ip } });
      await this.audit.log({ actorId: user.id, action: 'DELETION_CANCELLED', entityType: 'User', entityId: user.id, ...meta }, tx);
    });
    this.sessions.invalidateUser(user.id);
    return { ok: true };
  }

  @Interval('account-erasure', 60 * 60 * 1000)
  async runErasureJob() {
    if (this.purging || this.config.env.DISABLE_BACKGROUND_JOBS) return;
    this.purging = true;
    try {
      await this.eraseDue();
    } catch (e) {
      this.logger.error('Erasure job failed', e as Error);
    } finally {
      this.purging = false;
    }
  }

  /** Erases accounts whose grace period has ended. Returns the number erased. */
  async eraseDue(now = new Date()) {
    const due = await this.prisma.user.findMany({
      where: { status: 'DELETION_REQUESTED', deletionRequestedAt: { lte: addDays(now, -DELETION_GRACE_DAYS) } },
      select: { id: true, role: true },
      take: 50,
    });
    let erased = 0;
    for (const u of due) {
      try {
        await this.erase(u.id);
        erased++;
      } catch (e) {
        this.logger.error(`Could not erase account ${u.id}`, e as Error);
      }
    }
    return erased;
  }

  /** Irreversibly anonymises one account. Exposed for the erasure job and tests. */
  async erase(userId: string) {
    const files = await this.prisma.storedFile.findMany({ where: { ownerId: userId, deletedAt: null }, select: { id: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.message.updateMany({ where: { senderId: userId }, data: { body: '', deletedAt: new Date() } });
      await tx.matrimonialProfile.deleteMany({ where: { userId } });
      await tx.weddingPlan.deleteMany({ where: { customerId: userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      await tx.session.deleteMany({ where: { userId } });
      await tx.oAuthAccount.deleteMany({ where: { userId } });
      await tx.verificationToken.deleteMany({ where: { userId } });
      await tx.loginAttempt.updateMany({ where: { userId }, data: { email: 'erased', ip: null, userAgent: null } });
      await tx.enquiry.updateMany({ where: { customerId: userId }, data: { message: '' } });
      await tx.businessReview.updateMany({ where: { customerId: userId }, data: { status: 'HIDDEN' } });
      await tx.business.updateMany({
        where: { ownerId: userId },
        data: { status: 'SUSPENDED', deletedAt: new Date(), ownerName: 'Erased', phone: '', publicEmail: null, addressLine: null, description: null, instagram: null, facebook: null, youtube: null, website: null },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `erased-${userId}@erased.invalid`,
          mobile: null,
          fullName: 'Deleted member',
          passwordHash: null,
          status: 'DELETED',
          deletedAt: new Date(),
          emailVerifiedAt: null,
          mobileVerifiedAt: null,
          suspendedReason: null,
          referredByDealerId: null,
        },
      });
      await this.audit.log({ actorId: null, action: 'ACCOUNT_ERASED', entityType: 'User', entityId: userId, details: { files: files.length } }, tx);
    });
    for (const f of files) await this.files.remove(f.id);
    this.sessions.invalidateUser(userId);
  }
}

@ApiTags('Account & privacy')
@Roles('CUSTOMER', 'VENDOR', 'DEALER')
@Controller('account')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('consents')
  consents(@CurrentUser() u: AuthUser) {
    return this.privacy.consents(u.id);
  }

  @Put('consents/marketing')
  @ApiZodBody(marketingSchema)
  marketing(@CurrentUser() u: AuthUser, @ZBody(marketingSchema) b: z.infer<typeof marketingSchema>, @ClientInfo() m: ClientMeta) {
    return this.privacy.setMarketing(u.id, b.granted, m);
  }

  @Get('data-export')
  async export(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const data = await this.privacy.exportData(u.id);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="vivahaa-my-data-${new Date().toISOString().slice(0, 10)}.json"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(JSON.stringify(data, null, 2));
  }

  @Post('deactivate')
  @HttpCode(200)
  @ApiZodBody(deactivateSchema)
  deactivate(@CurrentUser() u: AuthUser, @ZBody(deactivateSchema) b: z.infer<typeof deactivateSchema>, @ClientInfo() m: ClientMeta) {
    return this.privacy.deactivate(u, b.reason, m);
  }

  @Post('deletion')
  @HttpCode(200)
  @ApiZodBody(deletionSchema)
  deletion(@CurrentUser() u: AuthUser, @ZBody(deletionSchema) b: z.infer<typeof deletionSchema>, @ClientInfo() m: ClientMeta) {
    return this.privacy.requestDeletion(u, b.reason, m);
  }

  @Post('deletion/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @ClientInfo() m: ClientMeta) {
    return this.privacy.cancelDeletion(u, m);
  }
}

@Module({ controllers: [PrivacyController], providers: [PrivacyService], exports: [PrivacyService] })
export class PrivacyModule {}
