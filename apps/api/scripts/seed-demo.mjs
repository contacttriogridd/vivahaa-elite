/**
 * Fills a DEMO database with clearly labelled sample data, by driving a running API exactly as the app
 * does: register, verify the emailed code, fill each profile section, submit, and approve as an admin.
 * Everything passes the same validation and business rules as real use.
 *
 * Never run this against a live database. Every record is sample data, and the site that shows it must
 * be built with NEXT_PUBLIC_DEMO_MODE=true so that each page says so.
 *
 * Usage (the API must run with DEV_MAIL_DIR set, so the codes can be read back):
 *   DEMO_API=http://localhost:4100 DEMO_MAIL_DIR=<the API's DEV_MAIL_DIR> \
 *   DEMO_ADMIN_EMAIL=... DEMO_ADMIN_PASSWORD=... DEMO_PASSWORD=... node scripts/seed-demo.mjs
 *
 * DEMO_PASSWORD becomes the password of every sample account. Run it once, on an empty database (after
 * migrations, prisma/seed.ts and the super admin); accounts that already exist are skipped.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

const API = (process.env.DEMO_API ?? 'http://localhost:4000').replace(/\/$/, '');
const MAIL_DIR = process.env.DEMO_MAIL_DIR;
const ADMIN_EMAIL = process.env.DEMO_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD;
const PASSWORD = process.env.DEMO_PASSWORD;
if (!MAIL_DIR || !ADMIN_EMAIL || !ADMIN_PASSWORD || !PASSWORD) {
  console.error('Set DEMO_MAIL_DIR, DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD and DEMO_PASSWORD.');
  process.exit(2);
}
const DOMAIN = 'sample.vivahaa.test';
const NOTE = 'Sample profile created for the Vivahaa Elite demo.';
const BIZ_NOTE = 'Sample listing created for the Vivahaa Elite demo; not a real business.';

// ── A small browser-like client: keeps cookies and sends the CSRF header ──────────────────────
class Client {
  cookies = new Map();
  csrf = '';
  async init() {
    const r = await this.req('GET', '/auth/csrf');
    this.csrf = r.body.csrfToken;
    return this;
  }
  async req(method, p, body, form) {
    const headers = { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (method !== 'GET') headers['x-csrf-token'] = this.csrf;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${API}/api/v1${p}`, { method, headers, body: payload });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let json = text;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    if (json && json.csrfToken) this.csrf = json.csrfToken;
    if (this.cookies.get('ve_csrf')) this.csrf = decodeURIComponent(this.cookies.get('ve_csrf'));
    return { status: res.status, body: json };
  }
  async must(method, p, body) {
    let r = await this.req(method, p, body);
    // Sign-ins are short-lived; against a distant database the run can outlast one, so sign in again once.
    if (r.status === 401 && this.email) {
      await this.signIn(this.email);
      r = await this.req(method, p, body);
    }
    if (r.status >= 300) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
  async signIn(email) {
    this.email = email;
    this.cookies.clear();
    await this.init();
    const r = await this.req('POST', '/auth/login', { email, password: email === ADMIN_EMAIL ? ADMIN_PASSWORD : PASSWORD });
    if (r.status >= 300) throw new Error(`sign in ${email} -> ${r.status} ${JSON.stringify(r.body)}`);
    return this;
  }
  async upload(p, buffer, filename, type, fields = {}) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([buffer], { type }), filename);
    const r = await this.req('POST', p, undefined, form);
    if (r.status >= 300) throw new Error(`upload ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

/** The newest code emailed to `to`, read from the API's development mail folder. */
async function emailCode(to) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    let files = [];
    try {
      files = readdirSync(MAIL_DIR)
        .filter((f) => f.endsWith('.eml'))
        .map((f) => ({ f, t: statSync(path.join(MAIL_DIR, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t);
    } catch {
      /* folder not created yet */
    }
    for (const { f } of files) {
      const raw = readFileSync(path.join(MAIL_DIR, f), 'utf8');
      if (!raw.includes(`To: ${to}`)) continue;
      const code = /\b(\d{6})\b/.exec(raw.split('Content-Type: text/plain')[1] ?? raw)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`No code emailed to ${to}`);
}

const futureDate = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** A plain monogram logo, so sample businesses do not borrow anyone's real artwork. */
function monogram(text) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">
    <rect width="320" height="320" fill="#641C32"/>
    <circle cx="160" cy="160" r="120" fill="none" stroke="#C5A46D" stroke-width="6"/>
    <text x="160" y="190" font-family="Georgia, serif" font-size="96" fill="#FAF7F1" text-anchor="middle">${text}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Submitting a business requires a verification document. Sample businesses get this placeholder, which
 * says plainly that it is not a real document; it is left unreviewed, so no business shows as verified.
 */
function placeholderPdf(businessName) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 64 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(20).text('SAMPLE PLACEHOLDER - NOT A REAL DOCUMENT', { align: 'center' });
    doc.moveDown().fontSize(12).text(`Uploaded by the demo data script for "${businessName}", a sample listing on a Vivahaa Elite demonstration site. It is not an identity, tax or business document and must never be accepted as verification.`);
    doc.end();
  });
}

// ── Sample people (fictional; no photographs) ─────────────────────────────────────────────────
const MEMBERS = [
  { key: 'bride', name: 'Kavya Ramesh', gender: 'FEMALE', dob: '1998-02-14', city: 'Coimbatore', height: 160, religionId: 'hindu', nakshatra: 'Rohini', rasi: 'Vrishabha', edu: ['GRADUATE', 'B.Com'], job: ['PRIVATE', 'Accountant', '5_10L'], family: 'NUCLEAR', food: 'VEGETARIAN', about: 'Cheerful and close to my family. I enjoy Carnatic music and cooking for friends.' },
  { key: 'nandhini', name: 'Nandhini Selvam', gender: 'FEMALE', dob: '1996-07-03', city: 'Erode', height: 158, religionId: 'hindu', nakshatra: 'Hasta', rasi: 'Kanya', edu: ['POSTGRADUATE', 'M.Sc Chemistry'], job: ['GOVERNMENT', 'College lecturer', '5_10L'], family: 'JOINT', food: 'VEGETARIAN', about: 'Teaching is my passion. I value simplicity and respect for elders.' },
  { key: 'priya', name: 'Priya Dharshini', gender: 'FEMALE', dob: '1997-11-21', city: 'Salem', height: 163, religionId: 'hindu', nakshatra: 'Swati', rasi: 'Tula', edu: ['PROFESSIONAL', 'MBBS'], job: ['PROFESSIONAL', 'Doctor', '10_20L'], family: 'NUCLEAR', food: 'NON_VEGETARIAN', about: 'A doctor who loves travelling and reading in her free time.' },
  { key: 'sangeetha', name: 'Sangeetha Arul', gender: 'FEMALE', dob: '1995-04-09', city: 'Tirupur', height: 157, religionId: 'christian', edu: ['POSTGRADUATE', 'MBA'], job: ['BUSINESS', 'Boutique owner', '10_20L'], family: 'NUCLEAR', food: 'NON_VEGETARIAN', about: 'I run a small boutique and enjoy design, music and church choir.' },
  { key: 'ayesha', name: 'Ayesha Farhana', gender: 'FEMALE', dob: '1998-09-30', city: 'Dindigul', height: 155, religionId: 'muslim', edu: ['GRADUATE', 'B.E. Computer Science'], job: ['PRIVATE', 'Software engineer', '5_10L'], family: 'JOINT', food: 'NON_VEGETARIAN', about: 'Software engineer, calm and family oriented. I like painting and long walks.' },
  { key: 'meenakshi', name: 'Meenakshi Sundar', gender: 'FEMALE', dob: '1996-12-12', city: 'Namakkal', height: 161, religionId: 'hindu', nakshatra: 'Pushya', rasi: 'Kataka', edu: ['GRADUATE', 'B.Ed'], job: ['GOVERNMENT', 'School teacher', '5_10L'], family: 'NUCLEAR', food: 'VEGETARIAN', about: 'A school teacher who loves kolam, gardening and temple festivals.' },
  { key: 'groom', name: 'Arjun Krishnan', gender: 'MALE', dob: '1994-06-18', city: 'Coimbatore', height: 176, religionId: 'hindu', nakshatra: 'Ashwini', rasi: 'Mesha', edu: ['POSTGRADUATE', 'M.Tech'], job: ['PRIVATE', 'Software engineer', '20_50L'], family: 'NUCLEAR', food: 'VEGETARIAN', about: 'Software engineer who enjoys cricket, trekking and Ilaiyaraaja songs.' },
  { key: 'karthik', name: 'Karthik Murugan', gender: 'MALE', dob: '1993-03-25', city: 'Erode', height: 172, religionId: 'hindu', nakshatra: 'Krittika', rasi: 'Vrishabha', edu: ['GRADUATE', 'B.E. Mechanical'], job: ['BUSINESS', 'Textile business', '20_50L'], family: 'JOINT', food: 'NON_VEGETARIAN', about: 'I run our family textile business and value tradition and hard work.' },
  { key: 'vignesh', name: 'Vignesh Raja', gender: 'MALE', dob: '1995-10-02', city: 'Salem', height: 178, religionId: 'hindu', nakshatra: 'Mula', rasi: 'Dhanus', edu: ['PROFESSIONAL', 'Chartered Accountancy'], job: ['PROFESSIONAL', 'Chartered accountant', '10_20L'], family: 'NUCLEAR', food: 'VEGETARIAN', about: 'Chartered accountant, fond of chess, books and weekend drives.' },
  { key: 'daniel', name: 'Daniel Joseph', gender: 'MALE', dob: '1994-01-15', city: 'Tirupur', height: 174, religionId: 'christian', edu: ['POSTGRADUATE', 'MBA'], job: ['PRIVATE', 'Marketing manager', '10_20L'], family: 'NUCLEAR', food: 'NON_VEGETARIAN', about: 'Marketing manager who enjoys football, photography and good food.' },
  { key: 'imran', name: 'Imran Basha', gender: 'MALE', dob: '1993-08-08', city: 'Dindigul', height: 170, religionId: 'muslim', edu: ['GRADUATE', 'B.Pharm'], job: ['BUSINESS', 'Pharmacy owner', '5_10L'], family: 'JOINT', food: 'NON_VEGETARIAN', about: 'I run a pharmacy in Dindigul and enjoy helping my community.' },
  // Left awaiting review, so the admin approval can be shown live.
  { key: 'senthil', name: 'Senthil Kumar', gender: 'MALE', dob: '1992-05-27', city: 'Namakkal', height: 171, religionId: 'hindu', nakshatra: 'Chitra', rasi: 'Tula', edu: ['GRADUATE', 'B.Sc Agriculture'], job: ['AGRICULTURE', 'Agriculturist', '5_10L'], family: 'JOINT', food: 'VEGETARIAN', about: 'I manage our family farms and love village life and temple music.', pending: true },
];

const VENDORS = [
  { key: 'photo', name: 'Ragam Photography (Sample)', owner: 'Ragavan S', cat: 'photography', city: 'Coimbatore', mono: 'RP', desc: 'Candid and traditional wedding photography with cinematic films and printed albums.',
    service: { title: 'Wedding photography and film', priceFrom: 45000, priceTo: 150000 },
    packages: [
      { name: 'One-day candid and traditional', price: 65000, inclusions: ['Two photographers', 'Edited photos', 'Highlight film'] },
      { name: 'Two-day coverage with album', price: 120000, inclusions: ['Reception and wedding', 'Premium album', 'Full film'] },
    ] },
  { key: 'catering', name: 'Annapoorna Caterers (Sample)', owner: 'Muthu K', cat: 'catering', city: 'Erode', mono: 'AC', desc: 'Traditional South Indian wedding feasts served on banana leaf. Prices are per plate.',
    service: { title: 'Wedding feast (per plate)', priceFrom: 350, priceTo: 900 },
    packages: [{ name: 'Traditional vegetarian lunch (per plate)', price: 450, inclusions: ['Sweet, rice, sambar, rasam, poriyal', 'Banana leaf service'] }] },
  { key: 'decor', name: 'Malar Decor (Sample)', owner: 'Malarvizhi P', cat: 'decor', city: 'Salem', mono: 'MD', desc: 'Mandap, stage and entrance decoration with fresh flowers and traditional themes.',
    service: { title: 'Mandap and stage decoration', priceFrom: 40000, priceTo: 200000 },
    packages: [{ name: 'Classic floral mandap', price: 75000, inclusions: ['Fresh flower mandap', 'Stage backdrop', 'Entrance arch'] }] },
  { key: 'makeup', name: 'Elegance Bridal Studio (Sample)', owner: 'Revathi M', cat: 'makeup', city: 'Tirupur', mono: 'EB', desc: 'Bridal makeup, hairstyling and saree draping for the wedding and reception.',
    service: { title: 'Bridal makeup', priceFrom: 15000, priceTo: 45000 },
    packages: [{ name: 'Wedding day bridal makeup', price: 25000, inclusions: ['HD makeup', 'Hairstyling', 'Saree draping'] }] },
  { key: 'venue', name: 'Sri Lakshmi Mahal (Sample)', owner: 'Ganesan R', cat: 'venue', city: 'Namakkal', mono: 'SL', desc: 'Air-conditioned marriage hall for up to 600 guests, with dining hall and parking.',
    service: { title: 'Marriage hall for one day', priceFrom: 80000, priceTo: 150000 },
    packages: [{ name: 'Full day hall with dining', price: 110000, inclusions: ['Main hall', 'Dining hall', 'Bride and groom rooms'] }] },
  // Left awaiting review, so the admin approval can be shown live.
  { key: 'music', name: 'Isai Nadhaswaram Group (Sample)', owner: 'Isaivanan T', cat: 'nadhaswaram-vaathiyam', city: 'Dindigul', mono: 'IN', desc: 'Traditional nadhaswaram and thavil for muhurtham and wedding processions.',
    service: { title: 'Nadhaswaram and thavil', priceFrom: 20000, priceTo: 50000 }, packages: [], pending: true },
];

let phoneSeq = 0;
const phone = () => `90000${String(++phoneSeq).padStart(5, '0')}`;

async function register(kind, body) {
  const c = await new Client().init();
  const r = await c.req('POST', `/auth/register/${kind}`, body);
  if (r.status === 409) return null;
  if (r.status !== 201) throw new Error(`register ${kind} ${body.email} -> ${r.status} ${JSON.stringify(r.body)}`);
  await c.must('POST', '/auth/otp/verify', { email: body.email, purpose: 'VERIFY_EMAIL', code: await emailCode(body.email) });
  c.email = body.email;
  return c;
}

function signIn(email) {
  return new Client().signIn(email);
}

async function main() {
  const admin = await signIn(ADMIN_EMAIL);
  const members = {};
  const vendors = {};

  for (const m of MEMBERS) {
    const email = `${m.key}@${DOMAIN}`;
    const c = await register('customer', { fullName: m.name, email, mobile: phone(), password: PASSWORD, gender: m.gender, acceptTerms: true });
    if (!c) {
      // Created by an earlier, interrupted run: finish its review and keep it for the activity below.
      const existing = await signIn(email);
      const profile = await existing.must('GET', '/profiles/me');
      if (profile.status === 'PENDING_REVIEW' && !m.pending) {
        await admin.must('POST', `/admin/moderation/profiles/${profile.id}/decision`, { action: 'APPROVE' });
      }
      members[m.key] = { c: existing, profile, email };
      console.log(`exists ${profile.profileCode} ${m.name}`);
      continue;
    }
    const sections = {
      basic: { fullName: m.name, gender: m.gender, dateOfBirth: m.dob, profileCreatedBy: 'SELF', maritalStatus: 'NEVER_MARRIED', heightCm: m.height, motherTongue: 'Tamil', state: 'Tamil Nadu', city: m.city },
      religion: { religionId: m.religionId, ...(m.nakshatra ? { nakshatra: m.nakshatra, rasi: m.rasi } : {}) },
      education: { highestQualification: m.edu[0], course: m.edu[1] },
      profession: { employmentType: m.job[0], profession: m.job[1], incomeBracket: m.job[2] },
      family: { familyType: m.family },
      lifestyle: { foodPreference: m.food, aboutMe: `${m.about} (${NOTE})` },
      partner: { ageMin: m.gender === 'MALE' ? 22 : 26, ageMax: m.gender === 'MALE' ? 32 : 36, religionIds: [m.religionId] },
    };
    for (const [section, body] of Object.entries(sections)) await c.must('PUT', `/profiles/me/sections/${section}`, body);
    await c.must('POST', '/profiles/me/submit');
    const profile = await c.must('GET', '/profiles/me');
    if (!m.pending) await admin.must('POST', `/admin/moderation/profiles/${profile.id}/decision`, { action: 'APPROVE' });
    members[m.key] = { c, profile, email };
    console.log(`member ${profile.profileCode} ${m.name}${m.pending ? ' (awaiting review)' : ''}`);
  }

  for (const v of VENDORS) {
    const email = `${v.key}@${DOMAIN}`;
    const base = { businessName: v.name, ownerName: v.owner, email, phone: phone(), password: PASSWORD, categorySlugs: [v.cat], city: v.city, state: 'Tamil Nadu', acceptTerms: true };
    const c = await register('vendor', base);
    if (!c) {
      console.log(`skip  ${email} (exists)`);
      continue;
    }
    const me = await c.must('GET', '/business/me');
    const biz = me.business ?? me;
    await c.must('PUT', '/business/me', { businessName: v.name, ownerName: v.owner, phone: base.phone, city: v.city, state: 'Tamil Nadu', categorySlugs: [v.cat], description: `${v.desc} ${BIZ_NOTE}` });
    await c.upload('/business/me/logo', await monogram(v.mono), 'logo.png', 'image/png');
    await c.upload('/business/me/verifications', await placeholderPdf(v.name), 'sample-placeholder.pdf', 'application/pdf', { documentType: 'OTHER' });
    const svc = await c.must('POST', '/business/me/services', { categorySlug: v.cat, title: v.service.title, description: `${v.desc} ${BIZ_NOTE}`, priceFrom: v.service.priceFrom, priceTo: v.service.priceTo });
    for (const p of v.packages) await c.must('POST', '/business/me/packages', { serviceId: svc.id, ...p });
    await c.must('POST', '/business/me/submit');
    if (!v.pending) {
      await admin.must('POST', `/admin/vendors/${biz.id}/decision`, { action: 'APPROVE' });
      await admin.must('POST', `/admin/marketplace/listings/service/${svc.id}/decision`, { decision: 'APPROVE' });
    }
    vendors[v.key] = { c, businessId: biz.id, serviceId: svc.id };
    console.log(`vendor ${v.name}${v.pending ? ' (awaiting review)' : ''}`);
  }

  // A service partner (dealer), approved.
  {
    const email = `partner@${DOMAIN}`;
    const c = await register('dealer', { businessName: 'Kongu Wedding Services (Sample)', ownerName: 'Prakash V', email, phone: phone(), password: PASSWORD, categorySlugs: ['wedding-planner'], city: 'Erode', state: 'Tamil Nadu', acceptTerms: true });
    if (c) {
      const me = await c.must('GET', '/business/me');
      const biz = me.business ?? me;
      await c.must('PUT', '/business/me', { businessName: 'Kongu Wedding Services (Sample)', ownerName: 'Prakash V', phone: phone(), city: 'Erode', state: 'Tamil Nadu', categorySlugs: ['wedding-planner'], description: `Helps families in Erode find profiles and plan weddings. ${BIZ_NOTE}` });
      await c.upload('/business/me/logo', await monogram('KW'), 'logo.png', 'image/png');
      await c.upload('/business/me/verifications', await placeholderPdf('Kongu Wedding Services (Sample)'), 'sample-placeholder.pdf', 'application/pdf', { documentType: 'OTHER' });
      const sub = await c.req('POST', '/business/me/submit');
      if (sub.status < 300) await admin.must('POST', `/admin/dealers/${biz.id}/decision`, { action: 'APPROVE' });
      console.log(`partner Kongu Wedding Services (Sample)${sub.status < 300 ? '' : ` (left as draft: ${JSON.stringify(sub.body?.message ?? sub.body)})`}`);
    } else console.log(`skip  ${email} (exists)`);
  }

  // Activity, so every screen has something to show.
  const { bride, groom, karthik, vignesh } = members;
  if (bride && groom) {
    const sent = await groom.c.must('POST', '/interests', { toProfileId: bride.profile.id, message: 'Our families are both from Coimbatore. Would you like to connect?' });
    await bride.c.must('POST', `/interests/${sent.id}/accept`);
    const conv = await groom.c.must('POST', '/conversations', { profileId: bride.profile.id });
    await groom.c.must('POST', `/conversations/${conv.id}/messages`, { body: 'Vanakkam Kavya! Thank you for accepting. I liked that you enjoy Carnatic music.' });
    await bride.c.must('POST', `/conversations/${conv.id}/messages`, { body: 'Vanakkam Arjun. Yes, music is a big part of our home. My parents would be happy to speak with yours.' });
    await groom.c.must('POST', `/conversations/${conv.id}/messages`, { body: 'Wonderful. Shall our parents talk this weekend?' });
    console.log('activity: accepted interest and chat between Arjun and Kavya');
  }
  if (bride && karthik) {
    await karthik.c.must('POST', '/interests', { toProfileId: bride.profile.id, message: 'I would like to know more about you and your family.' });
    console.log('activity: Karthik sent Kavya an interest (pending)');
  }
  if (bride && vignesh) {
    await bride.c.must('POST', '/interests', { toProfileId: vignesh.profile.id });
    console.log('activity: Kavya sent Vignesh an interest (pending)');
  }
  if (bride && vendors.photo) {
    const eventDate = futureDate(95);
    const enq = await bride.c.must('POST', '/enquiries', { businessId: vendors.photo.businessId, serviceId: vendors.photo.serviceId, eventDate, eventCity: 'Coimbatore', guestCount: 400, message: 'We need candid and traditional photography for our wedding day.' });
    const q = await vendors.photo.c.must('POST', '/quotations', {
      enquiryId: enq.id, eventDate, validUntil: futureDate(14), advancePct: 25,
      items: [
        { description: 'Full-day candid and traditional photography', quantity: 1, unitPrice: 65000 },
        { description: 'Premium printed album (40 pages)', quantity: 1, unitPrice: 15000 },
      ],
    });
    await vendors.photo.c.must('POST', `/quotations/${q.id}/send`);
    console.log('activity: Kavya enquired with Ragam Photography and received a quotation');
  }
  if (groom && vendors.catering) {
    await groom.c.must('POST', '/enquiries', { businessId: vendors.catering.businessId, serviceId: vendors.catering.serviceId, eventDate: futureDate(120), eventCity: 'Erode', guestCount: 600, message: 'Please share your vegetarian wedding lunch menu and price.' });
    console.log('activity: Arjun enquired with Annapoorna Caterers (awaiting quotation)');
  }
  console.log('Done.');
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
