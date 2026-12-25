import { BadRequestException, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DEALER_REMINDER_REASONS, dealerReminderSchema, type DealerReminderReason } from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../../common/decorators';
import { pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { addDays } from '../../common/time';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { computeCompatibility, MATCH_INCLUDE, toMatchSide } from '../matchmaking/compatibility';
import { NotificationsService } from '../notifications/notifications.service';
import { REQUIRED_SECTIONS } from '../profiles/profiles.service';

const suggestSchema = z.object({ profileId: z.string().min(1), note: z.string().trim().max(300).optional() });
const membersQuery = pageQuerySchema.extend({ fee: z.enum(['PAID', 'PENDING', 'EXPIRED', 'NOT_SUBSCRIBED']).optional() });

type FeeStatus = 'PAID' | 'PENDING' | 'EXPIRED' | 'NOT_SUBSCRIBED';

const age = (dob: Date | null) => (dob ? Math.floor((Date.now() - dob.getTime()) / (365.2425 * 86_400_000)) : null);

/**
 * Franchise / service-partner portal. A dealer sees only the members who registered with the dealer's
 * code, and only operational fields: name, plan, fee status, city and profile readiness. Contact
 * details, photos, messages and private profile fields are never exposed here.
 */
@Injectable()
export class DealerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private async dealer(userId: string) {
    const biz = await this.prisma.business.findUnique({ where: { ownerId: userId } });
    if (!biz || biz.type !== 'DEALER') throw new ForbiddenException('Service partner account required.');
    return biz;
  }

  private async approvedDealer(userId: string) {
    const biz = await this.dealer(userId);
    if (biz.status !== 'APPROVED') throw new ForbiddenException({ message: 'Your partner account must be approved before you can do this.', code: 'BUSINESS_NOT_APPROVED' });
    return biz;
  }

  private memberSelect = {
    id: true,
    fullName: true,
    createdAt: true,
    status: true,
    profile: {
      select: {
        id: true,
        profileCode: true,
        gender: true,
        dateOfBirth: true,
        city: true,
        status: true,
        sectionsCompleted: true,
        photos: { where: { moderationStatus: { not: 'REJECTED' as const } }, select: { id: true } },
        verifications: { select: { status: true } },
      },
    },
    subscriptions: {
      where: { status: { in: ['ACTIVE', 'PENDING_PAYMENT', 'EXPIRED'] as ('ACTIVE' | 'PENDING_PAYMENT' | 'EXPIRED')[] } },
      orderBy: { createdAt: 'desc' as const },
      take: 3,
      select: { status: true, endsAt: true, startsAt: true, plan: { select: { code: true, name: true, group: true } } },
    },
  };

  private shapeMember(u: {
    id: string;
    fullName: string;
    createdAt: Date;
    status: string;
    profile: { id: string; profileCode: string; gender: string; dateOfBirth: Date | null; city: string | null; status: string; sectionsCompleted: string[]; photos: { id: string }[]; verifications: { status: string }[] } | null;
    subscriptions: { status: string; endsAt: Date | null; startsAt: Date | null; plan: { code: string; name: string; group: string } }[];
  }) {
    const now = new Date();
    const active = u.subscriptions.find((s) => s.status === 'ACTIVE' && (!s.startsAt || s.startsAt <= now) && (!s.endsAt || s.endsAt > now) && s.plan.group !== 'FREE');
    const pending = u.subscriptions.find((s) => s.status === 'PENDING_PAYMENT');
    const expired = u.subscriptions.find((s) => s.status === 'EXPIRED');
    const fee: FeeStatus = active ? 'PAID' : pending ? 'PENDING' : expired ? 'EXPIRED' : 'NOT_SUBSCRIBED';
    const p = u.profile;
    const missing = p ? REQUIRED_SECTIONS.filter((s) => !p.sectionsCompleted.includes(s)) : [...REQUIRED_SECTIONS];
    return {
      userId: u.id,
      name: u.fullName,
      joinedAt: u.createdAt,
      accountStatus: u.status,
      profileCode: p?.profileCode ?? null,
      gender: p?.gender ?? null,
      age: age(p?.dateOfBirth ?? null),
      city: p?.city ?? null,
      profileStatus: p?.status ?? 'NOT_STARTED',
      plan: active ? { code: active.plan.code, name: active.plan.name } : null,
      feeStatus: fee,
      planEndsAt: active?.endsAt ?? expired?.endsAt ?? null,
      renewalDueSoon: !!active?.endsAt && active.endsAt.getTime() - now.getTime() < 7 * 86_400_000,
      readiness: {
        completionPct: Math.round(((REQUIRED_SECTIONS.length - missing.length + (p?.photos.length ? 1 : 0)) / (REQUIRED_SECTIONS.length + 1)) * 100),
        missingSections: missing,
        photoMissing: !p?.photos.length,
        verificationPending: !p?.verifications.some((v) => v.status === 'APPROVED'),
      },
    };
  }

  async overview(userId: string) {
    const biz = await this.dealer(userId);
    const [members, commissions, openEnquiries, pendingOrders, lowStock] = await Promise.all([
      this.prisma.user.findMany({ where: { referredByDealerId: biz.id, deletedAt: null }, select: this.memberSelect }),
      this.prisma.commission.groupBy({ by: ['status'], where: { businessId: biz.id }, _sum: { amount: true }, _count: true }),
      this.prisma.enquiry.count({ where: { businessId: biz.id, status: { in: ['NEW', 'RESPONDED'] } } }),
      this.prisma.order.count({ where: { businessId: biz.id, status: { in: ['PLACED', 'CONFIRMED'] } } }),
      this.prisma.dealerInventory.count({ where: { product: { businessId: biz.id, deletedAt: null }, trackInventory: true, stockQuantity: { lte: this.prisma.dealerInventory.fields.lowStockThreshold } } }),
    ]);
    const shaped = members.map((m) => this.shapeMember(m));
    const sum = (s: string) => commissions.find((c) => c.status === s)?._sum.amount ?? 0;
    return {
      business: { id: biz.id, code: biz.code, businessName: biz.businessName, status: biz.status, tier: biz.tier, commissionPct: Number(biz.commissionPct) },
      referralCode: biz.status === 'APPROVED' ? biz.code : null,
      members: {
        total: shaped.length,
        paid: shaped.filter((m) => m.feeStatus === 'PAID').length,
        pending: shaped.filter((m) => m.feeStatus === 'PENDING').length,
        expired: shaped.filter((m) => m.feeStatus === 'EXPIRED').length,
        notSubscribed: shaped.filter((m) => m.feeStatus === 'NOT_SUBSCRIBED').length,
        renewalsDueSoon: shaped.filter((m) => m.renewalDueSoon).length,
        incompleteProfiles: shaped.filter((m) => m.readiness.missingSections.length > 0).length,
      },
      commissions: { pending: sum('PENDING'), approved: sum('APPROVED'), paid: sum('PAID') },
      openEnquiries,
      pendingOrders,
      lowStockProducts: lowStock,
    };
  }

  async members(userId: string, q: z.infer<typeof membersQuery>) {
    const biz = await this.dealer(userId);
    const where = {
      referredByDealerId: biz.id,
      deletedAt: null,
      ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: 'insensitive' as const } }, { profile: { profileCode: { equals: q.q.toUpperCase() } } }] } : {}),
    };
    // Fee status is derived, so filter after shaping (member lists per dealer are modest in size).
    const rows = await this.prisma.user.findMany({ where, select: this.memberSelect, orderBy: { createdAt: 'desc' } });
    let shaped = rows.map((r) => this.shapeMember(r));
    if (q.fee) shaped = shaped.filter((m) => m.feeStatus === q.fee);
    const { skip, take } = skipTake(q.page, q.pageSize);
    return paginate(shaped.slice(skip, skip + take), shaped.length, q.page, q.pageSize);
  }

  private async member(bizId: string, memberUserId: string) {
    const u = await this.prisma.user.findFirst({ where: { id: memberUserId, referredByDealerId: bizId, deletedAt: null }, select: this.memberSelect });
    if (!u) throw new NotFoundException('Member not found among your referrals.');
    return u;
  }

  async memberDetail(userId: string, memberUserId: string) {
    const biz = await this.dealer(userId);
    const m = this.shapeMember(await this.member(biz.id, memberUserId));
    const [reminders, suggestions] = await Promise.all([
      this.prisma.dealerReminder.findMany({ where: { businessId: biz.id, memberUserId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      m.profileCode
        ? this.prisma.matchRecommendation.findMany({
            where: { profile: { userId: memberUserId }, source: 'DEALER', createdById: userId },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: { id: true, createdAt: true, dismissedAt: true, note: true, score: true, recommended: { select: { profileCode: true, city: true, user: { select: { fullName: true } } } } },
          })
        : [],
    ]);
    return {
      ...m,
      reminders: reminders.map((r) => ({ id: r.id, reason: r.reason, label: DEALER_REMINDER_REASONS[r.reason as DealerReminderReason] ?? r.reason, createdAt: r.createdAt })),
      suggestions: suggestions.map((s) => ({ id: s.id, createdAt: s.createdAt, dismissed: !!s.dismissedAt, note: s.note, score: s.score, profileCode: s.recommended.profileCode, name: s.recommended.user.fullName, city: s.recommended.city })),
    };
  }

  /** Sends a reminder notification to a referred member; one reminder per reason per member per 24 hours. */
  async remind(userId: string, memberUserId: string, reason: DealerReminderReason) {
    const biz = await this.approvedDealer(userId);
    const member = this.shapeMember(await this.member(biz.id, memberUserId));
    const applicable: Record<DealerReminderReason, boolean> = {
      FEE_DUE: member.feeStatus !== 'PAID',
      RENEWAL_DUE: member.feeStatus === 'PAID' && member.renewalDueSoon,
      PROFILE_INCOMPLETE: member.readiness.missingSections.length > 0,
      PHOTO_MISSING: member.readiness.photoMissing,
      VERIFICATION_PENDING: member.readiness.verificationPending,
    };
    if (!applicable[reason]) throw new BadRequestException({ message: 'That reminder does not apply to this member right now.', code: 'REMINDER_NOT_APPLICABLE' });

    const recent = await this.prisma.dealerReminder.findFirst({ where: { businessId: biz.id, memberUserId, reason, createdAt: { gt: addDays(new Date(), -1) } } });
    if (recent) throw new ConflictException({ message: 'This reminder was already sent in the last 24 hours.', code: 'REMINDER_RECENT' });

    const link: Record<DealerReminderReason, string> = {
      FEE_DUE: '/customer/membership',
      RENEWAL_DUE: '/customer/membership',
      PROFILE_INCOMPLETE: '/customer/profile',
      PHOTO_MISSING: '/customer/profile?step=photos',
      VERIFICATION_PENDING: '/customer/profile?step=photos',
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.dealerReminder.create({ data: { businessId: biz.id, memberUserId, reason } });
      await this.notifications.notify(
        memberUserId,
        'DEALER_REMINDER',
        { title: 'A reminder from your Vivahaa Elite partner', body: `${biz.businessName}: ${DEALER_REMINDER_REASONS[reason]}.`, link: link[reason], data: { reason, dealer: biz.businessName } },
        tx,
      );
    });
    return { ok: true };
  }

  /**
   * Candidate profiles a dealer may suggest to one member: other members referred by the same dealer
   * on the same plan, of the opposite gender, active and discoverable (no block either way).
   * Ordered by explainable preference compatibility; photos and appearance are never used.
   */
  async candidates(userId: string, memberUserId: string) {
    const biz = await this.approvedDealer(userId);
    const member = this.shapeMember(await this.member(biz.id, memberUserId));
    if (!member.profileCode || member.profileStatus !== 'ACTIVE') throw new BadRequestException({ message: 'This member’s profile must be approved before you can suggest matches.', code: 'PROFILE_NOT_ACTIVE' });
    const self = await this.prisma.matrimonialProfile.findUniqueOrThrow({ where: { userId: memberUserId }, include: MATCH_INCLUDE });
    const planCode = member.plan?.code ?? null;
    const now = new Date();
    const pool = await this.prisma.matrimonialProfile.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        gender: self.gender === 'MALE' ? 'FEMALE' : 'MALE',
        user: {
          referredByDealerId: biz.id,
          status: 'ACTIVE',
          subscriptions: planCode
            ? { some: { status: 'ACTIVE', plan: { code: planCode }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } }
            : { none: { status: 'ACTIVE', plan: { group: { not: 'FREE' } }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } },
        },
        OR: [{ privacy: null }, { privacy: { profileVisibility: 'VISIBLE' } }],
        blocks: { none: { blockedProfileId: self.id } },
        blockedBy: { none: { blockerProfileId: self.id } },
      },
      include: { ...MATCH_INCLUDE, user: { select: { fullName: true } } },
      take: 200,
    });
    const already = new Set(
      (await this.prisma.matchRecommendation.findMany({ where: { profileId: self.id, source: 'DEALER' }, select: { recommendedProfileId: true } })).map((r) => r.recommendedProfileId),
    );
    const selfSide = toMatchSide(self);
    return pool
      .map((p) => {
        const c = computeCompatibility(selfSide, toMatchSide(p));
        return { profileId: p.id, profileCode: p.profileCode, name: p.user.fullName, age: age(p.dateOfBirth), city: p.city, score: c.score, limitedPreferences: c.limitedPreferences, alreadySuggested: already.has(p.id) };
      })
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
      .slice(0, 50);
  }

  async suggest(userId: string, memberUserId: string, profileId: string, note?: string) {
    const biz = await this.approvedDealer(userId);
    const list = await this.candidates(userId, memberUserId);
    const pick = list.find((c) => c.profileId === profileId);
    if (!pick) throw new BadRequestException({ message: 'That profile is not an eligible suggestion for this member.', code: 'NOT_ELIGIBLE' });
    if (pick.alreadySuggested) throw new ConflictException({ message: 'You have already suggested this profile to this member.', code: 'ALREADY_SUGGESTED' });
    const self = await this.prisma.matrimonialProfile.findUniqueOrThrow({ where: { userId: memberUserId }, select: { id: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.matchRecommendation.create({ data: { profileId: self.id, recommendedProfileId: profileId, source: 'DEALER', score: pick.score, note: note ?? null, createdById: userId } });
      await this.notifications.notify(
        memberUserId,
        'MATCH_SUGGESTION',
        { title: 'A new match suggestion', body: `${biz.businessName} suggested profile ${pick.profileCode} for you.`, link: `/customer/matches/${pick.profileCode}`, data: { profileCode: pick.profileCode } },
        tx,
      );
      await this.audit.log({ actorId: userId, action: 'DEALER_SUGGESTION', entityType: 'MatrimonialProfile', entityId: self.id, details: { recommended: pick.profileCode } }, tx);
    });
    return { ok: true };
  }

  async commissions(userId: string, q: z.infer<typeof pageQuerySchema>) {
    const biz = await this.dealer(userId);
    const statuses = ['PENDING', 'APPROVED', 'PAID', 'CANCELLED'] as const;
    const status = statuses.find((x) => x === q.status);
    if (q.status && !status) throw new BadRequestException({ message: 'Unknown commission status', fieldErrors: { status: 'Unknown status' } });
    const where = { businessId: biz.id, ...(status ? { status } : {}) };
    const [rows, total, totals] = await Promise.all([
      this.prisma.commission.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.pageSize),
        select: { id: true, sourceType: true, baseAmount: true, ratePct: true, amount: true, status: true, paidAt: true, createdAt: true, payment: { select: { purpose: true, user: { select: { fullName: true } } } } },
      }),
      this.prisma.commission.count({ where }),
      this.prisma.commission.groupBy({ by: ['status'], where: { businessId: biz.id }, _sum: { amount: true } }),
    ]);
    return {
      ...paginate(rows.map((r) => ({ ...r, ratePct: Number(r.ratePct), member: r.payment.user.fullName, purpose: r.payment.purpose, payment: undefined })), total, q.page, q.pageSize),
      totals: Object.fromEntries(totals.map((t) => [t.status, t._sum.amount ?? 0])),
    };
  }
}

@ApiTags('Dealer portal')
@Roles('DEALER')
@Controller('dealer')
export class DealerController {
  constructor(private readonly dealer: DealerService) {}

  @Get('overview')
  overview(@CurrentUser() u: AuthUser) {
    return this.dealer.overview(u.id);
  }

  @Get('members')
  @ApiZodQuery(membersQuery)
  members(@CurrentUser() u: AuthUser, @ZQuery(membersQuery) q: z.infer<typeof membersQuery>) {
    return this.dealer.members(u.id, q);
  }

  @Get('members/:userId')
  member(@CurrentUser() u: AuthUser, @Param('userId') memberId: string) {
    return this.dealer.memberDetail(u.id, memberId);
  }

  @Post('members/:userId/reminders')
  @ApiZodBody(dealerReminderSchema)
  remind(@CurrentUser() u: AuthUser, @Param('userId') memberId: string, @ZBody(dealerReminderSchema) body: z.infer<typeof dealerReminderSchema>) {
    return this.dealer.remind(u.id, memberId, body.reason as DealerReminderReason);
  }

  @Get('members/:userId/candidates')
  candidates(@CurrentUser() u: AuthUser, @Param('userId') memberId: string) {
    return this.dealer.candidates(u.id, memberId);
  }

  @Post('members/:userId/suggestions')
  @ApiZodBody(suggestSchema)
  suggest(@CurrentUser() u: AuthUser, @Param('userId') memberId: string, @ZBody(suggestSchema) body: z.infer<typeof suggestSchema>) {
    return this.dealer.suggest(u.id, memberId, body.profileId, body.note);
  }

  @Get('commissions')
  @ApiZodQuery(pageQuerySchema)
  commissions(@CurrentUser() u: AuthUser, @ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.dealer.commissions(u.id, q);
  }
}

@Module({ controllers: [DealerController], providers: [DealerService] })
export class DealerModule {}
