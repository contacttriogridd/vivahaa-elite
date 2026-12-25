import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Business, type BookingStatus, type Quotation } from '@prisma/client';
import type { QuotationInput } from '@vivahaa/shared';
import type { AuthUser } from '../../common/decorators';
import { referenceNumber } from '../../common/crypto';
import { paginate } from '../../common/pagination';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { istDateOnly, istStartOfDay } from '../../common/time';
import { NotificationsService } from '../notifications/notifications.service';
import { BusinessService } from './business.service';
import { CAPACITY_STATES, canTransitionBooking, isQuotationOpen, quoteTotals } from './workflow';

const MAX_ENQUIRIES_PER_DAY = 20;
const OPEN_QUOTES = ['SENT', 'VIEWED', 'REVISION_REQUESTED'] as const;
const dateOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export interface EnquiryInput {
  businessId: string;
  serviceId?: string;
  packageId?: string;
  productId?: string;
  eventDate?: Date;
  eventCity?: string;
  guestCount?: number;
  budget?: number;
  quantity?: number;
  message: string;
}

/** Moves a booking and records history; silently ignores transitions the state machine does not allow. */
export async function moveBooking(tx: Tx, bookingId: string, to: BookingStatus, actorId: string | null, note?: string, extra: Prisma.BookingUpdateInput = {}) {
  const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
  if (b.status === to && !Object.keys(extra).length) return b;
  if (b.status !== to && !canTransitionBooking(b.status, to)) return null;
  const updated = await tx.booking.update({ where: { id: bookingId }, data: { status: to, ...extra } });
  if (b.status !== to) await tx.bookingStatusHistory.create({ data: { bookingId, fromStatus: b.status, toStatus: to, actorId, note: note ?? null } });
  return updated;
}

/** Locks the business row, then checks the date still has capacity (excluding `exceptBookingId`). */
export async function assertDateCapacity(tx: Tx, business: Pick<Business, 'id' | 'dailyCapacity'>, eventDate: Date, exceptBookingId?: string) {
  await tx.$queryRaw`SELECT id FROM "Business" WHERE id = ${business.id} FOR UPDATE`;
  const [occupying, block] = await Promise.all([
    tx.booking.count({ where: { businessId: business.id, eventDate, status: { in: CAPACITY_STATES }, ...(exceptBookingId ? { id: { not: exceptBookingId } } : {}) } }),
    tx.businessAvailability.findUnique({ where: { businessId_date: { businessId: business.id, date: eventDate } } }),
  ]);
  if (block?.status === 'BLOCKED' || occupying >= business.dailyCapacity) {
    throw new ConflictException({ code: 'DATE_UNAVAILABLE', message: 'This vendor is fully booked on that date. Please choose another date or vendor.' });
  }
}

@Injectable()
export class EnquiriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly business: BusinessService,
  ) {}

  private async businessOf(user: AuthUser) {
    return this.business.mine(user.id);
  }

  /** Returns the enquiry if the user is its customer or the owner of its business. */
  private async participant(user: AuthUser, enquiryId: string) {
    const e = await this.prisma.enquiry.findUnique({ where: { id: enquiryId }, include: { business: true } });
    if (!e) throw new NotFoundException('Enquiry not found');
    const isCustomer = e.customerId === user.id;
    const isBusiness = e.business.ownerId === user.id;
    if (!isCustomer && !isBusiness) throw new NotFoundException('Enquiry not found');
    return { e, isCustomer, isBusiness };
  }

  // ── Enquiries ─────────────────────────────────────────────────────────────

  async create(userId: string, input: EnquiryInput) {
    const b = await this.prisma.business.findFirst({ where: { id: input.businessId, status: 'APPROVED', deletedAt: null } });
    if (!b) throw new NotFoundException('This business is not accepting enquiries.');
    if (b.ownerId === userId) throw new BadRequestException('You cannot enquire with your own business.');
    if (input.serviceId) {
      const s = await this.prisma.service.findFirst({ where: { id: input.serviceId, businessId: b.id, status: 'APPROVED', isActive: true, deletedAt: null } });
      if (!s) throw new BadRequestException({ message: 'That service is not available.', fieldErrors: { serviceId: 'Not available' } });
      if (input.packageId && !(await this.prisma.servicePackage.findFirst({ where: { id: input.packageId, serviceId: s.id, isActive: true } }))) {
        throw new BadRequestException({ message: 'That package is not available.', fieldErrors: { packageId: 'Not available' } });
      }
    } else if (input.packageId) throw new BadRequestException({ message: 'Choose the service for this package.', fieldErrors: { serviceId: 'Required with a package' } });
    if (input.productId) {
      if (b.type !== 'DEALER') throw new BadRequestException('Products are sold by service partners only.');
      const p = await this.prisma.dealerProduct.findFirst({ where: { id: input.productId, businessId: b.id, status: 'APPROVED', isActive: true, deletedAt: null } });
      if (!p) throw new BadRequestException({ message: 'That product is not available.', fieldErrors: { productId: 'Not available' } });
    }
    const eventDate = input.eventDate ? dateOnly(input.eventDate) : undefined;
    if (eventDate && eventDate < istDateOnly()) throw new BadRequestException({ message: 'The event date is in the past.', fieldErrors: { eventDate: 'Choose a future date' } });
    const today = await this.prisma.enquiry.count({ where: { customerId: userId, createdAt: { gte: istStartOfDay() } } });
    if (today >= MAX_ENQUIRIES_PER_DAY) throw new BadRequestException(`You can send up to ${MAX_ENQUIRIES_PER_DAY} enquiries a day.`);

    const enquiry = await this.prisma.$transaction(async (tx) => {
      const datedVendorEnquiry = b.type === 'VENDOR' && !!eventDate;
      if (datedVendorEnquiry) {
        const [occupying, block] = await Promise.all([
          tx.booking.count({ where: { businessId: b.id, eventDate, status: { in: CAPACITY_STATES } } }),
          tx.businessAvailability.findUnique({ where: { businessId_date: { businessId: b.id, date: eventDate! } } }),
        ]);
        if (block?.status === 'BLOCKED' || occupying >= b.dailyCapacity) {
          throw new ConflictException({ code: 'DATE_UNAVAILABLE', message: 'This vendor is not available on that date. Please choose another date.' });
        }
      }
      const e = await tx.enquiry.create({
        data: {
          enquiryNumber: referenceNumber('ENQ'), customerId: userId, businessId: b.id, serviceId: input.serviceId ?? null, packageId: input.packageId ?? null,
          productId: input.productId ?? null, eventDate: eventDate ?? null, eventCity: input.eventCity ?? null, guestCount: input.guestCount ?? null,
          budget: input.budget ?? null, quantity: input.quantity ?? null, message: input.message,
        },
      });
      if (datedVendorEnquiry) {
        const booking = await tx.booking.create({
          data: {
            bookingNumber: referenceNumber('BKG'), customerId: userId, businessId: b.id, enquiryId: e.id, serviceId: e.serviceId, packageId: e.packageId,
            eventDate: eventDate!, status: 'ENQUIRY_RECEIVED', totalAmount: 0, advanceAmount: 0,
          },
        });
        await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, toStatus: 'ENQUIRY_RECEIVED', actorId: userId } });
      }
      await this.notifications.notify(b.ownerId, 'VENDOR_ENQUIRY', {
        title: 'New enquiry',
        body: `New enquiry ${e.enquiryNumber}${eventDate ? ` for ${eventDate.toISOString().slice(0, 10)}` : ''}.`,
        link: `/${b.type === 'VENDOR' ? 'vendor' : 'dealer'}/enquiries/${e.id}`,
        data: { enquiryId: e.id },
      }, tx);
      return e;
    });
    return { id: enquiry.id, enquiryNumber: enquiry.enquiryNumber, status: enquiry.status };
  }

  async list(user: AuthUser, status: string | undefined, page: number, pageSize: number) {
    const scope: Prisma.EnquiryWhereInput = user.role === 'CUSTOMER' ? { customerId: user.id } : { businessId: (await this.businessOf(user)).id };
    const where: Prisma.EnquiryWhereInput = { ...scope, ...(status ? { status: status as never } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.enquiry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          business: { select: { id: true, businessName: true, slug: true, type: true } },
          customer: { select: { fullName: true } },
          service: { select: { title: true } },
          product: { select: { name: true } },
          booking: { select: { id: true, status: true, bookingNumber: true } },
          quotations: { where: user.role === 'CUSTOMER' ? { status: { not: 'DRAFT' } } : {}, orderBy: { revision: 'desc' }, take: 1, select: { id: true, status: true, total: true, revision: true } },
          _count: { select: { messages: { where: { senderId: { not: user.id }, readAt: null } } } },
        },
      }),
      this.prisma.enquiry.count({ where }),
    ]);
    return paginate(rows.map((r) => ({ ...r, unreadMessages: r._count.messages, latestQuotation: r.quotations[0] ?? null, quotations: undefined, _count: undefined })), total, page, pageSize);
  }

  async get(user: AuthUser, id: string) {
    const { e, isBusiness } = await this.participant(user, id);
    if (isBusiness && e.status === 'NEW') {
      await this.prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({ where: { enquiryId: e.id } });
        if (booking?.status === 'ENQUIRY_RECEIVED') await moveBooking(tx, booking.id, 'RESPONSE_PENDING', user.id, 'Vendor opened the enquiry');
      });
    }
    const full = await this.prisma.enquiry.findUniqueOrThrow({
      where: { id },
      include: {
        business: { select: { id: true, businessName: true, slug: true, type: true, phone: true, publicEmail: true, city: true } },
        customer: { select: { id: true, fullName: true, email: true, mobile: true } },
        service: { select: { id: true, title: true } },
        package: { select: { id: true, name: true, price: true } },
        product: { select: { id: true, name: true, price: true, unit: true } },
        messages: { orderBy: { createdAt: 'asc' }, include: { sender: { select: { id: true, fullName: true } } } },
        quotations: { where: isBusiness ? {} : { status: { not: 'DRAFT' } }, orderBy: { revision: 'desc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } },
        booking: { include: { history: { orderBy: { createdAt: 'asc' } } } },
        order: true,
      },
    });
    await this.prisma.enquiryMessage.updateMany({ where: { enquiryId: id, senderId: { not: user.id }, readAt: null }, data: { readAt: new Date() } });
    // Customer contact details reach the business only once the customer has accepted a quotation.
    const committed = !!full.order || (!!full.booking && ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(full.booking.status));
    return {
      ...full,
      customer: isBusiness && !committed ? { id: full.customer.id, fullName: full.customer.fullName } : full.customer,
      business: !isBusiness && !committed ? { ...full.business, phone: undefined, publicEmail: full.business.publicEmail } : full.business,
      viewerRole: isBusiness ? 'BUSINESS' : 'CUSTOMER',
    };
  }

  async postMessage(user: AuthUser, id: string, body: string) {
    const { e, isBusiness } = await this.participant(user, id);
    if (['DECLINED', 'CLOSED'].includes(e.status)) throw new BadRequestException('This enquiry is closed.');
    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.enquiryMessage.create({ data: { enquiryId: id, senderId: user.id, body } });
      if (isBusiness && e.status === 'NEW') {
        await tx.enquiry.update({ where: { id }, data: { status: 'RESPONDED', respondedAt: new Date() } });
        const booking = await tx.booking.findUnique({ where: { enquiryId: id } });
        if (booking?.status === 'ENQUIRY_RECEIVED') await moveBooking(tx, booking.id, 'RESPONSE_PENDING', user.id);
      }
      return m;
    });
    const recipient = isBusiness ? e.customerId : e.business.ownerId;
    const recent = await this.prisma.notification.count({ where: { userId: recipient, type: { in: ['ENQUIRY_RESPONSE', 'VENDOR_ENQUIRY'] }, readAt: null, createdAt: { gt: new Date(Date.now() - 15 * 60_000) } } });
    if (!recent) {
      await this.notifications.notify(recipient, isBusiness ? 'ENQUIRY_RESPONSE' : 'VENDOR_ENQUIRY', {
        title: isBusiness ? `${e.business.businessName} replied` : 'New message on an enquiry',
        body: `New message on enquiry ${e.enquiryNumber}.`,
        link: isBusiness ? `/customer/enquiries/${id}` : `/${e.business.type === 'VENDOR' ? 'vendor' : 'dealer'}/enquiries/${id}`,
        data: { enquiryId: id },
      });
    }
    return msg;
  }

  async decline(user: AuthUser, id: string, reason: string) {
    const { e, isBusiness } = await this.participant(user, id);
    if (!isBusiness) throw new ForbiddenException();
    if (['DECLINED', 'CLOSED', 'CONVERTED'].includes(e.status)) throw new BadRequestException('This enquiry can no longer be declined.');
    await this.prisma.$transaction(async (tx) => {
      await tx.enquiry.update({ where: { id }, data: { status: 'DECLINED', closedReason: reason } });
      await tx.quotation.updateMany({ where: { enquiryId: id, status: { in: [...OPEN_QUOTES, 'DRAFT'] } }, data: { status: 'SUPERSEDED' } });
      const booking = await tx.booking.findUnique({ where: { enquiryId: id } });
      if (booking) await moveBooking(tx, booking.id, 'CANCELLED', user.id, `Declined by vendor: ${reason}`, { cancellationReason: reason, cancelledById: user.id, cancelledAt: new Date() });
      await this.notifications.notify(e.customerId, 'ENQUIRY_RESPONSE', { title: `${e.business.businessName} declined your enquiry`, body: reason, link: `/customer/enquiries/${id}` }, tx);
    });
    return { status: 'DECLINED' };
  }

  async close(user: AuthUser, id: string, reason?: string) {
    const { e, isCustomer } = await this.participant(user, id);
    if (!isCustomer) throw new ForbiddenException();
    if (['DECLINED', 'CLOSED', 'CONVERTED'].includes(e.status)) throw new BadRequestException('This enquiry is already closed.');
    await this.prisma.$transaction(async (tx) => {
      await tx.enquiry.update({ where: { id }, data: { status: 'CLOSED', closedReason: reason ?? 'Closed by customer' } });
      await tx.quotation.updateMany({ where: { enquiryId: id, status: { in: [...OPEN_QUOTES] } }, data: { status: 'REJECTED', respondedAt: new Date() } });
      const booking = await tx.booking.findUnique({ where: { enquiryId: id } });
      if (booking) await moveBooking(tx, booking.id, 'CANCELLED', user.id, 'Enquiry closed by customer', { cancellationReason: reason ?? 'Closed by customer', cancelledById: user.id, cancelledAt: new Date() });
    });
    return { status: 'CLOSED' };
  }

  // ── Quotations ────────────────────────────────────────────────────────────

  private totals(input: Pick<QuotationInput, 'items' | 'additionalCharges' | 'discountAmount' | 'advancePct'>) {
    return quoteTotals(input.items, input.additionalCharges, input.discountAmount, input.advancePct);
  }

  async createQuotation(user: AuthUser, input: QuotationInput) {
    const b = await this.businessOf(user);
    const e = await this.prisma.enquiry.findFirst({ where: { id: input.enquiryId, businessId: b.id } });
    if (!e) throw new NotFoundException('Enquiry not found');
    if (['DECLINED', 'CLOSED', 'CONVERTED'].includes(e.status)) throw new BadRequestException('This enquiry is closed.');
    const eventDate = input.eventDate ? dateOnly(input.eventDate) : e.eventDate;
    if (b.type === 'VENDOR' && !eventDate) throw new BadRequestException({ message: 'Add the event date to the quotation.', fieldErrors: { eventDate: 'Required' } });
    if (dateOnly(input.validUntil) < istDateOnly()) throw new BadRequestException({ message: 'Validity date is in the past.', fieldErrors: { validUntil: 'Choose a future date' } });
    const drafts = await this.prisma.quotation.count({ where: { enquiryId: e.id, status: 'DRAFT' } });
    if (drafts) throw new ConflictException('There is already a draft quotation for this enquiry. Edit or send it.');
    const t = this.totals(input);
    const last = await this.prisma.quotation.aggregate({ where: { enquiryId: e.id }, _max: { revision: true } });
    return this.prisma.quotation.create({
      data: {
        quotationNumber: referenceNumber('QT'), enquiryId: e.id, businessId: b.id, customerId: e.customerId, revision: (last._max.revision ?? 0) + 1,
        subtotal: t.subtotal, taxTotal: t.taxTotal, discountAmount: t.discountAmount, additionalCharges: input.additionalCharges as Prisma.InputJsonValue,
        additionalChargesTotal: t.additionalChargesTotal, total: t.total, advancePct: new Prisma.Decimal(input.advancePct), advanceAmount: t.advanceAmount,
        validUntil: dateOnly(input.validUntil), eventDate, terms: input.terms ?? b.termsAndConditions ?? null, notes: input.notes ?? null,
        items: { create: t.lines.map((l, i) => ({ description: l.description, quantity: new Prisma.Decimal(l.quantity), unitPrice: l.unitPrice, taxRatePct: new Prisma.Decimal(l.taxRatePct), lineTotal: l.lineTotal, sortOrder: i })) },
      },
      include: { items: true },
    });
  }

  private async ownQuotation(user: AuthUser, id: string) {
    const b = await this.businessOf(user);
    const q = await this.prisma.quotation.findFirst({ where: { id, businessId: b.id }, include: { enquiry: true } });
    if (!q) throw new NotFoundException('Quotation not found');
    return { q, b };
  }

  async updateQuotation(user: AuthUser, id: string, input: QuotationInput) {
    const { q } = await this.ownQuotation(user, id);
    if (q.status !== 'DRAFT') throw new BadRequestException('Only draft quotations can be edited. Send a new revision instead.');
    const t = this.totals(input);
    return this.prisma.$transaction(async (tx) => {
      await tx.quotationItem.deleteMany({ where: { quotationId: q.id } });
      return tx.quotation.update({
        where: { id: q.id },
        data: {
          subtotal: t.subtotal, taxTotal: t.taxTotal, discountAmount: t.discountAmount, additionalCharges: input.additionalCharges as Prisma.InputJsonValue,
          additionalChargesTotal: t.additionalChargesTotal, total: t.total, advancePct: new Prisma.Decimal(input.advancePct), advanceAmount: t.advanceAmount,
          validUntil: dateOnly(input.validUntil), eventDate: input.eventDate ? dateOnly(input.eventDate) : q.eventDate, terms: input.terms ?? null, notes: input.notes ?? null,
          items: { create: t.lines.map((l, i) => ({ description: l.description, quantity: new Prisma.Decimal(l.quantity), unitPrice: l.unitPrice, taxRatePct: new Prisma.Decimal(l.taxRatePct), lineTotal: l.lineTotal, sortOrder: i })) },
        },
        include: { items: true },
      });
    });
  }

  async deleteDraft(user: AuthUser, id: string) {
    const { q } = await this.ownQuotation(user, id);
    if (q.status !== 'DRAFT') throw new BadRequestException('Only drafts can be deleted.');
    await this.prisma.quotation.delete({ where: { id: q.id } });
    return { ok: true };
  }

  async send(user: AuthUser, id: string) {
    const { q, b } = await this.ownQuotation(user, id);
    if (q.status !== 'DRAFT') throw new BadRequestException('This quotation has already been sent.');
    if (['DECLINED', 'CLOSED', 'CONVERTED'].includes(q.enquiry.status)) throw new BadRequestException('This enquiry is closed.');
    if (q.validUntil < istDateOnly()) throw new BadRequestException('The validity date has passed. Update it before sending.');
    await this.prisma.$transaction(async (tx) => {
      await tx.quotation.updateMany({ where: { enquiryId: q.enquiryId, id: { not: q.id }, status: { in: [...OPEN_QUOTES] } }, data: { status: 'SUPERSEDED' } });
      await tx.quotation.update({ where: { id: q.id }, data: { status: 'SENT', sentAt: new Date() } });
      await tx.enquiry.update({ where: { id: q.enquiryId }, data: { status: 'QUOTED', respondedAt: q.enquiry.respondedAt ?? new Date() } });
      const booking = await tx.booking.findUnique({ where: { enquiryId: q.enquiryId } });
      if (booking) {
        await moveBooking(tx, booking.id, 'QUOTATION_SENT', user.id, `Quotation ${q.quotationNumber} (revision ${q.revision}) sent`, {
          ...(q.eventDate ? { eventDate: q.eventDate } : {}),
          quotation: { connect: { id: q.id } },
        });
      }
      await this.notifications.notify(q.customerId, q.revision > 1 ? 'QUOTATION_UPDATED' : 'QUOTATION_RECEIVED', {
        title: q.revision > 1 ? `Revised quotation from ${b.businessName}` : `Quotation from ${b.businessName}`,
        body: `Total ₹${q.total.toLocaleString('en-IN')}, valid until ${q.validUntil.toISOString().slice(0, 10)}.`,
        link: `/customer/quotations/${q.id}`,
        data: { quotationId: q.id },
      }, tx);
    });
    return { status: 'SENT' };
  }

  /** Lazily expires an open quotation whose validity date has passed. */
  private async expireIfDue(q: Quotation) {
    if ((q.status === 'SENT' || q.status === 'VIEWED') && q.validUntil < istDateOnly()) {
      await this.prisma.quotation.updateMany({ where: { id: q.id, status: q.status }, data: { status: 'EXPIRED' } });
      return { ...q, status: 'EXPIRED' as const };
    }
    return q;
  }

  async getQuotation(user: AuthUser, id: string) {
    const q0 = await this.prisma.quotation.findUnique({ where: { id }, include: { business: true } });
    if (!q0) throw new NotFoundException('Quotation not found');
    const isCustomer = q0.customerId === user.id;
    const isBusiness = q0.business.ownerId === user.id;
    if ((!isCustomer && !isBusiness) || (isCustomer && q0.status === 'DRAFT')) throw new NotFoundException('Quotation not found');
    let q = await this.expireIfDue(q0);
    if (isCustomer && q.status === 'SENT') {
      await this.prisma.quotation.updateMany({ where: { id, status: 'SENT' }, data: { status: 'VIEWED', viewedAt: new Date() } });
      q = { ...q, status: 'VIEWED' };
    }
    const full = await this.prisma.quotation.findUniqueOrThrow({
      where: { id },
      include: {
        items: { orderBy: { sortOrder: 'asc' } },
        business: { select: { id: true, businessName: true, slug: true, type: true, city: true, gstNumber: true, logoFileId: true } },
        customer: { select: { fullName: true } },
        enquiry: { select: { id: true, enquiryNumber: true, eventCity: true, guestCount: true } },
        booking: { select: { id: true, bookingNumber: true, status: true } },
      },
    });
    return { ...full, canRespond: isCustomer && isQuotationOpen(full.status, full.validUntil), viewerRole: isBusiness ? 'BUSINESS' : 'CUSTOMER' };
  }

  private async customerQuotation(user: AuthUser, id: string) {
    const q0 = await this.prisma.quotation.findFirst({ where: { id, customerId: user.id, status: { not: 'DRAFT' } }, include: { business: true, enquiry: true, items: true } });
    if (!q0) throw new NotFoundException('Quotation not found');
    const q = await this.expireIfDue(q0);
    if (!isQuotationOpen(q.status, q.validUntil)) throw new BadRequestException(q.status === 'EXPIRED' ? 'This quotation has expired. Ask the vendor for a revised one.' : 'This quotation can no longer be changed.');
    if (['DECLINED', 'CLOSED'].includes(q0.enquiry.status)) throw new BadRequestException('This enquiry is closed.');
    return q0;
  }

  async requestRevision(user: AuthUser, id: string, note: string) {
    const q = await this.customerQuotation(user, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.quotation.update({ where: { id }, data: { status: 'REVISION_REQUESTED', customerNote: note, respondedAt: new Date() } });
      const booking = await tx.booking.findUnique({ where: { enquiryId: q.enquiryId } });
      if (booking) await moveBooking(tx, booking.id, 'NEGOTIATION', user.id, `Revision requested: ${note}`);
      await this.notifications.notify(q.business.ownerId, 'QUOTATION_UPDATED', { title: 'Revision requested', body: `The customer asked for changes to ${q.quotationNumber}: ${note}`, link: `/${q.business.type === 'VENDOR' ? 'vendor' : 'dealer'}/quotations/${id}` }, tx);
    });
    return { status: 'REVISION_REQUESTED' };
  }

  async reject(user: AuthUser, id: string, note?: string) {
    const q = await this.customerQuotation(user, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.quotation.update({ where: { id }, data: { status: 'REJECTED', customerNote: note ?? null, respondedAt: new Date() } });
      await tx.enquiry.update({ where: { id: q.enquiryId }, data: { status: 'CLOSED', closedReason: note ?? 'Quotation rejected' } });
      const booking = await tx.booking.findUnique({ where: { enquiryId: q.enquiryId } });
      if (booking) await moveBooking(tx, booking.id, 'CANCELLED', user.id, 'Quotation rejected by customer', { cancellationReason: note ?? 'Quotation rejected', cancelledById: user.id, cancelledAt: new Date() });
      await this.notifications.notify(q.business.ownerId, 'QUOTATION_UPDATED', { title: 'Quotation declined', body: `${q.quotationNumber} was declined${note ? `: ${note}` : '.'}`, link: `/${q.business.type === 'VENDOR' ? 'vendor' : 'dealer'}/quotations/${id}` }, tx);
    });
    return { status: 'REJECTED' };
  }

  /**
   * Accepting a vendor quotation holds the date (capacity-checked under a row lock) and creates the
   * booking awaiting the advance. Accepting a service partner's quotation places an order.
   */
  async accept(user: AuthUser, id: string) {
    const q = await this.customerQuotation(user, id);
    const result = await this.prisma.$transaction(
      async (tx) => {
        const fresh = await tx.quotation.findUniqueOrThrow({ where: { id } });
        if (fresh.status !== 'SENT' && fresh.status !== 'VIEWED') throw new ConflictException('This quotation was updated a moment ago. Please refresh.');
        await tx.quotation.update({ where: { id }, data: { status: 'ACCEPTED', respondedAt: new Date() } });
        await tx.enquiry.update({ where: { id: q.enquiryId }, data: { status: 'CONVERTED' } });

        if (q.business.type === 'DEALER') {
          const order = await tx.order.create({
            data: {
              orderNumber: referenceNumber('ORD'), businessId: q.businessId, customerId: user.id, enquiryId: q.enquiryId, totalAmount: q.total,
              items: { create: q.items.sort((a, b) => a.sortOrder - b.sortOrder).map((i) => ({ productId: q.enquiry.productId, name: i.description, quantity: Math.max(1, Math.round(Number(i.quantity))), unitPrice: i.unitPrice, lineTotal: i.lineTotal })) },
            },
          });
          await this.notifications.notify(q.business.ownerId, 'ORDER_UPDATE', { title: 'New order', body: `Order ${order.orderNumber} placed from quotation ${q.quotationNumber}.`, link: `/dealer/orders/${order.id}` }, tx);
          return { kind: 'ORDER' as const, id: order.id, number: order.orderNumber, status: order.status };
        }

        if (!q.eventDate) throw new BadRequestException('This quotation has no event date. Ask the vendor to revise it.');
        let booking = await tx.booking.findUnique({ where: { enquiryId: q.enquiryId } });
        await assertDateCapacity(tx, q.business, q.eventDate, booking?.id);
        const target: BookingStatus = q.advanceAmount > 0 ? 'AWAITING_PAYMENT' : 'CONFIRMED';
        const data = {
          eventDate: q.eventDate, totalAmount: q.total, advanceAmount: q.advanceAmount,
          quotation: { connect: { id: q.id } },
          ...(target === 'CONFIRMED' ? { confirmedAt: new Date() } : {}),
        };
        if (!booking) {
          booking = await tx.booking.create({
            data: {
              bookingNumber: referenceNumber('BKG'), customerId: user.id, businessId: q.businessId, enquiryId: q.enquiryId, serviceId: q.enquiry.serviceId, packageId: q.enquiry.packageId,
              eventDate: q.eventDate, status: 'QUOTATION_SENT', totalAmount: q.total, advanceAmount: q.advanceAmount, quotationId: q.id,
            },
          });
          await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, toStatus: 'QUOTATION_SENT', actorId: user.id } });
        }
        if (booking.status === 'CANCELLED') throw new BadRequestException('This booking was cancelled.');
        const moved = await moveBooking(tx, booking.id, target, user.id, `Quotation ${q.quotationNumber} accepted`, data);
        if (!moved) throw new ConflictException('This booking cannot be confirmed from its current state.');
        await tx.bookingItem.deleteMany({ where: { bookingId: booking.id } });
        await tx.bookingItem.createMany({ data: q.items.map((i) => ({ bookingId: booking!.id, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, taxRatePct: i.taxRatePct, lineTotal: i.lineTotal })) });
        await this.notifications.notify(q.business.ownerId, target === 'CONFIRMED' ? 'BOOKING_CONFIRMED' : 'BOOKING_CREATED', {
          title: target === 'CONFIRMED' ? 'Booking confirmed' : 'Quotation accepted',
          body: target === 'CONFIRMED' ? `Booking ${booking.bookingNumber} for ${q.eventDate.toISOString().slice(0, 10)} is confirmed.` : `Booking ${booking.bookingNumber}: the customer accepted your quotation. The date is held until the advance is paid.`,
          link: `/vendor/bookings/${booking.id}`,
        }, tx);
        return { kind: 'BOOKING' as const, id: booking.id, number: booking.bookingNumber, status: target };
      },
      { timeout: 20_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return result;
  }

  async quotationForPdf(user: AuthUser, id: string) {
    const q = await this.getQuotation(user, id);
    return q;
  }

  // ── Scheduled ─────────────────────────────────────────────────────────────

  async expireQuotations(now = new Date()) {
    const res = await this.prisma.quotation.updateMany({ where: { status: { in: ['SENT', 'VIEWED'] }, validUntil: { lt: istDateOnly(now) } }, data: { status: 'EXPIRED' } });
    return res.count;
  }
}
