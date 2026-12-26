/**
 * Adds SAMPLE payment records to a demo site whose members are all sample accounts (run after
 * seed-demo.mjs and seed-demo-extra.mjs): paid memberships, booking advances and balances, a partner
 * order payment, failed attempts, a full refund and the commissions that follow from them.
 *
 * No money moves and Razorpay is never called. Each row has provider "SAMPLE", references that start
 * with SAMPLE-, and verifiedVia "SAMPLE_DATA". The screens tag these rows as samples, their receipts are
 * titled "Sample receipt" and say no money was taken, and the API refuses to refund them. Everything
 * that follows a payment (receipt, ledger entry, booking or membership change, commission,
 * notifications) is done by the API's own PaymentsService, so the records match what a real payment
 * would leave behind.
 *
 * Safety: the script stops unless DEMO_SAMPLE_PAYMENTS=yes, every customer in the database has an
 * @sample.vivahaa.test address, and the database holds no payment from a real provider. It only ever
 * writes payments for sample accounts.
 *
 * Usage, from apps/api after `npm run build` (the API's own settings come from apps/api/.env; the
 * database URL in the environment wins over the one in that file):
 *   DEMO_SAMPLE_PAYMENTS=yes DATABASE_URL=<the demo database> DEMO_API=<that site's API base URL> \
 *   DEMO_ADMIN_EMAIL=... DEMO_ADMIN_PASSWORD=... DEMO_PASSWORD=... node scripts/seed-demo-payments.mjs
 *
 * DEMO_API must serve the same database as DATABASE_URL: bookings are created and moved through the
 * API exactly as the app does, and only the payment step itself is written here. Finished steps are
 * recorded in DEMO_STATE (default: a file in the temp folder), so a rerun continues where it stopped.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, DOMAIN, istDate } from './demo-lib.mjs';

const API = process.env.DEMO_API;
const ADMIN_EMAIL = process.env.DEMO_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD;
const PASSWORD = process.env.DEMO_PASSWORD;
const STATE_FILE = process.env.DEMO_STATE ?? path.join(tmpdir(), 'vivahaa-demo-payments-state.json');
if (process.env.DEMO_SAMPLE_PAYMENTS !== 'yes') {
  console.error('This writes sample payment records. Set DEMO_SAMPLE_PAYMENTS=yes to confirm the database is a demo.');
  process.exit(2);
}
if (!API || !process.env.DATABASE_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD || !PASSWORD) {
  console.error('Set DATABASE_URL, DEMO_API, DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD and DEMO_PASSWORD.');
  process.exit(2);
}
const passwordFor = (email) => (email === ADMIN_EMAIL ? ADMIN_PASSWORD : PASSWORD);

// ── The API's own services, from the build in apps/api/dist ───────────────────────────────────
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(apiDir); // load-env reads apps/api/.env from the working folder
process.env.DISABLE_BACKGROUND_JOBS = 'true';
const require = createRequire(import.meta.url);
const dist = (p) => require(path.join(apiDir, 'dist', p));
dist('load-env.js');
require('reflect-metadata');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = dist('app.module.js');
const { PrismaService } = dist('common/prisma.service.js');
const { AuditService } = dist('modules/audit/audit.service.js');
const { PaymentsService, SAMPLE_PROVIDER } = dist('modules/payments/payments.service.js');
const { effectivePrice } = dist('modules/membership/membership.service.js');

// ── Resumable steps ───────────────────────────────────────────────────────────────────────────
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {};
const failures = [];
async function once(key, fn) {
  if (key in state) return state[key];
  try {
    const value = (await fn()) ?? true;
    state[key] = value;
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    console.log(`ok    ${key}`);
    return value;
  } catch (e) {
    failures.push(key);
    console.log(`FAIL  ${key}: ${e.message}`);
    return undefined;
  }
}

// ── Signed-in API clients (bookings move through the API, as in the app) ───────────────────────
const clients = new Map();
async function as(key) {
  if (!clients.has(key)) {
    const email = key === 'admin' ? ADMIN_EMAIL : `${key}@${DOMAIN}`;
    clients.set(key, await new Client(API, passwordFor).signIn(email));
  }
  return clients.get(key);
}
const businesses = {};
async function business(key) {
  if (!businesses[key]) {
    const c = await as(key);
    const b = await c.must('GET', '/business/me');
    const services = b.type === 'VENDOR' ? await c.must('GET', '/business/me/services') : [];
    businesses[key] = { id: b.id, service: services[0] };
  }
  return businesses[key];
}
/** Enquiry → quotation → accepted, returning the booking the acceptance created. */
async function bookThrough(customer, vendor, enquiry, items, extra) {
  const b = await business(vendor);
  const e = await (await as(customer)).must('POST', '/enquiries', { businessId: b.id, serviceId: b.service?.id, ...enquiry });
  const v = await as(vendor);
  const q = await v.must('POST', '/quotations', { enquiryId: e.id, items, validUntil: istDate(14), notes: 'Sample quotation for the demo.', ...extra });
  await v.must('POST', `/quotations/${q.id}/send`);
  const accepted = await (await as(customer)).must('POST', `/quotations/${q.id}/accept`);
  return { id: accepted.id, bookingNumber: accepted.bookingNumber };
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const payments = app.get(PaymentsService);
  const audit = app.get(AuditService);
  try {
    // Refuse anything that is not a sample-only demo database.
    const outsiders = await prisma.user.count({ where: { role: 'CUSTOMER', NOT: { email: { endsWith: `@${DOMAIN}` } } } });
    if (outsiders) throw new Error(`Refusing: ${outsiders} customer account(s) are not @${DOMAIN} sample accounts.`);
    const real = await prisma.payment.count({ where: { provider: { not: SAMPLE_PROVIDER } } });
    if (real) throw new Error(`Refusing: the database already holds ${real} payment(s) from a real provider.`);
    const admin = await as('admin');
    const adminMe = await admin.must('GET', '/auth/me');
    const adminRow = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });
    if (adminRow?.id !== adminMe.id) throw new Error('DEMO_API and DATABASE_URL do not point at the same database.');

    const sampleUser = async (key) => {
      const u = await prisma.user.findUniqueOrThrow({ where: { email: `${key}@${DOMAIN}` } });
      if (u.role !== 'CUSTOMER') throw new Error(`${u.email} is not a member account`);
      return u;
    };
    /** A payment row awaiting the provider, as createOrder leaves it, but marked as a sample. */
    const samplePayment = async (ref, data) => {
      const providerOrderId = `SAMPLE-ORDER-${ref}`;
      const existing = await prisma.payment.findUnique({ where: { providerOrderId } });
      if (existing) return existing;
      const owner = await prisma.user.findUniqueOrThrow({ where: { id: data.userId } });
      if (!owner.email.endsWith(`@${DOMAIN}`)) throw new Error(`Refusing: ${owner.email} is not a sample account.`);
      if (!Number.isInteger(data.amount) || data.amount < 1) throw new Error(`Nothing to pay for ${ref}`);
      return prisma.payment.create({ data: { ...data, provider: SAMPLE_PROVIDER, providerOrderId } });
    };
    const capture = async (ref, data, method) => {
      const p = await samplePayment(ref, data);
      await payments.markCaptured(p.id, `SAMPLE-PAY-${ref}`, method, 'SAMPLE_DATA');
      return p.id;
    };
    const fail = async (ref, data, reason) => {
      const p = await samplePayment(ref, data);
      await payments.markFailed(p.id, reason);
      return p.id;
    };
    /** A membership checkout as MembershipService.checkout starts it: a subscription awaiting payment. */
    const checkout = async (ref, key, planCode) => {
      const user = await sampleUser(key);
      const existing = await prisma.payment.findUnique({ where: { providerOrderId: `SAMPLE-ORDER-${ref}` } });
      if (existing) return { userId: user.id, purpose: 'SUBSCRIPTION', amount: existing.amount, subscriptionId: existing.subscriptionId };
      const plan = await prisma.membershipPlan.findUniqueOrThrow({ where: { code: planCode } });
      const amount = await payments.chargeFor(effectivePrice(plan));
      const sub = await prisma.subscription.create({ data: { userId: user.id, planId: plan.id, amount, status: 'PENDING_PAYMENT' } });
      await prisma.subscriptionHistory.create({ data: { subscriptionId: sub.id, userId: user.id, action: 'CHECKOUT_STARTED', toPlanId: plan.id } });
      return { userId: user.id, purpose: 'SUBSCRIPTION', amount, subscriptionId: sub.id };
    };
    /** A full refund as PaymentsService.refund records it, settled without calling Razorpay. */
    const refundInFull = async (ref, paymentId, reason) => {
      const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (p.provider !== SAMPLE_PROVIDER) throw new Error('Only sample payments can be refunded here.');
      const providerRefundId = `SAMPLE-RFND-${ref}`;
      let r = await prisma.refund.findUnique({ where: { providerRefundId } });
      if (!r) {
        r = await prisma.refund.create({ data: { paymentId, amount: p.amount, reason, status: 'PROCESSING', providerRefundId, requestedById: adminMe.id, approvedById: adminMe.id } });
        await audit.log({ actorId: adminMe.id, action: 'PAYMENT_REFUND_REQUESTED', entityType: 'Payment', entityId: paymentId, reason, details: { amount: p.amount, refundId: r.id } });
      }
      await payments.finalizeRefund(r.id);
      return r.id;
    };
    const booking = (id) => prisma.booking.findUniqueOrThrow({ where: { id } });
    const advanceOf = async (id) => {
      const b = await booking(id);
      return { userId: b.customerId, purpose: 'BOOKING_ADVANCE', amount: b.advanceAmount - b.paidAmount, bookingId: b.id };
    };
    const balanceOf = async (id) => {
      const b = await booking(id);
      return { userId: b.customerId, purpose: 'BOOKING_BALANCE', amount: b.totalAmount - b.paidAmount, bookingId: b.id };
    };

    // Commission is recorded when a payment is captured, so the vendors need a rate first.
    await once('commission:vendor-rates', async () => {
      const vendors = await prisma.business.findMany({ where: { type: 'VENDOR', status: 'APPROVED', owner: { email: { endsWith: `@${DOMAIN}` } } } });
      for (const v of vendors) await admin.must('PATCH', `/admin/vendors/${v.id}/settings`, { commissionPct: 5, reason: 'Sample commission rate for the demo.' });
      return vendors.length;
    });

    // Memberships bought online, one failed attempt, and one refunded in full.
    await once('pay:nandhini-gold', async () => capture('M01', await checkout('M01', 'nandhini', 'GOLD'), 'upi'));
    await once('pay:karthik-silver', async () => capture('M02', await checkout('M02', 'karthik', 'SILVER'), 'card'));
    await once('pay:daniel-diamond', async () => capture('M03', await checkout('M03', 'daniel', 'DIAMOND'), 'netbanking'));
    await once('pay:lakshmi-gold', async () => capture('M04', await checkout('M04', 'lakshmi', 'GOLD'), 'upi'));
    await once('pay:sangeetha-platinum', async () => capture('M05', await checkout('M05', 'sangeetha', 'PLATINUM'), 'card'));
    await once('pay:meenakshi-gold-failed', async () => fail('M06', await checkout('M06', 'meenakshi', 'GOLD'), 'Sample: the bank declined the card. No money was taken.'));
    const vigneshSilver = await once('pay:vignesh-silver', async () => capture('M07', await checkout('M07', 'vignesh', 'SILVER'), 'upi'));
    if (vigneshSilver) await once('refund:vignesh-silver', () => refundInFull('M07', vigneshSilver, 'Sample: bought by mistake; refunded in full within the refund window.'));

    // Kavya pays for her invitation order online.
    await once('pay:kavya-invitations-order', async () => {
      const o = await prisma.order.findFirstOrThrow({ where: { customer: { email: `bride@${DOMAIN}` }, status: { in: ['PLACED', 'CONFIRMED', 'DISPATCHED'] }, paidAmount: 0, items: { some: { name: { contains: 'invitation', mode: 'insensitive' } } } } });
      return capture('O01', { userId: o.customerId, purpose: 'ORDER', amount: o.totalAmount - o.paidAmount, orderId: o.id }, 'upi');
    });

    // Sangeetha: photography advance paid online, so the booking confirms itself.
    const sangeetha = await once('booking:sangeetha-photo', () =>
      bookThrough('sangeetha', 'photo', { eventDate: istDate(75), eventCity: 'Coimbatore', guestCount: 500, message: 'Candid and traditional photography for our wedding day.' },
        [{ description: 'Wedding-day candid and traditional photography with album', quantity: 1, unitPrice: 60000 }], { advancePct: 25, eventDate: istDate(75) }));
    if (sangeetha) await once('pay:sangeetha-photo-advance', async () => capture('B01', await advanceOf(sangeetha.id), 'card'));

    // Meenakshi: the venue advance failed, so the booking is still awaiting payment.
    const meenakshi = await once('booking:meenakshi-venue', () =>
      bookThrough('meenakshi', 'venue', { eventDate: istDate(100), eventCity: 'Namakkal', guestCount: 600, message: 'The hall and dining hall for our wedding.' },
        [{ description: 'Marriage hall and dining hall for one day', quantity: 1, unitPrice: 95000 }], { advancePct: 30, eventDate: istDate(100) }));
    if (meenakshi) await once('pay:meenakshi-venue-advance-failed', async () => fail('B02', await advanceOf(meenakshi.id), 'Sample: the bank did not confirm the transfer. No money was taken.'));

    // Daniel: advance paid, then cancelled, then refunded in full (Refund pending → Refunded).
    const daniel = await once('booking:daniel-catering', () =>
      bookThrough('daniel', 'catering', { eventDate: istDate(50), eventCity: 'Erode', guestCount: 200, message: 'Lunch for our wedding reception, about 200 guests.' },
        [{ description: 'Wedding lunch (per plate)', quantity: 200, unitPrice: 400 }], { advancePct: 20, eventDate: istDate(50) }));
    if (daniel) {
      const paid = await once('pay:daniel-catering-advance', async () => capture('B03', await advanceOf(daniel.id), 'upi'));
      await once('cancel:daniel-catering', async () => (await as('daniel')).must('POST', `/bookings/${daniel.id}/cancel`, { reason: 'Sample: the family decided on a small function at home.' }));
      if (paid) await once('refund:daniel-catering-advance', () => refundInFull('B03', paid, 'Sample: cancelled 50 days before the event; full refund under the vendor terms.'));
    }

    // Vignesh: engagement shoot today, advance and balance both paid online, then completed.
    const vignesh = await once('booking:vignesh-photo-today', () =>
      bookThrough('vignesh', 'photo', { eventDate: istDate(0), eventCity: 'Madurai', guestCount: 120, message: 'Photography for our engagement this evening.' },
        [{ description: 'Engagement photography (4 hours) with edited photos', quantity: 1, unitPrice: 25000 }], { advancePct: 40, eventDate: istDate(0) }));
    if (vignesh) {
      await once('pay:vignesh-photo-advance', async () => capture('B04', await advanceOf(vignesh.id), 'upi'));
      await once('complete:vignesh-photo', async () => (await as('photo')).must('POST', `/bookings/${vignesh.id}/complete`));
      await once('pay:vignesh-photo-balance', async () => capture('B05', await balanceOf(vignesh.id), 'card'));
    }

    // Commission statuses: one paid out, one approved, the rest pending (a refunded one is cancelled automatically).
    const commissionFor = (ref) => prisma.commission.findFirst({ where: { payment: { providerOrderId: `SAMPLE-ORDER-${ref}` } } });
    await once('commission:vignesh-advance-paid', async () => {
      const c = await commissionFor('B04');
      if (!c) throw new Error('No commission recorded for B04');
      if (c.status === 'PENDING') await admin.must('PATCH', `/admin/payments/commissions/${c.id}`, { status: 'APPROVED' });
      await admin.must('PATCH', `/admin/payments/commissions/${c.id}`, { status: 'PAID', note: 'Sample: transfer reference SAMPLE-NEFT-0001. No money moved.' });
      return c.id;
    });
    await once('commission:lakshmi-membership-approved', async () => {
      const c = await commissionFor('M04');
      if (!c) throw new Error('No partner commission recorded for M04');
      await admin.must('PATCH', `/admin/payments/commissions/${c.id}`, { status: 'APPROVED' });
      return c.id;
    });

    const counts = await prisma.payment.groupBy({ by: ['status'], where: { provider: SAMPLE_PROVIDER }, _count: true, _sum: { amount: true } });
    console.log('\nSample payments by status:');
    for (const c of counts) console.log(`  ${c.status.padEnd(18)} ${String(c._count).padStart(3)}   ₹${(c._sum.amount ?? 0).toLocaleString('en-IN')}`);
  } finally {
    await app.close();
  }
  if (failures.length) {
    console.log(`\n${failures.length} step(s) failed: ${failures.join(', ')}. Rerun to retry them.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
