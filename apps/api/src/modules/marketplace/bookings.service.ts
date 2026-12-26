import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma, type BookingStatus, type OrderStatus, type Payment } from '@prisma/client';
import { AppConfig } from '../../config/app-config';
import type { AuthUser } from '../../common/decorators';
import { paginate } from '../../common/pagination';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { addDays, istDateOnly } from '../../common/time';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { BusinessService } from './business.service';
import { assertDateCapacity, EnquiriesService, moveBooking } from './enquiries.service';
import { cancellationTarget, canTransitionOrder, CUSTOMER_CANCELLABLE } from './workflow';

const HOLD_HOURS = 72;
const COMMITTED: BookingStatus[] = ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'REFUND_PENDING'];

@Injectable()
export class BookingsService implements OnModuleInit {
  private readonly logger = new Logger('Bookings');

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly payments: PaymentsService,
    private readonly business: BusinessService,
    private readonly enquiries: EnquiriesService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    this.payments.register(['BOOKING_ADVANCE', 'BOOKING_BALANCE'], (tx, p) => this.onBookingPaid(tx, p), (tx, p) => this.onBookingRefunded(tx, p));
    this.payments.register(['ORDER'], (tx, p) => this.onOrderPaid(tx, p), (tx, p) => this.onOrderRefunded(tx, p));
  }

  private async scope(user: AuthUser): Promise<{ customerId?: string; businessId?: string }> {
    if (user.role === 'CUSTOMER') return { customerId: user.id };
    return { businessId: (await this.business.mine(user.id)).id };
  }

  private async participant(user: AuthUser, id: string) {
    const b = await this.prisma.booking.findUnique({ where: { id }, include: { business: true } });
    if (!b) throw new NotFoundException('Booking not found');
    const isCustomer = b.customerId === user.id;
    const isBusiness = b.business.ownerId === user.id;
    if (!isCustomer && !isBusiness) throw new NotFoundException('Booking not found');
    return { b, isCustomer, isBusiness };
  }

  // ── Bookings ──────────────────────────────────────────────────────────────

  async list(user: AuthUser, status: string | undefined, upcoming: boolean, page: number, pageSize: number) {
    const s = await this.scope(user);
    const where: Prisma.BookingWhereInput = {
      ...s,
      ...(status ? { status: status as BookingStatus } : {}),
      ...(upcoming ? { eventDate: { gte: istDateOnly() }, status: { in: ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'] } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        orderBy: upcoming ? { eventDate: 'asc' } : { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          business: { select: { id: true, businessName: true, slug: true } },
          customer: { select: { fullName: true } },
          service: { select: { title: true } },
          enquiry: { select: { id: true, enquiryNumber: true } },
        },
      }),
      this.prisma.booking.count({ where }),
    ]);
    return paginate(rows, total, page, pageSize);
  }

  async get(user: AuthUser, id: string) {
    const { isBusiness } = await this.participant(user, id);
    const b = await this.prisma.booking.findUniqueOrThrow({
      where: { id },
      include: {
        business: { select: { id: true, businessName: true, slug: true, phone: true, publicEmail: true, addressLine: true, city: true } },
        customer: { select: { id: true, fullName: true, email: true, mobile: true } },
        service: { select: { id: true, title: true } },
        package: { select: { id: true, name: true } },
        items: true,
        history: { orderBy: { createdAt: 'asc' } },
        quotation: { select: { id: true, quotationNumber: true, revision: true, terms: true } },
        enquiry: { select: { id: true, enquiryNumber: true, eventCity: true, guestCount: true } },
        payments: { select: { id: true, purpose: true, amount: true, status: true, provider: true, createdAt: true, verifiedAt: true }, orderBy: { createdAt: 'desc' } },
        review: true,
      },
    });
    const committed = COMMITTED.includes(b.status);
    return {
      ...b,
      customer: isBusiness && !committed ? { id: b.customer.id, fullName: b.customer.fullName } : b.customer,
      business: !isBusiness && !committed ? { ...b.business, phone: undefined, addressLine: undefined } : b.business,
      balanceDue: Math.max(0, b.totalAmount - b.paidAmount),
      advanceDue: b.status === 'AWAITING_PAYMENT' ? Math.max(0, b.advanceAmount - b.paidAmount) : 0,
      paymentsEnabled: this.payments.configured,
      viewerRole: isBusiness ? 'BUSINESS' : 'CUSTOMER',
    };
  }

  async pay(user: AuthUser, id: string, kind: 'ADVANCE' | 'BALANCE') {
    const { b, isCustomer } = await this.participant(user, id);
    if (!isCustomer) throw new ForbiddenException();
    let amount: number;
    if (kind === 'ADVANCE') {
      if (b.status !== 'AWAITING_PAYMENT') throw new BadRequestException('No advance is due on this booking.');
      amount = b.advanceAmount - b.paidAmount;
    } else {
      if (!['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(b.status)) throw new BadRequestException('The balance can be paid once the booking is confirmed.');
      amount = b.totalAmount - b.paidAmount;
    }
    if (amount <= 0) throw new BadRequestException('Nothing is due on this booking.');
    return this.payments.createOrder({
      userId: user.id,
      purpose: kind === 'ADVANCE' ? 'BOOKING_ADVANCE' : 'BOOKING_BALANCE',
      amount,
      bookingId: b.id,
      description: `${kind === 'ADVANCE' ? 'Advance' : 'Balance'} for ${b.bookingNumber} with ${b.business.businessName}`,
    });
  }

  /** Runs inside the payment-capture transaction after Razorpay has confirmed the payment. */
  private async onBookingPaid(tx: Tx, payment: Payment) {
    if (!payment.bookingId) return;
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${payment.bookingId} FOR UPDATE`;
    const b = await tx.booking.findUniqueOrThrow({ where: { id: payment.bookingId }, include: { business: true } });
    const paidAmount = b.paidAmount + payment.amount;
    await tx.booking.update({ where: { id: b.id }, data: { paidAmount } });

    if (b.status === 'CANCELLED') {
      // The hold lapsed before the money arrived: keep the money traceable and route it to a refund.
      await moveBooking(tx, b.id, 'REFUND_PENDING', null, 'Payment received after the booking was cancelled; refund required');
      await this.audit.log({ action: 'BOOKING_PAYMENT_AFTER_CANCEL', entityType: 'Booking', entityId: b.id, details: { paymentId: payment.id, amount: payment.amount } }, tx);
      return;
    }
    if (b.status === 'AWAITING_PAYMENT' && paidAmount >= b.advanceAmount) {
      await assertDateCapacity(tx, b.business, b.eventDate, b.id);
      await moveBooking(tx, b.id, 'CONFIRMED', null, 'Advance payment verified', { confirmedAt: new Date() });
      for (const userId of [b.customerId, b.business.ownerId]) {
        await this.notifications.notify(userId, 'BOOKING_CONFIRMED', {
          title: 'Booking confirmed',
          body: `Booking ${b.bookingNumber} with ${b.business.businessName} on ${b.eventDate.toISOString().slice(0, 10)} is confirmed.`,
          link: userId === b.customerId ? `/customer/bookings/${b.id}` : `/vendor/bookings/${b.id}`,
        }, tx);
      }
    }
    const rate = Number(b.business.commissionPct);
    if (rate > 0) {
      await tx.commission.upsert({
        where: { businessId_paymentId: { businessId: b.businessId, paymentId: payment.id } },
        create: { businessId: b.businessId, paymentId: payment.id, sourceType: 'BOOKING', baseAmount: payment.amount, ratePct: b.business.commissionPct, amount: Math.round((payment.amount * rate) / 100) },
        update: {},
      });
    }
  }

  private async onBookingRefunded(tx: Tx, payment: Payment) {
    if (!payment.bookingId) return;
    const b = await tx.booking.findUniqueOrThrow({ where: { id: payment.bookingId } });
    const [captured, refunded] = await Promise.all([
      tx.payment.aggregate({ where: { bookingId: b.id, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'] } }, _sum: { amount: true } }),
      tx.refund.aggregate({ where: { status: 'PROCESSED', payment: { bookingId: b.id } }, _sum: { amount: true } }),
    ]);
    const net = (captured._sum.amount ?? 0) - (refunded._sum.amount ?? 0);
    await tx.booking.update({ where: { id: b.id }, data: { paidAmount: Math.max(0, net) } });
    if (b.status === 'REFUND_PENDING' && net <= 0) await moveBooking(tx, b.id, 'REFUNDED', null, 'Refund processed');
  }

  /** Vendor confirms an advance received outside the platform. Recorded in history; no payment is created. */
  async confirmOffline(user: AuthUser, id: string, note: string) {
    const { b, isBusiness } = await this.participant(user, id);
    if (!isBusiness) throw new ForbiddenException();
    if (b.status !== 'AWAITING_PAYMENT') throw new BadRequestException('Only bookings awaiting the advance can be confirmed.');
    await this.prisma.$transaction(async (tx) => {
      await assertDateCapacity(tx, b.business, b.eventDate, b.id);
      await moveBooking(tx, b.id, 'CONFIRMED', user.id, `Confirmed by vendor; advance settled outside Vivahaa Elite. ${note}`, { confirmedAt: new Date() });
      await this.audit.log({ actorId: user.id, action: 'BOOKING_CONFIRMED_OFFLINE', entityType: 'Booking', entityId: b.id, reason: note }, tx);
      await this.notifications.notify(b.customerId, 'BOOKING_CONFIRMED', { title: 'Booking confirmed', body: `${b.business.businessName} confirmed booking ${b.bookingNumber}.`, link: `/customer/bookings/${b.id}` }, tx);
    });
    return { status: 'CONFIRMED' };
  }

  async start(user: AuthUser, id: string) {
    const { b, isBusiness } = await this.participant(user, id);
    if (!isBusiness) throw new ForbiddenException();
    if (b.status !== 'CONFIRMED') throw new BadRequestException('Only confirmed bookings can be started.');
    if (b.eventDate > addDays(istDateOnly(), 1)) throw new BadRequestException('A booking can be started from the day before the event.');
    await this.prisma.$transaction((tx) => moveBooking(tx, b.id, 'IN_PROGRESS', user.id));
    return { status: 'IN_PROGRESS' };
  }

  async complete(user: AuthUser, id: string) {
    const { b, isBusiness } = await this.participant(user, id);
    if (!isBusiness) throw new ForbiddenException();
    if (!['CONFIRMED', 'IN_PROGRESS'].includes(b.status)) throw new BadRequestException('Only confirmed bookings can be completed.');
    if (b.eventDate > istDateOnly()) throw new BadRequestException('A booking can be completed on or after the event date.');
    await this.prisma.$transaction(async (tx) => {
      await moveBooking(tx, b.id, 'COMPLETED', user.id, undefined, { completedAt: new Date() });
      await this.notifications.notify(b.customerId, 'BOOKING_STATUS', { title: 'Booking completed', body: `${b.business.businessName} marked ${b.bookingNumber} as completed. You can now leave a review.`, link: `/customer/bookings/${b.id}` }, tx);
    });
    return { status: 'COMPLETED' };
  }

  async cancel(user: AuthUser, id: string, reason: string) {
    const { b, isCustomer, isBusiness } = await this.participant(user, id);
    const allowed = isCustomer ? CUSTOMER_CANCELLABLE.includes(b.status) : isBusiness && !['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'].includes(b.status);
    if (!allowed) throw new BadRequestException('This booking can no longer be cancelled here. Please contact support.');
    const to = cancellationTarget(b.paidAmount);
    await this.prisma.$transaction(async (tx) => {
      const moved = await moveBooking(tx, b.id, to, user.id, `Cancelled by ${isCustomer ? 'customer' : 'vendor'}: ${reason}`, { cancellationReason: reason, cancelledById: user.id, cancelledAt: new Date() });
      if (!moved) throw new BadRequestException('This booking cannot be cancelled from its current state.');
      if (b.enquiryId) {
        await tx.enquiry.updateMany({ where: { id: b.enquiryId, status: { notIn: ['CONVERTED'] } }, data: { status: 'CLOSED', closedReason: reason } });
        await tx.quotation.updateMany({ where: { enquiryId: b.enquiryId, status: { in: ['SENT', 'VIEWED', 'REVISION_REQUESTED', 'DRAFT'] } }, data: { status: 'SUPERSEDED' } });
      }
      const other = isCustomer ? b.business.ownerId : b.customerId;
      await this.notifications.notify(other, 'BOOKING_STATUS', {
        title: 'Booking cancelled',
        body: `${b.bookingNumber} was cancelled${to === 'REFUND_PENDING' ? '. Our team will review the refund' : ''}. Reason: ${reason}`,
        link: isCustomer ? `/vendor/bookings/${b.id}` : `/customer/bookings/${b.id}`,
      }, tx);
    });
    return { status: to };
  }

  // ── Orders (service partners) ─────────────────────────────────────────────

  async listOrders(user: AuthUser, status: string | undefined, page: number, pageSize: number) {
    const s = await this.scope(user);
    const where: Prisma.OrderWhereInput = { ...s, ...(status ? { status: status as OrderStatus } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { items: true, business: { select: { businessName: true, slug: true } }, customer: { select: { fullName: true } } } }),
      this.prisma.order.count({ where }),
    ]);
    return paginate(rows, total, page, pageSize);
  }

  private async orderParticipant(user: AuthUser, id: string) {
    const o = await this.prisma.order.findUnique({ where: { id }, include: { business: true, items: { include: { product: { include: { inventory: true } } } } } });
    if (!o) throw new NotFoundException('Order not found');
    const isCustomer = o.customerId === user.id;
    const isBusiness = o.business.ownerId === user.id;
    if (!isCustomer && !isBusiness) throw new NotFoundException('Order not found');
    return { o, isCustomer, isBusiness };
  }

  async getOrder(user: AuthUser, id: string) {
    await this.orderParticipant(user, id);
    const o = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
        items: true,
        business: { select: { id: true, businessName: true, slug: true, phone: true, publicEmail: true } },
        customer: { select: { fullName: true, email: true, mobile: true } },
        payments: { select: { id: true, amount: true, status: true, provider: true, createdAt: true } },
        review: true,
      },
    });
    return { ...o, balanceDue: Math.max(0, o.totalAmount - o.paidAmount), paymentsEnabled: this.payments.configured };
  }

  async setOrderStatus(user: AuthUser, id: string, to: OrderStatus, note?: string) {
    const { o, isBusiness, isCustomer } = await this.orderParticipant(user, id);
    if (isCustomer && !(to === 'CANCELLED' && o.status === 'PLACED')) throw new ForbiddenException('You can cancel an order only before it is confirmed.');
    if (!isBusiness && !isCustomer) throw new ForbiddenException();
    if (!canTransitionOrder(o.status, to)) throw new BadRequestException(`An order that is ${o.status.toLowerCase()} cannot be marked ${to.toLowerCase()}.`);
    await this.prisma.$transaction(async (tx) => {
      if (to === 'CONFIRMED') {
        for (const item of o.items) {
          const inv = item.product?.inventory;
          if (!inv?.trackInventory) continue;
          const res = await tx.dealerInventory.updateMany({ where: { productId: inv.productId, stockQuantity: { gte: item.quantity } }, data: { stockQuantity: { decrement: item.quantity } } });
          if (!res.count) throw new BadRequestException(`Not enough stock for "${item.name}".`);
        }
      }
      if (to === 'CANCELLED' && o.status === 'CONFIRMED') {
        for (const item of o.items) {
          if (item.product?.inventory?.trackInventory) await tx.dealerInventory.update({ where: { productId: item.product.inventory.productId }, data: { stockQuantity: { increment: item.quantity } } });
        }
      }
      await tx.order.update({ where: { id }, data: { status: to, statusNote: note ?? null } });
      await this.notifications.notify(isBusiness ? o.customerId : o.business.ownerId, 'ORDER_UPDATE', {
        title: `Order ${to.toLowerCase()}`,
        body: `Order ${o.orderNumber} is now ${to.toLowerCase()}${note ? `: ${note}` : '.'}${to === 'CANCELLED' && o.paidAmount > 0 ? ' Our team will review the refund.' : ''}`,
        link: isBusiness ? `/customer/orders/${id}` : `/dealer/orders/${id}`,
      }, tx);
    });
    return { status: to };
  }

  async payOrder(user: AuthUser, id: string) {
    const { o, isCustomer } = await this.orderParticipant(user, id);
    if (!isCustomer) throw new ForbiddenException();
    if (!['PLACED', 'CONFIRMED', 'DISPATCHED'].includes(o.status)) throw new BadRequestException('This order cannot be paid now.');
    const amount = o.totalAmount - o.paidAmount;
    if (amount <= 0) throw new BadRequestException('Nothing is due on this order.');
    return this.payments.createOrder({ userId: user.id, purpose: 'ORDER', amount, orderId: o.id, description: `Order ${o.orderNumber} from ${o.business.businessName}` });
  }

  private async onOrderPaid(tx: Tx, payment: Payment) {
    if (!payment.orderId) return;
    const o = await tx.order.update({ where: { id: payment.orderId }, data: { paidAmount: { increment: payment.amount } }, include: { business: true } });
    await this.notifications.notify(o.business.ownerId, 'PAYMENT_COMPLETED', { title: 'Order payment received', body: `₹${payment.amount.toLocaleString('en-IN')} received for ${o.orderNumber}.`, link: `/dealer/orders/${o.id}` }, tx);
  }

  private async onOrderRefunded(tx: Tx, payment: Payment) {
    if (!payment.orderId) return;
    const refunded = await tx.refund.aggregate({ where: { status: 'PROCESSED', paymentId: payment.id }, _sum: { amount: true } });
    const captured = await tx.payment.aggregate({ where: { orderId: payment.orderId, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'] } }, _sum: { amount: true } });
    await tx.order.update({ where: { id: payment.orderId }, data: { paidAmount: Math.max(0, (captured._sum.amount ?? 0) - (refunded._sum.amount ?? 0)) } });
  }

  // ── Reviews ───────────────────────────────────────────────────────────────

  /** Only customers with a completed booking can review, once per booking. */
  async review(user: AuthUser, input: { bookingId: string; rating: number; title?: string; comment?: string }) {
    const b = await this.prisma.booking.findFirst({ where: { id: input.bookingId, customerId: user.id }, include: { review: true, business: true } });
    if (!b) throw new NotFoundException('Booking not found');
    if (b.status !== 'COMPLETED') throw new BadRequestException('You can review a vendor after the booking is completed.');
    if (b.review) throw new BadRequestException('You have already reviewed this booking.');
    const review = await this.prisma.$transaction(async (tx) => {
      const r = await tx.businessReview.create({ data: { businessId: b.businessId, bookingId: b.id, customerId: user.id, rating: input.rating, title: input.title ?? null, comment: input.comment ?? null } });
      await this.recomputeRating(tx, b.businessId);
      await this.notifications.notify(b.business.ownerId, 'REVIEW_RECEIVED', { title: 'New review', body: `You received a ${input.rating}-star review for ${b.bookingNumber}.`, link: '/vendor/reviews' }, tx);
      return r;
    });
    return review;
  }

  async recomputeRating(tx: Tx, businessId: string) {
    const agg = await tx.businessReview.aggregate({ where: { businessId, status: 'PUBLISHED' }, _avg: { rating: true }, _count: { _all: true } });
    await tx.business.update({ where: { id: businessId }, data: { ratingAvg: Math.round((agg._avg.rating ?? 0) * 10) / 10, ratingCount: agg._count._all } });
  }

  // ── Scheduled ─────────────────────────────────────────────────────────────

  @Interval('booking-maintenance', 30 * 60_000)
  async runJobs() {
    if (this.config.env.DISABLE_BACKGROUND_JOBS) return;
    try {
      await this.maintenance();
    } catch (e) {
      this.logger.error('Booking maintenance failed', e as Error);
    }
  }

  /** Releases unpaid date holds, expires quotations and sends event reminders. */
  async maintenance(now = new Date()) {
    const cutoff = new Date(now.getTime() - HOLD_HOURS * 3_600_000);
    const holds = await this.prisma.booking.findMany({
      where: { status: 'AWAITING_PAYMENT', paidAmount: 0, history: { some: { toStatus: 'AWAITING_PAYMENT', createdAt: { lt: cutoff } } } },
      include: { business: true },
    });
    for (const b of holds) {
      await this.prisma.$transaction(async (tx) => {
        const moved = await moveBooking(tx, b.id, 'CANCELLED', null, `Advance not received within ${HOLD_HOURS} hours; date released`, { cancellationReason: 'Advance not paid in time', cancelledAt: now });
        if (!moved) return;
        for (const userId of [b.customerId, b.business.ownerId]) {
          await this.notifications.notify(userId, 'BOOKING_STATUS', { title: 'Booking hold released', body: `Booking ${b.bookingNumber} was cancelled because the advance was not paid within ${HOLD_HOURS} hours.`, link: userId === b.customerId ? `/customer/bookings/${b.id}` : `/vendor/bookings/${b.id}` }, tx);
        }
      });
    }
    const expired = await this.enquiries.expireQuotations(now);

    const soon = addDays(istDateOnly(now), 2);
    const upcoming = await this.prisma.booking.findMany({ where: { status: 'CONFIRMED', eventDate: { gt: istDateOnly(now), lte: soon } }, include: { business: true } });
    let reminded = 0;
    for (const b of upcoming) {
      const sent = await this.prisma.notification.count({ where: { userId: b.customerId, type: 'BOOKING_REMINDER', data: { path: ['bookingId'], equals: b.id } } });
      if (sent) continue;
      reminded++;
      for (const userId of [b.customerId, b.business.ownerId]) {
        await this.notifications.notify(userId, 'BOOKING_REMINDER', {
          title: 'Upcoming booking',
          body: `${b.bookingNumber} with ${b.business.businessName} is on ${b.eventDate.toISOString().slice(0, 10)}.`,
          link: userId === b.customerId ? `/customer/bookings/${b.id}` : `/vendor/bookings/${b.id}`,
          data: { bookingId: b.id } as Prisma.InputJsonValue,
        });
      }
    }
    return { releasedHolds: holds.length, expiredQuotations: expired, reminders: reminded };
  }
}
