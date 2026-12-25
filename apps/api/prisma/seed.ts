/**
 * Seeds reference data only: categories, membership plans, CMS page skeletons, FAQ and testimonial
 * placeholders, the gift catalog and platform settings.
 *
 * Rules:
 * - Idempotent and non-destructive: existing rows (and any admin edits to them) are left alone.
 * - Nothing here is demo data. No users, vendors, reviews or bookings are created.
 * - Content taken from the reference site is seeded as-is. Anything the reference does not state
 *   (legal text, contact details, unstated plan limits, FAQ answers) is flagged `needsAdminReview`
 *   and is withheld from the public site until an administrator confirms it.
 */
import { PrismaClient, type PlanGroup, type Prisma } from '@prisma/client';
import { SERVICE_CATEGORIES } from '@vivahaa/shared';

const prisma = new PrismaClient();

// ── Membership plans (prices, durations and listed features are from the reference) ──────────

interface PlanSeed {
  code: string;
  name: string;
  group: PlanGroup;
  price: number;
  description: string | null;
  isRecommended?: boolean;
  isPublic?: boolean;
  sortOrder: number;
  displayFeatures: string[];
  eliteBenefits?: string[];
  features: Record<string, number | boolean | string>;
}

/**
 * Numeric limits marked "unstated" below are not given by the reference. They are reasonable
 * starting values so the product works, and every plan is flagged for the administrator to confirm.
 */
const PLANS: PlanSeed[] = [
  {
    code: 'FREE',
    name: 'Free',
    group: 'FREE',
    price: 0,
    description: 'Create your profile and start exploring. Not part of the reference plan list; confirm or change these limits.',
    sortOrder: 0,
    displayFeatures: ['Create and publish your profile', 'Limited profile views', 'Send a few interests each day', 'Message after an interest is accepted'],
    features: { profileViewsPerMonth: 10, interestsPerDay: 5, contactViewsPerMonth: 0, messaging: true, profileEditsPerMonth: 5, advancedFilters: false, supportLevel: 'Email' },
  },
  {
    code: 'SILVER',
    name: 'Silver',
    group: 'STANDARD',
    price: 499,
    description: 'Choose the level of attention you want',
    sortOrder: 10,
    displayFeatures: ['50 profile views/month', 'Basic filters', 'Email support'],
    // reference: 50 views, basic filters, email support. unstated: interests, contact views, edits.
    features: { profileViewsPerMonth: 50, advancedFilters: false, supportLevel: 'Email', messaging: true, interestsPerDay: 10, contactViewsPerMonth: 10, profileEditsPerMonth: 10 },
  },
  {
    code: 'GOLD',
    name: 'Gold',
    group: 'STANDARD',
    price: 699,
    description: 'Choose the level of attention you want',
    isRecommended: true,
    sortOrder: 20,
    displayFeatures: ['Unlimited views', 'Advanced filters', 'Priority support'],
    features: { profileViewsPerMonth: -1, advancedFilters: true, supportLevel: 'Priority', messaging: true, interestsPerDay: 25, contactViewsPerMonth: 30, profileEditsPerMonth: 20 },
  },
  {
    code: 'DIAMOND',
    name: 'Diamond',
    group: 'STANDARD',
    price: 899,
    description: 'Choose the level of attention you want',
    sortOrder: 30,
    displayFeatures: ['All Gold features', 'Horoscope match', 'Dedicated relationship manager'],
    features: { profileViewsPerMonth: -1, advancedFilters: true, supportLevel: 'Priority', messaging: true, horoscopeMatch: true, relationshipManager: true, interestsPerDay: 40, contactViewsPerMonth: 50, profileEditsPerMonth: 30 },
  },
  {
    code: 'PLATINUM',
    name: 'Platinum',
    group: 'ELITE',
    price: 1499,
    description: 'For families who want a matchmaker, not a directory',
    sortOrder: 40,
    displayFeatures: ['Curated matches', 'Concierge service', 'Exclusive events'],
    eliteBenefits: [
      'Dedicated relationship manager',
      'Human-assisted handpicked matches, not just algorithmic',
      'Priority profile visibility',
      'Unlimited direct messaging, with no interest-approval gate',
      'Horoscope matchmaking access',
      'Elite-only support line',
    ],
    features: {
      profileViewsPerMonth: -1, advancedFilters: true, supportLevel: 'Elite support line', messaging: true, directMessaging: true, horoscopeMatch: true,
      relationshipManager: true, curatedMatches: true, conciergeService: true, exclusiveEvents: true, priorityVisibility: true, whoViewedMe: true,
      interestsPerDay: -1, contactViewsPerMonth: 100, profileEditsPerMonth: -1,
    },
  },
  {
    code: 'PLATINUM_PLUS',
    name: 'Platinum Plus',
    group: 'ELITE',
    price: 2499,
    description: 'For families who want a matchmaker, not a directory',
    sortOrder: 50,
    displayFeatures: ['All Platinum features', 'Personal matchmaker', 'VIP lounge access'],
    eliteBenefits: [
      'Everything in Platinum',
      'Personal matchmaker (not just a relationship manager)',
      'Video-call verification badge',
      'Early access to new profiles in your preference set',
      'Priority profile boosting',
    ],
    features: {
      profileViewsPerMonth: -1, advancedFilters: true, supportLevel: 'Elite support line', messaging: true, directMessaging: true, horoscopeMatch: true,
      relationshipManager: true, personalMatchmaker: true, curatedMatches: true, conciergeService: true, exclusiveEvents: true, priorityVisibility: true,
      whoViewedMe: true, videoVerificationBadge: true, earlyAccess: true, profileBoost: true, interestsPerDay: -1, contactViewsPerMonth: -1, profileEditsPerMonth: -1,
    },
  },
];

// ── CMS (section content is rendered as text by the web app) ───────────────────────────────

type Section = { key: string; type: string; content: Prisma.InputJsonValue; review?: boolean };
interface PageSeed {
  slug: string;
  title: string;
  seoTitle?: string;
  seoDescription?: string;
  review?: boolean;
  sections: Section[];
}

const NEEDS_TEXT = (what: string) => ({
  en: { body: `${what} has not been provided yet. An administrator must add the final text before this section is shown.` },
});

const PAGES: PageSeed[] = [
  {
    slug: 'home',
    title: 'Vivahaa Elite',
    seoTitle: 'Vivahaa Elite: Tamil matrimony and wedding services',
    seoDescription: 'Premium matchmaking for discerning individuals. Hand-verified profiles across the Kongu belt, with trusted wedding services.',
    sections: [
      {
        key: 'hero',
        type: 'hero',
        content: {
          en: {
            eyebrow: 'Tamil Matrimony · Est. Kongu Nadu',
            title: 'Where sacred tradition meets a life well matched',
            subtitle: 'A small, carefully kept register of families across the Kongu belt. Every profile verified by hand, every introduction made with care.',
            primaryCta: 'Begin Your Journey',
            secondaryCta: 'Already a member',
            tagline: 'Where Sacred Tradition Meets Timeless Union',
          },
          ta: { tagline: 'புனித மரபும் காலமற்ற இணைவும்', brand: 'விவாஹா எலைட்' },
        },
      },
      {
        key: 'why',
        type: 'features',
        content: {
          en: {
            title: 'Why Vivahaa Elite',
            items: [
              { title: 'Verified by hand', body: 'Every profile is checked by a person before it appears. No bots, no bought listings, no duplicate accounts.' },
              { title: 'Family first', body: 'Built for the way these decisions are actually made, with parents and elders in the room.' },
              { title: 'Discretion by default', body: 'Marital history, documents, family numbers and finances stay private unless the member decides otherwise.' },
              { title: 'Horoscope, done properly', body: 'Matching uses the nakshatra and rasi from your own chart, never estimated. Matching is offered, never imposed.' },
            ],
          },
        },
      },
      {
        key: 'how',
        type: 'steps',
        content: {
          en: {
            title: 'Three steps, and no hurry',
            items: [
              { title: 'Register your profile', body: 'Share as much or as little as you wish. Sensitive details stay private from the start.' },
              { title: 'We verify, then introduce', body: 'A person reviews your profile, then brings you a small number of considered matches.' },
              { title: 'Families meet', body: 'We step back. Conversations happen on your terms, at your pace, with your family.' },
            ],
          },
        },
      },
      {
        key: 'plans',
        type: 'plansIntro',
        content: { en: { standardTitle: 'Choose the level of attention you want', eliteTitle: 'For families who want a matchmaker, not a directory', standardCta: 'Get started', eliteCta: 'Request an introduction' } },
      },
    ],
  },
  {
    slug: 'about',
    title: 'About Vivahaa Elite',
    review: true,
    sections: [{ key: 'story', type: 'richText', content: NEEDS_TEXT('The company story'), review: true }],
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    review: true,
    sections: [
      {
        key: 'draft',
        type: 'richText',
        review: true,
        content: {
          en: {
            body: [
              'DRAFT FOR LEGAL REVIEW. This draft describes what the Vivahaa Elite software does. The business must confirm it, add its legal entity, address and Grievance Officer, and have it reviewed by counsel before publishing.',
              'What we collect: account details (name, email, mobile), the profile you write, photos and documents you upload, partner preferences, messages you send, membership and payment records, and sign-in history.',
              'Why: to verify profiles, show you compatible members, let you contact members who accept your interest, process payments and bookings, keep the service safe, and meet legal obligations.',
              'Who sees it: other members see your profile according to your privacy settings. Contact numbers, family phone numbers, documents, finances and horoscope details stay private unless you choose otherwise. Staff see what they need for verification and support; their access is logged. Vendors see your contact details only after you commit to a booking.',
              'Payments are processed by Razorpay. We never store card details.',
              'Your rights under the Digital Personal Data Protection Act, 2023: you can see and correct your data, download a copy, withdraw marketing consent, deactivate your account, and request erasure from Account settings. Erasure happens 14 days after the request. Payment and invoice records are kept as tax law requires.',
              'Grievance Officer: [to be provided by the business].',
            ].join('\n\n'),
          },
        },
      },
    ],
  },
  { slug: 'terms', title: 'Terms of Service', review: true, sections: [{ key: 'body', type: 'richText', content: NEEDS_TEXT('The terms of service'), review: true }] },
  { slug: 'refund-policy', title: 'Refund Policy', review: true, sections: [{ key: 'body', type: 'richText', content: NEEDS_TEXT('The refund policy'), review: true }] },
  { slug: 'cookie-policy', title: 'Cookie Policy', review: true, sections: [{ key: 'body', type: 'richText', content: NEEDS_TEXT('The cookie policy'), review: true }] },
  {
    slug: 'safety-tips',
    title: 'Safety Tips',
    review: true,
    sections: [
      {
        key: 'body',
        type: 'richText',
        review: true,
        content: {
          en: {
            body: [
              'DRAFT: confirm before publishing.',
              'Keep conversations on Vivahaa Elite until you are comfortable. Never send money to someone you have not met. Meet in public places and tell your family where you are going. Report any profile that asks for money, pressures you, or seems false; our team reviews every report.',
            ].join('\n\n'),
          },
        },
      },
    ],
  },
  { slug: 'contact', title: 'Contact us', sections: [{ key: 'intro', type: 'richText', content: { en: { body: 'Send us a message and our team will reply by email. We serve families across Coimbatore, Tirupur, Erode, Namakkal, Salem and Dindigul.' } } }] },
];

/** Questions a member is likely to ask. Answers describe how the software works; all are held for admin review. */
const FAQS: { question: string; answer: string; category: string }[] = [
  { category: 'Profiles', question: 'How are profiles verified?', answer: 'A member of our team reviews every profile before it becomes visible. Members can also upload an identity document; a verified badge means staff have checked that document.' },
  { category: 'Profiles', question: 'Who can see my phone number and family details?', answer: 'Contact numbers are never shown on your profile. Family phone numbers, documents, finances and horoscope details follow your privacy settings, and you can keep each of them private.' },
  { category: 'Matching', question: 'How is the compatibility score worked out?', answer: 'It compares each person’s stated partner preferences with the other person’s profile, in both directions, and explains every criterion. Photos and appearance are never used.' },
  { category: 'Matching', question: 'How does horoscope matching work?', answer: 'Porutham matching uses the nakshatra and rasi you enter from your own chart. Nothing is estimated. Horoscope matching is available on plans that include it.' },
  { category: 'Membership', question: 'When does my membership start?', answer: 'It starts as soon as your payment is confirmed by our payment provider. A renewal of the same plan begins when your current period ends.' },
  { category: 'Wedding services', question: 'How do I book a wedding vendor?', answer: 'Send an enquiry with your event date. The vendor replies with a quotation you can accept, reject, or ask to revise. Your date is held once you accept, and confirmed when the advance is paid.' },
  { category: 'Account', question: 'How do I delete my account?', answer: 'Go to Account settings and choose Delete account. Your profile is hidden immediately and erased after 14 days, unless you sign in and cancel the request.' },
];

const TESTIMONIAL_PLACEHOLDERS = ['Aravind & Priya', 'Karthik & Deepa', 'Suresh & Kavitha', 'Vijay & Meena', 'Senthil & Nithya', 'Ganesh & Sowmya'];

const GIFTS: { name: string; description: string }[] = [
  { name: 'Gift Hamper', description: 'Curated wedding gift hamper' },
  { name: 'Personalized Greeting Card', description: 'Custom printed card' },
  { name: 'Couple Certificate', description: 'Vivahaa Elite marriage certificate' },
  { name: 'Flower Bouquet', description: 'Fresh flower arrangement' },
  { name: 'Luxury Couple Watch Set', description: 'Couple watch set' },
  { name: 'Premium Leather Album', description: 'Leather album for 150–200 photos' },
  { name: 'Premium Wall Frame', description: 'Custom couple portrait' },
  { name: 'Luxury Silver Gift', description: '925 silver blessing set' },
  { name: 'Premium Honeymoon Voucher', description: '5-star resort voucher' },
  { name: 'Luxury Home Decor Gift', description: 'Home decor gift' },
];

/** Settings rows created so the admin dashboard can list what still needs confirming. */
const SETTINGS_TO_REVIEW: { key: string; value: Prisma.InputJsonValue; description: string }[] = [
  { key: 'billing.legalName', value: '', description: 'Registered legal name printed on invoices' },
  { key: 'billing.sellerGstin', value: '', description: 'GSTIN. Tax invoices are issued for memberships only when this is set; otherwise payment receipts are issued.' },
  { key: 'billing.address', value: '', description: 'Registered office address for invoices' },
  { key: 'billing.gstRatePct', value: 18, description: 'GST rate applied to membership fees (not stated by the reference; confirm with your accountant)' },
  { key: 'contact.supportEmail', value: '', description: 'Support email shown on the site and used for contact-form messages' },
  { key: 'contact.supportPhone', value: '', description: 'Support phone number shown on the site' },
  { key: 'contact.whatsapp', value: '', description: 'WhatsApp number shown on the site' },
  { key: 'contact.address', value: '', description: 'Office address shown on the site' },
  { key: 'social.instagram', value: '', description: 'Instagram URL' },
  { key: 'social.facebook', value: '', description: 'Facebook URL' },
  { key: 'social.youtube', value: '', description: 'YouTube URL' },
  { key: 'marketplace.defaultVendorCommissionPct', value: 0, description: 'Default commission for new vendors (not stated by the reference)' },
  { key: 'marketplace.defaultDealerCommissionPct', value: 8, description: 'Default commission for new service partners (8% appears in the reference’s demo record; confirm)' },
];

async function main() {
  // Categories
  for (const [i, c] of SERVICE_CATEGORIES.entries()) {
    await prisma.businessCategory.upsert({
      where: { slug: c.slug },
      create: { slug: c.slug, name: c.name, nameTa: c.nameTa, description: c.description, sortOrder: i * 10 },
      update: {},
    });
  }

  // Plans: created once; features added only where missing so admin edits survive re-seeding.
  for (const p of PLANS) {
    const plan = await prisma.membershipPlan.upsert({
      where: { code: p.code },
      create: {
        code: p.code, name: p.name, group: p.group, price: p.price, durationDays: 30, description: p.description, isRecommended: !!p.isRecommended,
        isPublic: p.isPublic ?? true, sortOrder: p.sortOrder, displayFeatures: p.displayFeatures, eliteBenefits: p.eliteBenefits ?? [], needsAdminReview: true,
      },
      update: {},
    });
    for (const [key, value] of Object.entries(p.features)) {
      await prisma.membershipFeature.upsert({ where: { planId_key: { planId: plan.id, key } }, create: { planId: plan.id, key, value: String(value) }, update: {} });
    }
  }

  // CMS pages and sections
  for (const page of PAGES) {
    const row = await prisma.cMSPage.upsert({
      where: { slug: page.slug },
      create: { slug: page.slug, title: page.title, seoTitle: page.seoTitle, seoDescription: page.seoDescription, status: 'PUBLISHED', needsAdminReview: !!page.review },
      update: {},
    });
    for (const [i, s] of page.sections.entries()) {
      await prisma.cMSSection.upsert({
        where: { pageId_key: { pageId: row.id, key: s.key } },
        create: { pageId: row.id, key: s.key, type: s.type, content: s.content, sortOrder: i * 10, needsAdminReview: !!s.review },
        update: {},
      });
    }
  }

  // FAQ (only when the table is empty, so deleted entries stay deleted)
  if ((await prisma.fAQ.count()) === 0) {
    await prisma.fAQ.createMany({ data: FAQS.map((f, i) => ({ ...f, sortOrder: i * 10, isPublished: true, needsAdminReview: true })) });
  }

  // Testimonials: names from the reference only. Unpublished, no consent recorded, no story invented.
  if ((await prisma.testimonial.count()) === 0) {
    await prisma.testimonial.createMany({
      data: TESTIMONIAL_PLACEHOLDERS.map((coupleNames, i) => ({
        coupleNames,
        story: 'Awaiting the couple’s own words and written consent. Names appear in the reference site’s sample data and must be verified before publishing.',
        isPublished: false,
        consentConfirmed: false,
        needsAdminReview: true,
        source: 'Reference site (unverified)',
        sortOrder: i * 10,
      })),
    });
  }

  // Gifts
  if ((await prisma.giftCatalogItem.count()) === 0) {
    await prisma.giftCatalogItem.createMany({ data: GIFTS.map((g, i) => ({ ...g, sortOrder: i * 10 })) });
  }

  // Settings that need an administrator's confirmation
  for (const s of SETTINGS_TO_REVIEW) {
    await prisma.platformSetting.upsert({ where: { key: s.key }, create: { ...s, needsAdminReview: true }, update: {} });
  }

  const counts = {
    categories: await prisma.businessCategory.count(),
    plans: await prisma.membershipPlan.count(),
    pages: await prisma.cMSPage.count(),
    faqs: await prisma.fAQ.count(),
    testimonials: await prisma.testimonial.count(),
    gifts: await prisma.giftCatalogItem.count(),
    settings: await prisma.platformSetting.count(),
  };
  console.log('Seed complete:', counts);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
