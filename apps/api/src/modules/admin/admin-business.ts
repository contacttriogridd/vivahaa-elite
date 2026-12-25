import { BadRequestException, ConflictException, Controller, Delete, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { BusinessType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { ClientInfo, CurrentUser, RequirePermissions, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { slugify } from '../../common/crypto';
import { pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { formatDateOnly } from '../../common/time';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { FilesService } from '../files/files.service';
import { BookingsService } from '../marketplace/bookings.service';
import { moveBooking } from '../marketplace/enquiries.service';
import { NotificationsService } from '../notifications/notifications.service';
import { reasonBody } from './admin-people';

const businessDecision = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'SUSPEND', 'REINSTATE']),
  reason: z.string().trim().max(1000).optional(),
});
const businessSettings = z
  .object({
    tier: z.enum(['STANDARD', 'PRESTIGE']).optional(),
    commissionPct: z.coerce.number().min(0).max(50).optional(),
    isFeatured: z.boolean().optional(),
    featuredUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    dailyCapacity: z.coerce.number().int().min(1).max(50).optional(),
    reason: z.string().trim().min(3).max(500),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'reason'), 'Change at least one setting');
const itemDecision = z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().trim().max(500).optional() });
const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  nameTa: z.string().trim().max(80).optional(),
  slug: z.string().trim().max(60).optional(),
  description: z.string().trim().max(500).optional(),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
  seoTitle: z.string().trim().max(70).optional(),
  seoDescription: z.string().trim().max(170).optional(),
});
const reviewStatus = z.object({ status: z.enum(['PUBLISHED', 'HIDDEN']), reason: z.string().trim().min(3).max(500) });
const listingQuery = pageQuerySchema.extend({ kind: z.enum(['service', 'product']).default('service') });
const bookingQuery = pageQuerySchema.extend({ businessId: z.string().optional() });

const BUSINESS_NEXT = { APPROVE: 'APPROVED', REJECT: 'REJECTED', REQUEST_CHANGES: 'CHANGES_REQUESTED', SUSPEND: 'SUSPENDED', REINSTATE: 'APPROVED' } as const;
const BUSINESS_FROM: Record<keyof typeof BUSINESS_NEXT, string[]> = {
  APPROVE: ['PENDING_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'],
  REJECT: ['PENDING_REVIEW', 'CHANGES_REQUESTED'],
  REQUEST_CHANGES: ['PENDING_REVIEW', 'APPROVED'],
  SUSPEND: ['APPROVED', 'PENDING_REVIEW'],
  REINSTATE: ['SUSPENDED'],
};

@Injectable()
export class AdminBusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly bookings: BookingsService,
  ) {}

  // ── Vendors and service partners ──────────────────────────────────────────

  async list(type: BusinessType, q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.BusinessWhereInput = {
      type,
      deletedAt: null,
      ...(q.status ? { status: q.status as Prisma.EnumBusinessStatusFilter['equals'] } : {}),
      ...(q.q ? { OR: [{ businessName: { contains: q.q, mode: 'insensitive' } }, { code: { equals: q.q.toUpperCase() } }, { city: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.business.findMany({
        where,
        orderBy: q.status === 'PENDING_REVIEW' ? { submittedAt: 'asc' } : { createdAt: q.dir },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true, code: true, slug: true, businessName: true, ownerName: true, city: true, status: true, tier: true, isFeatured: true, isVerified: true,
          commissionPct: true, ratingAvg: true, ratingCount: true, submittedAt: true, createdAt: true,
          owner: { select: { email: true, status: true } },
          categories: { select: { name: true } },
          _count: { select: { services: true, products: true, bookings: true, referrals: true } },
        },
      }),
      this.prisma.business.count({ where }),
    ]);
    return paginate(rows.map((r) => ({ ...r, commissionPct: Number(r.commissionPct) })), total, q.page, q.pageSize);
  }

  async detail(actor: AuthUser, type: BusinessType, id: string, meta: ClientMeta) {
    const b = await this.prisma.business.findFirst({
      where: { id, type },
      include: {
        owner: { select: { id: true, fullName: true, email: true, mobile: true, status: true, createdAt: true, emailVerifiedAt: true } },
        categories: { select: { id: true, slug: true, name: true } },
        verifications: { orderBy: { createdAt: 'desc' }, include: { file: true } },
        logoFile: true,
        coverFile: true,
        services: { where: { deletedAt: null }, select: { id: true, title: true, status: true, priceFrom: true, priceTo: true, isActive: true } },
        products: { where: { deletedAt: null }, select: { id: true, name: true, status: true, price: true, isActive: true } },
      },
    });
    if (!b) throw new NotFoundException('Business not found');
    await this.audit.log({ actorId: actor.id, action: `VIEWED_${type}`, entityType: 'Business', entityId: id, ...meta });
    const [bookingStats, commissionStats, referralCount] = await Promise.all([
      this.prisma.booking.groupBy({ by: ['status'], where: { businessId: id }, _count: true }),
      this.prisma.commission.groupBy({ by: ['status'], where: { businessId: id }, _sum: { amount: true } }),
      type === 'DEALER' ? this.prisma.user.count({ where: { referredByDealerId: id } }) : Promise.resolve(0),
    ]);
    return {
      ...b,
      commissionPct: Number(b.commissionPct),
      logoFile: undefined,
      coverFile: undefined,
      logoUrl: this.files.urlFor(b.logoFile),
      coverUrl: this.files.urlFor(b.coverFile),
      verifications: b.verifications.map((v) => ({ id: v.id, documentType: v.documentType, status: v.status, note: v.note, createdAt: v.createdAt, url: this.files.urlFor(v.file, 600) })),
      bookings: Object.fromEntries(bookingStats.map((s) => [s.status, s._count])),
      commissions: Object.fromEntries(commissionStats.map((s) => [s.status, s._sum.amount ?? 0])),
      referralCount,
    };
  }

  async decide(actor: AuthUser, type: BusinessType, id: string, input: z.infer<typeof businessDecision>, meta: ClientMeta) {
    const b = await this.prisma.business.findFirst({ where: { id, type, deletedAt: null } });
    if (!b) throw new NotFoundException('Business not found');
    if (!BUSINESS_FROM[input.action].includes(b.status)) throw new BadRequestException({ message: `A ${b.status.toLowerCase().replace('_', ' ')} business cannot be moved this way.`, code: 'INVALID_TRANSITION' });
    if (input.action !== 'APPROVE' && input.action !== 'REINSTATE' && !input.reason) throw new BadRequestException({ message: 'Please give a reason the business will see.', fieldErrors: { reason: 'Required' } });
    const next = BUSINESS_NEXT[input.action];
    const label = type === 'DEALER' ? 'partner account' : 'business listing';
    await this.prisma.$transaction(async (tx) => {
      await tx.business.update({
        where: { id },
        data: { status: next, reviewNote: input.reason ?? null, ...(input.action === 'APPROVE' ? { approvedAt: new Date(), approvedById: actor.id } : {}) },
      });
      await this.audit.log({ actorId: actor.id, action: `${type}_${input.action}`, entityType: 'Business', entityId: id, reason: input.reason, details: { from: b.status, to: next }, ...meta }, tx);
      const n = {
        APPROVE: { type: 'BUSINESS_APPROVED' as const, title: `Your ${label} is approved`, body: type === 'DEALER' ? 'You can now share your partner code and serve members.' : 'Your listing is now visible to couples.' },
        REINSTATE: { type: 'BUSINESS_APPROVED' as const, title: `Your ${label} has been reinstated`, body: 'Your account is active again.' },
        REJECT: { type: 'BUSINESS_REJECTED' as const, title: `Your ${label} was not approved`, body: `Reason: ${input.reason}` },
        REQUEST_CHANGES: { type: 'BUSINESS_CHANGES_REQUESTED' as const, title: 'Changes requested', body: `Please update your ${label}: ${input.reason}` },
        SUSPEND: { type: 'BUSINESS_REJECTED' as const, title: `Your ${label} has been suspended`, body: `Reason: ${input.reason}` },
      }[input.action];
      await this.notifications.notify(b.ownerId, n.type, { title: n.title, body: n.body, link: type === 'DEALER' ? '/dealer/dashboard' : '/vendor/dashboard' }, tx);
    });
    return { ok: true, status: next };
  }

  async updateSettings(actor: AuthUser, type: BusinessType, id: string, input: z.infer<typeof businessSettings>, meta: ClientMeta) {
    const b = await this.prisma.business.findFirst({ where: { id, type, deletedAt: null } });
    if (!b) throw new NotFoundException('Business not found');
    const data: Prisma.BusinessUpdateInput = {
      tier: input.tier,
      commissionPct: input.commissionPct,
      isFeatured: input.isFeatured,
      featuredUntil: input.featuredUntil === undefined ? undefined : input.featuredUntil ? new Date(input.featuredUntil) : null,
      dailyCapacity: input.dailyCapacity,
    };
    if (input.isFeatured && b.status !== 'APPROVED') throw new BadRequestException('Only approved businesses can be featured.');
    await this.prisma.$transaction(async (tx) => {
      await tx.business.update({ where: { id }, data });
      await this.audit.log(
        {
          actorId: actor.id, action: `${type}_SETTINGS_UPDATED`, entityType: 'Business', entityId: id, reason: input.reason,
          details: { before: { tier: b.tier, commissionPct: Number(b.commissionPct), isFeatured: b.isFeatured, featuredUntil: b.featuredUntil, dailyCapacity: b.dailyCapacity }, after: { ...input, reason: undefined } },
          ...meta,
        },
        tx,
      );
    });
    return { ok: true };
  }

  async decideVerification(actor: AuthUser, type: BusinessType, id: string, input: z.infer<typeof itemDecision>, meta: ClientMeta) {
    const v = await this.prisma.businessVerification.findFirst({ where: { id, business: { type } }, include: { business: true } });
    if (!v) throw new NotFoundException('Document not found');
    if (v.status !== 'PENDING') throw new BadRequestException('This document has already been reviewed.');
    if (input.decision === 'REJECT' && !input.reason) throw new BadRequestException({ message: 'Please give a reason the business will see.', fieldErrors: { reason: 'Required' } });
    await this.prisma.$transaction(async (tx) => {
      await tx.businessVerification.update({ where: { id }, data: { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', note: input.reason ?? null, reviewedById: actor.id, reviewedAt: new Date() } });
      // The verified badge means staff checked a business document; it is not an endorsement of quality.
      if (input.decision === 'APPROVE' && !v.business.isVerified) await tx.business.update({ where: { id: v.businessId }, data: { isVerified: true, verifiedAt: new Date() } });
      await this.audit.log({ actorId: actor.id, action: `BUSINESS_VERIFICATION_${input.decision}`, entityType: 'BusinessVerification', entityId: id, reason: input.reason, ...meta }, tx);
      if (input.decision === 'REJECT') {
        await this.notifications.notify(v.business.ownerId, 'BUSINESS_CHANGES_REQUESTED', { title: 'Document not accepted', body: `Your ${v.documentType} was not accepted: ${input.reason}` }, tx);
      }
    });
    return { ok: true };
  }

  // ── Listings ──────────────────────────────────────────────────────────────

  async listings(q: z.infer<typeof listingQuery>) {
    const status = (q.status as 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED') ?? 'PENDING_REVIEW';
    if (q.kind === 'product') {
      const where: Prisma.DealerProductWhereInput = { status, deletedAt: null };
      const [rows, total] = await Promise.all([
        this.prisma.dealerProduct.findMany({ where, orderBy: { updatedAt: 'asc' }, ...skipTake(q.page, q.pageSize), include: { imageFile: true, business: { select: { id: true, businessName: true, status: true } }, category: { select: { name: true } } } }),
        this.prisma.dealerProduct.count({ where }),
      ]);
      return paginate(rows.map((r) => ({ ...r, imageFile: undefined, imageUrl: this.files.urlFor(r.imageFile) })), total, q.page, q.pageSize);
    }
    const where: Prisma.ServiceWhereInput = { status, deletedAt: null };
    const [rows, total] = await Promise.all([
      this.prisma.service.findMany({
        where,
        orderBy: { updatedAt: 'asc' },
        ...skipTake(q.page, q.pageSize),
        include: { business: { select: { id: true, businessName: true, status: true } }, category: { select: { name: true } }, packages: true, images: { take: 4, include: { file: true } } },
      }),
      this.prisma.service.count({ where }),
    ]);
    return paginate(rows.map((r) => ({ ...r, images: r.images.map((i) => ({ id: i.id, url: this.files.urlFor(i.file) })) })), total, q.page, q.pageSize);
  }

  async decideListing(actor: AuthUser, kind: 'service' | 'product', id: string, input: z.infer<typeof itemDecision>, meta: ClientMeta) {
    if (input.decision === 'REJECT' && !input.reason) throw new BadRequestException({ message: 'Please give a reason the business will see.', fieldErrors: { reason: 'Required' } });
    const status = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const row =
      kind === 'service'
        ? await this.prisma.service.findFirst({ where: { id, deletedAt: null }, select: { title: true, business: { select: { ownerId: true } } } })
        : await this.prisma.dealerProduct.findFirst({ where: { id, deletedAt: null }, select: { name: true, business: { select: { ownerId: true } } } });
    if (!row) throw new NotFoundException('Listing not found');
    const name = 'title' in row ? row.title : row.name;
    await this.prisma.$transaction(async (tx) => {
      if (kind === 'service') await tx.service.update({ where: { id }, data: { status, reviewNote: input.reason ?? null } });
      else await tx.dealerProduct.update({ where: { id }, data: { status } });
      await this.audit.log({ actorId: actor.id, action: `${kind.toUpperCase()}_${input.decision}`, entityType: kind === 'service' ? 'Service' : 'DealerProduct', entityId: id, reason: input.reason, ...meta }, tx);
      await this.notifications.notify(
        row.business.ownerId,
        input.decision === 'APPROVE' ? 'BUSINESS_APPROVED' : 'BUSINESS_CHANGES_REQUESTED',
        input.decision === 'APPROVE' ? { title: 'Listing approved', body: `"${name}" is now visible.` } : { title: 'Listing needs changes', body: `"${name}": ${input.reason}` },
        tx,
      );
    });
    return { ok: true };
  }

  // ── Categories ────────────────────────────────────────────────────────────

  async categories() {
    const rows = await this.prisma.businessCategory.findMany({ orderBy: { sortOrder: 'asc' }, include: { _count: { select: { businesses: true, services: true, products: true } } } });
    return rows;
  }

  async createCategory(actor: AuthUser, input: z.infer<typeof categorySchema>, meta: ClientMeta) {
    const slug = slugify(input.slug || input.name);
    if (!slug) throw new BadRequestException({ message: 'Enter a valid name.', fieldErrors: { name: 'Invalid' } });
    if (await this.prisma.businessCategory.findUnique({ where: { slug } })) throw new ConflictException({ message: 'A category with this slug already exists.', fieldErrors: { slug: 'Already used' } });
    const c = await this.prisma.businessCategory.create({ data: { ...input, slug } });
    await this.audit.log({ actorId: actor.id, action: 'CATEGORY_CREATED', entityType: 'BusinessCategory', entityId: c.id, details: { slug }, ...meta });
    return c;
  }

  async updateCategory(actor: AuthUser, id: string, input: Partial<z.infer<typeof categorySchema>>, meta: ClientMeta) {
    const c = await this.prisma.businessCategory.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Category not found');
    // Slugs are part of public URLs; keep them stable once created.
    const { slug: _ignored, ...data } = input;
    const updated = await this.prisma.businessCategory.update({ where: { id }, data });
    await this.audit.log({ actorId: actor.id, action: 'CATEGORY_UPDATED', entityType: 'BusinessCategory', entityId: id, details: { changes: Object.keys(data) }, ...meta });
    return updated;
  }

  async deleteCategory(actor: AuthUser, id: string, meta: ClientMeta) {
    const c = await this.prisma.businessCategory.findUnique({ where: { id }, include: { _count: { select: { businesses: true, services: true, products: true } } } });
    if (!c) throw new NotFoundException('Category not found');
    if (c._count.businesses || c._count.services || c._count.products) throw new ConflictException({ message: 'This category is in use. Deactivate it instead.', code: 'CATEGORY_IN_USE' });
    await this.prisma.businessCategory.delete({ where: { id } });
    await this.audit.log({ actorId: actor.id, action: 'CATEGORY_DELETED', entityType: 'BusinessCategory', entityId: id, details: { slug: c.slug }, ...meta });
    return { ok: true };
  }

  // ── Reviews ───────────────────────────────────────────────────────────────

  async reviews(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.BusinessReviewWhereInput = q.status ? { status: q.status as 'PUBLISHED' | 'HIDDEN' | 'FLAGGED' } : {};
    const [rows, total] = await Promise.all([
      this.prisma.businessReview.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize), include: { business: { select: { businessName: true, slug: true } }, customer: { select: { fullName: true } } } }),
      this.prisma.businessReview.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  async setReviewStatus(actor: AuthUser, id: string, input: z.infer<typeof reviewStatus>, meta: ClientMeta) {
    const r = await this.prisma.businessReview.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Review not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.businessReview.update({ where: { id }, data: { status: input.status } });
      await this.bookings.recomputeRating(tx, r.businessId);
      await this.audit.log({ actorId: actor.id, action: `REVIEW_${input.status}`, entityType: 'BusinessReview', entityId: id, reason: input.reason, ...meta }, tx);
    });
    return { ok: true };
  }

  // ── Bookings oversight ────────────────────────────────────────────────────

  async bookingList(q: z.infer<typeof bookingQuery>) {
    const where: Prisma.BookingWhereInput = {
      ...(q.status ? { status: q.status as Prisma.EnumBookingStatusFilter['equals'] } : {}),
      ...(q.businessId ? { businessId: q.businessId } : {}),
      ...(q.from || q.to ? { eventDate: { gte: q.from, lte: q.to } } : {}),
      ...(q.q ? { OR: [{ bookingNumber: { equals: q.q.toUpperCase() } }, { business: { businessName: { contains: q.q, mode: 'insensitive' } } }, { customer: { fullName: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        orderBy: q.status === 'REFUND_PENDING' ? { updatedAt: 'asc' } : { eventDate: q.dir },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true, bookingNumber: true, status: true, eventDate: true, totalAmount: true, advanceAmount: true, paidAmount: true, createdAt: true, cancellationReason: true,
          business: { select: { id: true, businessName: true } },
          customer: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.booking.count({ where }),
    ]);
    return paginate(rows.map((r) => ({ ...r, eventDate: formatDateOnly(r.eventDate) })), total, q.page, q.pageSize);
  }

  async booking(actor: AuthUser, id: string, meta: ClientMeta) {
    const b = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        business: { select: { id: true, businessName: true, phone: true, city: true } },
        customer: { select: { id: true, fullName: true, email: true, mobile: true } },
        items: true,
        history: { orderBy: { createdAt: 'asc' } },
        payments: { orderBy: { createdAt: 'asc' }, include: { refunds: true } },
        quotation: { select: { id: true, quotationNumber: true, revision: true, status: true, total: true } },
      },
    });
    if (!b) throw new NotFoundException('Booking not found');
    await this.audit.log({ actorId: actor.id, action: 'VIEWED_BOOKING', entityType: 'Booking', entityId: id, ...meta });
    return { ...b, eventDate: formatDateOnly(b.eventDate) };
  }

  /** Staff intervention: cancel a booking (paid bookings go to the refund queue) or close a refund request without a refund. */
  async intervene(actor: AuthUser, id: string, action: 'CANCEL' | 'CLOSE_WITHOUT_REFUND', reason: string, meta: ClientMeta) {
    const b = await this.prisma.booking.findUnique({ where: { id }, include: { business: { select: { ownerId: true } } } });
    if (!b) throw new NotFoundException('Booking not found');
    const to = action === 'CANCEL' ? (b.paidAmount > 0 ? 'REFUND_PENDING' : 'CANCELLED') : 'CANCELLED';
    if (action === 'CLOSE_WITHOUT_REFUND' && b.status !== 'REFUND_PENDING') throw new BadRequestException('Only bookings awaiting a refund decision can be closed this way.');
    await this.prisma.$transaction(async (tx) => {
      const moved = await moveBooking(tx, id, to, actor.id, `Staff: ${reason}`, action === 'CANCEL' ? { cancellationReason: reason, cancelledById: actor.id, cancelledAt: new Date() } : {});
      if (!moved) throw new BadRequestException({ message: `A ${b.status.toLowerCase().replace('_', ' ')} booking cannot be changed this way.`, code: 'INVALID_TRANSITION' });
      await this.audit.log({ actorId: actor.id, action: `BOOKING_${action}`, entityType: 'Booking', entityId: id, reason, details: { from: b.status, to }, ...meta }, tx);
      const body = action === 'CANCEL' ? `This booking was cancelled by Vivahaa Elite support: ${reason}` : `The refund request was closed: ${reason}`;
      for (const [userId, link] of [[b.customerId, `/customer/bookings/${id}`], [b.business.ownerId, `/vendor/bookings/${id}`]] as const) {
        await this.notifications.notify(userId, 'BOOKING_STATUS', { title: `Booking ${b.bookingNumber} updated`, body, link }, tx);
      }
    });
    return { ok: true, status: to };
  }
}

// ── Controllers ─────────────────────────────────────────────────────────────

function businessController(type: BusinessType) {
  @ApiTags(type === 'VENDOR' ? 'Admin: vendors' : 'Admin: dealers')
  @Roles('STAFF')
  @RequirePermissions(type === 'VENDOR' ? 'VENDORS' : 'DEALERS')
  @Controller(type === 'VENDOR' ? 'admin/vendors' : 'admin/dealers')
  class AdminBusinessController {
    constructor(readonly svc: AdminBusinessService) {}

    @Get()
    @ApiZodQuery(pageQuerySchema)
    list(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
      return this.svc.list(type, q);
    }

    @Get(':id')
    get(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() meta: ClientMeta) {
      return this.svc.detail(u, type, id, meta);
    }

    @Post(':id/decision')
    @HttpCode(200)
    @ApiZodBody(businessDecision)
    decide(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(businessDecision) b: z.infer<typeof businessDecision>, @ClientInfo() meta: ClientMeta) {
      return this.svc.decide(u, type, id, b, meta);
    }

    @Patch(':id/settings')
    @ApiZodBody(businessSettings)
    settings(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(businessSettings) b: z.infer<typeof businessSettings>, @ClientInfo() meta: ClientMeta) {
      return this.svc.updateSettings(u, type, id, b, meta);
    }

    @Post('verifications/:id/decision')
    @HttpCode(200)
    @ApiZodBody(itemDecision)
    verification(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(itemDecision) b: z.infer<typeof itemDecision>, @ClientInfo() meta: ClientMeta) {
      return this.svc.decideVerification(u, type, id, b, meta);
    }
  }
  return AdminBusinessController;
}

export const AdminVendorsController = businessController('VENDOR');
export const AdminDealersController = businessController('DEALER');

@ApiTags('Admin: marketplace')
@Roles('STAFF')
@RequirePermissions('MARKETPLACE')
@Controller('admin/marketplace')
export class AdminMarketplaceController {
  constructor(private readonly svc: AdminBusinessService) {}

  @Get('listings')
  @ApiZodQuery(listingQuery)
  listings(@ZQuery(listingQuery) q: z.infer<typeof listingQuery>) {
    return this.svc.listings(q);
  }

  @Post('listings/:kind/:id/decision')
  @HttpCode(200)
  @ApiZodBody(itemDecision)
  decideListing(@CurrentUser() u: AuthUser, @Param('kind') kind: string, @Param('id') id: string, @ZBody(itemDecision) b: z.infer<typeof itemDecision>, @ClientInfo() meta: ClientMeta) {
    if (kind !== 'service' && kind !== 'product') throw new NotFoundException();
    return this.svc.decideListing(u, kind, id, b, meta);
  }

  @Get('categories')
  categories() {
    return this.svc.categories();
  }

  @Post('categories')
  @ApiZodBody(categorySchema)
  createCategory(@CurrentUser() u: AuthUser, @ZBody(categorySchema) b: z.infer<typeof categorySchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.createCategory(u, b, meta);
  }

  @Patch('categories/:id')
  @ApiZodBody(categorySchema.partial())
  updateCategory(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(categorySchema.partial()) b: Partial<z.infer<typeof categorySchema>>, @ClientInfo() meta: ClientMeta) {
    return this.svc.updateCategory(u, id, b, meta);
  }

  @Delete('categories/:id')
  deleteCategory(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() meta: ClientMeta) {
    return this.svc.deleteCategory(u, id, meta);
  }

  @Get('reviews')
  @ApiZodQuery(pageQuerySchema)
  reviews(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.reviews(q);
  }

  @Patch('reviews/:id')
  @ApiZodBody(reviewStatus)
  review(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reviewStatus) b: z.infer<typeof reviewStatus>, @ClientInfo() meta: ClientMeta) {
    return this.svc.setReviewStatus(u, id, b, meta);
  }
}

@ApiTags('Admin: bookings')
@Roles('STAFF')
@RequirePermissions('BOOKINGS')
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(private readonly svc: AdminBusinessService) {}

  @Get()
  @ApiZodQuery(bookingQuery)
  list(@ZQuery(bookingQuery) q: z.infer<typeof bookingQuery>) {
    return this.svc.bookingList(q);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() meta: ClientMeta) {
    return this.svc.booking(u, id, meta);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodBody(reasonBody)
  cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonBody) b: z.infer<typeof reasonBody>, @ClientInfo() meta: ClientMeta) {
    return this.svc.intervene(u, id, 'CANCEL', b.reason, meta);
  }

  @Post(':id/close-refund')
  @HttpCode(200)
  @ApiZodBody(reasonBody)
  closeRefund(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonBody) b: z.infer<typeof reasonBody>, @ClientInfo() meta: ClientMeta) {
    return this.svc.intervene(u, id, 'CLOSE_WITHOUT_REFUND', b.reason, meta);
  }
}
