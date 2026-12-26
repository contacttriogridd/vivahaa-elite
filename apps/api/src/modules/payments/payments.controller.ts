import { BadRequestException, Controller, Get, Headers, HttpCode, Module, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermissions, Roles, SkipCsrf, type AuthUser } from '../../common/decorators';
import { pageQuerySchema, paginate, skipTake, dateRange, type PageQuery } from '../../common/pagination';
import { footnote, header, keyValues, renderPdf, rs, table, totals } from '../../common/pdf';
import { PrismaService } from '../../common/prisma.service';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { PaymentsService, SAMPLE_PROVIDER } from './payments.service';
import { RazorpayClient } from './razorpay.client';

const verifySchema = z.object({
  razorpay_order_id: z.string().min(1).max(64),
  razorpay_payment_id: z.string().min(1).max(64),
  razorpay_signature: z.string().min(1).max(256),
});
const refundSchema = z.object({ amount: z.coerce.number().int().min(1), reason: z.string().trim().min(5).max(500) });
const commissionStatusSchema = z.object({ status: z.enum(['APPROVED', 'PAID', 'CANCELLED']), note: z.string().max(300).optional() });

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService, private readonly prisma: PrismaService) {}

  /** Server-side confirmation after Razorpay Checkout. Activation never relies on the browser alone. */
  @Post('verify')
  @HttpCode(200)
  @ApiZodBody(verifySchema)
  verify(@CurrentUser() user: AuthUser, @ZBody(verifySchema) body: z.infer<typeof verifySchema>) {
    return this.payments.verifyCheckout(user.id, body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature);
  }

  @Public()
  @SkipCsrf()
  @SkipThrottle()
  @Post('webhooks/razorpay')
  @HttpCode(200)
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') eventId?: string,
  ) {
    return this.payments.handleWebhook(req.rawBody, signature, eventId);
  }

  @Get('me')
  @ApiZodQuery(pageQuerySchema)
  async mine(@CurrentUser() user: AuthUser, @ZQuery(pageQuerySchema) q: PageQuery) {
    const where = { userId: user.id };
    const [items, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true, purpose: true, amount: true, currency: true, status: true, method: true, provider: true, createdAt: true, verifiedAt: true,
          invoice: { select: { invoiceNumber: true } },
          subscription: { select: { plan: { select: { name: true } } } },
          booking: { select: { bookingNumber: true } },
          order: { select: { orderNumber: true } },
          refunds: { select: { amount: true, status: true, processedAt: true } },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);
    return paginate(items, total, q.page, q.pageSize);
  }

  @Get(':id/invoice.pdf')
  async invoicePdf(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    // Staff may open someone else's invoice only with payments access, matching the admin payments screens.
    const canSeeAll =
      user.role === 'SUPER_ADMIN' ||
      (user.role === 'STAFF' && (await this.prisma.staffPermission.count({ where: { userId: user.id, permission: 'PAYMENTS' } })) > 0);
    const { invoice, seller } = await this.payments.invoiceFor(id, { id: user.id, isStaff: canSeeAll });
    const taxed = invoice.taxAmount > 0;
    const sample = invoice.payment.provider === SAMPLE_PROVIDER;
    const pdf = await renderPdf(
      (doc) => {
        header(
          doc,
          sample ? 'SAMPLE RECEIPT' : taxed ? 'TAX INVOICE' : 'PAYMENT RECEIPT',
          [
            [taxed ? 'Invoice no.' : 'Receipt no.', invoice.invoiceNumber],
            ['Date', invoice.issuedAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })],
          ],
          { name: seller.legalName, lines: [seller.address, seller.gstin ? `GSTIN: ${seller.gstin}` : ''] },
        );
        keyValues(doc, [
          ['Billed to', invoice.billingName],
          ['Email', invoice.billingEmail],
          ['Payment reference', invoice.payment.providerPaymentId],
          ['Payment method', invoice.payment.method],
        ]);
        doc.moveDown(0.8);
        const items = invoice.lineItems as { description: string; amount: number }[];
        table(doc, [{ label: 'Description', width: 380 }, { label: 'Amount', width: 119, align: 'right' }], items.map((i) => [i.description, rs(i.amount)]));
        totals(doc, [
          ['Subtotal', rs(invoice.subtotal)],
          ...(taxed ? ([[`GST @ ${invoice.taxRatePct.toString()}%`, rs(invoice.taxAmount)]] as [string, string][]) : []),
          [sample ? 'Total (sample, nothing paid)' : 'Total paid', rs(invoice.total), true],
        ]);
        footnote(
          doc,
          sample
            ? 'Sample record created for a demonstration of Vivahaa Elite. No money was taken, and this is not a receipt or invoice.'
            : taxed
              ? 'This is a computer-generated tax invoice.'
              : 'This is a computer-generated payment receipt. No GST was charged because no GSTIN is configured for the seller.',
        );
      },
      { title: invoice.invoiceNumber },
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoiceNumber}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(pdf);
  }
}

const adminListSchema = pageQuerySchema.extend({ purpose: z.enum(['SUBSCRIPTION', 'BOOKING_ADVANCE', 'BOOKING_BALANCE', 'ORDER']).optional() });

@ApiTags('Admin · Payments')
@Roles('STAFF')
@RequirePermissions('PAYMENTS')
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService, private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @ApiZodQuery(adminListSchema)
  async list(@ZQuery(adminListSchema) q: z.infer<typeof adminListSchema>) {
    const where = {
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.purpose ? { purpose: q.purpose } : {}),
      ...(q.from || q.to ? { createdAt: dateRange(q.from, q.to) } : {}),
      ...(q.q
        ? { OR: [{ providerOrderId: { contains: q.q } }, { providerPaymentId: { contains: q.q } }, { user: { email: { contains: q.q, mode: 'insensitive' as const } } }] }
        : {}),
    };
    const [items, total, sums] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.pageSize),
        include: { user: { select: { id: true, fullName: true, email: true } }, invoice: { select: { invoiceNumber: true } }, refunds: true },
      }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.aggregate({ where: { ...where, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] } }, _sum: { amount: true } }),
    ]);
    return { ...paginate(items, total, q.page, q.pageSize), capturedTotal: sums._sum.amount ?? 0 };
  }

  @Post(':id/refunds')
  @ApiZodBody(refundSchema)
  refund(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZBody(refundSchema) body: z.infer<typeof refundSchema>) {
    return this.payments.refund(user.id, id, body.amount, body.reason);
  }

  @Get('webhooks')
  @ApiZodQuery(pageQuerySchema)
  async webhooks(@ZQuery(pageQuerySchema) q: PageQuery) {
    const [items, total] = await Promise.all([
      this.prisma.webhookEvent.findMany({ orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize), select: { id: true, eventId: true, eventType: true, processedAt: true, error: true, createdAt: true } }),
      this.prisma.webhookEvent.count(),
    ]);
    return paginate(items, total, q.page, q.pageSize);
  }

  @Get('commissions')
  @ApiZodQuery(pageQuerySchema)
  async commissions(@ZQuery(pageQuerySchema) q: PageQuery) {
    const where = q.status ? { status: q.status as never } : {};
    const [items, total] = await Promise.all([
      this.prisma.commission.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize), include: { business: { select: { businessName: true, code: true, type: true } } } }),
      this.prisma.commission.count({ where }),
    ]);
    return paginate(items, total, q.page, q.pageSize);
  }

  /** Commission lifecycle: PENDING -> APPROVED -> PAID, or CANCELLED. Payouts happen outside the platform. */
  @Patch('commissions/:id')
  @ApiZodBody(commissionStatusSchema)
  async setCommission(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZBody(commissionStatusSchema) body: z.infer<typeof commissionStatusSchema>) {
    const allowed: Record<string, string[]> = { PENDING: ['APPROVED', 'CANCELLED'], APPROVED: ['PAID', 'CANCELLED'] };
    const c = await this.prisma.commission.findUniqueOrThrow({ where: { id } });
    if (!allowed[c.status]?.includes(body.status)) {
      throw new BadRequestException(`A ${c.status.toLowerCase()} commission cannot be marked ${body.status.toLowerCase()}.`);
    }
    const updated = await this.prisma.commission.update({ where: { id }, data: { status: body.status, paidAt: body.status === 'PAID' ? new Date() : null } });
    await this.audit.log({ actorId: user.id, action: 'COMMISSION_' + body.status, entityType: 'Commission', entityId: id, reason: body.note ?? null });
    return updated;
  }
}

@Module({
  controllers: [PaymentsController, AdminPaymentsController],
  providers: [PaymentsService, RazorpayClient],
  exports: [PaymentsService, RazorpayClient],
})
export class PaymentsModule {}
