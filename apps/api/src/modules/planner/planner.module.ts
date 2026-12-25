import { BadRequestException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { weddingPlanSchema } from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../../common/decorators';
import { PrismaService } from '../../common/prisma.service';
import { addDays, formatDateOnly, istDateOnly } from '../../common/time';
import { ApiZodBody, ZBody } from '../../common/zod';
import { FilesService } from '../files/files.service';

const checklistItemSchema = z.object({
  title: z.string().trim().min(2).max(150),
  phase: z.string().trim().max(40).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});
const checklistPatchSchema = checklistItemSchema.partial().extend({ isDone: z.boolean().optional(), sortOrder: z.number().int().min(0).max(10000).optional() });
const categoriesSchema = z.object({ categories: z.array(z.string().max(60)).max(30) });
const savedVendorSchema = z.object({ businessId: z.string().min(1), note: z.string().trim().max(300).optional() });

/**
 * A generic planning checklist. These are ordinary planning steps, offered as a starting point the
 * couple can edit or delete; they make no claims about any vendor or price.
 * `daysBefore` positions each task relative to the wedding date when one is set.
 */
const SUGGESTED_CHECKLIST: { title: string; phase: string; daysBefore: number }[] = [
  { title: 'Agree on an overall budget with both families', phase: 'PLANNING', daysBefore: 240 },
  { title: 'Fix the muhurtham date with the family priest', phase: 'PLANNING', daysBefore: 210 },
  { title: 'Shortlist and visit venues', phase: 'VENUE', daysBefore: 180 },
  { title: 'Book the venue', phase: 'VENUE', daysBefore: 160 },
  { title: 'Book the priest (Iyer/Purohit)', phase: 'RITUALS', daysBefore: 150 },
  { title: 'Book catering and finalise the menu tasting', phase: 'VENDORS', daysBefore: 120 },
  { title: 'Book photography and videography', phase: 'VENDORS', daysBefore: 120 },
  { title: 'Book nadhaswaram and thavil musicians', phase: 'VENDORS', daysBefore: 100 },
  { title: 'Book decor and florist', phase: 'VENDORS', daysBefore: 90 },
  { title: 'Book bridal makeup and trial session', phase: 'VENDORS', daysBefore: 90 },
  { title: 'Finalise the guest list', phase: 'GUESTS', daysBefore: 75 },
  { title: 'Order wedding invitations', phase: 'GUESTS', daysBefore: 70 },
  { title: 'Arrange guest accommodation', phase: 'GUESTS', daysBefore: 60 },
  { title: 'Arrange guest travel and wedding cars', phase: 'GUESTS', daysBefore: 45 },
  { title: 'Distribute invitations', phase: 'GUESTS', daysBefore: 40 },
  { title: 'Buy wedding attire and jewellery', phase: 'PERSONAL', daysBefore: 60 },
  { title: 'Plan the honeymoon', phase: 'PERSONAL', daysBefore: 45 },
  { title: 'Confirm timings with every vendor', phase: 'FINAL', daysBefore: 7 },
  { title: 'Settle balance payments due before the event', phase: 'FINAL', daysBefore: 3 },
];

const ACTIVE_BOOKING = ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'] as const;

@Injectable()
export class PlannerService {
  constructor(private readonly prisma: PrismaService, private readonly files: FilesService) {}

  private async plan(customerId: string) {
    return (
      (await this.prisma.weddingPlan.findUnique({ where: { customerId } })) ??
      (await this.prisma.weddingPlan.create({ data: { customerId } }))
    );
  }

  async get(customerId: string) {
    const plan = await this.plan(customerId);
    const [checklist, vendors, bookings, orders, categories] = await Promise.all([
      this.prisma.weddingChecklist.findMany({ where: { planId: plan.id }, orderBy: [{ isDone: 'asc' }, { dueDate: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.weddingPlanVendor.findMany({
        where: { planId: plan.id },
        orderBy: { createdAt: 'desc' },
        include: { business: { select: { id: true, slug: true, businessName: true, city: true, type: true, status: true, ratingAvg: true, ratingCount: true, logoFile: true, categories: { select: { slug: true, name: true } } } } },
      }),
      this.prisma.booking.findMany({
        where: { customerId, status: { in: [...ACTIVE_BOOKING] } },
        select: { id: true, bookingNumber: true, status: true, eventDate: true, totalAmount: true, paidAmount: true, business: { select: { businessName: true, slug: true, categories: { select: { slug: true, name: true } } } } },
        orderBy: { eventDate: 'asc' },
      }),
      this.prisma.order.findMany({
        where: { customerId, status: { notIn: ['CANCELLED'] } },
        select: { id: true, orderNumber: true, status: true, totalAmount: true, paidAmount: true, business: { select: { businessName: true } } },
      }),
      this.prisma.businessCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { slug: true, name: true, nameTa: true } }),
    ]);

    // Budget: committed = active bookings and open orders; paid = what has actually been captured.
    const byCategory = new Map<string, { category: string; committed: number; paid: number }>();
    for (const b of bookings) {
      const cat = b.business.categories[0]?.name ?? 'Other';
      const row = byCategory.get(cat) ?? { category: cat, committed: 0, paid: 0 };
      row.committed += b.totalAmount;
      row.paid += b.paidAmount;
      byCategory.set(cat, row);
    }
    const committed = bookings.reduce((s, b) => s + b.totalAmount, 0) + orders.reduce((s, o) => s + o.totalAmount, 0);
    const paid = bookings.reduce((s, b) => s + b.paidAmount, 0) + orders.reduce((s, o) => s + o.paidAmount, 0);
    const booked = new Set(bookings.flatMap((b) => b.business.categories.map((c) => c.slug)));
    const done = checklist.filter((c) => c.isDone).length;

    return {
      plan: { ...plan, weddingDate: plan.weddingDate ? formatDateOnly(plan.weddingDate) : null },
      daysToGo: plan.weddingDate ? Math.ceil((plan.weddingDate.getTime() - Date.now()) / 86_400_000) : null,
      checklist: checklist.map((c) => ({ ...c, dueDate: c.dueDate ? formatDateOnly(c.dueDate) : null })),
      progress: { done, total: checklist.length, pct: checklist.length ? Math.round((done / checklist.length) * 100) : 0 },
      savedVendors: vendors.map((v) => ({
        businessId: v.businessId,
        note: v.note,
        available: v.business.status === 'APPROVED',
        business: { ...v.business, logoFile: undefined, logoUrl: this.files.urlFor(v.business.logoFile) },
      })),
      bookings: bookings.map((b) => ({ ...b, eventDate: formatDateOnly(b.eventDate) })),
      orders,
      categories: categories.map((c) => ({ ...c, selected: plan.selectedCategories.includes(c.slug), booked: booked.has(c.slug) })),
      budget: {
        total: plan.totalBudget,
        committed,
        paid,
        remaining: plan.totalBudget != null ? plan.totalBudget - committed : null,
        overBudget: plan.totalBudget != null && committed > plan.totalBudget,
        byCategory: [...byCategory.values()].sort((a, b) => b.committed - a.committed),
      },
    };
  }

  async update(customerId: string, input: z.infer<typeof weddingPlanSchema>) {
    const plan = await this.plan(customerId);
    if (input.weddingDate && input.weddingDate.getTime() < Date.now() - 86_400_000 * 365) {
      throw new BadRequestException({ message: 'Please enter a valid wedding date.', fieldErrors: { weddingDate: 'Date is too far in the past' } });
    }
    await this.prisma.weddingPlan.update({
      where: { id: plan.id },
      data: {
        weddingDate: input.weddingDate ? new Date(formatDateOnly(input.weddingDate)) : null,
        city: input.city ?? null,
        venueNotes: input.venueNotes ?? null,
        guestCount: input.guestCount ?? null,
        totalBudget: input.totalBudget ?? null,
        notes: input.notes ?? null,
      },
    });
    return this.get(customerId);
  }

  async setCategories(customerId: string, slugs: string[]) {
    const plan = await this.plan(customerId);
    const valid = await this.prisma.businessCategory.findMany({ where: { slug: { in: slugs }, isActive: true }, select: { slug: true } });
    await this.prisma.weddingPlan.update({ where: { id: plan.id }, data: { selectedCategories: valid.map((v) => v.slug) } });
    return { selectedCategories: valid.map((v) => v.slug) };
  }

  /** Adds the suggested tasks that are not already on the list (matched by title), dated from the wedding date. */
  async addSuggested(customerId: string) {
    const plan = await this.plan(customerId);
    const existing = new Set((await this.prisma.weddingChecklist.findMany({ where: { planId: plan.id }, select: { title: true } })).map((c) => c.title.toLowerCase()));
    const toAdd = SUGGESTED_CHECKLIST.filter((t) => !existing.has(t.title.toLowerCase()));
    const today = istDateOnly();
    await this.prisma.weddingChecklist.createMany({
      data: toAdd.map((t, i) => {
        let due: Date | null = null;
        if (plan.weddingDate) {
          const d = addDays(plan.weddingDate, -t.daysBefore);
          due = d < today ? today : d;
        }
        return { planId: plan.id, title: t.title, phase: t.phase, dueDate: due, sortOrder: i };
      }),
    });
    return { added: toAdd.length };
  }

  async addItem(customerId: string, input: z.infer<typeof checklistItemSchema>) {
    const plan = await this.plan(customerId);
    const count = await this.prisma.weddingChecklist.count({ where: { planId: plan.id } });
    if (count >= 300) throw new BadRequestException('Your checklist has reached the maximum of 300 tasks.');
    return this.prisma.weddingChecklist.create({
      data: { planId: plan.id, title: input.title, phase: input.phase || 'PLANNING', dueDate: input.dueDate ? new Date(input.dueDate) : null, sortOrder: count },
    });
  }

  private async ownItem(customerId: string, id: string) {
    const item = await this.prisma.weddingChecklist.findFirst({ where: { id, plan: { customerId } } });
    if (!item) throw new NotFoundException('Task not found');
    return item;
  }

  async updateItem(customerId: string, id: string, input: z.infer<typeof checklistPatchSchema>) {
    await this.ownItem(customerId, id);
    return this.prisma.weddingChecklist.update({
      where: { id },
      data: {
        title: input.title,
        phase: input.phase,
        dueDate: input.dueDate === undefined ? undefined : input.dueDate ? new Date(input.dueDate) : null,
        sortOrder: input.sortOrder,
        isDone: input.isDone,
        doneAt: input.isDone === undefined ? undefined : input.isDone ? new Date() : null,
      },
    });
  }

  async deleteItem(customerId: string, id: string) {
    await this.ownItem(customerId, id);
    await this.prisma.weddingChecklist.delete({ where: { id } });
    return { ok: true };
  }

  async saveVendor(customerId: string, businessId: string, note?: string) {
    const plan = await this.plan(customerId);
    const biz = await this.prisma.business.findFirst({ where: { id: businessId, status: 'APPROVED', deletedAt: null }, select: { id: true } });
    if (!biz) throw new NotFoundException('This listing is not available.');
    const count = await this.prisma.weddingPlanVendor.count({ where: { planId: plan.id } });
    if (count >= 100) throw new BadRequestException('You can save up to 100 vendors.');
    await this.prisma.weddingPlanVendor.upsert({
      where: { planId_businessId: { planId: plan.id, businessId } },
      create: { planId: plan.id, businessId, note: note ?? null },
      update: { note: note ?? null },
    });
    return { ok: true };
  }

  async removeVendor(customerId: string, businessId: string) {
    const plan = await this.plan(customerId);
    await this.prisma.weddingPlanVendor.deleteMany({ where: { planId: plan.id, businessId } });
    return { ok: true };
  }
}

@ApiTags('Wedding planner')
@Roles('CUSTOMER')
@Controller('planner')
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.planner.get(u.id);
  }

  @Put()
  @ApiZodBody(weddingPlanSchema)
  update(@CurrentUser() u: AuthUser, @ZBody(weddingPlanSchema) body: z.infer<typeof weddingPlanSchema>) {
    return this.planner.update(u.id, body);
  }

  @Put('categories')
  @ApiZodBody(categoriesSchema)
  categories(@CurrentUser() u: AuthUser, @ZBody(categoriesSchema) body: z.infer<typeof categoriesSchema>) {
    return this.planner.setCategories(u.id, body.categories);
  }

  @Post('checklist/suggested')
  suggested(@CurrentUser() u: AuthUser) {
    return this.planner.addSuggested(u.id);
  }

  @Post('checklist')
  @ApiZodBody(checklistItemSchema)
  addItem(@CurrentUser() u: AuthUser, @ZBody(checklistItemSchema) body: z.infer<typeof checklistItemSchema>) {
    return this.planner.addItem(u.id, body);
  }

  @Patch('checklist/:id')
  @ApiZodBody(checklistPatchSchema)
  updateItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(checklistPatchSchema) body: z.infer<typeof checklistPatchSchema>) {
    return this.planner.updateItem(u.id, id, body);
  }

  @Delete('checklist/:id')
  deleteItem(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.planner.deleteItem(u.id, id);
  }

  @Post('vendors')
  @ApiZodBody(savedVendorSchema)
  saveVendor(@CurrentUser() u: AuthUser, @ZBody(savedVendorSchema) body: z.infer<typeof savedVendorSchema>) {
    return this.planner.saveVendor(u.id, body.businessId, body.note);
  }

  @Delete('vendors/:businessId')
  removeVendor(@CurrentUser() u: AuthUser, @Param('businessId') businessId: string) {
    return this.planner.removeVendor(u.id, businessId);
  }
}

@Module({ controllers: [PlannerController], providers: [PlannerService] })
export class PlannerModule {}
