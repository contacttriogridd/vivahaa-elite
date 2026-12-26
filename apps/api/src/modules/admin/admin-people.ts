import { BadRequestException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { ClientInfo, CurrentUser, RequirePermissions, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { istStartOfMonth } from '../../common/time';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { SessionCache } from '../auth/session-cache';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';

export const reasonBody = z.object({ reason: z.string().trim().min(3, 'Please give a reason').max(1000) });
const profileDecision = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'SUSPEND', 'REINSTATE']),
  reason: z.string().trim().max(1000).optional(),
});
const itemDecision = z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().trim().max(500).optional() });
const reportDecision = z.object({
  status: z.enum(['IN_REVIEW', 'ACTION_TAKEN', 'DISMISSED']),
  resolution: z.string().trim().max(1000).optional(),
  suspendProfile: z.boolean().optional(),
});
const customerQuery = pageQuerySchema.extend({ profileStatus: z.string().max(30).optional() });

const monthsBack = (n: number) => {
  const start = istStartOfMonth();
  const d = new Date(start);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d;
};

@Injectable()
export class AdminPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly sessions: SessionCache,
  ) {}

  // ── Overview ──────────────────────────────────────────────────────────────

  /** Operational counts for every staff member; money figures only for staff with payments or reports access. */
  async overview(actor: AuthUser) {
    const seesMoney = actor.role === 'SUPER_ADMIN' || (await this.prisma.staffPermission.count({ where: { userId: actor.id, permission: { in: ['PAYMENTS', 'REPORTS'] } } })) > 0;
    const monthStart = istStartOfMonth();
    const since = monthsBack(5);
    const [
      customers, newCustomersThisMonth, profilesByStatus, pendingPhotos, pendingVerifications, openReports,
      businessesPending, listingsPending, productsPending, activeSubs, revenueThisMonth, bookingsByStatus,
      openTickets, refundPending, newContacts, revenueSeries, signupSeries,
    ] = await Promise.all([
      this.prisma.user.count({ where: { role: 'CUSTOMER', deletedAt: null } }),
      this.prisma.user.count({ where: { role: 'CUSTOMER', createdAt: { gte: monthStart } } }),
      this.prisma.matrimonialProfile.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
      this.prisma.profilePhoto.count({ where: { moderationStatus: 'PENDING' } }),
      this.prisma.profileVerification.count({ where: { status: 'PENDING' } }),
      this.prisma.profileReport.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
      this.prisma.business.groupBy({ by: ['type'], where: { status: 'PENDING_REVIEW', deletedAt: null }, _count: true }),
      this.prisma.service.count({ where: { status: 'PENDING_REVIEW', deletedAt: null } }),
      this.prisma.dealerProduct.count({ where: { status: 'PENDING_REVIEW', deletedAt: null } }),
      this.prisma.subscription.count({ where: { status: 'ACTIVE', plan: { group: { not: 'FREE' } }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } }),
      this.prisma.payment.groupBy({ by: ['purpose'], where: { status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] }, verifiedAt: { gte: monthStart } }, _sum: { amount: true } }),
      this.prisma.booking.groupBy({ by: ['status'], _count: true }),
      this.prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.booking.count({ where: { status: 'REFUND_PENDING' } }),
      this.prisma.contactSubmission.count({ where: { status: 'NEW' } }),
      this.prisma.$queryRaw<{ month: string; total: bigint }[]>`
        SELECT to_char(date_trunc('month', "verifiedAt" AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM') AS month, COALESCE(SUM(amount), 0)::bigint AS total
        FROM "Payment" WHERE status IN ('CAPTURED', 'PARTIALLY_REFUNDED') AND "verifiedAt" >= ${since}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<{ month: string; total: bigint }[]>`
        SELECT to_char(date_trunc('month', "createdAt" AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM') AS month, COUNT(*)::bigint AS total
        FROM "User" WHERE role = 'CUSTOMER' AND "createdAt" >= ${since}
        GROUP BY 1 ORDER BY 1`,
    ]);
    const byStatus = Object.fromEntries(profilesByStatus.map((p) => [p.status, p._count]));
    return {
      customers: { total: customers, newThisMonth: newCustomersThisMonth, activeSubscriptions: activeSubs },
      profiles: byStatus,
      queues: {
        profilesPendingReview: byStatus.PENDING_REVIEW ?? 0,
        photosPending: pendingPhotos,
        verificationsPending: pendingVerifications,
        reportsOpen: openReports,
        vendorsPending: businessesPending.find((b) => b.type === 'VENDOR')?._count ?? 0,
        dealersPending: businessesPending.find((b) => b.type === 'DEALER')?._count ?? 0,
        listingsPending: listingsPending + productsPending,
        refundsPending: refundPending,
        ticketsOpen: openTickets,
        contactMessagesNew: newContacts,
      },
      revenueThisMonth: seesMoney
        ? {
            total: revenueThisMonth.reduce((s, r) => s + (r._sum.amount ?? 0), 0),
            byPurpose: Object.fromEntries(revenueThisMonth.map((r) => [r.purpose, r._sum.amount ?? 0])),
          }
        : null,
      bookings: Object.fromEntries(bookingsByStatus.map((b) => [b.status, b._count])),
      series: {
        revenue: seesMoney ? revenueSeries.map((r) => ({ month: r.month, total: Number(r.total) })) : null,
        signups: signupSeries.map((r) => ({ month: r.month, total: Number(r.total) })),
      },
    };
  }

  // ── Customers ─────────────────────────────────────────────────────────────

  async customers(q: z.infer<typeof customerQuery>) {
    const where: Prisma.UserWhereInput = {
      role: 'CUSTOMER',
      deletedAt: null,
      ...(q.status ? { status: q.status as Prisma.EnumUserStatusFilter['equals'] } : {}),
      ...(q.profileStatus ? { profile: { status: q.profileStatus as Prisma.EnumProfileStatusFilter['equals'] } } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
      ...(q.q
        ? {
            OR: [
              { fullName: { contains: q.q, mode: 'insensitive' } },
              { email: { contains: q.q.toLowerCase() } },
              { mobile: { contains: q.q } },
              { profile: { profileCode: { equals: q.q.toUpperCase() } } },
            ],
          }
        : {}),
    };
    const now = new Date();
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: q.dir },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true, fullName: true, email: true, mobile: true, status: true, createdAt: true, lastLoginAt: true, emailVerifiedAt: true,
          profile: { select: { id: true, profileCode: true, status: true, gender: true, city: true, isVerified: true, completionPct: true } },
          subscriptions: { where: { status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, take: 1, orderBy: { endsAt: 'desc' }, select: { endsAt: true, plan: { select: { code: true, name: true } } } },
          referredByDealer: { select: { businessName: true, code: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return paginate(
      rows.map((r) => ({ ...r, plan: r.subscriptions[0]?.plan ?? null, planEndsAt: r.subscriptions[0]?.endsAt ?? null, subscriptions: undefined })),
      total,
      q.page,
      q.pageSize,
    );
  }

  /** Account-level detail for support and moderation. Private messages are never included. */
  async customer(actor: AuthUser, id: string, meta: ClientMeta) {
    const u = await this.prisma.user.findFirst({
      where: { id, role: 'CUSTOMER' },
      select: {
        id: true, fullName: true, email: true, mobile: true, status: true, suspendedReason: true, createdAt: true, lastLoginAt: true,
        emailVerifiedAt: true, mobileVerifiedAt: true, deletionRequestedAt: true, preferredLanguage: true,
        referredByDealer: { select: { id: true, businessName: true, code: true } },
        profile: { select: { id: true, profileCode: true, status: true, reviewNote: true, gender: true, city: true, isVerified: true, completionPct: true, submittedAt: true, approvedAt: true } },
        subscriptions: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, amount: true, startsAt: true, endsAt: true, createdAt: true, plan: { select: { code: true, name: true } } } },
        payments: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, purpose: true, amount: true, status: true, method: true, provider: true, createdAt: true, verifiedAt: true } },
        consents: { orderBy: { createdAt: 'desc' }, take: 20, select: { type: true, version: true, granted: true, createdAt: true } },
        oauthAccounts: { select: { provider: true, createdAt: true } },
      },
    });
    if (!u) throw new NotFoundException('Customer not found');
    const [reportsReceived, reportsMade, activeSessions, recentLogins] = await Promise.all([
      u.profile ? this.prisma.profileReport.count({ where: { reportedProfileId: u.profile.id } }) : 0,
      u.profile ? this.prisma.profileReport.count({ where: { reporterProfileId: u.profile.id } }) : 0,
      this.prisma.session.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } } }),
      this.prisma.loginAttempt.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 10, select: { success: true, reason: true, ip: true, createdAt: true } }),
    ]);
    await this.audit.log({ actorId: actor.id, action: 'VIEWED_CUSTOMER', entityType: 'User', entityId: id, ...meta });
    return { ...u, reportsReceived, reportsMade, activeSessions, recentLogins };
  }

  async setCustomerStatus(actor: AuthUser, id: string, to: 'SUSPENDED' | 'ACTIVE', reason: string, meta: ClientMeta) {
    const u = await this.prisma.user.findFirst({ where: { id, role: 'CUSTOMER', deletedAt: null } });
    if (!u) throw new NotFoundException('Customer not found');
    if (to === 'SUSPENDED' && u.status !== 'ACTIVE') throw new BadRequestException('Only active accounts can be suspended.');
    if (to === 'ACTIVE' && u.status !== 'SUSPENDED') throw new BadRequestException('Only suspended accounts can be reactivated.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status: to, suspendedReason: to === 'SUSPENDED' ? reason : null } });
      if (to === 'SUSPENDED') await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'SUSPENDED' } });
      await this.audit.log({ actorId: actor.id, action: to === 'SUSPENDED' ? 'CUSTOMER_SUSPENDED' : 'CUSTOMER_REACTIVATED', entityType: 'User', entityId: id, reason, ...meta }, tx);
    });
    this.sessions.invalidateUser(id);
    if (to === 'ACTIVE') {
      await this.notifications.notify(id, 'SYSTEM', { title: 'Your account has been reactivated', body: 'You can sign in to Vivahaa Elite again.', forceChannels: ['IN_APP', 'EMAIL'] });
    }
    return { ok: true };
  }

  // ── Profile moderation ────────────────────────────────────────────────────

  async queue() {
    const [profiles, photos, verifications, reports] = await Promise.all([
      this.prisma.matrimonialProfile.count({ where: { status: 'PENDING_REVIEW', deletedAt: null } }),
      this.prisma.profilePhoto.count({ where: { moderationStatus: 'PENDING' } }),
      this.prisma.profileVerification.count({ where: { status: 'PENDING' } }),
      this.prisma.profileReport.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
    ]);
    return { profiles, photos, verifications, reports };
  }

  async profiles(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.MatrimonialProfileWhereInput = {
      deletedAt: null,
      status: (q.status as Prisma.EnumProfileStatusFilter['equals']) ?? 'PENDING_REVIEW',
      ...(q.q ? { OR: [{ profileCode: { equals: q.q.toUpperCase() } }, { user: { fullName: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.matrimonialProfile.findMany({
        where,
        orderBy: { submittedAt: 'asc' },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true, profileCode: true, status: true, gender: true, city: true, completionPct: true, submittedAt: true, reviewNote: true, isVerified: true,
          user: { select: { id: true, fullName: true, emailVerifiedAt: true, mobileVerifiedAt: true } },
          _count: { select: { photos: true, verifications: true, reportsReceived: true } },
        },
      }),
      this.prisma.matrimonialProfile.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  /** Full profile for a moderator. Photos are served through short-lived signed links only. */
  async profile(actor: AuthUser, id: string, meta: ClientMeta) {
    const p = await this.prisma.matrimonialProfile.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, fullName: true, email: true, mobile: true, emailVerifiedAt: true, mobileVerifiedAt: true, status: true, createdAt: true } },
        education: true, profession: true, family: true, lifestyle: true, horoscope: { include: { documentFile: true } }, partnerPreference: true, privacy: true,
        photos: { orderBy: { sortOrder: 'asc' }, include: { file: true } },
        verifications: { orderBy: { createdAt: 'desc' }, include: { file: true } },
        reportsReceived: { orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, reason: true, status: true, createdAt: true } },
      },
    });
    if (!p) throw new NotFoundException('Profile not found');
    await this.audit.log({ actorId: actor.id, action: 'VIEWED_PROFILE_FOR_MODERATION', entityType: 'MatrimonialProfile', entityId: id, ...meta });
    return {
      ...p,
      horoscope: p.horoscope ? { ...p.horoscope, documentFile: undefined, documentUrl: this.files.urlFor(p.horoscope.documentFile, 600) } : null,
      photos: p.photos.map((ph) => ({ id: ph.id, isPrimary: ph.isPrimary, moderationStatus: ph.moderationStatus, rejectionReason: ph.rejectionReason, url: this.files.urlFor(ph.file, 600) })),
      verifications: p.verifications.map((v) => ({ id: v.id, type: v.type, documentType: v.documentType, status: v.status, note: v.note, createdAt: v.createdAt, url: this.files.urlFor(v.file, 600) })),
    };
  }

  async decideProfile(actor: AuthUser, id: string, input: z.infer<typeof profileDecision>, meta: ClientMeta) {
    const p = await this.prisma.matrimonialProfile.findUnique({ where: { id }, include: { user: { select: { id: true } } } });
    if (!p || p.deletedAt) throw new NotFoundException('Profile not found');
    const allowedFrom: Record<typeof input.action, string[]> = {
      APPROVE: ['PENDING_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'],
      REJECT: ['PENDING_REVIEW', 'CHANGES_REQUESTED'],
      REQUEST_CHANGES: ['PENDING_REVIEW', 'ACTIVE'],
      SUSPEND: ['ACTIVE', 'HIDDEN', 'PENDING_REVIEW'],
      REINSTATE: ['SUSPENDED'],
    };
    if (!allowedFrom[input.action].includes(p.status)) throw new BadRequestException({ message: `A profile that is ${p.status.toLowerCase().replace('_', ' ')} cannot be moved this way.`, code: 'INVALID_TRANSITION' });
    if (input.action !== 'APPROVE' && input.action !== 'REINSTATE' && !input.reason) throw new BadRequestException({ message: 'Please give a reason the member will see.', fieldErrors: { reason: 'Required' } });

    const next = { APPROVE: 'ACTIVE', REJECT: 'REJECTED', REQUEST_CHANGES: 'CHANGES_REQUESTED', SUSPEND: 'SUSPENDED', REINSTATE: 'ACTIVE' }[input.action] as 'ACTIVE' | 'REJECTED' | 'CHANGES_REQUESTED' | 'SUSPENDED';
    await this.prisma.$transaction(async (tx) => {
      await tx.matrimonialProfile.update({
        where: { id },
        data: {
          status: next,
          reviewNote: input.reason ?? null,
          ...(input.action === 'APPROVE' ? { approvedAt: new Date(), approvedById: actor.id } : {}),
        },
      });
      await this.audit.log({ actorId: actor.id, action: `PROFILE_${input.action}`, entityType: 'MatrimonialProfile', entityId: id, reason: input.reason, details: { from: p.status, to: next }, ...meta }, tx);
      const messages = {
        APPROVE: { type: 'PROFILE_APPROVED' as const, title: 'Your profile is live', body: 'Your profile has been approved and is now visible to matching members.' },
        REINSTATE: { type: 'PROFILE_APPROVED' as const, title: 'Your profile has been reinstated', body: 'Your profile is visible to matching members again.' },
        REJECT: { type: 'PROFILE_REJECTED' as const, title: 'Your profile was not approved', body: `Reason: ${input.reason}` },
        REQUEST_CHANGES: { type: 'PROFILE_REJECTED' as const, title: 'Changes needed on your profile', body: `Please update your profile: ${input.reason}` },
        SUSPEND: { type: 'PROFILE_REJECTED' as const, title: 'Your profile has been suspended', body: `Reason: ${input.reason}. Contact support if you believe this is a mistake.` },
      }[input.action];
      await this.notifications.notify(p.user.id, messages.type, { title: messages.title, body: messages.body, link: '/customer/profile' }, tx);
    });
    return { ok: true, status: next };
  }

  async photos(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.ProfilePhotoWhereInput = { moderationStatus: (q.status as 'PENDING' | 'APPROVED' | 'REJECTED') ?? 'PENDING', profile: { deletedAt: null } };
    const [rows, total] = await Promise.all([
      this.prisma.profilePhoto.findMany({ where, orderBy: { createdAt: 'asc' }, ...skipTake(q.page, q.pageSize), include: { file: true, profile: { select: { id: true, profileCode: true, gender: true } } } }),
      this.prisma.profilePhoto.count({ where }),
    ]);
    return paginate(
      rows.map((r) => ({ id: r.id, isPrimary: r.isPrimary, moderationStatus: r.moderationStatus, rejectionReason: r.rejectionReason, createdAt: r.createdAt, profile: r.profile, url: this.files.urlFor(r.file, 600) })),
      total,
      q.page,
      q.pageSize,
    );
  }

  async decidePhoto(actor: AuthUser, id: string, input: z.infer<typeof itemDecision>, meta: ClientMeta) {
    const ph = await this.prisma.profilePhoto.findUnique({ where: { id }, include: { profile: { select: { id: true, userId: true } } } });
    if (!ph) throw new NotFoundException('Photo not found');
    if (input.decision === 'REJECT' && !input.reason) throw new BadRequestException({ message: 'Please give a reason the member will see.', fieldErrors: { reason: 'Required' } });
    await this.prisma.$transaction(async (tx) => {
      await tx.profilePhoto.update({
        where: { id },
        data: { moderationStatus: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', rejectionReason: input.decision === 'REJECT' ? input.reason : null, ...(input.decision === 'REJECT' ? { isPrimary: false } : {}) },
      });
      if (input.decision === 'REJECT' && ph.isPrimary) {
        const next = await tx.profilePhoto.findFirst({ where: { profileId: ph.profileId, id: { not: id }, moderationStatus: { not: 'REJECTED' } }, orderBy: { sortOrder: 'asc' } });
        if (next) await tx.profilePhoto.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
      await this.audit.log({ actorId: actor.id, action: `PHOTO_${input.decision}`, entityType: 'ProfilePhoto', entityId: id, reason: input.reason, ...meta }, tx);
      if (input.decision === 'REJECT') {
        await this.notifications.notify(ph.profile.userId, 'PROFILE_REJECTED', { title: 'A photo was not approved', body: `Reason: ${input.reason}. Please upload a different photo.`, link: '/customer/profile?step=photos' }, tx);
      }
    });
    return { ok: true };
  }

  async verifications(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.ProfileVerificationWhereInput = { status: (q.status as 'PENDING' | 'APPROVED' | 'REJECTED') ?? 'PENDING' };
    const [rows, total] = await Promise.all([
      this.prisma.profileVerification.findMany({ where, orderBy: { createdAt: 'asc' }, ...skipTake(q.page, q.pageSize), include: { file: true, profile: { select: { id: true, profileCode: true, user: { select: { fullName: true } } } } } }),
      this.prisma.profileVerification.count({ where }),
    ]);
    return paginate(
      rows.map((r) => ({ id: r.id, type: r.type, documentType: r.documentType, status: r.status, note: r.note, createdAt: r.createdAt, profile: r.profile, url: this.files.urlFor(r.file, 600) })),
      total,
      q.page,
      q.pageSize,
    );
  }

  async decideVerification(actor: AuthUser, id: string, input: z.infer<typeof itemDecision>, meta: ClientMeta) {
    const v = await this.prisma.profileVerification.findUnique({ where: { id }, include: { profile: { select: { id: true, userId: true, isVerified: true } } } });
    if (!v) throw new NotFoundException('Verification not found');
    if (v.status !== 'PENDING') throw new BadRequestException('This document has already been reviewed.');
    if (input.decision === 'REJECT' && !input.reason) throw new BadRequestException({ message: 'Please give a reason the member will see.', fieldErrors: { reason: 'Required' } });
    await this.prisma.$transaction(async (tx) => {
      await tx.profileVerification.update({ where: { id }, data: { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', note: input.reason ?? null, reviewedById: actor.id, reviewedAt: new Date() } });
      // The verified badge means a staff member has checked an identity document, nothing more.
      if (input.decision === 'APPROVE' && v.type === 'ID_DOCUMENT' && !v.profile.isVerified) {
        await tx.matrimonialProfile.update({ where: { id: v.profile.id }, data: { isVerified: true, verifiedAt: new Date() } });
      }
      await this.audit.log({ actorId: actor.id, action: `VERIFICATION_${input.decision}`, entityType: 'ProfileVerification', entityId: id, reason: input.reason, details: { type: v.type }, ...meta }, tx);
      await this.notifications.notify(
        v.profile.userId,
        input.decision === 'APPROVE' ? 'PROFILE_APPROVED' : 'PROFILE_REJECTED',
        input.decision === 'APPROVE'
          ? { title: 'Document verified', body: 'Your document has been checked and verified.', link: '/customer/profile?step=photos' }
          : { title: 'Document not verified', body: `Reason: ${input.reason}`, link: '/customer/profile?step=photos' },
        tx,
      );
    });
    return { ok: true };
  }

  async reports(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.ProfileReportWhereInput = q.status ? { status: q.status as 'OPEN' | 'IN_REVIEW' | 'ACTION_TAKEN' | 'DISMISSED' } : { status: { in: ['OPEN', 'IN_REVIEW'] } };
    const [rows, total] = await Promise.all([
      this.prisma.profileReport.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true, reason: true, details: true, status: true, resolution: true, createdAt: true, reviewedAt: true,
          reporter: { select: { id: true, profileCode: true } },
          reported: { select: { id: true, profileCode: true, status: true, _count: { select: { reportsReceived: true } } } },
        },
      }),
      this.prisma.profileReport.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  async decideReport(actor: AuthUser, id: string, input: z.infer<typeof reportDecision>, meta: ClientMeta) {
    const r = await this.prisma.profileReport.findUnique({ where: { id }, include: { reported: { select: { id: true, status: true, userId: true } } } });
    if (!r) throw new NotFoundException('Report not found');
    if (input.status !== 'IN_REVIEW' && !input.resolution) throw new BadRequestException({ message: 'Please record a resolution.', fieldErrors: { resolution: 'Required' } });
    await this.prisma.$transaction(async (tx) => {
      await tx.profileReport.update({ where: { id }, data: { status: input.status, resolution: input.resolution ?? null, reviewedById: actor.id, reviewedAt: new Date() } });
      if (input.status === 'ACTION_TAKEN' && input.suspendProfile && r.reported.status !== 'SUSPENDED') {
        await tx.matrimonialProfile.update({ where: { id: r.reported.id }, data: { status: 'SUSPENDED', reviewNote: input.resolution } });
        await this.notifications.notify(r.reported.userId, 'PROFILE_REJECTED', { title: 'Your profile has been suspended', body: 'Your profile was suspended after a review. Contact support if you believe this is a mistake.', link: '/customer/support' }, tx);
      }
      await this.audit.log({ actorId: actor.id, action: `REPORT_${input.status}`, entityType: 'ProfileReport', entityId: id, reason: input.resolution, details: { suspended: !!input.suspendProfile }, ...meta }, tx);
    });
    return { ok: true };
  }
}

@ApiTags('Admin: overview')
@Roles('STAFF')
@Controller('admin/overview')
export class AdminOverviewController {
  constructor(private readonly svc: AdminPeopleService) {}

  @Get()
  overview(@CurrentUser() u: AuthUser) {
    return this.svc.overview(u);
  }
}

@ApiTags('Admin: customers')
@Roles('STAFF')
@RequirePermissions('CUSTOMERS')
@Controller('admin/customers')
export class AdminCustomersController {
  constructor(private readonly svc: AdminPeopleService) {}

  @Get()
  @ApiZodQuery(customerQuery)
  list(@ZQuery(customerQuery) q: z.infer<typeof customerQuery>) {
    return this.svc.customers(q);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() meta: ClientMeta) {
    return this.svc.customer(u, id, meta);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @ApiZodBody(reasonBody)
  suspend(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonBody) b: z.infer<typeof reasonBody>, @ClientInfo() meta: ClientMeta) {
    return this.svc.setCustomerStatus(u, id, 'SUSPENDED', b.reason, meta);
  }

  @Post(':id/activate')
  @HttpCode(200)
  @ApiZodBody(reasonBody)
  activate(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonBody) b: z.infer<typeof reasonBody>, @ClientInfo() meta: ClientMeta) {
    return this.svc.setCustomerStatus(u, id, 'ACTIVE', b.reason, meta);
  }
}

@ApiTags('Admin: moderation')
@Roles('STAFF')
@RequirePermissions('PROFILE_MODERATION')
@Controller('admin/moderation')
export class AdminModerationController {
  constructor(private readonly svc: AdminPeopleService) {}

  @Get('queue')
  queue() {
    return this.svc.queue();
  }

  @Get('profiles')
  @ApiZodQuery(pageQuerySchema)
  profiles(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.profiles(q);
  }

  @Get('profiles/:id')
  profile(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() meta: ClientMeta) {
    return this.svc.profile(u, id, meta);
  }

  @Post('profiles/:id/decision')
  @HttpCode(200)
  @ApiZodBody(profileDecision)
  decideProfile(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(profileDecision) b: z.infer<typeof profileDecision>, @ClientInfo() meta: ClientMeta) {
    return this.svc.decideProfile(u, id, b, meta);
  }

  @Get('photos')
  @ApiZodQuery(pageQuerySchema)
  photos(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.photos(q);
  }

  @Post('photos/:id/decision')
  @HttpCode(200)
  @ApiZodBody(itemDecision)
  decidePhoto(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(itemDecision) b: z.infer<typeof itemDecision>, @ClientInfo() meta: ClientMeta) {
    return this.svc.decidePhoto(u, id, b, meta);
  }

  @Get('verifications')
  @ApiZodQuery(pageQuerySchema)
  verifications(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.verifications(q);
  }

  @Post('verifications/:id/decision')
  @HttpCode(200)
  @ApiZodBody(itemDecision)
  decideVerification(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(itemDecision) b: z.infer<typeof itemDecision>, @ClientInfo() meta: ClientMeta) {
    return this.svc.decideVerification(u, id, b, meta);
  }

  @Get('reports')
  @ApiZodQuery(pageQuerySchema)
  reports(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.reports(q);
  }

  @Post('reports/:id/decision')
  @HttpCode(200)
  @ApiZodBody(reportDecision)
  decideReport(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reportDecision) b: z.infer<typeof reportDecision>, @ClientInfo() meta: ClientMeta) {
    return this.svc.decideReport(u, id, b, meta);
  }
}
