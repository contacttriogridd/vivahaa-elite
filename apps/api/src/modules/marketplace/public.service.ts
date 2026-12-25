import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { paginate } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { addDays, istDateOnly } from '../../common/time';
import { FilesService } from '../files/files.service';
import { BusinessService } from './business.service';

export const listingQuerySchema = z.object({
  category: z.string().max(60).optional(),
  city: z.string().max(80).optional(),
  q: z.string().trim().max(80).optional(),
  type: z.enum(['VENDOR', 'DEALER']).optional(),
  tier: z.enum(['STANDARD', 'PRESTIGE']).optional(),
  priceMax: z.coerce.number().int().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  verifiedOnly: z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean()).optional(),
  sort: z.enum(['featured', 'rating', 'newest', 'price-asc']).default('featured'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});
export type ListingQuery = z.infer<typeof listingQuerySchema>;

/** Only approved, non-deleted businesses and approved, active listings are ever public. */
const PUBLIC_BUSINESS: Prisma.BusinessWhereInput = { status: 'APPROVED', deletedAt: null, owner: { status: 'ACTIVE' } };
const PUBLIC_SERVICE: Prisma.ServiceWhereInput = { status: 'APPROVED', isActive: true, deletedAt: null };

@Injectable()
export class MarketplacePublicService {
  constructor(private readonly prisma: PrismaService, private readonly files: FilesService, private readonly business: BusinessService) {}

  async categories() {
    const cats = await this.prisma.businessCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { businesses: { where: PUBLIC_BUSINESS } } } },
    });
    return cats.map((c) => ({ id: c.id, slug: c.slug, name: c.name, nameTa: c.nameTa, description: c.description, seoTitle: c.seoTitle, seoDescription: c.seoDescription, businessCount: c._count.businesses }));
  }

  async category(slug: string) {
    const c = await this.prisma.businessCategory.findUnique({ where: { slug } });
    if (!c || !c.isActive) throw new NotFoundException('Category not found');
    return c;
  }

  async list(q: ListingQuery) {
    const and: Prisma.BusinessWhereInput[] = [PUBLIC_BUSINESS];
    if (q.category) and.push({ categories: { some: { slug: q.category } } });
    if (q.city) and.push({ OR: [{ city: { equals: q.city, mode: 'insensitive' } }, { serviceAreas: { has: q.city } }] });
    if (q.q) and.push({ OR: [{ businessName: { contains: q.q, mode: 'insensitive' } }, { description: { contains: q.q, mode: 'insensitive' } }, { services: { some: { ...PUBLIC_SERVICE, title: { contains: q.q, mode: 'insensitive' } } } }] });
    if (q.type) and.push({ type: q.type });
    if (q.tier) and.push({ tier: q.tier });
    if (q.minRating) and.push({ ratingAvg: { gte: q.minRating } });
    if (q.verifiedOnly) and.push({ isVerified: true });
    if (q.priceMax != null) and.push({ OR: [{ services: { some: { ...PUBLIC_SERVICE, priceFrom: { lte: q.priceMax } } } }, { products: { some: { status: 'APPROVED', isActive: true, deletedAt: null, price: { lte: q.priceMax } } } }] });
    const where = { AND: and };
    const orderBy: Prisma.BusinessOrderByWithRelationInput[] =
      q.sort === 'rating' ? [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }] :
      q.sort === 'newest' ? [{ approvedAt: { sort: 'desc', nulls: 'last' } }] :
      [{ isFeatured: 'desc' }, { tier: 'desc' }, { ratingAvg: 'desc' }];
    orderBy.push({ id: 'asc' });

    const [rows, total] = await Promise.all([
      this.prisma.business.findMany({
        where,
        orderBy,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          categories: { select: { slug: true, name: true } },
          logoFile: true,
          coverFile: true,
          services: { where: PUBLIC_SERVICE, select: { priceFrom: true }, orderBy: { priceFrom: 'asc' }, take: 1 },
          products: { where: { status: 'APPROVED', isActive: true, deletedAt: null }, select: { price: true }, orderBy: { price: 'asc' }, take: 1 },
        },
      }),
      this.prisma.business.count({ where }),
    ]);
    let items = rows.map((b) => ({
      id: b.id, slug: b.slug, type: b.type, businessName: b.businessName, city: b.city, tier: b.tier, isFeatured: b.isFeatured && (!b.featuredUntil || b.featuredUntil > new Date()),
      isVerified: b.isVerified, ratingAvg: b.ratingAvg, ratingCount: b.ratingCount, categories: b.categories,
      startingPrice: b.services[0]?.priceFrom ?? b.products[0]?.price ?? null,
      logoUrl: this.files.urlFor(b.logoFile), coverUrl: this.files.urlFor(b.coverFile),
      excerpt: b.description ? b.description.slice(0, 180) : null,
    }));
    if (q.sort === 'price-asc') items = items.sort((a, b) => (a.startingPrice ?? Infinity) - (b.startingPrice ?? Infinity));
    return paginate(items, total, q.page, q.pageSize);
  }

  async detail(slug: string) {
    const b = await this.prisma.business.findFirst({
      where: { AND: [PUBLIC_BUSINESS, { slug }] },
      include: {
        categories: { select: { slug: true, name: true, nameTa: true } },
        logoFile: true,
        coverFile: true,
        services: {
          where: PUBLIC_SERVICE,
          orderBy: { priceFrom: 'asc' },
          include: { category: { select: { slug: true, name: true } }, packages: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } }, images: { include: { file: true }, orderBy: { sortOrder: 'asc' } } },
        },
        images: { where: { kind: 'PORTFOLIO' }, include: { file: true }, orderBy: { sortOrder: 'asc' }, take: 40 },
        products: { where: { status: 'APPROVED', isActive: true, deletedAt: null }, include: { imageFile: true, inventory: true, category: { select: { slug: true, name: true } } } },
        reviews: { where: { status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' }, take: 30, include: { customer: { select: { fullName: true } } } },
      },
    });
    if (!b) throw new NotFoundException('This business is not available.');
    await this.prisma.business.update({ where: { id: b.id }, data: { profileViews: { increment: 1 } } });
    const today = istDateOnly();
    const calendar = b.type === 'VENDOR' ? await this.business.calendar(b.id, b.dailyCapacity, today, addDays(today, 179)) : [];
    return {
      id: b.id, slug: b.slug, type: b.type, code: b.code, businessName: b.businessName, ownerName: b.ownerName, description: b.description,
      city: b.city, state: b.state, serviceAreas: b.serviceAreas, website: b.website, instagram: b.instagram, facebook: b.facebook, youtube: b.youtube,
      tier: b.tier, isVerified: b.isVerified, verifiedAt: b.verifiedAt, ratingAvg: b.ratingAvg, ratingCount: b.ratingCount,
      termsAndConditions: b.termsAndConditions, categories: b.categories, memberSince: b.approvedAt,
      logoUrl: this.files.urlFor(b.logoFile), coverUrl: this.files.urlFor(b.coverFile),
      services: b.services.map((s) => ({
        id: s.id, slug: s.slug, title: s.title, description: s.description, category: s.category, priceFrom: s.priceFrom, priceTo: s.priceTo, priceUnit: s.priceUnit, videoUrl: s.videoUrl,
        packages: s.packages.map((p) => ({ id: p.id, name: p.name, description: p.description, price: p.price, inclusions: p.inclusions, exclusions: p.exclusions, additionalCharges: p.additionalCharges })),
        images: s.images.map((i) => ({ id: i.id, caption: i.caption, url: this.files.urlFor(i.file) })),
      })),
      portfolio: b.images.map((i) => ({ id: i.id, caption: i.caption, url: this.files.urlFor(i.file) })),
      products: b.products.map((p) => ({
        id: p.id, name: p.name, description: p.description, kind: p.kind, price: p.price, unit: p.unit, category: p.category, imageUrl: this.files.urlFor(p.imageFile),
        inStock: !p.inventory?.trackInventory || p.inventory.stockQuantity > 0,
      })),
      reviews: b.reviews.map((r) => ({ id: r.id, rating: r.rating, title: r.title, comment: r.comment, author: r.customer.fullName.split(' ')[0], createdAt: r.createdAt, vendorReply: r.vendorReply, repliedAt: r.repliedAt, verifiedBooking: true })),
      // Only whether a date is free is public; booking details are not.
      unavailableDates: calendar.filter((d) => d.remaining === 0).map((d) => d.date),
    };
  }

  /** Fully booked or blocked dates for the next six months. The public page is cached; the enquiry form reads this live. */
  async availability(slug: string) {
    const b = await this.prisma.business.findFirst({ where: { AND: [PUBLIC_BUSINESS, { slug }] }, select: { id: true, type: true, dailyCapacity: true } });
    if (!b) throw new NotFoundException('This business is not available.');
    if (b.type !== 'VENDOR') return { unavailableDates: [] as string[] };
    const today = istDateOnly();
    const days = await this.business.calendar(b.id, b.dailyCapacity, today, addDays(today, 179));
    return { unavailableDates: days.filter((d) => d.remaining === 0).map((d) => d.date) };
  }
}
