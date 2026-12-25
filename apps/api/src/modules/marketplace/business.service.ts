import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Business, Prisma } from '@prisma/client';
import { DOCUMENT_TYPES } from '@vivahaa/shared';
import type { z } from 'zod';
import type { businessProfileSchema, dealerProductSchema, packageSchema, serviceSchema } from '@vivahaa/shared';
import { slugify } from '../../common/crypto';
import { PrismaService } from '../../common/prisma.service';
import { addDays, istDateOnly, parseDateOnly } from '../../common/time';
import { AuditService } from '../audit/audit.service';
import { FilesService, type UploadedBlob } from '../files/files.service';
import { CAPACITY_STATES } from './workflow';

type BusinessProfileInput = z.infer<typeof businessProfileSchema>;
type ServiceInput = z.infer<typeof serviceSchema>;
type PackageInput = z.infer<typeof packageSchema>;
type ProductInput = z.infer<typeof dealerProductSchema>;

const MAX_PORTFOLIO = 40;
const NULLABLE_PROFILE_FIELDS = ['description', 'publicEmail', 'addressLine', 'pincode', 'website', 'instagram', 'facebook', 'youtube', 'gstNumber', 'termsAndConditions'] as const satisfies readonly (keyof BusinessProfileInput)[];

@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async mine(userId: string): Promise<Business> {
    const b = await this.prisma.business.findUnique({ where: { ownerId: userId } });
    if (!b || b.deletedAt) throw new NotFoundException('No business is linked to this account.');
    return b;
  }

  private assertEditable(b: Business) {
    if (b.status === 'SUSPENDED') throw new ForbiddenException('This business is suspended. Please contact support.');
  }

  async overview(userId: string) {
    const b = await this.mine(userId);
    const full = await this.prisma.business.findUniqueOrThrow({
      where: { id: b.id },
      include: {
        categories: true,
        logoFile: true,
        coverFile: true,
        verifications: { orderBy: { createdAt: 'desc' }, include: { file: true } },
        _count: { select: { services: { where: { deletedAt: null } }, products: { where: { deletedAt: null } }, images: true } },
      },
    });
    return {
      ...full,
      logoUrl: this.files.urlFor(full.logoFile),
      coverUrl: this.files.urlFor(full.coverFile),
      logoFile: undefined,
      coverFile: undefined,
      verifications: full.verifications.map((v) => ({ id: v.id, documentType: v.documentType, status: v.status, note: v.note, createdAt: v.createdAt, url: this.files.urlFor(v.file, 900) })),
      checklist: this.readiness(full, full.verifications.length),
    };
  }

  private readiness(b: Business & { categories: unknown[] }, docs: number) {
    const items = [
      { key: 'description', label: 'Business description', done: !!b.description && b.description.length >= 40 },
      { key: 'categories', label: 'At least one category', done: b.categories.length > 0 },
      { key: 'logo', label: 'Logo', done: !!b.logoFileId },
      { key: 'documents', label: 'Verification document (Aadhaar, PAN or GST)', done: docs > 0 },
    ];
    return { items, ready: items.every((i) => i.done) };
  }

  async updateProfile(userId: string, input: BusinessProfileInput) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const { categorySlugs, ...rest } = input;
    // PUT replaces the profile: an optional field left empty clears the stored value.
    const data = { ...rest };
    for (const k of NULLABLE_PROFILE_FIELDS) (data as Record<string, unknown>)[k] = (rest[k] as string | undefined) || null;
    const categories = categorySlugs.length ? await this.prisma.businessCategory.findMany({ where: { slug: { in: categorySlugs }, isActive: true } }) : null;
    if (b.type === 'VENDOR' && categories && categories.length === 0) throw new BadRequestException({ message: 'Choose at least one valid category.', fieldErrors: { categorySlugs: 'Choose a category' } });
    await this.prisma.business.update({
      where: { id: b.id },
      data: { ...data, ...(categories ? { categories: { set: categories.map((c) => ({ id: c.id })) } } : {}) },
    });
    return this.overview(userId);
  }

  async submit(userId: string) {
    const b = await this.mine(userId);
    if (!['DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].includes(b.status)) throw new BadRequestException('This business has already been submitted.');
    const full = await this.prisma.business.findUniqueOrThrow({ where: { id: b.id }, include: { categories: true, _count: { select: { verifications: true } } } });
    const r = this.readiness(full, full._count.verifications);
    if (!r.ready) throw new BadRequestException({ code: 'BUSINESS_INCOMPLETE', message: 'Please complete every item before submitting.', missing: r.items.filter((i) => !i.done).map((i) => i.label) });
    await this.prisma.business.update({ where: { id: b.id }, data: { status: 'PENDING_REVIEW', submittedAt: new Date(), reviewNote: null } });
    return { status: 'PENDING_REVIEW' };
  }

  async setImage(userId: string, kind: 'logo' | 'cover', blob: UploadedBlob) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const file = await this.files.store(userId, kind === 'logo' ? 'BUSINESS_LOGO' : 'BUSINESS_COVER', blob);
    const old = kind === 'logo' ? b.logoFileId : b.coverFileId;
    await this.prisma.business.update({ where: { id: b.id }, data: kind === 'logo' ? { logoFileId: file.id } : { coverFileId: file.id } });
    if (old) await this.files.remove(old);
    return { url: this.files.urlFor(file) };
  }

  async addVerification(userId: string, documentType: string, blob: UploadedBlob) {
    const b = await this.mine(userId);
    if (!DOCUMENT_TYPES.some((d) => d.value === documentType)) throw new BadRequestException({ message: 'Choose a document type', fieldErrors: { documentType: 'Unknown document type' } });
    const file = await this.files.store(userId, 'VERIFICATION_DOC', blob);
    const v = await this.prisma.businessVerification.create({ data: { businessId: b.id, documentType, fileId: file.id } });
    return { id: v.id, status: v.status };
  }

  // ── Services & packages ───────────────────────────────────────────────────

  async services(userId: string) {
    const b = await this.mine(userId);
    const rows = await this.prisma.service.findMany({
      where: { businessId: b.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { category: true, packages: { orderBy: { sortOrder: 'asc' } }, images: { include: { file: true }, orderBy: { sortOrder: 'asc' } } },
    });
    return rows.map((s) => ({ ...s, images: s.images.map((i) => ({ id: i.id, caption: i.caption, url: this.files.urlFor(i.file) })) }));
  }

  private async category(slug: string, b: Business) {
    const c = await this.prisma.businessCategory.findUnique({ where: { slug }, include: { businesses: { where: { id: b.id }, select: { id: true } } } });
    if (!c || !c.isActive) throw new BadRequestException({ message: 'Choose a valid category', fieldErrors: { categorySlug: 'Unknown category' } });
    if (b.type === 'VENDOR' && !c.businesses.length) throw new BadRequestException({ message: 'Add this category to your business profile first.', fieldErrors: { categorySlug: 'Not one of your categories' } });
    return c;
  }

  async createService(userId: string, input: ServiceInput) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    if (input.priceTo != null && input.priceTo < input.priceFrom) throw new BadRequestException({ message: 'Price range is invalid', fieldErrors: { priceTo: 'Must be at least the starting price' } });
    const c = await this.category(input.categorySlug, b);
    const { categorySlug: _c, ...data } = input;
    void _c;
    let slug = slugify(input.title);
    if (await this.prisma.service.findUnique({ where: { businessId_slug: { businessId: b.id, slug } } })) slug = `${slug}-${Date.now().toString(36)}`;
    return this.prisma.service.create({ data: { ...data, slug, businessId: b.id, categoryId: c.id, status: 'PENDING_REVIEW' } });
  }

  private async ownService(b: Business, id: string) {
    const s = await this.prisma.service.findFirst({ where: { id, businessId: b.id, deletedAt: null } });
    if (!s) throw new NotFoundException('Service not found');
    return s;
  }

  async updateService(userId: string, id: string, input: Partial<ServiceInput>) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const s = await this.ownService(b, id);
    const { categorySlug, ...data } = input;
    const categoryId = categorySlug ? (await this.category(categorySlug, b)).id : undefined;
    const priceFrom = data.priceFrom ?? s.priceFrom;
    const priceTo = data.priceTo ?? s.priceTo;
    if (priceTo != null && priceTo < priceFrom) throw new BadRequestException({ message: 'Price range is invalid', fieldErrors: { priceTo: 'Must be at least the starting price' } });
    return this.prisma.service.update({
      where: { id: s.id },
      data: { ...data, ...(categoryId ? { categoryId } : {}), ...(s.status === 'REJECTED' ? { status: 'PENDING_REVIEW', reviewNote: null } : {}) },
    });
  }

  async deleteService(userId: string, id: string) {
    const b = await this.mine(userId);
    const s = await this.ownService(b, id);
    await this.prisma.service.update({ where: { id: s.id }, data: { deletedAt: new Date(), isActive: false } });
    return { ok: true };
  }

  async createPackage(userId: string, input: PackageInput) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const s = await this.ownService(b, input.serviceId);
    const count = await this.prisma.servicePackage.count({ where: { serviceId: s.id } });
    if (count >= 10) throw new BadRequestException('A service can have up to 10 packages.');
    const { serviceId: _s, ...data } = input;
    void _s;
    return this.prisma.servicePackage.create({ data: { ...data, serviceId: s.id, sortOrder: count } });
  }

  private async ownPackage(b: Business, id: string) {
    const p = await this.prisma.servicePackage.findFirst({ where: { id, service: { businessId: b.id, deletedAt: null } } });
    if (!p) throw new NotFoundException('Package not found');
    return p;
  }

  async updatePackage(userId: string, id: string, input: Partial<PackageInput>) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const p = await this.ownPackage(b, id);
    const { serviceId: _s, ...data } = input;
    void _s;
    return this.prisma.servicePackage.update({ where: { id: p.id }, data });
  }

  async deletePackage(userId: string, id: string) {
    const b = await this.mine(userId);
    const p = await this.ownPackage(b, id);
    await this.prisma.servicePackage.update({ where: { id: p.id }, data: { isActive: false } });
    return { ok: true };
  }

  // ── Portfolio ─────────────────────────────────────────────────────────────

  async images(userId: string) {
    const b = await this.mine(userId);
    const rows = await this.prisma.serviceImage.findMany({ where: { businessId: b.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }], include: { file: true } });
    return rows.map((i) => ({ id: i.id, serviceId: i.serviceId, kind: i.kind, caption: i.caption, url: this.files.urlFor(i.file) }));
  }

  async addImage(userId: string, blob: UploadedBlob, serviceId?: string, caption?: string) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    if (serviceId) await this.ownService(b, serviceId);
    const count = await this.prisma.serviceImage.count({ where: { businessId: b.id } });
    if (count >= MAX_PORTFOLIO) throw new BadRequestException(`You can upload up to ${MAX_PORTFOLIO} portfolio images.`);
    const file = await this.files.store(userId, 'PORTFOLIO', blob);
    const img = await this.prisma.serviceImage.create({ data: { businessId: b.id, serviceId: serviceId ?? null, fileId: file.id, kind: serviceId ? 'SERVICE' : 'PORTFOLIO', caption: caption ?? null, sortOrder: count } });
    return { id: img.id, url: this.files.urlFor(file) };
  }

  async deleteImage(userId: string, id: string) {
    const b = await this.mine(userId);
    const img = await this.prisma.serviceImage.findFirst({ where: { id, businessId: b.id } });
    if (!img) throw new NotFoundException('Image not found');
    await this.prisma.serviceImage.delete({ where: { id } });
    await this.files.remove(img.fileId);
    return { ok: true };
  }

  // ── Availability ──────────────────────────────────────────────────────────

  /** Calendar for [from, to]: blocked dates, bookings holding capacity, and free slots per day. */
  async calendar(businessId: string, dailyCapacity: number, from: Date, to: Date) {
    const [blocks, bookings] = await Promise.all([
      this.prisma.businessAvailability.findMany({ where: { businessId, date: { gte: from, lte: to } } }),
      this.prisma.booking.groupBy({ by: ['eventDate'], where: { businessId, eventDate: { gte: from, lte: to }, status: { in: CAPACITY_STATES } }, _count: { _all: true } }),
    ]);
    const days: { date: string; blocked: boolean; note: string | null; booked: number; remaining: number }[] = [];
    const blockMap = new Map(blocks.map((b) => [b.date.toISOString().slice(0, 10), b]));
    const bookMap = new Map(bookings.map((b) => [b.eventDate.toISOString().slice(0, 10), b._count._all]));
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const key = d.toISOString().slice(0, 10);
      const block = blockMap.get(key);
      const booked = bookMap.get(key) ?? 0;
      const blocked = block?.status === 'BLOCKED';
      days.push({ date: key, blocked, note: block?.note ?? null, booked, remaining: blocked ? 0 : Math.max(0, dailyCapacity - booked) });
    }
    return days;
  }

  async myCalendar(userId: string, from?: string, to?: string) {
    const b = await this.mine(userId);
    const start = from ? parseDateOnly(from) : istDateOnly();
    const end = to ? parseDateOnly(to) : addDays(start, 89);
    if (end < start || end.getTime() - start.getTime() > 400 * 86_400_000) throw new BadRequestException('Choose a range of up to 400 days.');
    return { dailyCapacity: b.dailyCapacity, days: await this.calendar(b.id, b.dailyCapacity, start, end) };
  }

  async setAvailability(userId: string, date: string, status: 'AVAILABLE' | 'BLOCKED', note?: string) {
    const b = await this.mine(userId);
    const d = parseDateOnly(date);
    if (d < istDateOnly()) throw new BadRequestException('Past dates cannot be changed.');
    if (status === 'AVAILABLE') {
      await this.prisma.businessAvailability.deleteMany({ where: { businessId: b.id, date: d } });
    } else {
      await this.prisma.businessAvailability.upsert({
        where: { businessId_date: { businessId: b.id, date: d } },
        create: { businessId: b.id, date: d, status, note: note ?? null },
        update: { status, note: note ?? null },
      });
    }
    return { ok: true };
  }

  // ── Dealer products & inventory ───────────────────────────────────────────

  async products(userId: string) {
    const b = await this.mine(userId);
    const rows = await this.prisma.dealerProduct.findMany({ where: { businessId: b.id, deletedAt: null }, orderBy: { createdAt: 'desc' }, include: { inventory: true, category: true, imageFile: true } });
    return rows.map((p) => ({ ...p, imageUrl: this.files.urlFor(p.imageFile), imageFile: undefined, lowStock: !!p.inventory?.trackInventory && p.inventory.stockQuantity <= p.inventory.lowStockThreshold }));
  }

  private async productData(input: Partial<ProductInput>) {
    const { categorySlug, trackInventory: _t, stockQuantity: _q, lowStockThreshold: _l, ...data } = input;
    void _t; void _q; void _l;
    let categoryId: string | null | undefined;
    if (categorySlug !== undefined) {
      if (!categorySlug) categoryId = null;
      else {
        const c = await this.prisma.businessCategory.findUnique({ where: { slug: categorySlug } });
        if (!c) throw new BadRequestException({ message: 'Choose a valid category', fieldErrors: { categorySlug: 'Unknown category' } });
        categoryId = c.id;
      }
    }
    return { ...data, ...(categoryId !== undefined ? { categoryId } : {}) };
  }

  async createProduct(userId: string, input: ProductInput) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const data = await this.productData(input);
    return this.prisma.dealerProduct.create({
      data: {
        ...(data as Prisma.DealerProductUncheckedCreateInput),
        businessId: b.id,
        status: 'PENDING_REVIEW',
        inventory: { create: { trackInventory: input.trackInventory, stockQuantity: input.stockQuantity, lowStockThreshold: input.lowStockThreshold } },
      },
      include: { inventory: true },
    });
  }

  private async ownProduct(b: Business, id: string) {
    const p = await this.prisma.dealerProduct.findFirst({ where: { id, businessId: b.id, deletedAt: null } });
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  async updateProduct(userId: string, id: string, input: Partial<ProductInput>) {
    const b = await this.mine(userId);
    this.assertEditable(b);
    const p = await this.ownProduct(b, id);
    const data = await this.productData(input);
    const inv = { trackInventory: input.trackInventory, stockQuantity: input.stockQuantity, lowStockThreshold: input.lowStockThreshold };
    const hasInv = Object.values(inv).some((v) => v !== undefined);
    return this.prisma.dealerProduct.update({
      where: { id: p.id },
      data: {
        ...data,
        ...(p.status === 'REJECTED' ? { status: 'PENDING_REVIEW' } : {}),
        ...(hasInv ? { inventory: { upsert: { create: { trackInventory: inv.trackInventory ?? false, stockQuantity: inv.stockQuantity ?? 0, lowStockThreshold: inv.lowStockThreshold ?? 5 }, update: inv } } } : {}),
      },
      include: { inventory: true },
    });
  }

  async adjustStock(userId: string, id: string, delta: number, reason: string) {
    const b = await this.mine(userId);
    const p = await this.ownProduct(b, id);
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.dealerInventory.upsert({ where: { productId: p.id }, create: { productId: p.id, trackInventory: true, stockQuantity: 0 }, update: {} });
      const next = inv.stockQuantity + delta;
      if (next < 0) throw new BadRequestException(`Stock cannot go below zero (currently ${inv.stockQuantity}).`);
      const updated = await tx.dealerInventory.update({ where: { productId: p.id }, data: { stockQuantity: next, trackInventory: true } });
      // The stock history (who, how much, why) is kept in the audit log.
      await this.audit.log({ actorId: userId, action: 'STOCK_ADJUSTED', entityType: 'DealerProduct', entityId: p.id, reason, details: { delta, from: inv.stockQuantity, to: next } }, tx);
      return updated;
    });
  }

  async setProductImage(userId: string, id: string, blob: UploadedBlob) {
    const b = await this.mine(userId);
    const p = await this.ownProduct(b, id);
    const file = await this.files.store(userId, 'PRODUCT_IMAGE', blob);
    await this.prisma.dealerProduct.update({ where: { id: p.id }, data: { imageFileId: file.id } });
    if (p.imageFileId) await this.files.remove(p.imageFileId);
    return { url: this.files.urlFor(file) };
  }

  async deleteProduct(userId: string, id: string) {
    const b = await this.mine(userId);
    const p = await this.ownProduct(b, id);
    await this.prisma.dealerProduct.update({ where: { id: p.id }, data: { deletedAt: new Date(), isActive: false } });
    return { ok: true };
  }

  // ── Analytics & reviews ───────────────────────────────────────────────────

  async analytics(userId: string) {
    const b = await this.mine(userId);
    const since = new Date(Date.now() - 180 * 86_400_000);
    const [enquiries, quotations, bookings, orders, revenue, monthly] = await Promise.all([
      this.prisma.enquiry.groupBy({ by: ['status'], where: { businessId: b.id }, _count: { _all: true } }),
      this.prisma.quotation.groupBy({ by: ['status'], where: { businessId: b.id }, _count: { _all: true } }),
      this.prisma.booking.groupBy({ by: ['status'], where: { businessId: b.id }, _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ['status'], where: { businessId: b.id }, _count: { _all: true } }),
      this.prisma.payment.aggregate({
        where: { status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] }, OR: [{ booking: { businessId: b.id } }, { order: { businessId: b.id } }] },
        _sum: { amount: true },
      }),
      this.prisma.$queryRaw<{ month: string; count: bigint }[]>`
        SELECT to_char(date_trunc('month', "createdAt" AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM') AS month, count(*) AS count
        FROM "Enquiry" WHERE "businessId" = ${b.id} AND "createdAt" >= ${since}
        GROUP BY 1 ORDER BY 1`,
    ]);
    const toMap = (rows: { status: string; _count: { _all: number } }[]) => Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
    const totalEnquiries = enquiries.reduce((s, r) => s + r._count._all, 0);
    const converted = (toMap(bookings).CONFIRMED ?? 0) + (toMap(bookings).IN_PROGRESS ?? 0) + (toMap(bookings).COMPLETED ?? 0) + (toMap(orders).FULFILLED ?? 0) + (toMap(orders).CONFIRMED ?? 0) + (toMap(orders).DISPATCHED ?? 0);
    return {
      profileViews: b.profileViews,
      rating: { average: b.ratingAvg, count: b.ratingCount },
      enquiries: toMap(enquiries),
      quotations: toMap(quotations),
      bookings: toMap(bookings),
      orders: toMap(orders),
      revenueCollectedOnline: revenue._sum.amount ?? 0,
      conversionRatePct: totalEnquiries ? Math.round((converted / totalEnquiries) * 100) : 0,
      enquiriesByMonth: monthly.map((m) => ({ month: m.month, count: Number(m.count) })),
    };
  }

  async reviews(userId: string) {
    const b = await this.mine(userId);
    return this.prisma.businessReview.findMany({ where: { businessId: b.id, status: { not: 'HIDDEN' } }, orderBy: { createdAt: 'desc' }, include: { customer: { select: { fullName: true } } } });
  }

  async replyToReview(userId: string, reviewId: string, reply: string) {
    const b = await this.mine(userId);
    const r = await this.prisma.businessReview.findFirst({ where: { id: reviewId, businessId: b.id } });
    if (!r) throw new NotFoundException('Review not found');
    return this.prisma.businessReview.update({ where: { id: r.id }, data: { vendorReply: reply, repliedAt: new Date() } });
  }
}
