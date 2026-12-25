/**
 * Journey C: a vendor onboards and is approved; a customer enquires, receives a quotation (PDF),
 * accepts it and pays the advance; the date can never be double-booked.
 */
import { createStaff, createTestApp, futureDate, mobile, PASSWORD, pdfDoc, pngImage, registerCustomer, unique, type Api, type TestApp } from './helpers';

describe('Journey C: marketplace booking', () => {
  let t: TestApp;
  let admin: Api;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createStaff(t, 'STAFF', ['VENDORS', 'MARKETPLACE']);
  });
  afterAll(() => t.close());

  /** Registers, completes and gets a photography vendor approved, with one approved service. */
  async function approvedVendor() {
    const api = await t.client();
    const email = `${unique('vendor')}@example.test`;
    const reg = await api.post('/auth/register/vendor', {
      businessName: `Kalai Studio ${unique('')}`, ownerName: 'Kalai Selvan', email, phone: mobile(), password: PASSWORD,
      categorySlugs: ['photography'], city: 'Madurai', state: 'Tamil Nadu', acceptTerms: true,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('VENDOR');

    const early = await api.post('/business/me/submit');
    expect(early.status).toBe(400);
    expect(early.body.code).toBe('BUSINESS_INCOMPLETE');

    const me = (await api.get('/business/me')).body;
    const put = await api.put('/business/me', {
      businessName: me.business?.businessName ?? me.businessName, ownerName: 'Kalai Selvan', phone: mobile(), city: 'Madurai', state: 'Tamil Nadu',
      categorySlugs: ['photography'], description: 'Candid and traditional wedding photography across Tamil Nadu, with albums and films.',
    });
    expect(put.status).toBe(200);
    expect((await api.upload('/business/me/logo', await pngImage(), 'logo.png')).status).toBe(201);
    const badDoc = await api.upload('/business/me/verifications', pdfDoc(), 'id.pdf', { documentType: 'NOT_A_TYPE' });
    expect(badDoc.status).toBe(400);
    expect((await api.upload('/business/me/verifications', pdfDoc(), 'gst.pdf', { documentType: 'GST' })).status).toBe(201);
    const svc = await api.post('/business/me/services', { categorySlug: 'photography', title: 'Full-day wedding photography', priceFrom: 60000, priceTo: 120000 });
    expect(svc.status).toBe(201);
    expect(svc.body.status).toBe('PENDING_REVIEW');

    const submitted = await api.post('/business/me/submit');
    expect([200, 201]).toContain(submitted.status);
    expect(submitted.body.status).toBe('PENDING_REVIEW');

    const businessId: string = (await t.prisma.business.findFirstOrThrow({ where: { owner: { email } } })).id;
    const ok = await admin.post(`/admin/vendors/${businessId}/decision`, { action: 'APPROVE' });
    expect([200, 201]).toContain(ok.status);
    const listing = await admin.post(`/admin/marketplace/listings/service/${svc.body.id}/decision`, { decision: 'APPROVE' });
    expect([200, 201]).toContain(listing.status);
    const slug = (await t.prisma.business.findUniqueOrThrow({ where: { id: businessId } })).slug;
    return { api, email, businessId, serviceId: svc.body.id as string, slug };
  }

  async function quoteFor(vendor: Api, enquiryId: string, eventDate: string) {
    const open = await vendor.get(`/enquiries/${enquiryId}`);
    expect(open.status).toBe(200);
    const q = await vendor.post('/quotations', {
      enquiryId, eventDate, validUntil: futureDate(10), advancePct: 25,
      items: [{ description: 'Full-day candid and traditional photography', quantity: 1, unitPrice: 80000 }],
    });
    expect(q.status).toBe(201);
    expect(q.body.total).toBe(80000);
    expect(q.body.advanceAmount).toBe(20000);
    const sent = await vendor.post(`/quotations/${q.body.id}/send`);
    expect([200, 201]).toContain(sent.status);
    return q.body.id as string;
  }

  it('takes a customer from enquiry to a confirmed, paid booking', async () => {
    const v = await approvedVendor();

    // Public marketplace shows the approved vendor and service.
    const pub = await (await t.client()).get(`/marketplace/businesses/${v.slug}`);
    expect(pub.status).toBe(200);
    expect(pub.body.services.map((s: { id: string }) => s.id)).toContain(v.serviceId);
    const list = await (await t.client()).get('/marketplace/businesses?category=photography');
    expect(list.body.items.map((b: { slug: string }) => b.slug)).toContain(v.slug);

    const c = await registerCustomer(t, { gender: 'FEMALE' });
    const eventDate = futureDate(60);
    const enq = await c.api.post('/enquiries', { businessId: v.businessId, serviceId: v.serviceId, eventDate, eventCity: 'Madurai', guestCount: 400, message: 'We need full-day coverage for our wedding.' });
    expect(enq.status).toBe(201);

    // Customer contact details are withheld from the vendor until a quotation is accepted.
    const vendorView = await v.api.get(`/enquiries/${enq.body.id}`);
    expect(vendorView.body.customer.email).toBeUndefined();
    expect(vendorView.body.booking.status).toBe('RESPONSE_PENDING');

    const qid = await quoteFor(v.api, enq.body.id, eventDate);
    const seen = await c.api.get(`/quotations/${qid}`);
    expect(seen.status).toBe(200);
    expect(seen.body.status).toBe('VIEWED');
    const pdf = await c.api.get(`/quotations/${qid}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    // Another customer cannot see it.
    const stranger = await registerCustomer(t, { gender: 'MALE' });
    expect((await stranger.api.get(`/quotations/${qid}`)).status).toBe(404);

    const acc = await c.api.post(`/quotations/${qid}/accept`);
    expect([200, 201]).toContain(acc.status);
    expect(acc.body).toMatchObject({ kind: 'BOOKING', status: 'AWAITING_PAYMENT' });
    const bookingId: string = acc.body.id;
    expect((await v.api.get(`/enquiries/${enq.body.id}`)).body.customer.email).toBe(c.email);

    // The held date blocks a second customer.
    const other = await registerCustomer(t, { gender: 'MALE' });
    const clash = await other.api.post('/enquiries', { businessId: v.businessId, serviceId: v.serviceId, eventDate, message: 'Are you available on this date?' });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('DATE_UNAVAILABLE');

    // A review or completion before the event is refused.
    expect((await c.api.post('/reviews', { bookingId, rating: 5 })).status).toBe(400);

    // Advance payment, verified with the provider, confirms the booking.
    const pay = await c.api.post(`/bookings/${bookingId}/pay`, { kind: 'ADVANCE' });
    expect(pay.status).toBe(201);
    expect(pay.body.amountPaise).toBe(2_000_000);
    const stillHeld = await c.api.get(`/bookings/${bookingId}`);
    expect(stillHeld.body.status).toBe('AWAITING_PAYMENT');
    const verify = await c.api.post('/payments/verify', t.rzp.customerPays(pay.body.orderId));
    expect(verify.status).toBe(200);
    const booking = await c.api.get(`/bookings/${bookingId}`);
    expect(booking.body.status).toBe('CONFIRMED');
    expect(booking.body.paidAmount).toBe(20000);

    expect((await v.api.post(`/bookings/${bookingId}/complete`)).status).toBe(400);
    expect((await c.api.post(`/bookings/${bookingId}/complete`)).status).toBe(403);

    const history = await t.prisma.bookingStatusHistory.findMany({ where: { bookingId }, orderBy: { createdAt: 'asc' } });
    expect(history.map((h) => h.toStatus)).toEqual(['ENQUIRY_RECEIVED', 'RESPONSE_PENDING', 'QUOTATION_SENT', 'AWAITING_PAYMENT', 'CONFIRMED']);
  });

  it('lets only one of two simultaneous acceptances take a single-capacity date', async () => {
    const v = await approvedVendor();
    const eventDate = futureDate(90);
    const customers = await Promise.all([registerCustomer(t, { gender: 'FEMALE' }), registerCustomer(t, { gender: 'MALE' })]);
    const quotes: string[] = [];
    for (const c of customers) {
      const e = await c.api.post('/enquiries', { businessId: v.businessId, serviceId: v.serviceId, eventDate, message: 'Please quote for our wedding day.' });
      expect(e.status).toBe(201);
      quotes.push(await quoteFor(v.api, e.body.id, eventDate));
    }
    const results = await Promise.all(customers.map((c, i) => c.api.post(`/quotations/${quotes[i]}/accept`)));
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((s) => s === 200 || s === 201)).toHaveLength(1);
    expect(codes).toContain(409);
    const held = await t.prisma.booking.count({ where: { businessId: v.businessId, eventDate: new Date(`${eventDate}T00:00:00Z`), status: { in: ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'] } } });
    expect(held).toBe(1);
  });

  it('hides unapproved vendors and refuses enquiries to them', async () => {
    const api = await t.client();
    const email = `${unique('vendor')}@example.test`;
    const reg = await api.post('/auth/register/vendor', { businessName: 'Pending Decor', ownerName: 'Meena', email, phone: mobile(), password: PASSWORD, categorySlugs: ['decor'], city: 'Salem', acceptTerms: true });
    expect(reg.status).toBe(201);
    const b = await t.prisma.business.findFirstOrThrow({ where: { owner: { email } } });
    expect((await (await t.client()).get(`/marketplace/businesses/${b.slug}`)).status).toBe(404);
    const c = await registerCustomer(t, { gender: 'MALE' });
    expect((await c.api.post('/enquiries', { businessId: b.id, message: 'Do you decorate halls in Salem?' })).status).toBe(404);
    // A customer cannot reach the vendor portal.
    expect((await c.api.get('/business/me')).status).toBe(403);
  });
});
