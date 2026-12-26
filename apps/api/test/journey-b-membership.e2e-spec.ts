/**
 * Journey B: a member buys a paid plan. Activation happens only after the server has verified the
 * payment with Razorpay (checkout signature + provider lookup, or a signed webhook), never because
 * the browser reports success.
 */
import request from 'supertest';
import { activeMember, createStaff, createTestApp, type Api, type TestApp } from './helpers';

describe('Journey B: paid membership', () => {
  let t: TestApp;
  let moderator: Api;
  let finance: Api;

  beforeAll(async () => {
    t = await createTestApp();
    moderator = await createStaff(t, 'STAFF', ['PROFILE_MODERATION']);
    finance = await createStaff(t, 'STAFF', ['PAYMENTS']);
  });
  afterAll(() => t.close());

  const planOf = async (api: Api) => (await api.get('/memberships/me')).body.plan?.code as string | undefined;
  const sendWebhook = (body: string, signature: string, eventId: string) =>
    request(t.app.getHttpServer())
      .post('/api/v1/payments/webhooks/razorpay')
      .set('content-type', 'application/json')
      .set('x-razorpay-signature', signature)
      .set('x-razorpay-event-id', eventId)
      .send(body);

  it('activates GOLD only after a verified, captured payment, and gates paid features', async () => {
    const m = await activeMember(t, moderator, 'MALE');
    expect(await planOf(m.api)).toBe('FREE');

    // Paid-only feature is refused on the free plan.
    const free = await m.api.get('/matches/search?sort=compatibility');
    expect(free.status).toBe(403);
    expect(free.body.code).toBe('PLAN_FEATURE');

    const terms = await m.api.post('/memberships/checkout', { planCode: 'GOLD' });
    expect(terms.status).toBe(400);

    const co = await m.api.post('/memberships/checkout', { planCode: 'GOLD', acceptTerms: true });
    expect(co.status).toBe(201);
    expect(co.body.amountPaise).toBe(69900);
    expect(co.body.currency).toBe('INR');
    expect(co.body.keyId).toBe('rzp_test_e2e');
    const orderId: string = co.body.orderId;

    // 1. A forged checkout response is rejected.
    const forged = await m.api.post('/payments/verify', { razorpay_order_id: orderId, razorpay_payment_id: 'pay_forged', razorpay_signature: 'deadbeef'.repeat(8) });
    expect(forged.status).toBe(400);
    expect(forged.body.code).toBe('PAYMENT_SIGNATURE_INVALID');
    expect(await planOf(m.api)).toBe('FREE');

    // 2. Paying less than the order amount is caught by the provider-side check.
    const short = t.rzp.customerPays(orderId, 'authorized', 100);
    const mismatch = await m.api.post('/payments/verify', short);
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.code).toBe('PAYMENT_MISMATCH');
    expect(await planOf(m.api)).toBe('FREE');

    // 3. The real payment: authorised at Razorpay, captured by the server, plan activated.
    const paid = t.rzp.customerPays(orderId, 'authorized');
    const ok = await m.api.post('/payments/verify', paid);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'CAPTURED', pending: false });
    expect(t.rzp.payments.get(paid.razorpay_payment_id)?.status).toBe('captured');
    expect(await planOf(m.api)).toBe('GOLD');

    // Replays are idempotent: one subscription, one invoice, one ledger entry.
    const again = await m.api.post('/payments/verify', paid);
    expect(again.status).toBe(200);
    const hook = t.rzp.webhook('payment.captured', paid.razorpay_payment_id);
    const w1 = await sendWebhook(hook.body, hook.signature, `evt_${paid.razorpay_payment_id}`);
    expect(w1.status).toBe(200);
    const w2 = await sendWebhook(hook.body, hook.signature, `evt_${paid.razorpay_payment_id}`);
    expect(w2.body.status).toBe('duplicate');
    const payment = await t.prisma.payment.findUniqueOrThrow({ where: { id: ok.body.paymentId }, include: { invoice: true } });
    expect(payment.verifiedVia).toBe('CHECKOUT_SIGNATURE');
    expect(await t.prisma.subscription.count({ where: { userId: m.user.id, status: 'ACTIVE' } })).toBe(1);
    expect(await t.prisma.transaction.count({ where: { paymentId: payment.id, type: 'PAYMENT' } })).toBe(1);
    expect(payment.invoice).toBeTruthy();

    // Paid feature now available.
    const gold = await m.api.get('/matches/search?sort=compatibility');
    expect(gold.status).toBe(200);

    // Invoice: owner can download, another member cannot.
    const pdf = await m.api.get(`/payments/${payment.id}/invoice.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    const other = await activeMember(t, moderator, 'FEMALE');
    const stolen = await other.api.get(`/payments/${payment.id}/invoice.pdf`);
    expect([403, 404]).toContain(stolen.status);
    // Staff need the PAYMENTS permission to open someone else's invoice.
    expect([403, 404]).toContain((await moderator.get(`/payments/${payment.id}/invoice.pdf`)).status);
    expect((await finance.get(`/payments/${payment.id}/invoice.pdf`)).status).toBe(200);

    // A full refund by finance staff ends the paid benefits.
    const notAllowed = await m.api.post(`/admin/payments/${payment.id}/refunds`, { amount: 699, reason: 'Member request' });
    expect(notAllowed.status).toBe(403);
    const tooMuch = await finance.post(`/admin/payments/${payment.id}/refunds`, { amount: 700, reason: 'Member request' });
    expect(tooMuch.status).toBe(400);
    const refund = await finance.post(`/admin/payments/${payment.id}/refunds`, { amount: 699, reason: 'Member request within the refund window' });
    expect(refund.status).toBe(201);
    expect(refund.body.status).toBe('PROCESSED');
    expect(t.rzp.refunds.at(-1)).toMatchObject({ payment_id: paid.razorpay_payment_id, amount: 69900 });
    expect(await planOf(m.api)).toBe('FREE');
    const audit = await t.prisma.adminAuditLog.findFirst({ where: { action: 'PAYMENT_REFUND_REQUESTED', entityId: payment.id } });
    expect(audit).toBeTruthy();
  });

  it('never sends a refund for a demo sample payment, and shows the member it is a sample', async () => {
    const m = await activeMember(t, moderator, 'FEMALE');
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: m.email } });
    const sample = await t.prisma.payment.create({
      data: {
        userId: user.id, purpose: 'SUBSCRIPTION', amount: 699, status: 'CAPTURED', provider: 'SAMPLE',
        providerOrderId: `SAMPLE-ORDER-${user.id}`, providerPaymentId: `SAMPLE-PAY-${user.id}`, verifiedVia: 'SAMPLE_DATA', verifiedAt: new Date(),
      },
    });
    const refundsBefore = t.rzp.refunds.length;
    const refused = await finance.post(`/admin/payments/${sample.id}/refunds`, { amount: 699, reason: 'Member request' });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('sample record');
    expect(t.rzp.refunds.length).toBe(refundsBefore);
    expect(await t.prisma.refund.count({ where: { paymentId: sample.id } })).toBe(0);
    const mine = await m.api.get('/payments/me');
    expect(mine.body.items.find((p: { id: string }) => p.id === sample.id)?.provider).toBe('SAMPLE');
  });

  it('activates from a signed webhook when the browser never comes back, and rejects unsigned webhooks', async () => {
    const m = await activeMember(t, moderator, 'FEMALE');
    const co = await m.api.post('/memberships/checkout', { planCode: 'SILVER', acceptTerms: true });
    expect(co.status).toBe(201);
    expect(co.body.amountPaise).toBe(49900);

    // The customer pays, closes the tab; Razorpay captures and calls the webhook.
    const paid = t.rzp.customerPays(co.body.orderId, 'captured');
    const hook = t.rzp.webhook('payment.captured', paid.razorpay_payment_id);

    const unsigned = await sendWebhook(hook.body, 'not-a-signature', 'evt_bad');
    expect(unsigned.status).toBe(400);
    const tampered = await sendWebhook(hook.body.replace('"captured"', '"captured" '), hook.signature, 'evt_tampered');
    expect(tampered.status).toBe(400);
    expect(await planOf(m.api)).toBe('FREE');

    const ok = await sendWebhook(hook.body, hook.signature, `evt_${paid.razorpay_payment_id}`);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('processed');
    expect(await planOf(m.api)).toBe('SILVER');
    const p = await t.prisma.payment.findFirstOrThrow({ where: { providerOrderId: co.body.orderId } });
    expect(p.verifiedVia).toBe('WEBHOOK');
  });

  it('does not activate for a correctly signed but unknown provider payment, or a failed one', async () => {
    const m = await activeMember(t, moderator, 'MALE');
    const co = await m.api.post('/memberships/checkout', { planCode: 'DIAMOND', acceptTerms: true });
    const { createHmac } = await import('crypto');
    const { TEST_RAZORPAY } = await import('./env');
    const fakeId = 'pay_never_happened';
    const sig = createHmac('sha256', TEST_RAZORPAY.keySecret).update(`${co.body.orderId}|${fakeId}`).digest('hex');
    const r = await m.api.post('/payments/verify', { razorpay_order_id: co.body.orderId, razorpay_payment_id: fakeId, razorpay_signature: sig });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(await planOf(m.api)).toBe('FREE');

    const failed = t.rzp.customerPays(co.body.orderId, 'failed');
    const f = await m.api.post('/payments/verify', failed);
    expect(f.status).toBe(400);
    expect(f.body.code).toBe('PAYMENT_FAILED');
    expect(await planOf(m.api)).toBe('FREE');

    // Someone else's order cannot be verified against this account.
    const intruder = await activeMember(t, moderator, 'FEMALE');
    const good = t.rzp.customerPays(co.body.orderId, 'authorized');
    const stolen = await intruder.api.post('/payments/verify', good);
    expect(stolen.status).toBe(404);
    expect(await planOf(intruder.api)).toBe('FREE');
  });
});
