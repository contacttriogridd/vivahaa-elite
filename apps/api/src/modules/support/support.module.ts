import { BadRequestException, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { supportTicketSchema } from '@vivahaa/shared';
import { z } from 'zod';
import { ClientInfo, CurrentUser, RequirePermissions, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { referenceNumber } from '../../common/crypto';
import { pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

const replySchema = z.object({ body: z.string().trim().min(1).max(5000) });
const staffReplySchema = replySchema.extend({ isInternal: z.boolean().default(false) });
const ticketUpdateSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'AWAITING_USER', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  assignedToId: z.string().nullable().optional(),
});
const contactUpdateSchema = z.object({ status: z.enum(['NEW', 'IN_PROGRESS', 'RESOLVED', 'SPAM']) });
const MAX_OPEN_TICKETS = 10;

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private homeFor(role: string) {
    return role === 'VENDOR' ? '/vendor/support' : role === 'DEALER' ? '/dealer/support' : '/customer/support';
  }

  // ── Requesters ────────────────────────────────────────────────────────────

  async create(user: AuthUser, input: z.infer<typeof supportTicketSchema>) {
    const open = await this.prisma.supportTicket.count({ where: { userId: user.id, status: { in: ['OPEN', 'IN_PROGRESS', 'AWAITING_USER'] } } });
    if (open >= MAX_OPEN_TICKETS) throw new BadRequestException('You have several open requests. Please reply on an existing one, or wait for us to resolve them.');
    const ticket = await this.prisma.supportTicket.create({
      data: {
        ticketNumber: referenceNumber('TKT'),
        userId: user.id,
        category: input.category,
        subject: input.subject,
        priority: input.category === 'SAFETY' ? 'HIGH' : 'NORMAL',
        messages: { create: { authorId: user.id, body: input.message } },
      },
    });
    await this.notifications.notify(user.id, 'SUPPORT_UPDATE', { title: `Request ${ticket.ticketNumber} received`, body: 'Our team will reply here. You will be notified when they do.', link: `${this.homeFor(user.role)}/${ticket.id}` });
    return ticket;
  }

  async mine(user: AuthUser, q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.SupportTicketWhereInput = { userId: user.id, ...(q.status ? { status: q.status as Prisma.EnumTicketStatusFilter['equals'] } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.supportTicket.findMany({ where, orderBy: { updatedAt: 'desc' }, ...skipTake(q.page, q.pageSize), select: { id: true, ticketNumber: true, category: true, subject: true, status: true, createdAt: true, updatedAt: true } }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  async get(user: AuthUser, id: string) {
    const t = await this.prisma.supportTicket.findFirst({
      where: { id, userId: user.id },
      include: { messages: { where: { isInternal: false }, orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, role: true, fullName: true } } } } },
    });
    if (!t) throw new NotFoundException('Request not found');
    return {
      ...t,
      assignedToId: undefined,
      messages: t.messages.map((m) => ({ id: m.id, body: m.body, createdAt: m.createdAt, fromSupport: m.author.id !== user.id, author: m.author.id === user.id ? 'You' : 'Vivahaa Elite support' })),
    };
  }

  async reply(user: AuthUser, id: string, body: string) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, userId: user.id } });
    if (!t) throw new NotFoundException('Request not found');
    if (t.status === 'CLOSED') throw new BadRequestException('This request is closed. Please open a new one.');
    await this.prisma.$transaction([
      this.prisma.supportMessage.create({ data: { ticketId: id, authorId: user.id, body } }),
      this.prisma.supportTicket.update({ where: { id }, data: { status: 'OPEN' } }),
    ]);
    return { ok: true };
  }

  async close(user: AuthUser, id: string) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, userId: user.id } });
    if (!t) throw new NotFoundException('Request not found');
    await this.prisma.supportTicket.update({ where: { id }, data: { status: 'CLOSED' } });
    return { ok: true };
  }

  // ── Staff ─────────────────────────────────────────────────────────────────

  async adminList(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.SupportTicketWhereInput = {
      ...(q.status ? { status: q.status as Prisma.EnumTicketStatusFilter['equals'] } : { status: { in: ['OPEN', 'IN_PROGRESS', 'AWAITING_USER'] } }),
      ...(q.q ? { OR: [{ ticketNumber: { equals: q.q.toUpperCase() } }, { subject: { contains: q.q, mode: 'insensitive' } }, { user: { fullName: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        orderBy: [{ updatedAt: 'asc' }],
        ...skipTake(q.page, q.pageSize),
        include: { user: { select: { id: true, fullName: true, role: true } }, assignedTo: { select: { id: true, fullName: true } }, _count: { select: { messages: true } } },
      }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  async adminGet(actor: AuthUser, id: string, meta: ClientMeta) {
    const t = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, fullName: true, email: true, mobile: true, role: true, status: true } },
        assignedTo: { select: { id: true, fullName: true } },
        messages: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, fullName: true, role: true } } } },
      },
    });
    if (!t) throw new NotFoundException('Ticket not found');
    await this.audit.log({ actorId: actor.id, action: 'VIEWED_TICKET', entityType: 'SupportTicket', entityId: id, ...meta });
    return t;
  }

  async adminReply(actor: AuthUser, id: string, input: z.infer<typeof staffReplySchema>) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { user: { select: { role: true } } } });
    if (!t) throw new NotFoundException('Ticket not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.supportMessage.create({ data: { ticketId: id, authorId: actor.id, body: input.body, isInternal: input.isInternal } });
      if (!input.isInternal) {
        await tx.supportTicket.update({ where: { id }, data: { status: 'AWAITING_USER', assignedToId: t.assignedToId ?? actor.id } });
        await this.notifications.notify(t.userId, 'SUPPORT_UPDATE', { title: `Reply on ${t.ticketNumber}`, body: 'Our support team replied to your request.', link: `${this.homeFor(t.user.role)}/${id}` }, tx);
      }
    });
    return { ok: true };
  }

  async adminUpdate(actor: AuthUser, id: string, input: z.infer<typeof ticketUpdateSchema>, meta: ClientMeta) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ticket not found');
    if (input.assignedToId) {
      const staff = await this.prisma.user.findFirst({ where: { id: input.assignedToId, role: { in: ['STAFF', 'SUPER_ADMIN'] }, status: 'ACTIVE' } });
      if (!staff) throw new BadRequestException({ message: 'Assign the ticket to an active staff member.', fieldErrors: { assignedToId: 'Not a staff member' } });
    }
    await this.prisma.supportTicket.update({ where: { id }, data: input });
    await this.audit.log({ actorId: actor.id, action: 'TICKET_UPDATED', entityType: 'SupportTicket', entityId: id, details: { ...input, previousStatus: t.status }, ...meta });
    return { ok: true };
  }

  async contactSubmissions(q: z.infer<typeof pageQuerySchema>) {
    const where: Prisma.ContactSubmissionWhereInput = q.status ? { status: q.status } : { status: { in: ['NEW', 'IN_PROGRESS'] } };
    const [rows, total] = await Promise.all([
      this.prisma.contactSubmission.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize) }),
      this.prisma.contactSubmission.count({ where }),
    ]);
    return paginate(rows, total, q.page, q.pageSize);
  }

  async updateContact(actor: AuthUser, id: string, status: string, meta: ClientMeta) {
    if (!(await this.prisma.contactSubmission.findUnique({ where: { id } }))) throw new NotFoundException('Message not found');
    await this.prisma.contactSubmission.update({ where: { id }, data: { status } });
    await this.audit.log({ actorId: actor.id, action: 'CONTACT_MESSAGE_UPDATED', entityType: 'ContactSubmission', entityId: id, details: { status }, ...meta });
    return { ok: true };
  }
}

@ApiTags('Support')
@Roles('CUSTOMER', 'VENDOR', 'DEALER')
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly svc: SupportService) {}

  @Post()
  @ApiZodBody(supportTicketSchema)
  create(@CurrentUser() u: AuthUser, @ZBody(supportTicketSchema) b: z.infer<typeof supportTicketSchema>) {
    return this.svc.create(u, b);
  }

  @Get()
  @ApiZodQuery(pageQuerySchema)
  list(@CurrentUser() u: AuthUser, @ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.mine(u, q);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.get(u, id);
  }

  @Post(':id/messages')
  @ApiZodBody(replySchema)
  reply(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(replySchema) b: z.infer<typeof replySchema>) {
    return this.svc.reply(u, id, b.body);
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.close(u, id);
  }
}

@ApiTags('Admin: support')
@Roles('STAFF')
@RequirePermissions('SUPPORT')
@Controller('admin/support')
export class AdminSupportController {
  constructor(private readonly svc: SupportService) {}

  @Get('tickets')
  @ApiZodQuery(pageQuerySchema)
  list(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.adminList(q);
  }

  @Get('tickets/:id')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string, @ClientInfo() m: ClientMeta) {
    return this.svc.adminGet(u, id, m);
  }

  @Post('tickets/:id/messages')
  @ApiZodBody(staffReplySchema)
  reply(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(staffReplySchema) b: z.infer<typeof staffReplySchema>) {
    return this.svc.adminReply(u, id, b);
  }

  @Patch('tickets/:id')
  @ApiZodBody(ticketUpdateSchema)
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(ticketUpdateSchema) b: z.infer<typeof ticketUpdateSchema>, @ClientInfo() m: ClientMeta) {
    return this.svc.adminUpdate(u, id, b, m);
  }

  @Get('contact-messages')
  @ApiZodQuery(pageQuerySchema)
  contacts(@ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.svc.contactSubmissions(q);
  }

  @Patch('contact-messages/:id')
  @ApiZodBody(contactUpdateSchema)
  contact(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(contactUpdateSchema) b: z.infer<typeof contactUpdateSchema>, @ClientInfo() m: ClientMeta) {
    return this.svc.updateContact(u, id, b.status, m);
  }
}

@Module({ controllers: [SupportController, AdminSupportController], providers: [SupportService] })
export class SupportModule {}
