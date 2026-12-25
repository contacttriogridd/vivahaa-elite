import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { EntitlementsService } from '../membership/entitlements.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../notifications/realtime.service';
import { FilesService } from '../files/files.service';

export const pairKey = (a: string, b: string) => [a, b].sort().join(':');

/**
 * Member-to-member messaging. Messages are visible only to the two participants; staff never get a
 * message-reading endpoint (reports are handled through profile reports with the reporter's description).
 */
@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly files: FilesService,
  ) {}

  async ensureConversation(userA: string, userB: string) {
    const key = pairKey(userA, userB);
    const existing = await this.prisma.conversation.findUnique({ where: { pairKey: key } });
    if (existing) return existing;
    try {
      return await this.prisma.conversation.create({ data: { pairKey: key, participants: { create: [{ userId: userA }, { userId: userB }] } } });
    } catch {
      return this.prisma.conversation.findUniqueOrThrow({ where: { pairKey: key } }); // created concurrently
    }
  }

  /** Why a sender may or may not message a recipient right now. */
  async permission(senderId: string, recipientId: string): Promise<{ allowed: boolean; reason?: string; code?: string }> {
    const [a, b] = await Promise.all([
      this.prisma.matrimonialProfile.findUnique({ where: { userId: senderId }, include: { user: { select: { status: true } } } }),
      this.prisma.matrimonialProfile.findUnique({ where: { userId: recipientId }, include: { user: { select: { status: true } } } }),
    ]);
    if (!a || !b) return { allowed: false, code: 'NOT_MEMBERS', reason: 'Messaging is available between members only.' };
    if (a.status !== 'ACTIVE') return { allowed: false, code: 'PROFILE_NOT_ACTIVE', reason: 'Your profile must be approved before you can send messages.' };
    if (b.status !== 'ACTIVE' || b.user.status !== 'ACTIVE' || b.deletedAt) return { allowed: false, code: 'UNAVAILABLE', reason: 'This member is no longer available.' };
    const blocked = await this.prisma.blockedProfile.count({ where: { OR: [{ blockerProfileId: a.id, blockedProfileId: b.id }, { blockerProfileId: b.id, blockedProfileId: a.id }] } });
    if (blocked) return { allowed: false, code: 'BLOCKED', reason: 'You cannot message this member.' };
    const accepted = await this.prisma.profileInterest.count({ where: { status: 'ACCEPTED', OR: [{ fromProfileId: a.id, toProfileId: b.id }, { fromProfileId: b.id, toProfileId: a.id }] } });
    const ent = await this.entitlements.forUser(senderId);
    if (accepted && (EntitlementsService.has(ent, 'messaging') || EntitlementsService.has(ent, 'directMessaging'))) return { allowed: true };
    if (!accepted && EntitlementsService.has(ent, 'directMessaging')) return { allowed: true };
    return accepted
      ? { allowed: false, code: 'PLAN_FEATURE', reason: 'Messaging is not included in your current plan.' }
      : { allowed: false, code: 'INTEREST_REQUIRED', reason: 'You can message this member after they accept your interest.' };
  }

  async open(userId: string, profileIdOrCode: string) {
    const target = await this.prisma.matrimonialProfile.findFirst({ where: { OR: [{ id: profileIdOrCode }, { profileCode: profileIdOrCode }], deletedAt: null } });
    if (!target || target.userId === userId) throw new NotFoundException('This profile is not available.');
    const p = await this.permission(userId, target.userId);
    if (!p.allowed) throw new ForbiddenException({ code: p.code, message: p.reason });
    const c = await this.ensureConversation(userId, target.userId);
    return { id: c.id };
  }

  private async participant(userId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, include: { participants: true } });
    const me = conv?.participants.find((p) => p.userId === userId);
    if (!conv || !me) throw new NotFoundException('Conversation not found');
    const other = conv.participants.find((p) => p.userId !== userId)!;
    return { conv, me, other };
  }

  async list(userId: string) {
    const parts = await this.prisma.conversationParticipant.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            participants: { include: { user: { select: { id: true, fullName: true, status: true, profile: { select: { id: true, profileCode: true, photos: { where: { isPrimary: true, moderationStatus: 'APPROVED' }, include: { file: true }, take: 1 }, privacy: { select: { photoVisibility: true, displayNameMode: true } } } } } } } },
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: { sort: 'desc', nulls: 'last' } } },
      take: 100,
    });
    return Promise.all(
      parts.map(async (p) => {
        const other = p.conversation.participants.find((x) => x.userId !== userId)!;
        const unread = await this.prisma.message.count({ where: { conversationId: p.conversationId, senderId: { not: userId }, ...(p.lastReadAt ? { createdAt: { gt: p.lastReadAt } } : {}) } });
        const last = p.conversation.messages[0];
        const prof = other.user.profile;
        // A conversation only exists after an accepted interest or a direct message, so the photo is
        // shown when the owner shares photos with members; the name follows their display-name choice.
        const photoShared = prof?.privacy?.photoVisibility === 'PUBLIC' || prof?.privacy?.photoVisibility === 'MEMBERS' || prof?.privacy?.photoVisibility === 'ACCEPTED_INTERESTS';
        return {
          id: p.conversationId,
          other: {
            userId: other.userId,
            profileId: prof?.id ?? null,
            profileCode: prof?.profileCode ?? null,
            name: other.user.fullName.split(' ')[0],
            available: other.user.status === 'ACTIVE',
            photo: photoShared && prof?.photos[0] ? this.files.urlFor(prof.photos[0].file, 900) : null,
            online: this.realtime.isOnline(other.userId),
          },
          lastMessage: last ? { body: last.deletedAt ? null : last.body.slice(0, 140), senderId: last.senderId, createdAt: last.createdAt } : null,
          unread,
        };
      }),
    );
  }

  async messages(userId: string, conversationId: string, before?: Date, limit = 30) {
    const { other } = await this.participant(userId, conversationId);
    const rows = await this.prisma.message.findMany({
      where: { conversationId, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 100),
    });
    const permission = await this.permission(userId, other.userId);
    return {
      items: rows.reverse().map((m) => ({ id: m.id, senderId: m.senderId, body: m.deletedAt ? null : m.body, kind: m.kind, createdAt: m.createdAt, readAt: m.readAt, deleted: !!m.deletedAt })),
      canSend: permission.allowed,
      cannotSendReason: permission.reason ?? null,
    };
  }

  async send(userId: string, conversationId: string, body: string) {
    const { conv, other } = await this.participant(userId, conversationId);
    const p = await this.permission(userId, other.userId);
    if (!p.allowed) throw new ForbiddenException({ code: p.code, message: p.reason });
    const now = new Date();
    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({ data: { conversationId: conv.id, senderId: userId, body } });
      await tx.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: now } });
      await tx.conversationParticipant.update({ where: { conversationId_userId: { conversationId: conv.id, userId } }, data: { lastReadAt: now } });
      return m;
    });
    const payload = { id: msg.id, conversationId: conv.id, senderId: userId, body: msg.body, kind: msg.kind, createdAt: msg.createdAt, readAt: null };
    this.realtime.emitToUser(other.userId, 'message:new', payload);
    this.realtime.emitToUser(userId, 'message:new', payload);
    if (!this.realtime.isOnline(other.userId)) {
      const recent = await this.prisma.notification.count({ where: { userId: other.userId, type: 'NEW_MESSAGE', readAt: null, createdAt: { gt: new Date(Date.now() - 30 * 60_000) } } });
      if (!recent) {
        await this.notifications.notify(other.userId, 'NEW_MESSAGE', { title: 'New message', body: 'You have a new message on Vivahaa Elite.', link: `/customer/messages/${conv.id}` });
      }
    }
    return payload;
  }

  async markRead(userId: string, conversationId: string) {
    const { other } = await this.participant(userId, conversationId);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId } }, data: { lastReadAt: now } }),
      this.prisma.message.updateMany({ where: { conversationId, senderId: other.userId, readAt: null }, data: { readAt: now } }),
    ]);
    this.realtime.emitToUser(other.userId, 'message:read', { conversationId, readAt: now, readerId: userId });
    return { ok: true };
  }

  /** Senders can delete their own message; it is replaced with "message deleted" for both sides. */
  async deleteMessage(userId: string, messageId: string) {
    const m = await this.prisma.message.findUnique({ where: { id: messageId } });
    if (!m || m.senderId !== userId) throw new NotFoundException('Message not found');
    await this.prisma.message.update({ where: { id: messageId }, data: { deletedAt: new Date(), body: '' } });
    const { other } = await this.participant(userId, m.conversationId);
    this.realtime.emitToUser(other.userId, 'message:deleted', { conversationId: m.conversationId, id: messageId });
    return { ok: true };
  }

  async isParticipant(userId: string, conversationId: string) {
    const p = await this.prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } } });
    if (!p) return null;
    const other = await this.prisma.conversationParticipant.findFirst({ where: { conversationId, userId: { not: userId } } });
    return other?.userId ?? null;
  }
}
