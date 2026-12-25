import { BadRequestException, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { COURIERS, emailSchema, indianMobileSchema, PERMISSION_LABELS, PERMISSION_PRESETS, PERMISSIONS, type Permission } from '@vivahaa/shared';
import { z } from 'zod';
import { ClientInfo, CurrentUser, RequirePermissions, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { SETTING_DEFAULTS, SettingsService, type SettingKey } from '../../common/settings.service';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { SessionCache } from '../auth/session-cache';
import { NotificationsService } from '../notifications/notifications.service';
import { reasonBody } from './admin-people';

const permissionList = z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length);
const createStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: emailSchema,
  mobile: indianMobileSchema.optional(),
  employeeCode: z.string().trim().toUpperCase().min(2).max(20),
  designation: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  preset: z.string().max(40).optional(),
  permissions: permissionList.default([]),
});
const permissionsSchema = z.object({ permissions: permissionList, preset: z.string().max(40).optional(), reason: z.string().trim().min(3).max(500) });
const settingSchema = z.object({ value: z.unknown(), reason: z.string().trim().min(3).max(500) });
const auditQuery = pageQuerySchema.extend({ entityType: z.string().max(60).optional(), entityId: z.string().max(60).optional(), actorId: z.string().max(60).optional() });
const giftSchema = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(500).optional(), isActive: z.boolean().optional(), sortOrder: z.coerce.number().int().min(0).max(1000).optional() });
const dispatchSchema = z.object({
  giftId: z.string().min(1),
  recipient: z.string().trim().min(1).max(60).describe('Profile code or user id of the customer'),
  shippingAddress: z.string().trim().min(10).max(500),
  note: z.string().trim().max(500).optional(),
});
const dispatchUpdateSchema = z.object({
  status: z.enum(['PENDING', 'DISPATCHED', 'DELIVERED', 'CANCELLED']).optional(),
  courier: z.enum(COURIERS).optional(),
  trackingNumber: z.string().trim().max(60).optional(),
  note: z.string().trim().max(500).optional(),
});

/** Settings whose value type must match the default's (number, boolean, string or string/number array). */
function validateSettingValue(key: SettingKey, value: unknown): Prisma.InputJsonValue {
  const def = SETTING_DEFAULTS[key] as unknown;
  const bad = () => new BadRequestException({ message: `Invalid value for ${key}.`, fieldErrors: { value: 'Wrong type' } });
  if (typeof def === 'number') {
    const n = typeof value === 'string' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1_000_000) throw bad();
    return n;
  }
  if (typeof def === 'boolean') {
    if (typeof value !== 'boolean') throw bad();
    return value;
  }
  if (typeof def === 'string') {
    if (typeof value !== 'string' || value.length > 2000) throw bad();
    if (key === 'billing.sellerGstin' && value && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) throw new BadRequestException({ message: 'Enter a valid 15-character GSTIN.', fieldErrors: { value: 'Invalid GSTIN' } });
    if (key === 'contact.supportEmail' && value && !emailSchema.safeParse(value).success) throw new BadRequestException({ message: 'Enter a valid email address.', fieldErrors: { value: 'Invalid email' } });
    return value.trim();
  }
  if (Array.isArray(def)) {
    if (!Array.isArray(value) || value.length > 50) throw bad();
    const kind = typeof def[0];
    if (!value.every((v) => typeof v === kind && (kind !== 'string' || (v as string).length <= 100))) throw bad();
    return value as Prisma.InputJsonValue;
  }
  throw bad();
}

@Injectable()
export class AdminSystemService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly sessions: SessionCache,
    private readonly notifications: NotificationsService,
  ) {}

  // ── Staff (super admin only) ──────────────────────────────────────────────

  async staff() {
    const rows = await this.prisma.user.findMany({
      where: { role: { in: ['STAFF', 'SUPER_ADMIN'] }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, fullName: true, email: true, mobile: true, role: true, status: true, lastLoginAt: true, createdAt: true,
        staffProfile: true,
        staffPermissions: { select: { permission: true } },
      },
    });
    return {
      staff: rows.map((r) => ({ ...r, permissions: r.role === 'SUPER_ADMIN' ? [...PERMISSIONS] : r.staffPermissions.map((p) => p.permission), staffPermissions: undefined })),
      permissions: PERMISSIONS.map((p) => ({ key: p, label: PERMISSION_LABELS[p] })),
      presets: PERMISSION_PRESETS,
    };
  }

  /**
   * Creates a staff account. Staff accounts are only ever created here, by a super admin; no public
   * registration path can produce one. The new member of staff sets a password with "Forgot password".
   */
  async createStaff(actor: AuthUser, input: z.infer<typeof createStaffSchema>, meta: ClientMeta) {
    const perms = this.resolvePermissions(input.permissions, input.preset);
    if (await this.prisma.user.findUnique({ where: { email: input.email } })) throw new ConflictException({ message: 'An account with this email already exists.', fieldErrors: { email: 'Already registered' } });
    if (input.mobile && (await this.prisma.user.findUnique({ where: { mobile: input.mobile } }))) throw new ConflictException({ message: 'An account with this mobile number already exists.', fieldErrors: { mobile: 'Already registered' } });
    if (await this.prisma.staffProfile.findUnique({ where: { employeeCode: input.employeeCode } })) throw new ConflictException({ message: 'This employee code is already used.', fieldErrors: { employeeCode: 'Already used' } });
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: input.email,
          mobile: input.mobile,
          fullName: input.fullName,
          role: 'STAFF',
          staffProfile: { create: { employeeCode: input.employeeCode, designation: input.designation, department: input.department, preset: input.preset ?? null } },
        },
      });
      if (perms.length) await tx.staffPermission.createMany({ data: perms.map((permission) => ({ userId: u.id, permission, grantedById: actor.id })) });
      await this.audit.log({ actorId: actor.id, action: 'STAFF_CREATED', entityType: 'User', entityId: u.id, details: { email: input.email, permissions: perms }, ...meta }, tx);
      return u;
    });
    await this.notifications.notify(user.id, 'SYSTEM', {
      title: 'Your Vivahaa Elite staff account',
      body: 'A staff account has been created for you. To sign in, open the sign-in page, choose "Forgot password" and set your password using the code sent to this email.',
      forceChannels: ['EMAIL', 'IN_APP'],
    });
    return { id: user.id };
  }

  private resolvePermissions(perms: Permission[], preset?: string): Permission[] {
    if (preset && !PERMISSION_PRESETS[preset]) throw new BadRequestException({ message: 'Unknown permission preset.', fieldErrors: { preset: 'Unknown' } });
    return [...new Set([...(preset ? PERMISSION_PRESETS[preset].permissions : []), ...perms])];
  }

  private async staffTarget(actor: AuthUser, id: string) {
    if (id === actor.id) throw new ForbiddenException('You cannot change your own staff access.');
    const u = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!u || u.role !== 'STAFF') throw new NotFoundException('Staff member not found. Super admin accounts are managed from the server.');
    return u;
  }

  async setPermissions(actor: AuthUser, id: string, input: z.infer<typeof permissionsSchema>, meta: ClientMeta) {
    await this.staffTarget(actor, id);
    const perms = this.resolvePermissions(input.permissions, input.preset);
    const before = (await this.prisma.staffPermission.findMany({ where: { userId: id }, select: { permission: true } })).map((p) => p.permission);
    await this.prisma.$transaction(async (tx) => {
      await tx.staffPermission.deleteMany({ where: { userId: id, permission: { notIn: perms } } });
      for (const permission of perms) {
        await tx.staffPermission.upsert({ where: { userId_permission: { userId: id, permission } }, create: { userId: id, permission, grantedById: actor.id }, update: {} });
      }
      if (input.preset !== undefined) await tx.staffProfile.updateMany({ where: { userId: id }, data: { preset: input.preset || null } });
      await this.audit.log({ actorId: actor.id, action: 'STAFF_PERMISSIONS_CHANGED', entityType: 'User', entityId: id, reason: input.reason, details: { before, after: perms }, ...meta }, tx);
    });
    this.sessions.invalidateUser(id);
    return { permissions: perms };
  }

  async setStaffStatus(actor: AuthUser, id: string, to: 'ACTIVE' | 'SUSPENDED', reason: string, meta: ClientMeta) {
    const u = await this.staffTarget(actor, id);
    if (u.status === to) return { ok: true };
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status: to, suspendedReason: to === 'SUSPENDED' ? reason : null } });
      if (to === 'SUSPENDED') await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'STAFF_DEACTIVATED' } });
      await this.audit.log({ actorId: actor.id, action: to === 'SUSPENDED' ? 'STAFF_DEACTIVATED' : 'STAFF_REACTIVATED', entityType: 'User', entityId: id, reason, ...meta }, tx);
    });
    this.sessions.invalidateUser(id);
    return { ok: true };
  }

  // ── Audit log ─────────────────────────────────────────────────────────────

  async auditLog(q: z.infer<typeof auditQuery>) {
    const where: Prisma.AdminAuditLogWhereInput = {
      ...(q.q ? { action: { contains: q.q.toUpperCase() } } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize), include: { actor: { select: { fullName: true, role: true } } } }),
      this.prisma.adminAuditLog.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  async allSettings() {
    const rows = await this.prisma.platformSetting.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return (Object.keys(SETTING_DEFAULTS) as SettingKey[]).map((key) => {
      const row = byKey.get(key);
      const value = row?.value ?? SETTING_DEFAULTS[key];
      const isBlank = value === '' || (Array.isArray(value) && value.length === 0);
      return { key, value, default: SETTING_DEFAULTS[key], description: row?.description ?? null, needsAdminReview: row?.needsAdminReview ?? isBlank, updatedAt: row?.updatedAt ?? null };
    });
  }

  async updateSetting(actor: AuthUser, key: string, input: z.infer<typeof settingSchema>, meta: ClientMeta) {
    if (!(key in SETTING_DEFAULTS)) throw new NotFoundException('Unknown setting');
    const value = validateSettingValue(key as SettingKey, input.value);
    const before = await this.settings.get(key as SettingKey);
    await this.settings.set(key, value, actor.id);
    await this.audit.log({ actorId: actor.id, action: 'SETTING_CHANGED', entityType: 'PlatformSetting', entityId: key, reason: input.reason, details: { before: before as Prisma.InputJsonValue, after: value }, ...meta });
    return { key, value };
  }

  // ── Gifts ─────────────────────────────────────────────────────────────────

  async gifts() {
    const [catalog, counts] = await Promise.all([
      this.prisma.giftCatalogItem.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.giftDispatch.groupBy({ by: ['status'], _count: true }),
    ]);
    return { catalog, couriers: COURIERS, dispatchCounts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
  }

  async createGift(actor: AuthUser, input: z.infer<typeof giftSchema>, meta: ClientMeta) {
    const g = await this.prisma.giftCatalogItem.create({ data: input });
    await this.audit.log({ actorId: actor.id, action: 'GIFT_CREATED', entityType: 'GiftCatalogItem', entityId: g.id, ...meta });
    return g;
  }

  async updateGift(actor: AuthUser, id: string, input: Partial<z.infer<typeof giftSchema>>, meta: ClientMeta) {
    if (!(await this.prisma.giftCatalogItem.findUnique({ where: { id } }))) throw new NotFoundException('Gift not found');
    const g = await this.prisma.giftCatalogItem.update({ where: { id }, data: input });
    await this.audit.log({ actorId: actor.id, action: 'GIFT_UPDATED', entityType: 'GiftCatalogItem', entityId: id, ...meta });
    return g;
  }

  async dispatches(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.GiftDispatchWhereInput = q.status ? { status: q.status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.giftDispatch.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize), include: { gift: { select: { name: true } }, recipient: { select: { id: true, fullName: true, profile: { select: { profileCode: true } } } } } }),
      this.prisma.giftDispatch.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  async createDispatch(actor: AuthUser, input: z.infer<typeof dispatchSchema>, meta: ClientMeta) {
    const gift = await this.prisma.giftCatalogItem.findFirst({ where: { id: input.giftId, isActive: true } });
    if (!gift) throw new BadRequestException({ message: 'Choose an active gift.', fieldErrors: { giftId: 'Not available' } });
    const recipient = await this.prisma.user.findFirst({
      where: { role: 'CUSTOMER', deletedAt: null, OR: [{ id: input.recipient }, { profile: { profileCode: input.recipient.toUpperCase() } }] },
      select: { id: true },
    });
    if (!recipient) throw new BadRequestException({ message: 'No customer found with that profile code.', fieldErrors: { recipient: 'Not found' } });
    const d = await this.prisma.giftDispatch.create({ data: { giftId: gift.id, recipientUserId: recipient.id, shippingAddress: input.shippingAddress, note: input.note ?? null, createdById: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'GIFT_DISPATCH_CREATED', entityType: 'GiftDispatch', entityId: d.id, details: { gift: gift.name }, ...meta });
    return d;
  }

  async updateDispatch(actor: AuthUser, id: string, input: z.infer<typeof dispatchUpdateSchema>, meta: ClientMeta) {
    const d = await this.prisma.giftDispatch.findUnique({ where: { id }, include: { gift: true } });
    if (!d) throw new NotFoundException('Dispatch not found');
    const flow: Record<string, string[]> = { PENDING: ['DISPATCHED', 'CANCELLED'], DISPATCHED: ['DELIVERED', 'CANCELLED'], DELIVERED: [], CANCELLED: [] };
    if (input.status && input.status !== d.status && !flow[d.status].includes(input.status)) throw new BadRequestException({ message: `A ${d.status.toLowerCase()} dispatch cannot become ${input.status.toLowerCase()}.`, code: 'INVALID_TRANSITION' });
    const courier = input.courier ?? d.courier;
    const tracking = input.trackingNumber ?? d.trackingNumber;
    if (input.status === 'DISPATCHED' && (!courier || !tracking)) throw new BadRequestException({ message: 'Add the courier and tracking number before marking as dispatched.', fieldErrors: { trackingNumber: 'Required' } });
    const updated = await this.prisma.giftDispatch.update({
      where: { id },
      data: {
        status: input.status,
        courier: input.courier,
        trackingNumber: input.trackingNumber,
        note: input.note,
        ...(input.status === 'DISPATCHED' ? { dispatchedAt: new Date() } : {}),
        ...(input.status === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
      },
    });
    await this.audit.log({ actorId: actor.id, action: 'GIFT_DISPATCH_UPDATED', entityType: 'GiftDispatch', entityId: id, details: { from: d.status, to: input.status ?? d.status }, ...meta });
    if (input.status === 'DISPATCHED') {
      await this.notifications.notify(d.recipientUserId, 'SYSTEM', { title: 'A gift is on its way', body: `Your ${d.gift.name} has been sent via ${courier}. Tracking number: ${tracking}.` });
    }
    return updated;
  }
}

@ApiTags('Admin: staff')
@Roles('SUPER_ADMIN')
@Controller('admin/staff')
export class AdminStaffController {
  constructor(private readonly svc: AdminSystemService) {}

  @Get()
  list() {
    return this.svc.staff();
  }

  @Post()
  @ApiZodBody(createStaffSchema)
  create(@CurrentUser() u: AuthUser, @ZBody(createStaffSchema) b: z.infer<typeof createStaffSchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.createStaff(u, b, meta);
  }

  @Put(':id/permissions')
  @ApiZodBody(permissionsSchema)
  permissions(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(permissionsSchema) b: z.infer<typeof permissionsSchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.setPermissions(u, id, b, meta);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiZodBody(reasonBody)
  deactivate(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonBody) b: z.infer<typeof reasonBody>, @ClientInfo() meta: ClientMeta) {
    return this.svc.setStaffStatus(u, id, 'SUSPENDED', b.reason, meta);
  }

  @Post(':id/activate')
  @HttpCode(200)
  @ApiZodBody(reasonBody)
  activate(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonBody) b: z.infer<typeof reasonBody>, @ClientInfo() meta: ClientMeta) {
    return this.svc.setStaffStatus(u, id, 'ACTIVE', b.reason, meta);
  }
}

@ApiTags('Admin: audit')
@Roles('STAFF')
@RequirePermissions('AUDIT')
@Controller('admin/audit')
export class AdminAuditController {
  constructor(private readonly svc: AdminSystemService) {}

  @Get()
  @ApiZodQuery(auditQuery)
  list(@ZQuery(auditQuery) q: z.infer<typeof auditQuery>) {
    return this.svc.auditLog(q);
  }
}

@ApiTags('Admin: settings')
@Roles('STAFF')
@RequirePermissions('SETTINGS')
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly svc: AdminSystemService) {}

  @Get()
  list() {
    return this.svc.allSettings();
  }

  @Put(':key')
  @ApiZodBody(settingSchema)
  update(@CurrentUser() u: AuthUser, @Param('key') key: string, @ZBody(settingSchema) b: z.infer<typeof settingSchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.updateSetting(u, key, b, meta);
  }
}

@ApiTags('Admin: gifts')
@Roles('STAFF')
@RequirePermissions('GIFTS')
@Controller('admin/gifts')
export class AdminGiftsController {
  constructor(private readonly svc: AdminSystemService) {}

  @Get()
  catalog() {
    return this.svc.gifts();
  }

  @Post()
  @ApiZodBody(giftSchema)
  create(@CurrentUser() u: AuthUser, @ZBody(giftSchema) b: z.infer<typeof giftSchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.createGift(u, b, meta);
  }

  @Patch(':id')
  @ApiZodBody(giftSchema.partial())
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(giftSchema.partial()) b: Partial<z.infer<typeof giftSchema>>, @ClientInfo() meta: ClientMeta) {
    return this.svc.updateGift(u, id, b, meta);
  }

  @Get('dispatches')
  @ApiZodQuery(pageQuerySchema)
  dispatches(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.dispatches(q);
  }

  @Post('dispatches')
  @ApiZodBody(dispatchSchema)
  dispatch(@CurrentUser() u: AuthUser, @ZBody(dispatchSchema) b: z.infer<typeof dispatchSchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.createDispatch(u, b, meta);
  }

  @Patch('dispatches/:id')
  @ApiZodBody(dispatchUpdateSchema)
  updateDispatch(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(dispatchUpdateSchema) b: z.infer<typeof dispatchUpdateSchema>, @ClientInfo() meta: ClientMeta) {
    return this.svc.updateDispatch(u, id, b, meta);
  }
}
