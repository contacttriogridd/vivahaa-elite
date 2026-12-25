import { BadRequestException, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  businessProfileSchema, dealerProductSchema, enquirySchema, packageSchema, quotationSchema, reviewSchema, serviceSchema,
} from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../../common/decorators';
import { pageQuerySchema } from '../../common/pagination';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { PaymentsModule } from '../payments/payments.controller';
import { UPLOAD } from '../profiles/profiles.controller';
import { BookingsService } from './bookings.service';
import { BusinessService } from './business.service';
import { EnquiriesService } from './enquiries.service';
import { listingQuerySchema, MarketplacePublicService, type ListingQuery } from './public.service';
import { quotationPdf } from './quotation-pdf';

type Multipart = { buffer: Buffer; originalname: string; size: number } | undefined;
const need = (f: Multipart) => {
  if (!f) throw new BadRequestException({ message: 'Choose a file to upload.', fieldErrors: { file: 'No file received' } });
  return f;
};
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Please give a reason').max(500) });
const optionalReasonSchema = z.object({ reason: z.string().trim().max(500).optional() });
const noteSchema = z.object({ note: z.string().trim().min(3).max(500) });
const optionalNoteSchema = z.object({ note: z.string().trim().max(500).optional() });
const messageSchema = z.object({ body: z.string().trim().min(1).max(2000) });
const availabilitySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), status: z.enum(['AVAILABLE', 'BLOCKED']), note: z.string().trim().max(200).optional() });
const calendarSchema = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const docSchema = z.object({ documentType: z.string().min(1).max(40) });
const imageMetaSchema = z.object({ serviceId: z.string().optional(), caption: z.string().trim().max(150).optional() });
const stockSchema = z.object({ delta: z.coerce.number().int().min(-100000).max(100000), reason: z.string().trim().min(2).max(200) });
const replySchema = z.object({ reply: z.string().trim().min(2).max(1000) });
const payBookingSchema = z.object({ kind: z.enum(['ADVANCE', 'BALANCE']) });
const orderStatusSchema = z.object({ status: z.enum(['CONFIRMED', 'DISPATCHED', 'FULFILLED', 'CANCELLED']), note: z.string().trim().max(300).optional() });
const listSchema = pageQuerySchema.extend({ upcoming: z.preprocess((v) => v === 'true' || v === true, z.boolean()).optional() });

// ── Public ──────────────────────────────────────────────────────────────────

@ApiTags('Marketplace (public)')
@Public()
@Controller('marketplace')
export class MarketplacePublicController {
  constructor(private readonly market: MarketplacePublicService) {}

  @Get('categories')
  categories() {
    return this.market.categories();
  }

  @Get('categories/:slug')
  category(@Param('slug') slug: string) {
    return this.market.category(slug);
  }

  @Get('businesses')
  @ApiZodQuery(listingQuerySchema)
  list(@ZQuery(listingQuerySchema) q: ListingQuery) {
    return this.market.list(q);
  }

  @Get('businesses/:slug')
  detail(@Param('slug') slug: string) {
    return this.market.detail(slug);
  }

  @Get('businesses/:slug/availability')
  availability(@Param('slug') slug: string) {
    return this.market.availability(slug);
  }
}

// ── Business portal (vendors and service partners) ──────────────────────────

@ApiTags('Business portal')
@Roles('VENDOR', 'DEALER')
@Controller('business/me')
export class BusinessPortalController {
  constructor(private readonly biz: BusinessService) {}

  @Get()
  overview(@CurrentUser() u: AuthUser) {
    return this.biz.overview(u.id);
  }

  @Put()
  @ApiZodBody(businessProfileSchema)
  update(@CurrentUser() u: AuthUser, @ZBody(businessProfileSchema) body: z.infer<typeof businessProfileSchema>) {
    return this.biz.updateProfile(u.id, body);
  }

  @Post('submit')
  @HttpCode(200)
  submit(@CurrentUser() u: AuthUser) {
    return this.biz.submit(u.id);
  }

  @Post('logo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  logo(@CurrentUser() u: AuthUser, @UploadedFile() f: Multipart) {
    return this.biz.setImage(u.id, 'logo', need(f));
  }

  @Post('cover')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  cover(@CurrentUser() u: AuthUser, @UploadedFile() f: Multipart) {
    return this.biz.setImage(u.id, 'cover', need(f));
  }

  @Post('verifications')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  verification(@CurrentUser() u: AuthUser, @UploadedFile() f: Multipart, @ZBody(docSchema) body: z.infer<typeof docSchema>) {
    return this.biz.addVerification(u.id, body.documentType, need(f));
  }

  @Get('services')
  services(@CurrentUser() u: AuthUser) {
    return this.biz.services(u.id);
  }

  @Post('services')
  @ApiZodBody(serviceSchema)
  createService(@CurrentUser() u: AuthUser, @ZBody(serviceSchema) body: z.infer<typeof serviceSchema>) {
    return this.biz.createService(u.id, body);
  }

  @Patch('services/:id')
  @ApiZodBody(serviceSchema.partial())
  updateService(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(serviceSchema.partial()) body: Partial<z.infer<typeof serviceSchema>>) {
    return this.biz.updateService(u.id, id, body);
  }

  @Delete('services/:id')
  deleteService(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.biz.deleteService(u.id, id);
  }

  @Post('packages')
  @ApiZodBody(packageSchema)
  createPackage(@CurrentUser() u: AuthUser, @ZBody(packageSchema) body: z.infer<typeof packageSchema>) {
    return this.biz.createPackage(u.id, body);
  }

  @Patch('packages/:id')
  @ApiZodBody(packageSchema.partial())
  updatePackage(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(packageSchema.partial()) body: Partial<z.infer<typeof packageSchema>>) {
    return this.biz.updatePackage(u.id, id, body);
  }

  @Delete('packages/:id')
  deletePackage(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.biz.deletePackage(u.id, id);
  }

  @Get('images')
  images(@CurrentUser() u: AuthUser) {
    return this.biz.images(u.id);
  }

  @Post('images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  addImage(@CurrentUser() u: AuthUser, @UploadedFile() f: Multipart, @ZBody(imageMetaSchema) body: z.infer<typeof imageMetaSchema>) {
    return this.biz.addImage(u.id, need(f), body.serviceId, body.caption);
  }

  @Delete('images/:id')
  deleteImage(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.biz.deleteImage(u.id, id);
  }

  @Get('availability')
  @ApiZodQuery(calendarSchema)
  calendar(@CurrentUser() u: AuthUser, @ZQuery(calendarSchema) q: z.infer<typeof calendarSchema>) {
    return this.biz.myCalendar(u.id, q.from, q.to);
  }

  @Put('availability')
  @ApiZodBody(availabilitySchema)
  setAvailability(@CurrentUser() u: AuthUser, @ZBody(availabilitySchema) body: z.infer<typeof availabilitySchema>) {
    return this.biz.setAvailability(u.id, body.date, body.status, body.note);
  }

  @Get('products')
  products(@CurrentUser() u: AuthUser) {
    return this.biz.products(u.id);
  }

  @Post('products')
  @ApiZodBody(dealerProductSchema)
  createProduct(@CurrentUser() u: AuthUser, @ZBody(dealerProductSchema) body: z.infer<typeof dealerProductSchema>) {
    return this.biz.createProduct(u.id, body);
  }

  @Patch('products/:id')
  @ApiZodBody(dealerProductSchema.partial())
  updateProduct(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(dealerProductSchema.partial()) body: Partial<z.infer<typeof dealerProductSchema>>) {
    return this.biz.updateProduct(u.id, id, body);
  }

  @Post('products/:id/stock')
  @ApiZodBody(stockSchema)
  stock(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(stockSchema) body: z.infer<typeof stockSchema>) {
    return this.biz.adjustStock(u.id, id, body.delta, body.reason);
  }

  @Post('products/:id/image')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UPLOAD)
  productImage(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() f: Multipart) {
    return this.biz.setProductImage(u.id, id, need(f));
  }

  @Delete('products/:id')
  deleteProduct(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.biz.deleteProduct(u.id, id);
  }

  @Get('analytics')
  analytics(@CurrentUser() u: AuthUser) {
    return this.biz.analytics(u.id);
  }

  @Get('reviews')
  reviews(@CurrentUser() u: AuthUser) {
    return this.biz.reviews(u.id);
  }

  @Post('reviews/:id/reply')
  @ApiZodBody(replySchema)
  reply(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(replySchema) body: z.infer<typeof replySchema>) {
    return this.biz.replyToReview(u.id, id, body.reply);
  }
}

// ── Enquiries, quotations, bookings, orders, reviews ────────────────────────

@ApiTags('Enquiries & quotations')
@Controller()
export class DealsController {
  constructor(private readonly enquiries: EnquiriesService, private readonly bookings: BookingsService) {}

  @Roles('CUSTOMER')
  @Post('enquiries')
  @ApiZodBody(enquirySchema)
  createEnquiry(@CurrentUser() u: AuthUser, @ZBody(enquirySchema) body: z.infer<typeof enquirySchema>) {
    return this.enquiries.create(u.id, body);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Get('enquiries')
  @ApiZodQuery(pageQuerySchema)
  listEnquiries(@CurrentUser() u: AuthUser, @ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.enquiries.list(u, q.status, q.page, q.pageSize);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Get('enquiries/:id')
  getEnquiry(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.enquiries.get(u, id);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Post('enquiries/:id/messages')
  @ApiZodBody(messageSchema)
  message(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(messageSchema) body: z.infer<typeof messageSchema>) {
    return this.enquiries.postMessage(u, id, body.body);
  }

  @Roles('VENDOR', 'DEALER')
  @Post('enquiries/:id/decline')
  @HttpCode(200)
  @ApiZodBody(reasonSchema)
  decline(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonSchema) body: z.infer<typeof reasonSchema>) {
    return this.enquiries.decline(u, id, body.reason);
  }

  @Roles('CUSTOMER')
  @Post('enquiries/:id/close')
  @HttpCode(200)
  @ApiZodBody(optionalReasonSchema)
  close(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(optionalReasonSchema) body: z.infer<typeof optionalReasonSchema>) {
    return this.enquiries.close(u, id, body.reason);
  }

  @Roles('VENDOR', 'DEALER')
  @Post('quotations')
  @ApiZodBody(quotationSchema)
  createQuotation(@CurrentUser() u: AuthUser, @ZBody(quotationSchema) body: z.infer<typeof quotationSchema>) {
    return this.enquiries.createQuotation(u, body);
  }

  @Roles('VENDOR', 'DEALER')
  @Put('quotations/:id')
  @ApiZodBody(quotationSchema)
  updateQuotation(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(quotationSchema) body: z.infer<typeof quotationSchema>) {
    return this.enquiries.updateQuotation(u, id, body);
  }

  @Roles('VENDOR', 'DEALER')
  @Delete('quotations/:id')
  deleteQuotation(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.enquiries.deleteDraft(u, id);
  }

  @Roles('VENDOR', 'DEALER')
  @Post('quotations/:id/send')
  @HttpCode(200)
  send(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.enquiries.send(u, id);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Get('quotations/:id')
  getQuotation(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.enquiries.getQuotation(u, id);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Get('quotations/:id/pdf')
  async pdf(@CurrentUser() u: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const q = await this.enquiries.quotationForPdf(u, id);
    const pdf = await quotationPdf(q);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${q.quotationNumber}-r${q.revision}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(pdf);
  }

  @Roles('CUSTOMER')
  @Post('quotations/:id/accept')
  @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.enquiries.accept(u, id);
  }

  @Roles('CUSTOMER')
  @Post('quotations/:id/reject')
  @HttpCode(200)
  @ApiZodBody(optionalNoteSchema)
  reject(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(optionalNoteSchema) body: z.infer<typeof optionalNoteSchema>) {
    return this.enquiries.reject(u, id, body.note);
  }

  @Roles('CUSTOMER')
  @Post('quotations/:id/request-revision')
  @HttpCode(200)
  @ApiZodBody(noteSchema)
  revision(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(noteSchema) body: z.infer<typeof noteSchema>) {
    return this.enquiries.requestRevision(u, id, body.note);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Get('bookings')
  @ApiZodQuery(listSchema)
  listBookings(@CurrentUser() u: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.bookings.list(u, q.status, !!q.upcoming, q.page, q.pageSize);
  }

  @Roles('CUSTOMER', 'VENDOR', 'DEALER')
  @Get('bookings/:id')
  getBooking(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bookings.get(u, id);
  }

  @Roles('CUSTOMER')
  @Post('bookings/:id/pay')
  @ApiZodBody(payBookingSchema)
  pay(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(payBookingSchema) body: z.infer<typeof payBookingSchema>) {
    return this.bookings.pay(u, id, body.kind);
  }

  @Roles('VENDOR')
  @Post('bookings/:id/confirm-offline')
  @HttpCode(200)
  @ApiZodBody(noteSchema)
  confirmOffline(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(noteSchema) body: z.infer<typeof noteSchema>) {
    return this.bookings.confirmOffline(u, id, body.note);
  }

  @Roles('VENDOR')
  @Post('bookings/:id/start')
  @HttpCode(200)
  start(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bookings.start(u, id);
  }

  @Roles('VENDOR')
  @Post('bookings/:id/complete')
  @HttpCode(200)
  complete(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bookings.complete(u, id);
  }

  @Roles('CUSTOMER', 'VENDOR')
  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @ApiZodBody(reasonSchema)
  cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(reasonSchema) body: z.infer<typeof reasonSchema>) {
    return this.bookings.cancel(u, id, body.reason);
  }

  @Roles('CUSTOMER', 'DEALER')
  @Get('orders')
  @ApiZodQuery(pageQuerySchema)
  orders(@CurrentUser() u: AuthUser, @ZQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.bookings.listOrders(u, q.status, q.page, q.pageSize);
  }

  @Roles('CUSTOMER', 'DEALER')
  @Get('orders/:id')
  order(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bookings.getOrder(u, id);
  }

  @Roles('CUSTOMER', 'DEALER')
  @Patch('orders/:id/status')
  @ApiZodBody(orderStatusSchema)
  orderStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @ZBody(orderStatusSchema) body: z.infer<typeof orderStatusSchema>) {
    return this.bookings.setOrderStatus(u, id, body.status, body.note);
  }

  @Roles('CUSTOMER')
  @Post('orders/:id/pay')
  payOrder(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.bookings.payOrder(u, id);
  }

  @Roles('CUSTOMER')
  @Post('reviews')
  @ApiZodBody(reviewSchema)
  review(@CurrentUser() u: AuthUser, @ZBody(reviewSchema) body: z.infer<typeof reviewSchema>) {
    return this.bookings.review(u, body);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [MarketplacePublicController, BusinessPortalController, DealsController],
  providers: [MarketplacePublicService, BusinessService, EnquiriesService, BookingsService],
  exports: [BusinessService, BookingsService, EnquiriesService],
})
export class MarketplaceModule {}
