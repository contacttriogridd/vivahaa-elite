import { BadRequestException, ConflictException, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, Param, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Prisma } from '@prisma/client';
import { contactFormSchema } from '@vivahaa/shared';
import { z } from 'zod';
import { ClientInfo, CurrentUser, Public, RequirePermissions, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { slugify } from '../../common/crypto';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { ApiZodBody, ZBody } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { FilesService } from '../files/files.service';
import { escapeHtml, NotificationsService } from '../notifications/notifications.service';
import { UPLOAD } from '../profiles/profiles.controller';

/** Section content is structured JSON rendered by the web app as text (never as raw HTML). */
const sectionContent = z.record(z.unknown()).refine((v) => JSON.stringify(v).length <= 20_000, 'Section content is too large');
const pageSchema = z.object({
  slug: z.string().trim().max(80).optional(),
  title: z.string().trim().min(2).max(150),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  seoTitle: z.string().trim().max(70).optional().nullable(),
  seoDescription: z.string().trim().max(170).optional().nullable(),
  needsAdminReview: z.boolean().optional(),
});
const sectionSchema = z.object({
  type: z.string().trim().min(2).max(40),
  content: sectionContent,
  sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
  isVisible: z.boolean().optional(),
  needsAdminReview: z.boolean().optional(),
});
const faqSchema = z.object({
  question: z.string().trim().min(5).max(300),
  answer: z.string().trim().min(2).max(5000),
  category: z.string().trim().max(60).optional(),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
  isPublished: z.boolean().optional(),
  needsAdminReview: z.boolean().optional(),
});
const testimonialSchema = z.object({
  coupleNames: z.string().trim().min(2).max(120),
  story: z.string().trim().min(10).max(3000),
  city: z.string().trim().max(80).optional().nullable(),
  year: z.coerce.number().int().min(2000).max(2100).optional().nullable(),
  consentConfirmed: z.boolean().optional(),
  isPublished: z.boolean().optional(),
  source: z.string().trim().max(200).optional().nullable(),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
});

/** Settings that are safe to expose on the public site. Blank values are omitted rather than faked. */
const PUBLIC_SETTINGS = ['contact.supportEmail', 'contact.supportPhone', 'contact.whatsapp', 'contact.address', 'contact.serviceCities', 'social.instagram', 'social.facebook', 'social.youtube'] as const;

@Injectable()
export class CmsService {
  private readonly logger = new Logger('CMS');
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ── Public ────────────────────────────────────────────────────────────────

  /** A published page with its visible, reviewed sections. Sections still awaiting admin review are withheld. */
  async page(slug: string) {
    const page = await this.prisma.cMSPage.findFirst({
      where: { slug, status: 'PUBLISHED' },
      include: { sections: { where: { isVisible: true, needsAdminReview: false }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!page) throw new NotFoundException('Page not found');
    return {
      slug: page.slug,
      title: page.title,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription,
      updatedAt: page.updatedAt,
      sections: page.sections.map((s) => ({ key: s.key, type: s.type, content: s.content })),
    };
  }

  async faqs() {
    const rows = await this.prisma.fAQ.findMany({ where: { isPublished: true, needsAdminReview: false }, orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }], select: { id: true, question: true, answer: true, category: true } });
    const groups = new Map<string, typeof rows>();
    for (const r of rows) groups.set(r.category, [...(groups.get(r.category) ?? []), r]);
    return [...groups.entries()].map(([category, items]) => ({ category, items }));
  }

  /** Only stories the couple consented to share, published by an admin. */
  async testimonials() {
    const rows = await this.prisma.testimonial.findMany({ where: { isPublished: true, consentConfirmed: true }, orderBy: { sortOrder: 'asc' }, include: { photoFile: true } });
    return rows.map((t) => ({ id: t.id, coupleNames: t.coupleNames, story: t.story, city: t.city, year: t.year, photoUrl: this.files.urlFor(t.photoFile) }));
  }

  async site() {
    const entries = await Promise.all(PUBLIC_SETTINGS.map(async (k) => [k, await this.settings.get(k)] as const));
    const values = Object.fromEntries(entries.filter(([, v]) => !(v === '' || (Array.isArray(v) && (v as unknown[]).length === 0))));
    return { settings: values };
  }

  async contact(input: z.infer<typeof contactFormSchema>, meta: ClientMeta) {
    const row = await this.prisma.contactSubmission.create({ data: { name: input.name, email: input.email, phone: input.phone ?? null, subject: input.subject, message: input.message, ip: meta.ip } });
    const to = await this.settings.get('contact.supportEmail');
    if (to) {
      const text = `New contact form message\n\nFrom: ${input.name} <${input.email}>${input.phone ? `\nPhone: ${input.phone}` : ''}\nSubject: ${input.subject}\n\n${input.message}`;
      const html = `<p><strong>New contact form message</strong></p><p>From: ${escapeHtml(input.name)} &lt;${escapeHtml(input.email)}&gt;${input.phone ? `<br>Phone: ${escapeHtml(input.phone)}` : ''}<br>Subject: ${escapeHtml(input.subject)}</p><p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>`;
      await this.notifications.sendEmailNow(to, `[Contact] ${input.subject}`, text, html).catch((e) => this.logger.warn(`Contact email queued for retry: ${(e as Error).message}`));
    }
    return { ok: true, reference: row.id.slice(-8).toUpperCase() };
  }

  // ── Admin: pages and sections ─────────────────────────────────────────────

  async adminPages() {
    return this.prisma.cMSPage.findMany({
      orderBy: { slug: 'asc' },
      include: { _count: { select: { sections: true } }, sections: { where: { needsAdminReview: true }, select: { key: true } } },
    });
  }

  async adminPage(id: string) {
    const page = await this.prisma.cMSPage.findUnique({ where: { id }, include: { sections: { orderBy: { sortOrder: 'asc' } } } });
    if (!page) throw new NotFoundException('Page not found');
    return page;
  }

  async createPage(actor: AuthUser, input: z.infer<typeof pageSchema>, meta: ClientMeta) {
    const slug = slugify(input.slug || input.title);
    if (await this.prisma.cMSPage.findUnique({ where: { slug } })) throw new ConflictException({ message: 'A page with this address already exists.', fieldErrors: { slug: 'Already used' } });
    const page = await this.prisma.cMSPage.create({ data: { ...input, slug, status: input.status ?? 'DRAFT', updatedById: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'CMS_PAGE_CREATED', entityType: 'CMSPage', entityId: page.id, details: { slug }, ...meta });
    return page;
  }

  async updatePage(actor: AuthUser, id: string, input: Partial<z.infer<typeof pageSchema>>, meta: ClientMeta) {
    await this.adminPage(id);
    const { slug: _slug, ...data } = input;
    const page = await this.prisma.cMSPage.update({ where: { id }, data: { ...data, updatedById: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'CMS_PAGE_UPDATED', entityType: 'CMSPage', entityId: id, details: { fields: Object.keys(data) }, ...meta });
    return page;
  }

  async deletePage(actor: AuthUser, id: string, meta: ClientMeta) {
    const page = await this.adminPage(id);
    await this.prisma.cMSPage.delete({ where: { id } });
    await this.audit.log({ actorId: actor.id, action: 'CMS_PAGE_DELETED', entityType: 'CMSPage', entityId: id, details: { slug: page.slug }, ...meta });
    return { ok: true };
  }

  async upsertSection(actor: AuthUser, pageId: string, key: string, input: z.infer<typeof sectionSchema>, meta: ClientMeta) {
    await this.adminPage(pageId);
    const k = slugify(key);
    if (!k) throw new BadRequestException('Invalid section key');
    const content = input.content as Prisma.InputJsonValue;
    const section = await this.prisma.cMSSection.upsert({
      where: { pageId_key: { pageId, key: k } },
      // Saving a section from the editor counts as reviewing it unless the editor keeps the flag on.
      create: { pageId, key: k, type: input.type, content, sortOrder: input.sortOrder ?? 0, isVisible: input.isVisible ?? true, needsAdminReview: input.needsAdminReview ?? false },
      update: { type: input.type, content, sortOrder: input.sortOrder, isVisible: input.isVisible, needsAdminReview: input.needsAdminReview ?? false },
    });
    await this.prisma.cMSPage.update({ where: { id: pageId }, data: { updatedById: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'CMS_SECTION_SAVED', entityType: 'CMSSection', entityId: section.id, details: { pageId, key: k }, ...meta });
    return section;
  }

  async deleteSection(actor: AuthUser, pageId: string, key: string, meta: ClientMeta) {
    const s = await this.prisma.cMSSection.findUnique({ where: { pageId_key: { pageId, key } } });
    if (!s) throw new NotFoundException('Section not found');
    await this.prisma.cMSSection.delete({ where: { id: s.id } });
    await this.audit.log({ actorId: actor.id, action: 'CMS_SECTION_DELETED', entityType: 'CMSSection', entityId: s.id, details: { pageId, key }, ...meta });
    return { ok: true };
  }

  // ── Admin: FAQ ────────────────────────────────────────────────────────────

  adminFaqs() {
    return this.prisma.fAQ.findMany({ orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }] });
  }

  async createFaq(actor: AuthUser, input: z.infer<typeof faqSchema>, meta: ClientMeta) {
    const f = await this.prisma.fAQ.create({ data: { ...input, needsAdminReview: input.needsAdminReview ?? false } });
    await this.audit.log({ actorId: actor.id, action: 'FAQ_CREATED', entityType: 'FAQ', entityId: f.id, ...meta });
    return f;
  }

  async updateFaq(actor: AuthUser, id: string, input: Partial<z.infer<typeof faqSchema>>, meta: ClientMeta) {
    if (!(await this.prisma.fAQ.findUnique({ where: { id } }))) throw new NotFoundException('FAQ not found');
    const f = await this.prisma.fAQ.update({ where: { id }, data: { ...input, needsAdminReview: input.needsAdminReview ?? false } });
    await this.audit.log({ actorId: actor.id, action: 'FAQ_UPDATED', entityType: 'FAQ', entityId: id, ...meta });
    return f;
  }

  async deleteFaq(actor: AuthUser, id: string, meta: ClientMeta) {
    if (!(await this.prisma.fAQ.findUnique({ where: { id } }))) throw new NotFoundException('FAQ not found');
    await this.prisma.fAQ.delete({ where: { id } });
    await this.audit.log({ actorId: actor.id, action: 'FAQ_DELETED', entityType: 'FAQ', entityId: id, ...meta });
    return { ok: true };
  }

  // ── Admin: testimonials ───────────────────────────────────────────────────

  async adminTestimonials() {
    const rows = await this.prisma.testimonial.findMany({ orderBy: { sortOrder: 'asc' }, include: { photoFile: true } });
    return rows.map((t) => ({ ...t, photoFile: undefined, photoUrl: this.files.urlFor(t.photoFile) }));
  }

  private assertPublishable(next: { isPublished: boolean; consentConfirmed: boolean }) {
    if (next.isPublished && !next.consentConfirmed) {
      throw new BadRequestException({ message: 'Confirm that the couple consented to sharing their story before publishing.', fieldErrors: { consentConfirmed: 'Consent required to publish' } });
    }
  }

  async createTestimonial(actor: AuthUser, input: z.infer<typeof testimonialSchema>, meta: ClientMeta) {
    this.assertPublishable({ isPublished: !!input.isPublished, consentConfirmed: !!input.consentConfirmed });
    const t = await this.prisma.testimonial.create({ data: { ...input, needsAdminReview: false } });
    await this.audit.log({ actorId: actor.id, action: 'TESTIMONIAL_CREATED', entityType: 'Testimonial', entityId: t.id, ...meta });
    return t;
  }

  async updateTestimonial(actor: AuthUser, id: string, input: Partial<z.infer<typeof testimonialSchema>>, meta: ClientMeta) {
    const cur = await this.prisma.testimonial.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Testimonial not found');
    this.assertPublishable({ isPublished: input.isPublished ?? cur.isPublished, consentConfirmed: input.consentConfirmed ?? cur.consentConfirmed });
    const t = await this.prisma.testimonial.update({ where: { id }, data: { ...input, needsAdminReview: false } });
    await this.audit.log({ actorId: actor.id, action: input.isPublished === true && !cur.isPublished ? 'TESTIMONIAL_PUBLISHED' : 'TESTIMONIAL_UPDATED', entityType: 'Testimonial', entityId: id, ...meta });
    return t;
  }

  async testimonialPhoto(actor: AuthUser, id: string, blob: { buffer: Buffer; size: number; originalname?: string }, meta: ClientMeta) {
    const cur = await this.prisma.testimonial.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Testimonial not found');
    if (!cur.consentConfirmed) throw new BadRequestException('Record the couple’s consent before adding their photo.');
    const file = await this.files.store(actor.id, 'CMS_IMAGE', blob);
    await this.prisma.testimonial.update({ where: { id }, data: { photoFileId: file.id } });
    if (cur.photoFileId) await this.files.remove(cur.photoFileId);
    await this.audit.log({ actorId: actor.id, action: 'TESTIMONIAL_PHOTO_SET', entityType: 'Testimonial', entityId: id, ...meta });
    return { url: this.files.urlFor(file) };
  }

  async deleteTestimonial(actor: AuthUser, id: string, meta: ClientMeta) {
    const cur = await this.prisma.testimonial.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Testimonial not found');
    await this.prisma.testimonial.delete({ where: { id } });
    if (cur.photoFileId) await this.files.remove(cur.photoFileId);
    await this.audit.log({ actorId: actor.id, action: 'TESTIMONIAL_DELETED', entityType: 'Testimonial', entityId: id, ...meta });
    return { ok: true };
  }

  /** Uploads a public image for use inside page sections. */
  async uploadImage(actor: AuthUser, blob: { buffer: Buffer; size: number; originalname?: string }) {
    const file = await this.files.store(actor.id, 'CMS_IMAGE', blob);
    return { fileId: file.id, url: this.files.urlFor(file) };
  }
}

@ApiTags('Content (public)')
@Public()
@Controller('cms')
export class CmsPublicController {
  constructor(private readonly cms: CmsService) {}

  @Get('pages/:slug')
  page(@Param('slug') slug: string) {
    return this.cms.page(slug);
  }

  @Get('faqs')
  faqs() {
    return this.cms.faqs();
  }

  @Get('testimonials')
  testimonials() {
    return this.cms.testimonials();
  }

  @Get('site')
  site() {
    return this.cms.site();
  }

  @Post('contact')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiZodBody(contactFormSchema)
  contact(@ZBody(contactFormSchema) body: z.infer<typeof contactFormSchema>, @ClientInfo() meta: ClientMeta) {
    return this.cms.contact(body, meta);
  }
}

type Blob = { buffer: Buffer; size: number; originalname?: string } | undefined;
const need = (f: Blob) => {
  if (!f) throw new BadRequestException({ message: 'Choose a file to upload.', fieldErrors: { file: 'No file received' } });
  return f;
};

@ApiTags('Admin: content')
@Roles('STAFF')
@RequirePermissions('CONTENT')
@Controller('admin/cms')
export class AdminCmsController {
  constructor(private readonly cms: CmsService) {}

  @Get('pages')
  pages() {
    return this.cms.adminPages();
  }

  @Get('pages/:id')
  page(@Param('id') id: string) {
    return this.cms.adminPage(id);
  }

  @Post('pages')
  @ApiZodBody(pageSchema)
  createPage(@CurrentUser() u: AuthUser, @ZBody(pageSchema) b: z.infer<typeof pageSchema>, @ClientInfo() m: ClientMeta) {
    return this.cms.createPage(u, b, m);
  }

  @Patch('pages/:id')
  @ApiZodBody(pageSchema.partial())
  updatePage(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(pageSchema.partial()) b: Partial<z.infer<typeof pageSchema>>, @ClientInfo() m: ClientMeta) {
    return this.cms.updatePage(u, id, b, m);
  }

  @Delete('pages/:id')
  deletePage(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() m: ClientMeta) {
    return this.cms.deletePage(u, id, m);
  }

  @Put('pages/:id/sections/:key')
  @ApiZodBody(sectionSchema)
  section(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('key') key: string, @ZBody(sectionSchema) b: z.infer<typeof sectionSchema>, @ClientInfo() m: ClientMeta) {
    return this.cms.upsertSection(u, id, key, b, m);
  }

  @Delete('pages/:id/sections/:key')
  deleteSection(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('key') key: string, @ClientInfo() m: ClientMeta) {
    return this.cms.deleteSection(u, id, key, m);
  }

  @Post('images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  image(@CurrentUser() u: AuthUser, @UploadedFile() f: Blob) {
    return this.cms.uploadImage(u, need(f));
  }

  @Get('faqs')
  faqs() {
    return this.cms.adminFaqs();
  }

  @Post('faqs')
  @ApiZodBody(faqSchema)
  createFaq(@CurrentUser() u: AuthUser, @ZBody(faqSchema) b: z.infer<typeof faqSchema>, @ClientInfo() m: ClientMeta) {
    return this.cms.createFaq(u, b, m);
  }

  @Patch('faqs/:id')
  @ApiZodBody(faqSchema.partial())
  updateFaq(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(faqSchema.partial()) b: Partial<z.infer<typeof faqSchema>>, @ClientInfo() m: ClientMeta) {
    return this.cms.updateFaq(u, id, b, m);
  }

  @Delete('faqs/:id')
  deleteFaq(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() m: ClientMeta) {
    return this.cms.deleteFaq(u, id, m);
  }

  @Get('testimonials')
  testimonials() {
    return this.cms.adminTestimonials();
  }

  @Post('testimonials')
  @ApiZodBody(testimonialSchema)
  createTestimonial(@CurrentUser() u: AuthUser, @ZBody(testimonialSchema) b: z.infer<typeof testimonialSchema>, @ClientInfo() m: ClientMeta) {
    return this.cms.createTestimonial(u, b, m);
  }

  @Patch('testimonials/:id')
  @ApiZodBody(testimonialSchema.partial())
  updateTestimonial(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(testimonialSchema.partial()) b: Partial<z.infer<typeof testimonialSchema>>, @ClientInfo() m: ClientMeta) {
    return this.cms.updateTestimonial(u, id, b, m);
  }

  @Post('testimonials/:id/photo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  testimonialPhoto(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() f: Blob, @ClientInfo() m: ClientMeta) {
    return this.cms.testimonialPhoto(u, id, need(f), m);
  }

  @Delete('testimonials/:id')
  deleteTestimonial(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() m: ClientMeta) {
    return this.cms.deleteTestimonial(u, id, m);
  }
}

@Module({ controllers: [CmsPublicController, AdminCmsController], providers: [CmsService] })
export class CmsModule {}
