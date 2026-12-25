import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { InterestStatus } from '@prisma/client';
import { paginate } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../membership/entitlements.service';
import { MessagingService } from '../messaging/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PROFILE_INCLUDE, ProfilesService } from '../profiles/profiles.service';

const CONTACT_IN_TEXT = /(\+?\d[\d\s().-]{8,}\d)|([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i;

@Injectable()
export class InterestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
    private readonly entitlements: EntitlementsService,
    private readonly notifications: NotificationsService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  private async target(viewer: { id: string; gender: string }, profileId: string) {
    const t = await this.prisma.matrimonialProfile.findFirst({ where: { AND: [this.profiles.discoverableWhere(viewer), { OR: [{ id: profileId }, { profileCode: profileId }] }] }, include: { user: true } });
    if (!t) throw new NotFoundException('This profile is not available.');
    return t;
  }

  async send(userId: string, toProfileId: string, message?: string) {
    const viewer = await this.profiles.viewer(userId);
    const target = await this.target(viewer, toProfileId);
    if (message && CONTACT_IN_TEXT.test(message)) {
      throw new BadRequestException({ message: 'Please do not include phone numbers or email addresses in an interest message.', fieldErrors: { message: 'Contact details are not allowed' } });
    }
    const reverse = await this.prisma.profileInterest.findUnique({ where: { fromProfileId_toProfileId: { fromProfileId: target.id, toProfileId: viewer.id } } });
    if (reverse?.status === 'PENDING') throw new ConflictException({ code: 'REVERSE_PENDING', interestId: reverse.id, message: 'This member has already sent you an interest. Accept it to connect.' });
    if (reverse?.status === 'ACCEPTED') throw new ConflictException({ code: 'ALREADY_CONNECTED', message: 'You are already connected with this member.' });

    const existing = await this.prisma.profileInterest.findUnique({ where: { fromProfileId_toProfileId: { fromProfileId: viewer.id, toProfileId: target.id } } });
    if (existing && existing.status !== 'WITHDRAWN') {
      throw new ConflictException({ code: 'INTEREST_EXISTS', message: existing.status === 'DECLINED' ? 'This member declined your earlier interest.' : 'You have already sent an interest to this member.' });
    }
    const ent = await this.entitlements.forUser(userId);
    const usage = await this.entitlements.usage(viewer.id);
    EntitlementsService.assertWithin(ent, 'interestsPerDay', usage.interestsToday, 'Interests per day');

    const interest = await this.prisma.$transaction(async (tx) => {
      const i = existing
        ? await tx.profileInterest.update({ where: { id: existing.id }, data: { status: 'PENDING', message: message ?? null, respondedAt: null, createdAt: new Date() } })
        : await tx.profileInterest.create({ data: { fromProfileId: viewer.id, toProfileId: target.id, message: message ?? null } });
      await tx.interestEvent.create({ data: { interestId: i.id, actorId: userId, fromStatus: existing?.status ?? null, toStatus: 'PENDING' } });
      await this.notifications.notify(target.userId, 'INTEREST_RECEIVED', {
        title: 'New interest received',
        body: `A member (${viewer.profileCode}) is interested in your profile.`,
        link: '/customer/interests?tab=received',
        data: { interestId: i.id, fromProfileCode: viewer.profileCode },
      }, tx);
      return i;
    });
    return { id: interest.id, status: interest.status };
  }

  private async transition(userId: string, interestId: string, to: InterestStatus) {
    const me = await this.profiles.ownRow(userId);
    const interest = await this.prisma.profileInterest.findUnique({ where: { id: interestId }, include: { fromProfile: true, toProfile: true } });
    if (!interest) throw new NotFoundException('Interest not found');
    const isReceiver = interest.toProfileId === me.id;
    const isSender = interest.fromProfileId === me.id;
    const allowed =
      (to === 'ACCEPTED' && isReceiver && interest.status === 'PENDING') ||
      (to === 'DECLINED' && isReceiver && (interest.status === 'PENDING' || interest.status === 'ACCEPTED')) ||
      (to === 'WITHDRAWN' && isSender && interest.status === 'PENDING');
    if (!isReceiver && !isSender) throw new NotFoundException('Interest not found');
    if (!allowed) throw new BadRequestException(`This interest cannot be ${to.toLowerCase()} now.`);
    if (to === 'ACCEPTED' && me.status !== 'ACTIVE') throw new ForbiddenException('Your profile must be approved before you can accept interests.');

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.profileInterest.updateMany({ where: { id: interestId, status: interest.status }, data: { status: to, respondedAt: new Date() } });
      if (!res.count) throw new ConflictException('This interest was updated a moment ago. Please refresh.');
      await tx.interestEvent.create({ data: { interestId, actorId: userId, fromStatus: interest.status, toStatus: to } });
      if (to === 'ACCEPTED') {
        await this.notifications.notify(interest.fromProfile.userId, 'INTEREST_ACCEPTED', {
          title: 'Your interest was accepted',
          body: `${interest.toProfile.profileCode} accepted your interest. You can now message each other.`,
          link: `/customer/messages`,
          data: { interestId },
        }, tx);
      } else if (to === 'DECLINED') {
        await this.notifications.notify(interest.fromProfile.userId, 'INTEREST_DECLINED', {
          title: 'Interest update',
          body: `${interest.toProfile.profileCode} has declined your interest.`,
          link: '/customer/interests?tab=sent',
          data: { interestId },
        }, tx);
      }
      return tx.profileInterest.findUniqueOrThrow({ where: { id: interestId } });
    });
    if (to === 'ACCEPTED') await this.messaging.ensureConversation(interest.fromProfile.userId, interest.toProfile.userId);
    return { id: updated.id, status: updated.status };
  }

  accept(userId: string, id: string) {
    return this.transition(userId, id, 'ACCEPTED');
  }
  decline(userId: string, id: string) {
    return this.transition(userId, id, 'DECLINED');
  }
  withdraw(userId: string, id: string) {
    return this.transition(userId, id, 'WITHDRAWN');
  }

  async list(userId: string, box: 'received' | 'sent', status: InterestStatus | undefined, page: number, pageSize: number) {
    const me = await this.profiles.ownRow(userId);
    const ent = await this.entitlements.forUser(userId);
    const where = {
      ...(box === 'received' ? { toProfileId: me.id } : { fromProfileId: me.id }),
      ...(status ? { status } : { status: { not: 'WITHDRAWN' as const } }),
      // hide counterparties who were suspended, deleted or blocked
      [box === 'received' ? 'fromProfile' : 'toProfile']: {
        deletedAt: null,
        user: { status: 'ACTIVE' },
        blocks: { none: { blockedProfileId: me.id } },
        blockedBy: { none: { blockerProfileId: me.id } },
      },
    };
    const [rows, total] = await Promise.all([
      this.prisma.profileInterest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { fromProfile: { include: PROFILE_INCLUDE }, toProfile: { include: PROFILE_INCLUDE } },
      }),
      this.prisma.profileInterest.count({ where }),
    ]);
    const others = rows.map((r) => (box === 'received' ? r.fromProfile : r.toProfile));
    const cards = await this.profiles.cards(me, others, ent.isPaid);
    return paginate(
      rows.map((r, i) => ({ id: r.id, status: r.status, message: r.message, createdAt: r.createdAt, respondedAt: r.respondedAt, profile: cards[i] })),
      total,
      page,
      pageSize,
    );
  }

  async counts(userId: string) {
    const me = await this.profiles.ownRow(userId);
    const [receivedPending, sentPending, accepted] = await Promise.all([
      this.prisma.profileInterest.count({ where: { toProfileId: me.id, status: 'PENDING' } }),
      this.prisma.profileInterest.count({ where: { fromProfileId: me.id, status: 'PENDING' } }),
      this.prisma.profileInterest.count({ where: { OR: [{ toProfileId: me.id }, { fromProfileId: me.id }], status: 'ACCEPTED' } }),
    ]);
    return { receivedPending, sentPending, accepted };
  }

  // ── Shortlist ─────────────────────────────────────────────────────────────

  async shortlist(userId: string, page: number, pageSize: number) {
    const me = await this.profiles.viewer(userId);
    const ent = await this.entitlements.forUser(userId);
    const where = { ownerProfileId: me.id, targetProfile: this.profiles.discoverableWhere(me) };
    const [rows, total] = await Promise.all([
      this.prisma.shortlistedProfile.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { targetProfile: { include: PROFILE_INCLUDE } } }),
      this.prisma.shortlistedProfile.count({ where }),
    ]);
    const cards = await this.profiles.cards(me, rows.map((r) => r.targetProfile), ent.isPaid, true);
    return paginate(rows.map((r, i) => ({ ...cards[i], note: r.note, shortlistedAt: r.createdAt })), total, page, pageSize);
  }

  async addShortlist(userId: string, profileId: string, note?: string) {
    const me = await this.profiles.viewer(userId);
    const t = await this.target(me, profileId);
    const count = await this.prisma.shortlistedProfile.count({ where: { ownerProfileId: me.id } });
    if (count >= 200) throw new BadRequestException('Your shortlist is full (200 profiles).');
    await this.prisma.shortlistedProfile.upsert({
      where: { ownerProfileId_targetProfileId: { ownerProfileId: me.id, targetProfileId: t.id } },
      create: { ownerProfileId: me.id, targetProfileId: t.id, note: note ?? null },
      update: { note: note ?? null },
    });
    return { ok: true };
  }

  async removeShortlist(userId: string, profileId: string) {
    const me = await this.profiles.ownRow(userId);
    await this.prisma.shortlistedProfile.deleteMany({ where: { ownerProfileId: me.id, targetProfileId: profileId } });
    return { ok: true };
  }

  // ── Block & report ────────────────────────────────────────────────────────

  async block(userId: string, profileId: string) {
    const me = await this.profiles.ownRow(userId);
    if (profileId === me.id) throw new BadRequestException('You cannot block yourself.');
    const t = await this.prisma.matrimonialProfile.findUnique({ where: { id: profileId } });
    if (!t) throw new NotFoundException('Profile not found');
    await this.prisma.$transaction([
      this.prisma.blockedProfile.upsert({ where: { blockerProfileId_blockedProfileId: { blockerProfileId: me.id, blockedProfileId: t.id } }, create: { blockerProfileId: me.id, blockedProfileId: t.id }, update: {} }),
      this.prisma.shortlistedProfile.deleteMany({ where: { OR: [{ ownerProfileId: me.id, targetProfileId: t.id }, { ownerProfileId: t.id, targetProfileId: me.id }] } }),
      this.prisma.profileInterest.updateMany({ where: { status: 'PENDING', OR: [{ fromProfileId: me.id, toProfileId: t.id }, { fromProfileId: t.id, toProfileId: me.id }] }, data: { status: 'WITHDRAWN', respondedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  async unblock(userId: string, profileId: string) {
    const me = await this.profiles.ownRow(userId);
    await this.prisma.blockedProfile.deleteMany({ where: { blockerProfileId: me.id, blockedProfileId: profileId } });
    return { ok: true };
  }

  async blocked(userId: string) {
    const me = await this.profiles.ownRow(userId);
    const rows = await this.prisma.blockedProfile.findMany({ where: { blockerProfileId: me.id }, include: { blocked: { select: { id: true, profileCode: true } } }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => ({ profileId: r.blocked.id, profileCode: r.blocked.profileCode, blockedAt: r.createdAt }));
  }

  async report(userId: string, profileId: string, reason: string, details?: string) {
    const me = await this.profiles.ownRow(userId);
    const t = await this.prisma.matrimonialProfile.findFirst({ where: { OR: [{ id: profileId }, { profileCode: profileId }] } });
    if (!t || t.id === me.id) throw new NotFoundException('Profile not found');
    const recent = await this.prisma.profileReport.findFirst({ where: { reporterProfileId: me.id, reportedProfileId: t.id, status: { in: ['OPEN', 'IN_REVIEW'] } } });
    if (recent) return { id: recent.id, status: recent.status, duplicate: true };
    const r = await this.prisma.profileReport.create({ data: { reporterProfileId: me.id, reportedProfileId: t.id, reason, details: details ?? null } });
    return { id: r.id, status: r.status };
  }
}
