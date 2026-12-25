import { BadRequestException, Controller, Get, Injectable, Module, NotFoundException, Param, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { z } from 'zod';
import { ClientInfo, CurrentUser, RequirePermissions, Roles, type AuthUser, type ClientMeta } from '../../common/decorators';
import { header, renderPdf, table } from '../../common/pdf';
import { PrismaService } from '../../common/prisma.service';
import { formatDateOnly } from '../../common/time';
import { ApiZodQuery, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';

type Cell = string | number | Date | null;
interface ReportColumn {
  key: string;
  label: string;
  /** Relative width used for PDF layout. */
  weight: number;
  kind?: 'money' | 'date' | 'text' | 'number';
}
interface ReportData {
  title: string;
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  summary: [string, string][];
}

const REPORT_TYPES = ['registrations', 'subscriptions', 'payments', 'bookings', 'businesses', 'commissions'] as const;
type ReportType = (typeof REPORT_TYPES)[number];

const reportQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z.string().max(40).optional(),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});
type ReportQuery = z.infer<typeof reportQuery>;

const MAX_ROWS = 50_000;
const MAX_PDF_ROWS = 2_000;

const money = (n: number) => `Rs. ${n.toLocaleString('en-IN')}`;
const dateText = (d: Date | null) => (d ? formatDateOnly(d) : '');

/** Neutralises spreadsheet formulas in exported text (CSV/Excel injection). */
const safeText = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

function toText(v: Cell, kind?: ReportColumn['kind']): string {
  if (v == null) return '';
  if (v instanceof Date) return dateText(v);
  if (kind === 'money' && typeof v === 'number') return money(v);
  return safeText(String(v));
}

export function toCsv(data: ReportData): string {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [data.columns.map((c) => esc(c.label)).join(',')];
  for (const r of data.rows) {
    lines.push(data.columns.map((c) => {
      const v = r[c.key];
      // Keep numbers machine-readable in CSV; dates as yyyy-mm-dd.
      if (typeof v === 'number') return String(v);
      return esc(toText(v, c.kind));
    }).join(','));
  }
  return '﻿' + lines.join('\r\n');
}

/**
 * Aggregated exports for staff with the Reports permission. Exports deliberately leave out contact
 * details (email, mobile) and private profile fields; every export is written to the audit log.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private range(q: ReportQuery, field = 'createdAt') {
    if (!q.from && !q.to) return {};
    const to = q.to ? new Date(q.to.getTime() + 86_399_999) : undefined;
    return { [field]: { gte: q.from, lte: to } };
  }

  async build(type: ReportType, q: ReportQuery): Promise<ReportData> {
    switch (type) {
      case 'registrations': {
        const rows = await this.prisma.user.findMany({
          where: { role: 'CUSTOMER', ...(q.status ? { status: q.status as 'ACTIVE' } : {}), ...this.range(q) },
          orderBy: { createdAt: 'asc' },
          take: MAX_ROWS,
          select: { fullName: true, status: true, createdAt: true, emailVerifiedAt: true, profile: { select: { profileCode: true, gender: true, city: true, status: true, completionPct: true } }, referredByDealer: { select: { code: true } } },
        });
        return {
          title: 'Customer registrations',
          columns: [
            { key: 'joined', label: 'Joined', weight: 1, kind: 'date' },
            { key: 'name', label: 'Name', weight: 2 },
            { key: 'code', label: 'Profile code', weight: 1.2 },
            { key: 'gender', label: 'Gender', weight: 0.8 },
            { key: 'city', label: 'City', weight: 1.2 },
            { key: 'profileStatus', label: 'Profile status', weight: 1.3 },
            { key: 'completion', label: 'Complete %', weight: 0.9, kind: 'number' },
            { key: 'emailVerified', label: 'Email verified', weight: 1 },
            { key: 'account', label: 'Account', weight: 1 },
            { key: 'partner', label: 'Partner code', weight: 1 },
          ],
          rows: rows.map((r) => ({
            joined: r.createdAt, name: r.fullName, code: r.profile?.profileCode ?? '', gender: r.profile?.gender ?? '', city: r.profile?.city ?? '',
            profileStatus: r.profile?.status ?? 'NOT_STARTED', completion: r.profile?.completionPct ?? 0, emailVerified: r.emailVerifiedAt ? 'Yes' : 'No', account: r.status, partner: r.referredByDealer?.code ?? '',
          })),
          summary: [['Registrations', String(rows.length)], ['With an active profile', String(rows.filter((r) => r.profile?.status === 'ACTIVE').length)]],
        };
      }
      case 'subscriptions': {
        const rows = await this.prisma.subscription.findMany({
          where: { ...(q.status ? { status: q.status as 'ACTIVE' } : { status: { not: 'PENDING_PAYMENT' } }), ...this.range(q) },
          orderBy: { createdAt: 'asc' },
          take: MAX_ROWS,
          select: { status: true, amount: true, startsAt: true, endsAt: true, createdAt: true, plan: { select: { code: true, name: true } }, user: { select: { fullName: true, profile: { select: { profileCode: true } } } }, history: { where: { action: 'GRANTED_BY_ADMIN' }, select: { id: true }, take: 1 } },
        });
        const paid = rows.filter((r) => !r.history.length);
        return {
          title: 'Memberships',
          columns: [
            { key: 'created', label: 'Created', weight: 1, kind: 'date' },
            { key: 'member', label: 'Member', weight: 2 },
            { key: 'code', label: 'Profile code', weight: 1.2 },
            { key: 'plan', label: 'Plan', weight: 1.3 },
            { key: 'amount', label: 'Amount', weight: 1.1, kind: 'money' },
            { key: 'source', label: 'Source', weight: 1 },
            { key: 'status', label: 'Status', weight: 1 },
            { key: 'starts', label: 'Starts', weight: 1, kind: 'date' },
            { key: 'ends', label: 'Ends', weight: 1, kind: 'date' },
          ],
          rows: rows.map((r) => ({
            created: r.createdAt, member: r.user.fullName, code: r.user.profile?.profileCode ?? '', plan: r.plan.name, amount: r.amount,
            source: r.history.length ? 'Admin grant' : 'Payment', status: r.status, starts: r.startsAt, ends: r.endsAt,
          })),
          summary: [['Memberships', String(rows.length)], ['Paid through checkout', String(paid.length)], ['Admin grants', String(rows.length - paid.length)], ['Paid value', money(paid.reduce((s, r) => s + r.amount, 0))]],
        };
      }
      case 'payments': {
        const rows = await this.prisma.payment.findMany({
          where: { ...(q.status ? { status: q.status as 'CAPTURED' } : { status: { in: ['CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'FAILED'] } }), ...this.range(q) },
          orderBy: { createdAt: 'asc' },
          take: MAX_ROWS,
          select: { createdAt: true, purpose: true, amount: true, status: true, method: true, providerPaymentId: true, user: { select: { fullName: true } }, invoice: { select: { invoiceNumber: true } }, refunds: { where: { status: 'PROCESSED' }, select: { amount: true } } },
        });
        const captured = rows.filter((r) => r.status !== 'FAILED');
        const refunded = rows.reduce((s, r) => s + r.refunds.reduce((a, x) => a + x.amount, 0), 0);
        return {
          title: 'Payments',
          columns: [
            { key: 'date', label: 'Date', weight: 1, kind: 'date' },
            { key: 'payer', label: 'Payer', weight: 1.8 },
            { key: 'purpose', label: 'Purpose', weight: 1.4 },
            { key: 'amount', label: 'Amount', weight: 1.1, kind: 'money' },
            { key: 'refunded', label: 'Refunded', weight: 1.1, kind: 'money' },
            { key: 'status', label: 'Status', weight: 1.2 },
            { key: 'method', label: 'Method', weight: 0.9 },
            { key: 'invoice', label: 'Invoice / receipt', weight: 1.5 },
            { key: 'reference', label: 'Gateway reference', weight: 1.7 },
          ],
          rows: rows.map((r) => ({
            date: r.createdAt, payer: r.user.fullName, purpose: r.purpose, amount: r.amount, refunded: r.refunds.reduce((a, x) => a + x.amount, 0),
            status: r.status, method: r.method ?? '', invoice: r.invoice?.invoiceNumber ?? '', reference: r.providerPaymentId ?? '',
          })),
          summary: [['Successful payments', String(captured.length)], ['Gross collected', money(captured.reduce((s, r) => s + r.amount, 0))], ['Refunded', money(refunded)], ['Failed attempts', String(rows.length - captured.length)]],
        };
      }
      case 'bookings': {
        const rows = await this.prisma.booking.findMany({
          where: { ...(q.status ? { status: q.status as 'CONFIRMED' } : {}), ...this.range(q, 'eventDate') },
          orderBy: { eventDate: 'asc' },
          take: MAX_ROWS,
          select: { bookingNumber: true, eventDate: true, status: true, totalAmount: true, advanceAmount: true, paidAmount: true, createdAt: true, business: { select: { businessName: true, city: true } }, customer: { select: { fullName: true } } },
        });
        const live = rows.filter((r) => ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(r.status));
        return {
          title: 'Bookings (by event date)',
          columns: [
            { key: 'number', label: 'Booking', weight: 1.4 },
            { key: 'event', label: 'Event date', weight: 1, kind: 'date' },
            { key: 'business', label: 'Vendor', weight: 1.8 },
            { key: 'city', label: 'City', weight: 1 },
            { key: 'customer', label: 'Customer', weight: 1.6 },
            { key: 'status', label: 'Status', weight: 1.3 },
            { key: 'total', label: 'Total', weight: 1, kind: 'money' },
            { key: 'paid', label: 'Paid online', weight: 1, kind: 'money' },
          ],
          rows: rows.map((r) => ({ number: r.bookingNumber, event: r.eventDate, business: r.business.businessName, city: r.business.city, customer: r.customer.fullName, status: r.status, total: r.totalAmount, paid: r.paidAmount })),
          summary: [['Bookings', String(rows.length)], ['Confirmed or completed', String(live.length)], ['Confirmed value', money(live.reduce((s, r) => s + r.totalAmount, 0))], ['Collected online', money(rows.reduce((s, r) => s + r.paidAmount, 0))]],
        };
      }
      case 'businesses': {
        const rows = await this.prisma.business.findMany({
          where: { deletedAt: null, ...(q.status ? { status: q.status as 'APPROVED' } : {}), ...this.range(q) },
          orderBy: { createdAt: 'asc' },
          take: MAX_ROWS,
          select: { code: true, businessName: true, type: true, city: true, status: true, tier: true, isVerified: true, ratingAvg: true, ratingCount: true, createdAt: true, categories: { select: { name: true } }, _count: { select: { bookings: true, referrals: true, enquiries: true } } },
        });
        return {
          title: 'Vendors and service partners',
          columns: [
            { key: 'code', label: 'Code', weight: 1.1 },
            { key: 'name', label: 'Business', weight: 2 },
            { key: 'type', label: 'Type', weight: 0.9 },
            { key: 'categories', label: 'Categories', weight: 1.8 },
            { key: 'city', label: 'City', weight: 1 },
            { key: 'status', label: 'Status', weight: 1.2 },
            { key: 'verified', label: 'Verified', weight: 0.8 },
            { key: 'rating', label: 'Rating', weight: 0.9 },
            { key: 'enquiries', label: 'Enquiries', weight: 0.9, kind: 'number' },
            { key: 'bookings', label: 'Bookings', weight: 0.9, kind: 'number' },
            { key: 'referrals', label: 'Referrals', weight: 0.9, kind: 'number' },
          ],
          rows: rows.map((r) => ({
            code: r.code, name: r.businessName, type: r.type, categories: r.categories.map((c) => c.name).join(', '), city: r.city, status: r.status, verified: r.isVerified ? 'Yes' : 'No',
            rating: r.ratingCount ? `${r.ratingAvg} (${r.ratingCount})` : '', enquiries: r._count.enquiries, bookings: r._count.bookings, referrals: r._count.referrals,
          })),
          summary: [['Vendors', String(rows.filter((r) => r.type === 'VENDOR').length)], ['Service partners', String(rows.filter((r) => r.type === 'DEALER').length)], ['Approved', String(rows.filter((r) => r.status === 'APPROVED').length)]],
        };
      }
      case 'commissions': {
        const rows = await this.prisma.commission.findMany({
          where: { ...(q.status ? { status: q.status as 'PENDING' } : {}), ...this.range(q) },
          orderBy: { createdAt: 'asc' },
          take: MAX_ROWS,
          select: { createdAt: true, sourceType: true, baseAmount: true, ratePct: true, amount: true, status: true, paidAt: true, business: { select: { code: true, businessName: true } } },
        });
        const by = (s: string) => rows.filter((r) => r.status === s).reduce((a, r) => a + r.amount, 0);
        return {
          title: 'Commissions',
          columns: [
            { key: 'date', label: 'Date', weight: 1, kind: 'date' },
            { key: 'code', label: 'Code', weight: 1 },
            { key: 'business', label: 'Business', weight: 2 },
            { key: 'source', label: 'Source', weight: 1.1 },
            { key: 'base', label: 'Base', weight: 1, kind: 'money' },
            { key: 'rate', label: 'Rate %', weight: 0.8 },
            { key: 'amount', label: 'Commission', weight: 1.1, kind: 'money' },
            { key: 'status', label: 'Status', weight: 1 },
            { key: 'paidAt', label: 'Paid on', weight: 1, kind: 'date' },
          ],
          rows: rows.map((r) => ({ date: r.createdAt, code: r.business.code, business: r.business.businessName, source: r.sourceType, base: r.baseAmount, rate: Number(r.ratePct).toString(), amount: r.amount, status: r.status, paidAt: r.paidAt })),
          summary: [['Pending', money(by('PENDING'))], ['Approved', money(by('APPROVED'))], ['Paid', money(by('PAID'))]],
        };
      }
    }
  }

  async xlsx(data: ReportData, q: ReportQuery): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Vivahaa Elite';
    wb.created = new Date();
    const ws = wb.addWorksheet(data.title.slice(0, 31));
    ws.columns = data.columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(12, Math.round(c.weight * 12)), style: c.kind === 'money' ? { numFmt: '"₹"#,##0' } : c.kind === 'date' ? { numFmt: 'yyyy-mm-dd' } : {} }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFAF7F1' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF641C32' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    for (const r of data.rows) {
      ws.addRow(Object.fromEntries(data.columns.map((c) => {
        const v = r[c.key];
        return [c.key, typeof v === 'string' ? safeText(v) : v];
      })));
    }
    const sum = wb.addWorksheet('Summary');
    sum.addRow(['Report', data.title]);
    sum.addRow(['Period', `${q.from ? formatDateOnly(q.from) : 'start'} to ${q.to ? formatDateOnly(q.to) : 'today'}`]);
    sum.addRow(['Generated', new Date().toISOString()]);
    sum.addRow([]);
    for (const [k, v] of data.summary) sum.addRow([k, v]);
    sum.getColumn(1).width = 28;
    sum.getColumn(2).width = 30;
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  pdf(data: ReportData, q: ReportQuery): Promise<Buffer> {
    const rows = data.rows.slice(0, MAX_PDF_ROWS);
    const usable = 842 - 96;
    const totalWeight = data.columns.reduce((s, c) => s + c.weight, 0);
    const columns = data.columns.map((c) => ({ label: c.label, width: Math.floor((c.weight / totalWeight) * usable), align: (c.kind === 'money' || c.kind === 'number' ? 'right' : 'left') as 'right' | 'left' }));
    return renderPdf(
      (doc) => {
        header(doc, data.title.toUpperCase(), [
          ['Period', `${q.from ? formatDateOnly(q.from) : 'start'} to ${q.to ? formatDateOnly(q.to) : 'today'}`],
          ['Generated', formatDateOnly(new Date())],
          ['Rows', rows.length < data.rows.length ? `${rows.length} of ${data.rows.length} (use Excel for all)` : String(rows.length)],
        ]);
        doc.font('Helvetica').fontSize(9).fillColor('#242124');
        doc.text(data.summary.map(([k, v]) => `${k}: ${v}`).join('    ·    '), { width: usable });
        doc.moveDown(0.8);
        table(doc, columns, rows.map((r) => data.columns.map((c) => toText(r[c.key], c.kind))), { fontSize: 8 });
      },
      { title: data.title, layout: 'landscape' },
    );
  }

  async log(actor: AuthUser, type: ReportType, q: ReportQuery, rowCount: number, meta: ClientMeta) {
    await this.audit.log({ actorId: actor.id, action: 'REPORT_EXPORTED', entityType: 'Report', entityId: type, details: { format: q.format, from: q.from?.toISOString() ?? null, to: q.to?.toISOString() ?? null, status: q.status ?? null, rows: rowCount }, ...meta });
  }
}

@ApiTags('Admin: reports')
@Roles('STAFF')
@RequirePermissions('REPORTS')
@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  list() {
    return REPORT_TYPES.map((t) => ({ type: t, formats: ['csv', 'xlsx', 'pdf'] }));
  }

  @Get(':type')
  @ApiZodQuery(reportQuery)
  async report(@CurrentUser() u: AuthUser, @Param('type') type: string, @ZQuery(reportQuery) q: ReportQuery, @ClientInfo() meta: ClientMeta, @Res() res: Response) {
    if (!(REPORT_TYPES as readonly string[]).includes(type)) throw new NotFoundException('Unknown report');
    if (q.from && q.to && q.from > q.to) throw new BadRequestException({ message: 'The start date must be before the end date.', fieldErrors: { from: 'After end date' } });
    const data = await this.reports.build(type as ReportType, q);
    if (q.format === 'json') {
      res.json({ title: data.title, columns: data.columns, summary: data.summary, total: data.rows.length, rows: data.rows.slice(0, 100) });
      return;
    }
    await this.reports.log(u, type as ReportType, q, data.rows.length, meta);
    const stamp = formatDateOnly(new Date());
    const name = `vivahaa-${type}-${stamp}`;
    res.setHeader('Cache-Control', 'private, no-store');
    if (q.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
      res.end(toCsv(data));
    } else if (q.format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
      res.end(await this.reports.xlsx(data, q));
    } else {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
      res.end(await this.reports.pdf(data, q));
    }
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
