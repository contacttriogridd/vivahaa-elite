import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma, type MembershipPlan, type Payment } from '@prisma/client';
import type { MembershipPlanInput } from '@vivahaa/shared';
import { AppConfig } from '../../config/app-config';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { addDays } from '../../common/time';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { EntitlementsService } from './entitlements.service';

export function effectivePrice(plan: Pick<MembershipPlan, 'price' | 'discountPct' | 'discountValidUntil'>, now = new Date()) {
  const discounted = plan.discountPct > 0 && (!plan.discountValidUntil || plan.discountValidUntil > now);
  return discounted ? Math.round((plan.price * (100 - plan.discountPct)) / 100) : plan.price;
}

const serializeFeatures = (features: Record<string, boolean | number | string>) =>
  Object.entries(features).map(([key, value]) => ({ key, value: String(value) }));

@Injectable()
export class MembershipService implements OnModuleInit {
  private readonly logger = new Logger('Membership');

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly entitlements: EntitlementsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    this.payments.register(['SUBSCRIPTION'], (tx, p) => this.activateFromPayment(tx, p), (tx, p, full) => this.onRefunded(tx, p, full));
  }

  async publicPlans() {
    const plans = await this.prisma.membershipPlan.findMany({
      where: { isActive: true, isPublic: true },
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
      include: { features: true },
    });
    return plans.map((p) => ({
      id: p.id, code: p.code, name: p.name, group: p.group, description: p.description, price: p.price,
      effectivePrice: effectivePrice(p), discountPct: p.discountPct, discountValidUntil: p.discountValidUntil,
      durationDays: p.durationDays, isRecommended: p.isRecommended, displayFeatures: p.displayFeatures, eliteBenefits: p.eliteBenefits,
      features: Object.fromEntries(p.features.map((f) => [f.key, f.value])),
    }));
  }

  async mine(userId: string) {
    const [ent, profile, history, pending] = await Promise.all([
      this.entitlements.forUser(userId),
      this.prisma.matrimonialProfile.findUnique({ where: { userId }, select: { id: true } }),
      this.prisma.subscription.findMany({ where: { userId, status: { not: 'PENDING_PAYMENT' } }, orderBy: { createdAt: 'desc' }, take: 20, include: { plan: { select: { name: true, code: true } } } }),
      this.prisma.subscription.findMany({ where: { userId, status: 'ACTIVE', startsAt: { gt: new Date() } }, include: { plan: { select: { name: true } } } }),
    ]);
    return {
      ...ent,
      usage: profile ? await this.entitlements.usage(profile.id) : null,
      upcoming: pending.map((s) => ({ id: s.id, plan: s.plan.name, startsAt: s.startsAt, endsAt: s.endsAt })),
      history: history.map((s) => ({ id: s.id, plan: s.plan.name, code: s.plan.code, status: s.status, amount: s.amount, startsAt: s.startsAt, endsAt: s.endsAt })),
      paymentsEnabled: this.payments.configured,
    };
  }

  async checkout(userId: string, planCode: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { code: planCode } });
    if (!plan || !plan.isActive || !plan.isPublic) throw new NotFoundException('This plan is not available.');
    if (plan.group === 'FREE' || plan.price <= 0) throw new BadRequestException('The free plan needs no payment.');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.role !== 'CUSTOMER') throw new ForbiddenException('Only member accounts can buy a membership.');
    if (!user.emailVerifiedAt) throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email address before purchasing a membership.' });
    this.payments.assertConfigured();

    const amount = await this.payments.chargeFor(effectivePrice(plan));
    const sub = await this.prisma.subscription.create({ data: { userId, planId: plan.id, amount, status: 'PENDING_PAYMENT' } });
    await this.prisma.subscriptionHistory.create({ data: { subscriptionId: sub.id, userId, action: 'CHECKOUT_STARTED', toPlanId: plan.id } });
    try {
      const order = await this.payments.createOrder({ userId, purpose: 'SUBSCRIPTION', amount, subscriptionId: sub.id, description: `${plan.name} membership` });
      return { subscriptionId: sub.id, plan: { code: plan.code, name: plan.name }, ...order };
    } catch (e) {
      await this.prisma.subscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      throw e;
    }
  }

  /** Runs inside the payment-capture transaction; never called from a client request. */
  private async activateFromPayment(tx: Tx, payment: Payment) {
    if (!payment.subscriptionId) return;
    const sub = await tx.subscription.findUnique({ where: { id: payment.subscriptionId }, include: { plan: true, user: true } });
    if (!sub || sub.status !== 'PENDING_PAYMENT') return;
    const now = new Date();
    const current = await tx.subscription.findFirst({
      where: { userId: sub.userId, status: 'ACTIVE', endsAt: { gt: now }, id: { not: sub.id } },
      orderBy: { endsAt: 'desc' },
    });
    let startsAt = now;
    if (current && current.planId === sub.planId && current.endsAt) {
      startsAt = current.endsAt; // renewal queues after the current period
    } else if (current) {
      await tx.subscription.updateMany({ where: { userId: sub.userId, status: 'ACTIVE', id: { not: sub.id } }, data: { status: 'CANCELLED', cancelledAt: now } });
      await tx.subscriptionHistory.create({ data: { subscriptionId: current.id, userId: sub.userId, action: 'REPLACED', fromPlanId: current.planId, toPlanId: sub.planId } });
    }
    const endsAt = addDays(startsAt, sub.plan.durationDays);
    await tx.subscription.update({ where: { id: sub.id }, data: { status: 'ACTIVE', startsAt, endsAt } });
    const boost = await tx.membershipFeature.count({ where: { planId: sub.planId, key: { in: ['priorityVisibility', 'profileBoost'] }, value: 'true' } });
    if (boost) await tx.matrimonialProfile.updateMany({ where: { userId: sub.userId }, data: { boostedUntil: endsAt } });
    await tx.subscriptionHistory.create({ data: { subscriptionId: sub.id, userId: sub.userId, action: 'ACTIVATED', toPlanId: sub.planId, note: `Payment ${payment.providerPaymentId}` } });

    // Dealer commission for members referred by an approved dealer
    if (sub.user.referredByDealerId) {
      const dealer = await tx.business.findUnique({ where: { id: sub.user.referredByDealerId } });
      if (dealer && dealer.type === 'DEALER' && dealer.status === 'APPROVED' && Number(dealer.commissionPct) > 0) {
        const invoice = await tx.invoice.findUnique({ where: { paymentId: payment.id } });
        const base = invoice?.subtotal ?? payment.amount;
        await tx.commission.upsert({
          where: { businessId_paymentId: { businessId: dealer.id, paymentId: payment.id } },
          create: { businessId: dealer.id, paymentId: payment.id, sourceType: 'MEMBERSHIP', baseAmount: base, ratePct: dealer.commissionPct, amount: Math.round((base * Number(dealer.commissionPct)) / 100) },
          update: {},
        });
      }
    }
    await this.notifications.notify(
      sub.userId,
      'SUBSCRIPTION_ACTIVATED',
      {
        title: `${sub.plan.name} membership active`,
        body: startsAt > now ? `Your renewal starts on ${startsAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}.` : `Your ${sub.plan.name} benefits are active until ${endsAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}.`,
        link: '/customer/membership',
      },
      tx,
    );
  }

  private async onRefunded(tx: Tx, payment: Payment, full: boolean) {
    if (!payment.subscriptionId || !full) return;
    const sub = await tx.subscription.update({ where: { id: payment.subscriptionId }, data: { status: 'REFUNDED', endsAt: new Date() } });
    await tx.subscriptionHistory.create({ data: { subscriptionId: sub.id, userId: sub.userId, action: 'REFUNDED' } });
  }

  // ── Scheduled: expiry and renewal reminders ───────────────────────────────

  @Interval('subscription-expiry', 15 * 60_000)
  async runExpiryJob(now = new Date()) {
    if (this.config.env.DISABLE_BACKGROUND_JOBS) return { expired: 0, reminded: 0 };
    return this.expireAndRemind(now);
  }

  async expireAndRemind(now = new Date()) {
    await this.prisma.matrimonialProfile.updateMany({ where: { boostedUntil: { lte: now } }, data: { boostedUntil: null } });
    const expiring = await this.prisma.subscription.findMany({ where: { status: 'ACTIVE', endsAt: { lte: now } }, include: { plan: true } });
    for (const s of expiring) {
      const res = await this.prisma.subscription.updateMany({ where: { id: s.id, status: 'ACTIVE' }, data: { status: 'EXPIRED' } });
      if (!res.count) continue;
      await this.prisma.subscriptionHistory.create({ data: { subscriptionId: s.id, userId: s.userId, action: 'EXPIRED' } });
      const renewed = await this.prisma.subscription.count({ where: { userId: s.userId, status: 'ACTIVE', endsAt: { gt: now } } });
      if (!renewed) {
        await this.notifications.notify(s.userId, 'SUBSCRIPTION_EXPIRED', { title: 'Your membership has ended', body: `Your ${s.plan.name} membership has ended. Renew to keep your benefits.`, link: '/customer/membership' });
      }
    }
    let reminded = 0;
    const days = (await this.settings.get('notifications.renewalReminderDays')) as readonly number[];
    for (const d of days) {
      const windowEnd = addDays(now, d);
      const due = await this.prisma.subscription.findMany({
        where: { status: 'ACTIVE', endsAt: { gt: now, lte: windowEnd }, history: { none: { action: `REMINDER_${d}` } } },
        include: { plan: true },
      });
      for (const s of due) {
        const hasNext = await this.prisma.subscription.count({ where: { userId: s.userId, status: 'ACTIVE', startsAt: { gte: s.endsAt ?? now } } });
        await this.prisma.subscriptionHistory.create({ data: { subscriptionId: s.id, userId: s.userId, action: `REMINDER_${d}` } });
        if (hasNext) continue;
        reminded++;
        await this.notifications.notify(s.userId, 'SUBSCRIPTION_EXPIRING', {
          title: `Membership ends in ${d} day${d > 1 ? 's' : ''}`,
          body: `Your ${s.plan.name} membership ends on ${s.endsAt!.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}. Renew to avoid losing access.`,
          link: '/customer/membership',
        });
      }
    }
    if (expiring.length || reminded) this.logger.log(`Expired ${expiring.length}, reminded ${reminded}`);
    return { expired: expiring.length, reminded };
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  adminPlans() {
    return this.prisma.membershipPlan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
      include: { features: true, _count: { select: { subscriptions: { where: { status: 'ACTIVE' } } } } },
    });
  }

  async createPlan(actorId: string, input: MembershipPlanInput) {
    const { features, ...data } = input;
    const plan = await this.prisma.membershipPlan.create({ data: { ...data, features: { create: serializeFeatures(features) } }, include: { features: true } });
    await this.audit.log({ actorId, action: 'PLAN_CREATED', entityType: 'MembershipPlan', entityId: plan.id, details: { code: plan.code, price: plan.price } });
    return plan;
  }

  /** Price changes apply to new purchases only; active subscriptions keep what was paid for. */
  async updatePlan(actorId: string, id: string, input: Partial<MembershipPlanInput>) {
    const before = await this.prisma.membershipPlan.findUnique({ where: { id }, include: { features: true } });
    if (!before) throw new NotFoundException('Plan not found');
    const { features, code: _code, ...data } = input;
    void _code; // plan codes are stable identifiers
    const plan = await this.prisma.$transaction(async (tx) => {
      if (features) {
        await tx.membershipFeature.deleteMany({ where: { planId: id } });
        await tx.membershipFeature.createMany({ data: serializeFeatures(features).map((f) => ({ ...f, planId: id })) });
      }
      return tx.membershipPlan.update({ where: { id }, data: { ...data, needsAdminReview: false }, include: { features: true } });
    });
    await this.audit.log({
      actorId, action: 'PLAN_UPDATED', entityType: 'MembershipPlan', entityId: id,
      details: { before: { price: before.price, discountPct: before.discountPct, isActive: before.isActive }, after: { price: plan.price, discountPct: plan.discountPct, isActive: plan.isActive } } as Prisma.InputJsonValue,
    });
    return plan;
  }

  /** Recorded, audited grant for offline payments or goodwill. It is never a substitute for online verification. */
  async grant(actorId: string, input: { userId: string; planCode: string; durationDays?: number; reason: string }) {
    const [user, plan] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: input.userId } }),
      this.prisma.membershipPlan.findUnique({ where: { code: input.planCode } }),
    ]);
    if (!user || user.role !== 'CUSTOMER') throw new NotFoundException('Member not found');
    if (!plan) throw new NotFoundException('Plan not found');
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.subscription.updateMany({ where: { userId: user.id, status: 'ACTIVE' }, data: { status: 'CANCELLED', cancelledAt: now } });
      const sub = await tx.subscription.create({
        data: { userId: user.id, planId: plan.id, amount: 0, status: 'ACTIVE', startsAt: now, endsAt: addDays(now, input.durationDays ?? plan.durationDays) },
      });
      await tx.subscriptionHistory.create({ data: { subscriptionId: sub.id, userId: user.id, action: 'GRANTED_BY_ADMIN', toPlanId: plan.id, note: input.reason, actorId } });
      await this.audit.log({ actorId, action: 'SUBSCRIPTION_GRANTED', entityType: 'Subscription', entityId: sub.id, reason: input.reason, details: { userId: user.id, plan: plan.code } }, tx);
      await this.notifications.notify(user.id, 'SUBSCRIPTION_ACTIVATED', { title: `${plan.name} membership active`, body: `Your ${plan.name} membership has been activated by our team.`, link: '/customer/membership' }, tx);
      return sub;
    });
  }

  async cancel(actorId: string, subscriptionId: string, reason: string) {
    const sub = await this.prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || sub.status !== 'ACTIVE') throw new BadRequestException('Only active subscriptions can be cancelled.');
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      await tx.subscriptionHistory.create({ data: { subscriptionId: sub.id, userId: sub.userId, action: 'CANCELLED_BY_ADMIN', note: reason, actorId } });
      await this.audit.log({ actorId, action: 'SUBSCRIPTION_CANCELLED', entityType: 'Subscription', entityId: sub.id, reason }, tx);
    });
    return { ok: true };
  }
}
