import 'reflect-metadata';
import { NotFoundException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Permission, Role } from '@prisma/client';
import { createHmac, randomBytes } from 'crypto';
import sharp from 'sharp';
import request from 'supertest';
import { loadTestEnv, TEST_RAZORPAY } from './env';

loadTestEnv();

// Imported after the environment is set, because configuration is read at construction.
/* eslint-disable @typescript-eslint/no-require-imports */
const { AppModule } = require('../src/app.module') as typeof import('../src/app.module');
const { configureApp } = require('../src/app.setup') as typeof import('../src/app.setup');
const { AppConfig } = require('../src/config/app-config') as typeof import('../src/config/app-config');
const { RazorpayClient } = require('../src/modules/payments/razorpay.client') as typeof import('../src/modules/payments/razorpay.client');
const { EmailProvider } = require('../src/modules/notifications/providers') as typeof import('../src/modules/notifications/providers');
const { PrismaService } = require('../src/common/prisma.service') as typeof import('../src/common/prisma.service');
const { hashSecret } = require('../src/common/crypto') as typeof import('../src/common/crypto');
/* eslint-enable @typescript-eslint/no-require-imports */

type RzpOrder = import('../src/modules/payments/razorpay.client').RazorpayOrder;
type RzpPayment = import('../src/modules/payments/razorpay.client').RazorpayPayment;
type RzpRefund = import('../src/modules/payments/razorpay.client').RazorpayRefund;
export type Prisma = InstanceType<typeof PrismaService>;

// ── Fakes ───────────────────────────────────────────────────────────────────

/** Records outgoing email instead of sending it. */
export class FakeEmail {
  sent: { to: string; subject: string; text: string }[] = [];
  async send(to: string, subject: string, text: string) {
    this.sent.push({ to, subject, text });
    return { ok: true, providerMessageId: `fake-${this.sent.length}` };
  }
  lastCode(to: string): string {
    const m = [...this.sent].reverse().find((e) => e.to === to && /^\d{6} is your/.test(e.subject));
    if (!m) throw new Error(`No code emailed to ${to}`);
    return m.subject.slice(0, 6);
  }
}

/**
 * Stands in for Razorpay's servers only. The real client's signature checks still run, so a test
 * can only mark something paid by producing what Razorpay itself would: a payment at the provider
 * plus a correctly signed checkout response or webhook.
 */
export class FakeRazorpay extends RazorpayClient {
  orders = new Map<string, RzpOrder>();
  payments = new Map<string, RzpPayment>();
  refunds: RzpRefund[] = [];
  private seq = 0;

  override async createOrder(amountPaise: number, receipt: string) {
    const o: RzpOrder = { id: `order_${++this.seq}${randomBytes(3).toString('hex')}`, amount: amountPaise, currency: 'INR', receipt, status: 'created' };
    this.orders.set(o.id, o);
    return o;
  }
  override async fetchPayment(id: string) {
    const p = this.payments.get(id);
    if (!p) throw new NotFoundException('Unknown payment at provider');
    return { ...p };
  }
  override async capture(id: string) {
    const p = this.payments.get(id)!;
    p.status = 'captured';
    return { ...p };
  }
  override async refund(paymentId: string, amountPaise: number) {
    const r: RzpRefund = { id: `rfnd_${++this.seq}`, payment_id: paymentId, amount: amountPaise, status: 'processed' };
    this.refunds.push(r);
    return r;
  }

  /** What Razorpay Checkout does when the customer completes payment for an order. */
  customerPays(orderId: string, status: RzpPayment['status'] = 'authorized', amountPaise?: number) {
    const o = this.orders.get(orderId);
    if (!o) throw new Error(`Unknown order ${orderId}`);
    const p: RzpPayment = { id: `pay_${++this.seq}${randomBytes(3).toString('hex')}`, order_id: orderId, amount: amountPaise ?? o.amount, currency: 'INR', status, method: 'upi' };
    this.payments.set(p.id, p);
    return {
      razorpay_order_id: orderId,
      razorpay_payment_id: p.id,
      razorpay_signature: createHmac('sha256', TEST_RAZORPAY.keySecret).update(`${orderId}|${p.id}`).digest('hex'),
    };
  }

  /** A webhook body and signature exactly as Razorpay would send them. */
  webhook(event: string, paymentId: string) {
    const p = this.payments.get(paymentId)!;
    const body = JSON.stringify({ event, payload: { payment: { entity: p } }, created_at: Math.floor(Date.now() / 1000) });
    return { body, signature: createHmac('sha256', TEST_RAZORPAY.webhookSecret).update(body).digest('hex') };
  }
}

// ── App and client ──────────────────────────────────────────────────────────

export interface TestApp {
  app: INestApplication;
  prisma: Prisma;
  email: FakeEmail;
  rzp: FakeRazorpay;
  client: () => Promise<Api>;
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const email = new FakeEmail();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailProvider)
    .useValue(email)
    .overrideProvider(RazorpayClient)
    .useFactory({ factory: (config: InstanceType<typeof AppConfig>) => new FakeRazorpay(config), inject: [AppConfig] })
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  const rzp = app.get(RazorpayClient) as FakeRazorpay;
  return {
    app,
    prisma,
    email,
    rzp,
    client: async () => new Api(app).init(),
    close: () => app.close(),
  };
}

/** A browser-like client: keeps cookies and sends the CSRF header on state-changing requests. */
export class Api {
  /** The underlying cookie-keeping agent, for requests that deliberately omit the CSRF header. */
  readonly agent: ReturnType<typeof request.agent>;
  csrf = '';
  constructor(app: INestApplication) {
    this.agent = request.agent(app.getHttpServer());
  }
  async init() {
    const r = await this.agent.get('/api/v1/auth/csrf');
    this.csrf = r.body.csrfToken;
    return this;
  }
  private track = (r: request.Response) => {
    if (r.body?.csrfToken) this.csrf = r.body.csrfToken;
    return r;
  };
  get(url: string) {
    return this.agent.get(`/api/v1${url}`);
  }
  post(url: string, body?: object) {
    return this.agent.post(`/api/v1${url}`).set('x-csrf-token', this.csrf).send(body ?? {}).then(this.track);
  }
  put(url: string, body?: object) {
    return this.agent.put(`/api/v1${url}`).set('x-csrf-token', this.csrf).send(body ?? {});
  }
  patch(url: string, body?: object) {
    return this.agent.patch(`/api/v1${url}`).set('x-csrf-token', this.csrf).send(body ?? {});
  }
  delete(url: string) {
    return this.agent.delete(`/api/v1${url}`).set('x-csrf-token', this.csrf);
  }
  upload(url: string, file: Buffer, filename: string, fields: Record<string, string> = {}) {
    let req = this.agent.post(`/api/v1${url}`).set('x-csrf-token', this.csrf);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    return req.attach('file', file, filename);
  }
}

// ── Builders ────────────────────────────────────────────────────────────────

let counter = 0;
export const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(++counter).toString(36)}`;
export const PASSWORD = 'Str0ng!Passw0rd';

export function mobile() {
  return `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
}

export async function registerCustomer(t: TestApp, opts: { gender: 'MALE' | 'FEMALE'; name?: string; dealerCode?: string; extra?: object }) {
  const api = await t.client();
  const email = `${unique('cust')}@example.test`;
  const res = await api.post('/auth/register/customer', {
    fullName: opts.name ?? (opts.gender === 'MALE' ? 'Arun Kumar' : 'Divya Lakshmi'),
    email, mobile: mobile(), password: PASSWORD, gender: opts.gender, acceptTerms: true, dealerCode: opts.dealerCode, ...opts.extra,
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return { api, email, user: res.body.user as { id: string; role: Role } };
}

/** Uses the code emailed at registration (asking for another within a minute is throttled). */
export async function verifyEmail(t: TestApp, api: Api, email: string) {
  const r2 = await api.post('/auth/otp/verify', { email, purpose: 'VERIFY_EMAIL', code: t.email.lastCode(email) });
  if (r2.status !== 200) throw new Error(`otp verify ${r2.status} ${JSON.stringify(r2.body)}`);
}

export function profileSections(gender: 'MALE' | 'FEMALE', city = 'Coimbatore') {
  const male = gender === 'MALE';
  return {
    basic: {
      fullName: male ? 'Arun Kumar' : 'Divya Lakshmi', gender, dateOfBirth: male ? '1994-05-10' : '1997-03-12', profileCreatedBy: 'SELF',
      maritalStatus: 'NEVER_MARRIED', heightCm: male ? 175 : 162, motherTongue: 'Tamil', state: 'Tamil Nadu', city,
    },
    religion: { religionId: 'hindu', nakshatra: male ? 'Ashwini' : 'Rohini', rasi: male ? 'Mesha' : 'Vrishabha' },
    education: { highestQualification: 'POSTGRADUATE', course: 'M.Tech' },
    profession: { employmentType: 'PRIVATE', profession: 'Software Engineer', incomeBracket: '10_20L' },
    family: { familyType: 'NUCLEAR', father: { name: 'Father', phone: '9876543210' } },
    lifestyle: { foodPreference: 'VEGETARIAN', aboutMe: 'Calm, family oriented, enjoys music.' },
    partner: { ageMin: 22, ageMax: 35, religionIds: ['hindu'] },
  };
}

export async function completeProfile(api: Api, gender: 'MALE' | 'FEMALE', city?: string) {
  for (const [section, body] of Object.entries(profileSections(gender, city))) {
    const r = await api.put(`/profiles/me/sections/${section}`, body);
    if (r.status !== 200) throw new Error(`section ${section} failed ${r.status} ${JSON.stringify(r.body)}`);
  }
  const s = await api.post('/profiles/me/submit');
  if (![200, 201].includes(s.status)) throw new Error(`submit failed ${s.status} ${JSON.stringify(s.body)}`);
  return (await api.get('/profiles/me')).body as { id: string; profileCode: string; status: string };
}

/** Creates a staff member directly (only super admins or the CLI can do this in production). */
export async function createStaff(t: TestApp, role: 'STAFF' | 'SUPER_ADMIN', permissions: Permission[] = []) {
  const email = `${unique('staff')}@example.test`;
  await t.prisma.user.create({
    data: {
      email, fullName: 'Test Staff', role, passwordHash: await hashSecret(PASSWORD), emailVerifiedAt: new Date(),
      staffPermissions: { create: permissions.map((permission) => ({ permission })) },
    },
  });
  const api = await t.client();
  const r = await api.post('/auth/login', { email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`staff login ${r.status}`);
  return api;
}

/** A small, valid image and PDF for upload tests. */
export const pngImage = () => sharp({ create: { width: 320, height: 320, channels: 3, background: { r: 100, g: 28, b: 50 } } }).png().toBuffer();
export const pdfDoc = () =>
  Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

/** Ready, active member with a complete, approved profile. */
export async function activeMember(t: TestApp, moderator: Api, gender: 'MALE' | 'FEMALE', opts: { dealerCode?: string; city?: string } = {}) {
  const m = await registerCustomer(t, { gender, dealerCode: opts.dealerCode });
  await verifyEmail(t, m.api, m.email);
  const profile = await completeProfile(m.api, gender, opts.city);
  const d = await moderator.post(`/admin/moderation/profiles/${profile.id}/decision`, { action: 'APPROVE' });
  if (d.status !== 200) throw new Error(`approve failed ${d.status} ${JSON.stringify(d.body)}`);
  return { ...m, profile };
}

export const futureDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
