import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type Payment, type PaymentPurpose, type User } from '@prisma/client';
import { referenceNumber, sha256 } from '../../common/crypto';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RazorpayClient, type RazorpayPayment } from './razorpay.client';

/**
 * Provider name on payment rows written by the demo seed (apps/api/scripts/seed-demo-payments.mjs). No money
 * moves for them: screens and receipts label them as samples, and they can never be refunded.
 */
export const SAMPLE_PROVIDER = 'SAMPLE';

export type FulfilHandler = (tx: Tx, payment: Payment) => Promise<void>;
export type RefundHandler = (tx: Tx, payment: Payment, fullyRefunded: boolean) => Promise<void>;

export interface CreateOrderInput {
  userId: string;
  purpose: PaymentPurpose;
  /** Final amount to charge, in whole rupees. */
  amount: number;
  description: string;
  subscriptionId?: string;
  bookingId?: string;
  orderId?: string;
}

export interface CheckoutOrder {
  paymentId: string;
  provider: 'RAZORPAY';
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  description: string;
  prefill: { name: string; email: string; contact?: string };
}

/** Splits a tax-inclusive total. No GSTIN configured means no GST can be charged or shown. */
export function splitTax(total: number, ratePct: number) {
  if (!ratePct) return { subtotal: total, tax: 0 };
  const tax = Math.round((total * ratePct) / (100 + ratePct));
  return { subtotal: total - tax, tax };
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');
  private readonly fulfilment = new Map<PaymentPurpose, FulfilHandler>();
  private readonly refundHandlers = new Map<PaymentPurpose, RefundHandler>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly rzp: RazorpayClient,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Feature modules register what happens when a payment for their purpose is verified or refunded. */
  register(purposes: PaymentPurpose[], onCaptured: FulfilHandler, onRefunded?: RefundHandler) {
    for (const p of purposes) {
      this.fulfilment.set(p, onCaptured);
      if (onRefunded) this.refundHandlers.set(p, onRefunded);
    }
  }

  get configured() {
    return this.rzp.configured;
  }

  /** Throws 503 PAYMENTS_NOT_CONFIGURED before any record is created for a payment that cannot happen. */
  assertConfigured() {
    this.rzp.assertConfigured();
  }

  /** Amount a buyer pays for a listed price, honouring the "prices include GST" setting. */
  async chargeFor(listPrice: number): Promise<number> {
    const [inclusive, gstin, rate] = await Promise.all([
      this.settings.get('billing.pricesIncludeGst'),
      this.settings.get('billing.sellerGstin'),
      this.settings.get('billing.gstRatePct'),
    ]);
    if (inclusive || !gstin) return listPrice;
    return listPrice + Math.round((listPrice * rate) / 100);
  }

  async createOrder(input: CreateOrderInput): Promise<CheckoutOrder> {
    if (!Number.isInteger(input.amount) || input.amount < 1) throw new BadRequestException('Nothing to pay for this item.');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: input.userId } });
    const receipt = referenceNumber('RCPT');
    const order = await this.rzp.createOrder(input.amount * 100, receipt, {
      purpose: input.purpose,
      ref: input.subscriptionId ?? input.bookingId ?? input.orderId ?? '',
    });
    const payment = await this.prisma.payment.create({
      data: {
        userId: input.userId,
        purpose: input.purpose,
        amount: input.amount,
        providerOrderId: order.id,
        subscriptionId: input.subscriptionId,
        bookingId: input.bookingId,
        orderId: input.orderId,
      },
    });
    return {
      paymentId: payment.id,
      provider: 'RAZORPAY',
      keyId: this.rzp.keyId,
      orderId: order.id,
      amountPaise: order.amount,
      currency: order.currency,
      description: input.description,
      prefill: { name: user.fullName, email: user.email, contact: user.mobile ?? undefined },
    };
  }

  /** Called by the browser after Checkout. The signature is checked, then the provider is asked directly. */
  async verifyCheckout(userId: string, orderId: string, providerPaymentId: string, signature: string) {
    const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: orderId } });
    if (!payment || payment.userId !== userId) throw new NotFoundException('Payment not found');
    if (!this.rzp.verifyCheckoutSignature(orderId, providerPaymentId, signature)) {
      this.logger.warn(`Invalid checkout signature for payment ${payment.id}`);
      throw new BadRequestException({ code: 'PAYMENT_SIGNATURE_INVALID', message: 'We could not verify this payment. If money was taken, it will be confirmed automatically or refunded.' });
    }
    const remote = await this.rzp.fetchPayment(providerPaymentId);
    return this.applyProviderState(payment, remote, 'CHECKOUT_SIGNATURE');
  }

  private async applyProviderState(payment: Payment, remote: RazorpayPayment, via: string) {
    if (remote.order_id !== payment.providerOrderId || remote.amount !== payment.amount * 100 || remote.currency !== payment.currency) {
      this.logger.error(`Provider payment ${remote.id} does not match payment ${payment.id}`);
      throw new BadRequestException({ code: 'PAYMENT_MISMATCH', message: 'Payment details did not match the order. Please contact support.' });
    }
    let state = remote;
    if (state.status === 'authorized') state = await this.rzp.capture(state.id, state.amount);
    if (state.status === 'captured' || state.status === 'refunded') return this.markCaptured(payment.id, state.id, state.method ?? null, via);
    if (state.status === 'failed') {
      await this.markFailed(payment.id, state.error_description ?? 'Payment failed');
      throw new BadRequestException({ code: 'PAYMENT_FAILED', message: state.error_description ?? 'The payment failed. No money was taken.' });
    }
    return { status: payment.status, paymentId: payment.id, pending: true };
  }

  /** Idempotent: a row lock ensures webhook and checkout verification cannot both fulfil. */
  async markCaptured(paymentId: string, providerPaymentId: string, method: string | null, via: string) {
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
        const current = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { user: true } });
        if (current.status !== 'CREATED' && current.status !== 'AUTHORIZED' && current.status !== 'FAILED') {
          return { payment: current, fresh: false };
        }
        const payment = await tx.payment.update({
          where: { id: paymentId },
          data: { status: 'CAPTURED', providerPaymentId, method, verifiedVia: via, verifiedAt: new Date(), failureReason: null },
        });
        await tx.transaction.create({
          data: { type: 'PAYMENT', direction: 'IN', amount: payment.amount, paymentId, description: `${payment.purpose} payment ${providerPaymentId}` },
        });
        await this.createInvoice(tx, payment, current.user);
        const handler = this.fulfilment.get(payment.purpose);
        if (handler) await handler(tx, payment);
        await this.notifications.notify(
          payment.userId,
          'PAYMENT_COMPLETED',
          { title: 'Payment received', body: `We received your payment of ₹${payment.amount.toLocaleString('en-IN')}.`, link: '/customer/payments' },
          tx,
        );
        return { payment, fresh: true };
      },
      { timeout: 20_000 },
    );
    if (result.fresh) this.logger.log(`Payment ${paymentId} captured via ${via}`);
    return { status: result.payment.status, paymentId: result.payment.id, pending: false };
  }

  async markFailed(paymentId: string, reason: string) {
    const updated = await this.prisma.payment.updateMany({
      where: { id: paymentId, status: { in: ['CREATED', 'AUTHORIZED'] } },
      data: { status: 'FAILED', failureReason: reason.slice(0, 300) },
    });
    if (updated.count) {
      const p = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      await this.notifications.notify(p.userId, 'PAYMENT_FAILED', { title: 'Payment failed', body: 'Your payment did not go through. No money was taken. You can try again.', link: '/customer/payments' });
    }
  }

  private async createInvoice(tx: Tx, payment: Payment, user: User) {
    const [gstin, rate] = await Promise.all([this.settings.get('billing.sellerGstin'), this.settings.get('billing.gstRatePct')]);
    // Platform GST applies to platform services (memberships). Vendor and dealer prices already include
    // the business's own taxes in its quotation, so those payments get a receipt without platform GST.
    const effectiveRate = gstin && payment.purpose === 'SUBSCRIPTION' ? rate : 0;
    const { subtotal, tax } = splitTax(payment.amount, effectiveRate);
    await tx.invoice.create({
      data: {
        invoiceNumber: referenceNumber('INV'),
        userId: user.id,
        paymentId: payment.id,
        billingName: user.fullName,
        billingEmail: user.email,
        lineItems: [{ description: await this.describe(tx, payment), amount: subtotal }],
        subtotal,
        taxRatePct: new Prisma.Decimal(effectiveRate),
        taxAmount: tax,
        total: payment.amount,
        sellerGstin: gstin || null,
      },
    });
  }

  private async describe(tx: Tx, payment: Payment): Promise<string> {
    if (payment.subscriptionId) {
      const s = await tx.subscription.findUnique({ where: { id: payment.subscriptionId }, include: { plan: true } });
      if (s) return `${s.plan.name} membership (${s.plan.durationDays} days)`;
    }
    if (payment.bookingId) {
      const b = await tx.booking.findUnique({ where: { id: payment.bookingId }, include: { business: true } });
      if (b) return `${payment.purpose === 'BOOKING_ADVANCE' ? 'Advance' : 'Balance'} for booking ${b.bookingNumber} with ${b.business.businessName}`;
    }
    if (payment.orderId) {
      const o = await tx.order.findUnique({ where: { id: payment.orderId } });
      if (o) return `Order ${o.orderNumber}`;
    }
    return payment.purpose;
  }

  // ── Webhook ───────────────────────────────────────────────────────────────

  async handleWebhook(raw: Buffer | undefined, signature: string | undefined, eventIdHeader: string | undefined) {
    if (!raw?.length) throw new BadRequestException('Empty body');
    if (!this.rzp.verifyWebhookSignature(raw, signature)) {
      this.logger.warn('Rejected webhook with an invalid signature');
      throw new BadRequestException('Invalid signature');
    }
    const body = JSON.parse(raw.toString('utf8')) as {
      event: string;
      payload?: { payment?: { entity: RazorpayPayment }; refund?: { entity: { id: string; payment_id: string; status: string } } };
    };
    const eventId = eventIdHeader || sha256(raw);
    const existing = await this.prisma.webhookEvent.findUnique({ where: { provider_eventId: { provider: 'RAZORPAY', eventId } } });
    if (existing?.processedAt) return { status: 'duplicate' };
    const event =
      existing ??
      (await this.prisma.webhookEvent.create({
        data: { provider: 'RAZORPAY', eventId, eventType: body.event, payload: body as unknown as Prisma.InputJsonValue, signatureValid: true },
      }));
    try {
      await this.processEvent(body);
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), error: null } });
      return { status: 'processed' };
    } catch (e) {
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { error: (e as Error).message.slice(0, 500) } });
      throw e; // non-2xx so Razorpay retries; the unprocessed row is picked up again
    }
  }

  private async processEvent(body: { event: string; payload?: { payment?: { entity: RazorpayPayment }; refund?: { entity: { id: string; status: string } } } }) {
    const pay = body.payload?.payment?.entity;
    switch (body.event) {
      case 'payment.captured':
      case 'order.paid': {
        if (!pay) return;
        const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: pay.order_id } });
        if (!payment) return this.logger.warn(`Webhook for unknown order ${pay.order_id}`);
        if (pay.amount !== payment.amount * 100) throw new Error(`Amount mismatch for ${payment.id}`);
        await this.markCaptured(payment.id, pay.id, pay.method ?? null, 'WEBHOOK');
        return;
      }
      case 'payment.failed': {
        if (!pay) return;
        const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: pay.order_id } });
        if (payment) await this.markFailed(payment.id, pay.error_description ?? 'Payment failed');
        return;
      }
      case 'refund.processed':
      case 'refund.failed': {
        const r = body.payload?.refund?.entity;
        if (!r) return;
        const refund = await this.prisma.refund.findUnique({ where: { providerRefundId: r.id } });
        if (!refund) return;
        if (body.event === 'refund.processed') await this.finalizeRefund(refund.id);
        else await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'FAILED', failureReason: 'Refund failed at the provider' } });
        return;
      }
      default:
        return;
    }
  }

  // ── Refunds (staff) ───────────────────────────────────────────────────────

  async refund(actorId: string, paymentId: string, amount: number, reason: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { refunds: true } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== 'CAPTURED' && payment.status !== 'PARTIALLY_REFUNDED') throw new BadRequestException('Only captured payments can be refunded.');
    if (payment.provider !== 'RAZORPAY') {
      throw new BadRequestException(payment.provider === SAMPLE_PROVIDER ? 'This is a sample record for the demo. No money was taken, so there is nothing to refund.' : 'Only payments taken through Razorpay can be refunded here.');
    }
    if (!payment.providerPaymentId) throw new BadRequestException('Payment has no provider reference.');
    const committed = payment.refunds.filter((r) => !['REJECTED', 'FAILED'].includes(r.status)).reduce((s, r) => s + r.amount, 0);
    if (!Number.isInteger(amount) || amount < 1 || committed + amount > payment.amount) {
      throw new BadRequestException({ message: `You can refund at most ₹${payment.amount - committed}.`, fieldErrors: { amount: 'Exceeds refundable amount' } });
    }
    const refund = await this.prisma.refund.create({
      data: { paymentId, amount, reason, status: 'PROCESSING', requestedById: actorId, approvedById: actorId },
    });
    await this.audit.log({ actorId, action: 'PAYMENT_REFUND_REQUESTED', entityType: 'Payment', entityId: paymentId, reason, details: { amount, refundId: refund.id } });
    try {
      const remote = await this.rzp.refund(payment.providerPaymentId, amount * 100, { refundId: refund.id });
      await this.prisma.refund.update({ where: { id: refund.id }, data: { providerRefundId: remote.id } });
      if (remote.status === 'processed') await this.finalizeRefund(refund.id);
    } catch (e) {
      await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'FAILED', failureReason: (e as Error).message.slice(0, 300) } });
      throw e;
    }
    return this.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
  }

  async finalizeRefund(refundId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${refundId} FOR UPDATE`;
      const refund = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
      if (refund.status === 'PROCESSED') return;
      await tx.refund.update({ where: { id: refundId }, data: { status: 'PROCESSED', processedAt: new Date() } });
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: refund.paymentId } });
      await tx.transaction.create({ data: { type: 'REFUND', direction: 'OUT', amount: refund.amount, paymentId: payment.id, refundId, description: `Refund ${refund.providerRefundId ?? refundId}` } });
      const processed = await tx.refund.aggregate({ where: { paymentId: payment.id, status: 'PROCESSED' }, _sum: { amount: true } });
      const full = (processed._sum.amount ?? 0) >= payment.amount;
      const updated = await tx.payment.update({ where: { id: payment.id }, data: { status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' } });
      await tx.commission.updateMany({ where: { paymentId: payment.id, status: 'PENDING' }, data: full ? { status: 'CANCELLED' } : {} });
      const handler = this.refundHandlers.get(payment.purpose);
      if (handler) await handler(tx, updated, full);
      await this.notifications.notify(payment.userId, 'REFUND_PROCESSED', { title: 'Refund processed', body: `₹${refund.amount.toLocaleString('en-IN')} has been refunded to your original payment method. Banks may take 5–7 working days to show it.`, link: '/customer/payments' }, tx);
    });
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  async invoiceFor(paymentId: string, requester: { id: string; isStaff: boolean }) {
    const invoice = await this.prisma.invoice.findUnique({ where: { paymentId }, include: { payment: true } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    if (!requester.isStaff && invoice.userId !== requester.id) throw new ForbiddenException();
    const [legalName, address] = await Promise.all([this.settings.get('billing.legalName'), this.settings.get('billing.address')]);
    return { invoice, seller: { legalName: legalName || 'Vivahaa Elite', address, gstin: invoice.sellerGstin } };
  }
}
