/**
 * Adds sample activity to every section of a DEMO site, on top of what seed-demo.mjs created: photos,
 * portfolios, shortlists, profile views, more interests and chats, a wedding plan, enquiries,
 * quotations, bookings in several states (including completed ones with reviews), partner products and
 * orders, complimentary memberships, support tickets, contact messages, gift dispatches, staff accounts
 * and partner-referred members. Every record says it is sample data.
 *
 * Like seed-demo.mjs it drives the API exactly as the app does, so every business rule applies. Nothing
 * here takes or simulates a payment: bookings are confirmed with the vendor's "advance settled outside
 * Vivahaa Elite" action and memberships are admin grants, both recorded as such. Business verification
 * documents are left unreviewed, so no business shows as verified.
 *
 * Usage, after seed-demo.mjs:
 *   DEMO_API=<API base URL> DEMO_ADMIN_EMAIL=... DEMO_ADMIN_PASSWORD=... DEMO_PASSWORD=... \
 *   [DEMO_REGISTER_API=<an API running with DEV_MAIL_DIR> DEMO_MAIL_DIR=<that folder>] \
 *   node scripts/seed-demo-extra.mjs
 *
 * DEMO_REGISTER_API is only needed to create the two partner-referred members (sign-up needs the emailed
 * code); without it that step is skipped. Finished steps are recorded in DEMO_STATE (default: a file in
 * the temp folder), so a rerun continues where an interrupted run stopped.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { artwork, avatar, Client, DOMAIN, emailCode, istDate } from './demo-lib.mjs';

const API = process.env.DEMO_API ?? 'http://localhost:4000';
const REGISTER_API = process.env.DEMO_REGISTER_API;
const MAIL_DIR = process.env.DEMO_MAIL_DIR;
const ADMIN_EMAIL = process.env.DEMO_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD;
const PASSWORD = process.env.DEMO_PASSWORD;
const STATE_FILE = process.env.DEMO_STATE ?? path.join(tmpdir(), 'vivahaa-demo-extra-state.json');
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !PASSWORD) {
  console.error('Set DEMO_API, DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD and DEMO_PASSWORD.');
  process.exit(2);
}
const SAMPLE = '(Sample data for the Vivahaa Elite demo.)';
const passwordFor = (email) => (email === ADMIN_EMAIL ? ADMIN_PASSWORD : PASSWORD);

// ── Resumable steps ───────────────────────────────────────────────────────────────────────────
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {};
const failures = [];
/** Runs `fn` once per state file; a failure is reported and the run carries on with the next step. */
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

// ── Signed-in clients and the ids the steps need ─────────────────────────────────────────────
const clients = new Map();
async function as(key) {
  if (!clients.has(key)) {
    const email = key === 'admin' ? ADMIN_EMAIL : `${key}@${DOMAIN}`;
    clients.set(key, await new Client(API, passwordFor).signIn(email));
  }
  return clients.get(key);
}
const profiles = {};
async function member(key) {
  if (!profiles[key]) {
    const me = await (await as(key)).must('GET', '/auth/me');
    profiles[key] = { id: me.profile.id, code: me.profile.profileCode, userId: me.id };
  }
  return profiles[key];
}
const businesses = {};
async function business(key) {
  if (!businesses[key]) {
    const c = await as(key);
    const b = await c.must('GET', '/business/me');
    const services = b.type === 'VENDOR' ? await c.must('GET', '/business/me/services') : [];
    businesses[key] = { id: b.id, services, service: services[0], pkg: services[0]?.packages?.[0] };
  }
  return businesses[key];
}
const list = (r) => (Array.isArray(r) ? r : r.items ?? []);

// ── Marketplace helpers ───────────────────────────────────────────────────────────────────────
async function enquire(customer, vendor, body) {
  const b = await business(vendor);
  return (await as(customer)).must('POST', '/enquiries', { businessId: b.id, serviceId: b.service?.id, ...body });
}
async function sendQuote(vendor, enquiryId, items, extra = {}) {
  const c = await as(vendor);
  const q = await c.must('POST', '/quotations', { enquiryId, items, validUntil: istDate(14), notes: `Sample quotation for the demo.`, ...extra });
  await c.must('POST', `/quotations/${q.id}/send`);
  return q;
}
/** Enquiry → quotation → accepted, returning the booking or order the acceptance created. */
async function bookThrough(customer, vendor, enquiry, items, extra) {
  const e = await enquire(customer, vendor, enquiry);
  const q = await sendQuote(vendor, e.id, items, extra);
  const accepted = await (await as(customer)).must('POST', `/quotations/${q.id}/accept`);
  return { enquiryId: e.id, quotationId: q.id, ...accepted };
}

async function main() {
  const admin = await as('admin');

  // ── Profile photos: initials avatars, never pictures of people ──
  const AVATARS = { bride: 'KR', nandhini: 'NS', priya: 'PD', sangeetha: 'SA', ayesha: 'AF', meenakshi: 'MS', groom: 'AK', karthik: 'KM', vignesh: 'VR', daniel: 'DJ', imran: 'IB', senthil: 'SK' };
  const LEAVE_FOR_REVIEW = ['ayesha', 'imran']; // so the photo review queue has something to show
  let variant = 0;
  for (const [key, initials] of Object.entries(AVATARS)) {
    const v = variant++;
    const photo = await once(`photo:${key}`, async () => {
      const r = await (await as(key)).upload('/profiles/me/photos', await avatar(initials, v), 'avatar.jpg', 'image/jpeg');
      return { id: r.id };
    });
    if (photo?.id && !LEAVE_FOR_REVIEW.includes(key)) {
      await once(`photo-approve:${key}`, () => admin.must('POST', `/admin/moderation/photos/${photo.id}/decision`, { decision: 'APPROVE' }));
    }
  }

  // ── Business covers, portfolios and calendars ──
  const ART = {
    photo: ['Ragam Photography', 'arch', [['garland', 'Muhurtham moments'], ['arch', 'Reception portraits'], ['kolam', 'Pre-wedding shoot']]],
    catering: ['Annapoorna Caterers', 'kolam', [['garland', 'Banana-leaf wedding feast'], ['kolam', 'Engagement lunch']]],
    decor: ['Malar Decor', 'garland', [['arch', 'Floral mandap'], ['garland', 'Marigold entrance'], ['kolam', 'Stage backdrop']]],
    makeup: ['Elegance Bridal Studio', 'arch', [['garland', 'Bridal look'], ['kolam', 'Reception look']]],
    venue: ['Sri Lakshmi Mahal', 'arch', [['arch', 'Main hall'], ['kolam', 'Dining hall']]],
    music: ['Isai Nadhaswaram Group', 'kolam', []],
    partner: ['Kongu Wedding Services', 'garland', []],
  };
  for (const [key, [title, coverKind, portfolio]] of Object.entries(ART)) {
    await once(`cover:${key}`, async () => {
      await (await as(key)).upload('/business/me/cover', await artwork(coverKind, title, 1600, 600), 'cover.jpg', 'image/jpeg');
    });
    for (const [i, [kind, caption]] of portfolio.entries()) {
      await once(`portfolio:${key}:${i}`, async () => {
        await (await as(key)).upload('/business/me/images', await artwork(kind, caption, 1200, 900), 'portfolio.jpg', 'image/jpeg', { caption: `${caption} (sample image)` });
      });
    }
  }
  await once('availability:photo', async () => {
    const c = await as('photo');
    for (const d of [istDate(30), istDate(31)]) await c.must('PUT', '/business/me/availability', { date: d, status: 'BLOCKED', note: 'Booked outside Vivahaa Elite (sample)' });
  });
  await once('availability:venue', () => as('venue').then((c) => c.must('PUT', '/business/me/availability', { date: istDate(45), status: 'BLOCKED', note: 'Hall maintenance (sample)' })));

  // ── Service partner products, approved for listing ──
  const PRODUCTS = {
    invites: { name: 'Wedding invitation printing (per 100 cards)', description: `Two-colour invitations with envelopes, in Tamil and English. ${SAMPLE}`, price: 2500, unit: '100 cards' },
    thamboolam: { name: 'Thamboolam bags (pack of 50)', description: `Cloth bags for thamboolam, printed with the couple's names. ${SAMPLE}`, price: 3000, unit: 'pack' },
    gifts: { name: 'Return gift set (brass diya)', description: `A small brass diya in a gift box. ${SAMPLE}`, price: 180, unit: 'set', trackInventory: true, stockQuantity: 400, lowStockThreshold: 50 },
  };
  const products = {};
  for (const [key, p] of Object.entries(PRODUCTS)) {
    products[key] = await once(`product:${key}`, async () => {
      const created = await (await as('partner')).must('POST', '/business/me/products', p);
      await admin.must('POST', `/admin/marketplace/listings/product/${created.id}/decision`, { decision: 'APPROVE' });
      return { id: created.id };
    });
  }

  // ── Matrimony activity ──
  await once('shortlists', async () => {
    for (const [who, targets] of [['bride', ['vignesh', 'daniel']], ['groom', ['nandhini', 'meenakshi']], ['priya', ['vignesh']]]) {
      for (const t of targets) await (await as(who)).must('POST', `/shortlist/${(await member(t)).id}`);
    }
  });
  await once('profile-views', async () => {
    for (const [viewer, target] of [['groom', 'bride'], ['karthik', 'bride'], ['daniel', 'bride'], ['vignesh', 'bride'], ['bride', 'groom'], ['bride', 'vignesh'], ['nandhini', 'vignesh'], ['priya', 'groom']]) {
      await (await as(viewer)).must('GET', `/profiles/${(await member(target)).id}`);
    }
  });
  await once('interest:daniel-sangeetha', async () => {
    const sent = await (await as('daniel')).must('POST', '/interests', { toProfileId: (await member('sangeetha')).id, message: 'We are both from Tirupur and I liked reading about your boutique.' });
    await (await as('sangeetha')).must('POST', `/interests/${sent.id}/accept`);
    const conv = await (await as('daniel')).must('POST', '/conversations', { profileId: (await member('sangeetha')).id });
    await (await as('daniel')).must('POST', `/conversations/${conv.id}/messages`, { body: 'Hello Sangeetha, thank you for accepting! How did you start the boutique?' });
    await (await as('sangeetha')).must('POST', `/conversations/${conv.id}/messages`, { body: 'Hello Daniel! It began with designing blouses for friends. Do you still play football on weekends?' });
  });
  await once('interest:imran-ayesha', async () => {
    await (await as('imran')).must('POST', '/interests', { toProfileId: (await member('ayesha')).id, message: 'Our families are both in Dindigul. Would you like to connect?' });
  });
  await once('interest:karthik-meenakshi', async () => {
    const sent = await (await as('karthik')).must('POST', '/interests', { toProfileId: (await member('meenakshi')).id });
    await (await as('meenakshi')).must('POST', `/interests/${sent.id}/decline`);
  });
  await once('interest:vignesh-nandhini', async () => {
    await (await as('vignesh')).must('POST', '/interests', { toProfileId: (await member('nandhini')).id, message: 'I enjoyed reading your profile. Happy to connect if you are interested.' });
  });
  await once('saved-search:bride', () =>
    as('bride').then((c) => c.must('POST', '/matches/saved-searches', { name: 'Coimbatore, vegetarian', filters: { city: 'Coimbatore', foodPreference: 'VEGETARIAN', ageMin: 26, ageMax: 34 }, notify: false })),
  );
  await once('report:priya-karthik', async () => {
    await (await as('priya')).must('POST', `/profiles/${(await member('karthik')).id}/report`, { reason: 'OTHER', details: 'Sample report created to show the moderation queue in the demo. There is no real concern.' });
  });

  // ── Bookings, quotations and orders ──
  // Kavya's wedding date is the one on her photography enquiry, so every vendor works to the same day.
  const bride = await as('bride');
  const photoId = (await business('photo')).id;
  const photoEnquiry = list(await bride.must('GET', '/enquiries')).find((e) => e.businessId === photoId);
  const weddingDate = (photoEnquiry?.eventDate ?? istDate(95)).slice(0, 10);

  await once('booking:kavya-photo-accepted', async () => {
    if (!photoEnquiry) throw new Error('Kavya has no photography enquiry; run seed-demo.mjs first');
    const detail = await bride.must('GET', `/enquiries/${photoEnquiry.id}`);
    return bride.must('POST', `/quotations/${detail.quotations[0].id}/accept`); // awaiting the advance
  });
  await once('booking:kavya-venue-confirmed', async () => {
    const venue = await business('venue');
    const r = await bookThrough('bride', 'venue',
      { packageId: venue.pkg?.id, eventDate: weddingDate, eventCity: 'Namakkal', guestCount: 400, message: 'We would like the hall and dining hall for our wedding day, for about 400 guests.' },
      [{ description: 'Marriage hall for one day with dining hall', quantity: 1, unitPrice: 110000 }, { description: 'Generator backup and stage lighting', quantity: 1, unitPrice: 8000 }],
      { advancePct: 30, eventDate: weddingDate });
    await (await as('venue')).must('POST', `/bookings/${r.id}/confirm-offline`, { note: 'Sample: advance noted as paid at the hall office.' });
    return r;
  });
  await once('quotation:kavya-decor-sent', async () => {
    const e = await enquire('bride', 'decor', { eventDate: weddingDate, eventCity: 'Namakkal', guestCount: 400, message: 'A fresh-flower mandap and an entrance arch for our wedding, please.' });
    return sendQuote('decor', e.id, [{ description: 'Classic floral mandap', quantity: 1, unitPrice: 75000 }, { description: 'Entrance arch with marigold garlands', quantity: 1, unitPrice: 12000 }], { advancePct: 25, eventDate: weddingDate });
  });
  await once('enquiry:kavya-makeup-new', () => enquire('bride', 'makeup', { eventDate: weddingDate, eventCity: 'Namakkal', message: 'Bridal makeup, hairstyling and saree draping for the wedding and the reception.' }));

  // Two events happening today, so their bookings can be completed and reviewed.
  const today = istDate(0);
  await once('booking:nandhini-catering-completed', async () => {
    const r = await bookThrough('nandhini', 'catering',
      { eventDate: today, eventCity: 'Erode', guestCount: 150, message: 'A vegetarian lunch for our engagement, for about 150 guests.' },
      [{ description: 'Traditional vegetarian lunch (per plate)', quantity: 150, unitPrice: 450 }],
      { advancePct: 20, eventDate: today });
    const vendor = await as('catering');
    await vendor.must('POST', `/bookings/${r.id}/confirm-offline`, { note: 'Sample: advance received in cash at booking.' });
    await vendor.must('POST', `/bookings/${r.id}/complete`);
    const review = await (await as('nandhini')).must('POST', '/reviews', { bookingId: r.id, rating: 5, title: 'Lovely engagement lunch', comment: `The food came hot and on time, and the team looked after 150 guests smoothly. ${SAMPLE}` });
    await vendor.must('POST', `/business/me/reviews/${review.id}/reply`, { reply: 'Thank you, and congratulations on the engagement! (Sample reply.)' });
    return r;
  });
  await once('booking:priya-makeup-completed', async () => {
    const r = await bookThrough('priya', 'makeup',
      { eventDate: today, eventCity: 'Salem', message: 'Makeup and hairstyling for my engagement this evening.' },
      [{ description: 'Engagement makeup and hairstyling', quantity: 1, unitPrice: 18000 }],
      { advancePct: 25, eventDate: today });
    const vendor = await as('makeup');
    await vendor.must('POST', `/bookings/${r.id}/confirm-offline`, { note: 'Sample: advance received by bank transfer.' });
    await vendor.must('POST', `/bookings/${r.id}/complete`);
    const review = await (await as('priya')).must('POST', '/reviews', { bookingId: r.id, rating: 4, title: 'A natural, elegant look', comment: `Exactly the soft look I asked for, and it lasted all evening. ${SAMPLE}` });
    await vendor.must('POST', `/business/me/reviews/${review.id}/reply`, { reply: 'Thank you, Priya! It was lovely getting you ready. (Sample reply.)' });
    return r;
  });
  await once('booking:ayesha-decor-cancelled', async () => {
    const r = await bookThrough('ayesha', 'decor',
      { eventDate: istDate(60), eventCity: 'Dindigul', guestCount: 250, message: 'Stage decoration for a reception.' },
      [{ description: 'Stage decoration for the reception', quantity: 1, unitPrice: 45000 }],
      { advancePct: 25, eventDate: istDate(60) });
    await (await as('ayesha')).must('POST', `/bookings/${r.id}/cancel`, { reason: 'Sample: our plans changed.' });
    return r;
  });

  // Service partner orders, from enquiries on its products.
  if (products.invites) {
    await once('order:kavya-invites-dispatched', async () => {
      const r = await bookThrough('bride', 'partner',
        { productId: products.invites.id, quantity: 4, message: 'We need 400 invitations in Tamil and English.' },
        [{ description: 'Wedding invitation printing (per 100 cards)', quantity: 4, unitPrice: 2500 }],
        { advancePct: 0 });
      const partner = await as('partner');
      await partner.must('PATCH', `/orders/${r.id}/status`, { status: 'CONFIRMED' });
      await partner.must('PATCH', `/orders/${r.id}/status`, { status: 'DISPATCHED', note: 'Sample: sent by courier.' });
      return r;
    });
  }
  if (products.gifts) {
    await once('order:arjun-gifts-placed', () =>
      bookThrough('groom', 'partner', { productId: products.gifts.id, quantity: 200, message: 'Return gifts for about 200 guests.' }, [{ description: 'Return gift set (brass diya)', quantity: 200, unitPrice: 180 }], { advancePct: 0 }),
    );
  }
  if (products.thamboolam) {
    await once('enquiry:daniel-thamboolam-new', () => enquire('daniel', 'partner', { productId: products.thamboolam.id, quantity: 2, message: 'Two packs of thamboolam bags, printed with our names.' }));
  }

  // ── Kavya's and Arjun's wedding plans ──
  await once('planner:bride:plan', async () => {
    await bride.must('PUT', '/planner', { weddingDate, city: 'Namakkal', guestCount: 400, totalBudget: 1500000, venueNotes: 'Sri Lakshmi Mahal (sample)', notes: `Our wedding plan. ${SAMPLE}` });
    await bride.must('PUT', '/planner/categories', { categories: ['photography', 'catering', 'decor', 'makeup', 'venue', 'nadhaswaram-vaathiyam'] });
  });
  await once('planner:bride:checklist', async () => {
    await bride.must('POST', '/planner/checklist/suggested');
    const plan = await bride.must('GET', '/planner');
    for (const item of plan.checklist.slice(0, 4)) await bride.must('PATCH', `/planner/checklist/${item.id}`, { isDone: true });
    await bride.must('POST', '/planner/checklist', { title: 'Find a nadhaswaram group for the muhurtham', phase: 'Vendors' });
  });
  // Only approved listings can be saved, so the group left awaiting review is not among them.
  for (const [key, note] of [['decor', 'Loved the floral mandap.'], ['makeup', 'Ask about a trial session.'], ['catering', 'Try their tasting menu.']]) {
    await once(`planner:bride:vendor:${key}`, async () => bride.must('POST', '/planner/vendors', { businessId: (await business(key)).id, note: `${note} (sample note)` }));
  }
  await once('planner:groom', () => as('groom').then((c) => c.must('PUT', '/planner', { weddingDate, city: 'Namakkal', guestCount: 400, totalBudget: 1200000, notes: `Planning together with Kavya's family. ${SAMPLE}` })));

  // ── Complimentary memberships (admin grants; no payment is taken or recorded) ──
  for (const [key, planCode] of [['groom', 'GOLD'], ['priya', 'PLATINUM']]) {
    await once(`membership:${key}`, async () =>
      admin.must('POST', '/admin/memberships/subscriptions/grant', { userId: (await member(key)).userId, planCode, durationDays: 30, reason: 'Complimentary membership for the demo (sample data); no payment taken.' }),
    );
  }

  // ── Support tickets ──
  await once('ticket:bride', async () => {
    const t = await bride.must('POST', '/support/tickets', { category: 'PROFILE', subject: 'How do I change my main photo?', message: `I added a new photo and want it to be the first one on my profile. ${SAMPLE}` });
    await admin.must('POST', `/admin/support/tickets/${t.id}/messages`, { body: 'Open My profile, go to Photos and choose "Make main" on the photo you want first. (Sample reply.)', isInternal: false });
    await admin.must('PATCH', `/admin/support/tickets/${t.id}`, { status: 'RESOLVED' });
  });
  await once('ticket:groom', async () => {
    const t = await (await as('groom')).must('POST', '/support/tickets', { category: 'BOOKING', subject: 'Paying the venue advance online', message: `Can I pay the hall advance through the site instead of at the office? ${SAMPLE}` });
    await admin.must('POST', `/admin/support/tickets/${t.id}/messages`, { body: 'Online payments are not switched on for the demo yet. (Sample internal note.)', isInternal: true });
    await admin.must('PATCH', `/admin/support/tickets/${t.id}`, { status: 'IN_PROGRESS', priority: 'HIGH' });
  });
  await once('ticket:photo', () => as('photo').then((c) => c.must('POST', '/support/tickets', { category: 'TECHNICAL', subject: 'Adding more portfolio images', message: `Is there a limit on how many portfolio images I can upload? ${SAMPLE}` })));

  // ── Contact form messages (sent the way a visitor sends them) ──
  await once('contact-messages', async () => {
    const visitor = await new Client(API, passwordFor).init();
    await visitor.must('POST', '/cms/contact', { name: 'Sample visitor', email: `visitor@${DOMAIN}`, subject: 'Elite membership for my daughter', message: `We would like to know how the personal matchmaker works. ${SAMPLE}` });
    await visitor.must('POST', '/cms/contact', { name: 'Sample hall owner', email: `hall@${DOMAIN}`, subject: 'Listing our marriage hall', message: `How can we list our hall in Erode on Vivahaa Elite? ${SAMPLE}` });
    const inbox = list(await admin.must('GET', '/admin/support/contact-messages'));
    const first = inbox.find((m) => m.subject === 'Elite membership for my daughter');
    if (first) await admin.must('PATCH', `/admin/support/contact-messages/${first.id}`, { status: 'IN_PROGRESS' });
  });

  // ── Wedding gift dispatches (left pending: marking one dispatched needs a real courier tracking number) ──
  for (const [i, key] of ['bride', 'groom'].entries()) {
    await once(`gift:${key}`, async () => {
      const { catalog } = await admin.must('GET', '/admin/gifts');
      return admin.must('POST', '/admin/gifts/dispatches', { giftId: catalog[i].id, recipient: (await member(key)).code, shippingAddress: `Sample address for the demo, Coimbatore 64100${i + 1}`, note: 'Wedding gift (sample)' });
    });
  }

  // ── Staff accounts (no password: they would set one through "Forgot password") ──
  for (const s of [
    { fullName: 'Revathi K (sample staff)', email: `staff.moderation@${DOMAIN}`, employeeCode: 'SMP001', designation: 'Profile moderator', department: 'Member care', preset: 'MODERATOR', permissions: ['PROFILE_MODERATION', 'CUSTOMERS'] },
    { fullName: 'Suresh P (sample staff)', email: `staff.vendors@${DOMAIN}`, employeeCode: 'SMP002', designation: 'Vendor desk', department: 'Marketplace', preset: 'VENDOR_MANAGEMENT', permissions: ['VENDORS', 'MARKETPLACE', 'BOOKINGS'] },
  ]) {
    await once(`staff:${s.employeeCode}`, () => admin.must('POST', '/admin/staff', s));
  }

  // ── Members referred by the service partner ──
  if (REGISTER_API && MAIL_DIR) {
    const { referralCode } = await (await as('partner')).must('GET', '/dealer/overview');
    const REFERRED = [
      { key: 'lakshmi', name: 'Lakshmi Priya', gender: 'FEMALE', mobile: '9000000031', complete: true, dob: '1997-05-19', city: 'Erode', religionId: 'hindu', edu: ['GRADUATE', 'B.Sc Nursing'], job: ['PRIVATE', 'Staff nurse', '5_10L'], about: 'A staff nurse who loves music and family gatherings.' },
      { key: 'gokul', name: 'Gokul Raj', gender: 'MALE', mobile: '9000000032', complete: false, dob: '1994-11-02', city: 'Erode', religionId: 'hindu' },
    ];
    for (const m of REFERRED) {
      const email = `${m.key}@${DOMAIN}`;
      await once(`referred:${m.key}:registered`, async () => {
        const c = await new Client(REGISTER_API, passwordFor).init();
        const r = await c.req('POST', '/auth/register/customer', { fullName: m.name, email, mobile: m.mobile, password: PASSWORD, gender: m.gender, dealerCode: referralCode, acceptTerms: true });
        if (r.status !== 201 && r.status !== 409) throw new Error(`register -> ${r.status} ${JSON.stringify(r.body)}`);
        if (r.status === 201) await c.must('POST', '/auth/otp/verify', { email, purpose: 'VERIFY_EMAIL', code: await emailCode(MAIL_DIR, email) });
      });
      await once(`referred:${m.key}:profile`, async () => {
        const c = await as(m.key);
        await c.must('PUT', '/profiles/me/sections/basic', { fullName: m.name, gender: m.gender, dateOfBirth: m.dob, profileCreatedBy: 'PARENT', maritalStatus: 'NEVER_MARRIED', heightCm: m.gender === 'MALE' ? 173 : 159, motherTongue: 'Tamil', state: 'Tamil Nadu', city: m.city });
        if (!m.complete) return; // left incomplete, so the partner can send a reminder
        await c.must('PUT', '/profiles/me/sections/religion', { religionId: m.religionId });
        await c.must('PUT', '/profiles/me/sections/education', { highestQualification: m.edu[0], course: m.edu[1] });
        await c.must('PUT', '/profiles/me/sections/profession', { employmentType: m.job[0], profession: m.job[1], incomeBracket: m.job[2] });
        await c.must('PUT', '/profiles/me/sections/family', { familyType: 'JOINT' });
        await c.must('PUT', '/profiles/me/sections/lifestyle', { foodPreference: 'VEGETARIAN', aboutMe: `${m.about} (Sample profile created for the Vivahaa Elite demo.)` });
        await c.must('PUT', '/profiles/me/sections/partner', { ageMin: 26, ageMax: 34, religionIds: [m.religionId] });
        await c.must('POST', '/profiles/me/submit');
        await admin.must('POST', `/admin/moderation/profiles/${(await member(m.key)).id}/decision`, { action: 'APPROVE' });
      });
    }
    await once('partner:reminder-and-suggestion', async () => {
      const partner = await as('partner');
      const referred = list(await partner.must('GET', '/dealer/members'));
      const find = (name) => referred.find((r) => JSON.stringify(r).includes(name));
      const gokul = find('Gokul Raj');
      const lakshmi = find('Lakshmi Priya');
      const idOf = (r) => r.userId ?? r.user?.id ?? r.id;
      if (gokul) await partner.must('POST', `/dealer/members/${idOf(gokul)}/reminders`, { reason: 'PROFILE_INCOMPLETE' });
      if (lakshmi) {
        const candidates = list(await partner.must('GET', `/dealer/members/${idOf(lakshmi)}/candidates`));
        const pick = candidates[0];
        if (pick) await partner.must('POST', `/dealer/members/${idOf(lakshmi)}/suggestions`, { profileId: pick.id ?? pick.profileId, note: 'Similar family background and both from the Kongu belt; worth a look. (Sample suggestion.)' });
      }
    });
  } else {
    console.log('skip  partner-referred members (set DEMO_REGISTER_API and DEMO_MAIL_DIR to create them)');
  }

  console.log(failures.length ? `\nFinished with ${failures.length} failed step(s): ${failures.join(', ')}. Fix and run again to retry only those.` : '\nDone.');
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
