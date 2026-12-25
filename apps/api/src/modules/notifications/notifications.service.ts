import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { Channel, NotificationDelivery, Prisma } from '@prisma/client';
import type { NotificationType } from '@vivahaa/shared';
import { AppConfig } from '../../config/app-config';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { EmailProvider, SmsProvider, WhatsAppProvider, emailLayout, type SendResult } from './providers';
import { RealtimeService } from './realtime.service';

export const NOTIFICATION_CATEGORIES = ['MATCHES', 'MESSAGES', 'BOOKINGS', 'PAYMENTS', 'ACCOUNT', 'MARKETING'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export function categoryOf(type: NotificationType): NotificationCategory {
  if (type.startsWith('INTEREST_') || type === 'PROFILE_VIEWED' || type === 'MATCH_SUGGESTION') return 'MATCHES';
  if (type === 'NEW_MESSAGE') return 'MESSAGES';
  if (/ENQUIRY|QUOTATION|BOOKING|ORDER|REVIEW/.test(type)) return 'BOOKINGS';
  if (/PAYMENT|REFUND|SUBSCRIPTION/.test(type)) return 'PAYMENTS';
  return 'ACCOUNT';
}

/** Defaults when a user has not set a preference. In-app is always on. */
export const NOTIFICATION_DEFAULTS: Record<NotificationCategory, Partial<Record<Channel, boolean>>> = {
  MATCHES: { EMAIL: true, SMS: false, WHATSAPP: false },
  MESSAGES: { EMAIL: true, SMS: false, WHATSAPP: false },
  BOOKINGS: { EMAIL: true, SMS: true, WHATSAPP: false },
  PAYMENTS: { EMAIL: true, SMS: true, WHATSAPP: false },
  ACCOUNT: { EMAIL: true, SMS: false, WHATSAPP: false },
  MARKETING: { EMAIL: false, SMS: false, WHATSAPP: false },
};

export interface NotifyInput {
  title: string;
  body: string;
  link?: string;
  data?: Prisma.InputJsonValue;
  /** Optional richer email; defaults to title/body. */
  emailHtml?: string;
  /** Restrict channels (e.g. security notices that must email regardless of preference). */
  forceChannels?: Channel[];
}

const BACKOFF_MINUTES = [1, 5, 30, 120];
const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');
  private processing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly realtime: RealtimeService,
    private readonly email: EmailProvider,
    private readonly sms: SmsProvider,
    private readonly whatsapp: WhatsAppProvider,
  ) {}

  /**
   * Creates the in-app notification and queues email/SMS/WhatsApp deliveries according to the user's
   * preferences. Pass `tx` to commit atomically with the triggering change; delivery happens in the
   * background worker with retries.
   */
  async notify(userId: string, type: NotificationType, input: NotifyInput, tx?: Tx) {
    const db = tx ?? this.prisma;
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { email: true, mobile: true, status: true, notificationPrefs: true },
    });
    if (!user || user.status === 'DELETED') return null;

    const notification = await db.notification.create({
      data: { userId, type, title: input.title, body: input.body, link: input.link, data: input.data },
    });

    const category = categoryOf(type);
    const enabled = (channel: Channel) => {
      if (input.forceChannels) return input.forceChannels.includes(channel);
      const pref = user.notificationPrefs.find((p) => p.category === category && p.channel === channel);
      return pref ? pref.enabled : !!NOTIFICATION_DEFAULTS[category][channel];
    };
    const url = input.link ? `${this.config.env.WEB_ORIGIN}${input.link}` : undefined;
    const deliveries: Prisma.NotificationDeliveryCreateManyInput[] = [];
    if (enabled('EMAIL')) {
      deliveries.push({
        notificationId: notification.id,
        userId,
        channel: 'EMAIL',
        recipient: user.email,
        subject: input.title,
        body: `${input.body}${url ? `\n\n${url}` : ''}`,
        html: input.emailHtml ?? emailLayout(input.title, `<p>${escapeHtml(input.body)}</p>`, url ? { label: 'Open Vivahaa Elite', url } : undefined),
      });
    }
    if (user.mobile && enabled('SMS')) {
      deliveries.push({ notificationId: notification.id, userId, channel: 'SMS', recipient: user.mobile, body: `${input.title}: ${input.body}`.slice(0, 300) });
    }
    if (user.mobile && enabled('WHATSAPP')) {
      deliveries.push({ notificationId: notification.id, userId, channel: 'WHATSAPP', recipient: user.mobile, body: `${input.title}: ${input.body}` });
    }
    if (deliveries.length) await db.notificationDelivery.createMany({ data: deliveries });

    const emit = () => this.realtime.emitToUser(userId, 'notification', notification);
    if (tx) setImmediate(emit);
    else emit();
    return notification;
  }

  /** Sends a transactional email immediately (OTP, password reset) and records the delivery. */
  async sendEmailNow(to: string, subject: string, text: string, html: string, userId?: string): Promise<NotificationDelivery> {
    const row = await this.prisma.notificationDelivery.create({ data: { userId, channel: 'EMAIL', recipient: to, subject, body: text, html } });
    return this.deliver(row);
  }

  async sendSmsNow(to: string, text: string, templateId?: string, vars?: Record<string, string>, userId?: string) {
    const row = await this.prisma.notificationDelivery.create({ data: { userId, channel: 'SMS', recipient: to, body: text } });
    return this.deliver(row, { templateId, vars });
  }

  private async deliver(row: NotificationDelivery, sms?: { templateId?: string; vars?: Record<string, string> }): Promise<NotificationDelivery> {
    let result: SendResult;
    switch (row.channel) {
      case 'EMAIL':
        result = await this.email.send(row.recipient, row.subject ?? 'Vivahaa Elite', row.body, row.html ?? undefined);
        break;
      case 'SMS':
        result = await this.sms.send(row.recipient, row.body, sms?.templateId, sms?.vars);
        break;
      case 'WHATSAPP':
        result = await this.whatsapp.send(row.recipient, row.body);
        break;
      default:
        result = { ok: true };
    }
    const attempts = row.attempts + 1;
    if (result.ok) {
      return this.prisma.notificationDelivery.update({
        where: { id: row.id },
        data: { status: 'SENT', attempts, sentAt: new Date(), providerMessageId: result.providerMessageId, lastError: null },
      });
    }
    if (result.notConfigured) {
      return this.prisma.notificationDelivery.update({ where: { id: row.id }, data: { status: 'SKIPPED', attempts, lastError: result.error } });
    }
    const failed = attempts >= MAX_ATTEMPTS;
    return this.prisma.notificationDelivery.update({
      where: { id: row.id },
      data: {
        status: failed ? 'FAILED' : 'PENDING',
        attempts,
        lastError: result.error?.slice(0, 500),
        nextAttemptAt: new Date(Date.now() + (BACKOFF_MINUTES[attempts - 1] ?? 120) * 60_000),
      },
    });
  }

  /** Background worker: processes queued deliveries with exponential backoff. */
  @Interval('notification-deliveries', 10_000)
  async processQueue(limit = 50): Promise<number> {
    if (this.config.env.DISABLE_BACKGROUND_JOBS || this.processing) return 0;
    this.processing = true;
    try {
      const due = await this.prisma.notificationDelivery.findMany({
        where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: 'asc' },
        take: limit,
      });
      for (const row of due) {
        // claim the row so a second instance cannot send it twice
        const claimed = await this.prisma.notificationDelivery.updateMany({
          where: { id: row.id, status: 'PENDING', attempts: row.attempts },
          data: { nextAttemptAt: new Date(Date.now() + 5 * 60_000) },
        });
        if (claimed.count === 1) await this.deliver(row);
      }
      return due.length;
    } catch (e) {
      this.logger.error('Delivery worker failed', e as Error);
      return 0;
    } finally {
      this.processing = false;
    }
  }
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
