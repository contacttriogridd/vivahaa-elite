import { z } from 'zod';
import {
  ASSET_RANGES, BLOOD_GROUPS, DOSHAM_OPTIONS, EDUCATION_LEVELS, EMPLOYMENT_TYPES, FAMILY_TYPES, FAMILY_VALUES,
  FOOD_PREFERENCES, GENDERS, HABIT_OPTIONS, HOROSCOPE_PREFERENCE, INCOME_BRACKETS, MARITAL_STATUSES, NAKSHATRAS,
  PROFILE_CREATED_BY, RASIS,
} from './options';
import { DEALER_REMINDER_REASONS, REPORT_REASONS, SERVICE_CATEGORIES, SUPPORT_CATEGORIES } from './domain';

const values = <T extends string>(list: ReadonlyArray<{ value: T }>) => list.map((o) => o.value) as [T, ...T[]];
const optText = (max = 200) => z.string().trim().max(max).optional().or(z.literal('').transform(() => undefined));
const reqText = (max = 120, label = 'This field') => z.string().trim().min(1, `${label} is required`).max(max);
/**
 * Contact details typed into free text would bypass each member's contact-visibility setting, so
 * public profile text may not contain phone numbers, email addresses or web links.
 */
export function containsContactDetails(text: string): boolean {
  // Ten or more digits, allowing spaces, dashes, dots and brackets between them (Indian mobile and STD numbers).
  if (/(?:\+?\d[\s\-.()]{0,3}){10,}/.test(text)) return true;
  if (/[a-z0-9._%+-]+\s*(?:@|\(at\)|\[at\])\s*[a-z0-9-]+(?:\s*(?:\.|\(dot\)|\[dot\])\s*[a-z0-9-]+)+/i.test(text)) return true;
  if (/\b(?:https?:\/\/|www\.)\S+/i.test(text)) return true;
  return false;
}
const CONTACT_MESSAGE = 'Please remove phone numbers, email addresses and links. Members share contact details through the app once both sides agree.';
const publicText = (max: number) =>
  z.string().trim().max(max).refine((v) => !containsContactDetails(v), CONTACT_MESSAGE).optional().or(z.literal('').transform(() => undefined));
/** Query-string boolean: only "true"/"1"/true count as true (z.coerce.boolean treats "false" as true). */
const queryBool = z.preprocess((v) => (v === undefined || v === '' ? undefined : v === true || v === 'true' || v === '1'), z.boolean().optional());

// ───────────────────────────── Auth ─────────────────────────────

/** reference password policy: 8+ chars, upper, lower, number, symbol */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .regex(/[A-Z]/, 'Must contain an uppercase letter')
  .regex(/[a-z]/, 'Must contain a lowercase letter')
  .regex(/[0-9]/, 'Must contain a number')
  .regex(/[^A-Za-z0-9]/, 'Must contain a symbol');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const indianMobileSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .refine((s) => /^(\+91)?[6-9]\d{9}$/.test(s), 'Enter a valid 10-digit Indian mobile number')
  .transform((s) => (s.startsWith('+91') ? s : `+91${s}`));

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
  rememberMe: z.boolean().optional().default(false),
});
export type LoginInput = z.infer<typeof loginSchema>;

const consentFields = {
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the terms and privacy policy' }) }),
  marketingConsent: z.boolean().optional().default(false),
};

export const registerCustomerSchema = z.object({
  fullName: reqText(100, 'Full name').min(2, 'Name must be at least 2 characters'),
  email: emailSchema,
  mobile: indianMobileSchema,
  password: passwordSchema,
  gender: z.enum(values(GENDERS)),
  profileCreatedBy: z.enum(values(PROFILE_CREATED_BY)).default('SELF'),
  preferredLanguage: z.enum(['en', 'ta']).default('en'),
  dealerCode: z.string().trim().toUpperCase().max(20).optional().or(z.literal('').transform(() => undefined)),
  ...consentFields,
});
export type RegisterCustomerInput = z.infer<typeof registerCustomerSchema>;

const businessBase = {
  businessName: reqText(150, 'Business name'),
  ownerName: reqText(100, 'Owner name'),
  email: emailSchema,
  phone: indianMobileSchema,
  password: passwordSchema,
  categorySlugs: z.array(z.enum(SERVICE_CATEGORIES.map((c) => c.slug) as [string, ...string[]])).min(1, 'Choose at least one category').max(5),
  city: reqText(80, 'City'),
  state: reqText(80, 'State').default('Tamil Nadu'),
  ...consentFields,
};
export const registerVendorSchema = z.object(businessBase);
export type RegisterVendorInput = z.infer<typeof registerVendorSchema>;
export const registerDealerSchema = z.object({
  ...businessBase,
  categorySlugs: businessBase.categorySlugs.optional().default([]),
});
export type RegisterDealerInput = z.infer<typeof registerDealerSchema>;

export const otpSchema = z.string().regex(/^\d{6}$/, 'OTP must be 6 digits');
export const requestOtpSchema = z.object({ email: emailSchema, purpose: z.enum(['LOGIN', 'VERIFY_EMAIL', 'RESET_PASSWORD']) });
export const verifyOtpSchema = z.object({ email: emailSchema, code: otpSchema, purpose: z.enum(['LOGIN', 'VERIFY_EMAIL', 'RESET_PASSWORD']) });
export const resetPasswordSchema = z.object({ email: emailSchema, code: otpSchema, newPassword: passwordSchema });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema });
export const phoneOtpRequestSchema = z.object({ mobile: indianMobileSchema });
export const phoneOtpVerifySchema = z.object({ mobile: indianMobileSchema, code: otpSchema });
export const googleLoginSchema = z.object({
  credential: z.string().min(20).max(4096),
  intent: z.enum(['login', 'register']).default('login'),
  acceptTerms: z.boolean().optional(),
});

// ─────────────────────── Matrimonial profile sections ───────────────────────

const childSchema = z.object({
  age: z.coerce.number().int().min(0).max(40),
  gender: z.enum(values(GENDERS)).optional(),
  livesWithMe: z.boolean(),
});

export const basicSectionSchema = z
  .object({
    fullName: reqText(100, 'Full name').min(2),
    gender: z.enum(values(GENDERS)),
    dateOfBirth: z.coerce.date().refine((d) => {
      const age = ageFromDob(d);
      return age >= 18 && age <= 80;
    }, 'Members must be at least 18 years old'),
    profileCreatedBy: z.enum(values(PROFILE_CREATED_BY)),
    maritalStatus: z.enum(values(MARITAL_STATUSES)),
    hasChildren: z.boolean().optional(),
    children: z.array(childSchema).max(10).optional().default([]),
    divorceDecreeConfirmed: z.boolean().optional(),
    widowDeclarationConfirmed: z.boolean().optional(),
    heightCm: z.coerce.number().int().min(120, 'Height looks too low').max(230, 'Height looks too high'),
    weightKg: z.coerce.number().int().min(30).max(200).optional(),
    motherTongue: reqText(40, 'Mother tongue'),
    nationality: reqText(60, 'Nationality').default('Indian'),
    country: reqText(60, 'Country').default('India'),
    state: reqText(60, 'State'),
    district: optText(60),
    city: reqText(60, 'City'),
    currentLocation: optText(120),
    preferredLanguage: z.enum(['en', 'ta']).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.maritalStatus !== 'NEVER_MARRIED' && v.hasChildren === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['hasChildren'], message: 'Please tell us whether you have children' });
    }
    if (v.hasChildren && (!v.children || v.children.length === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['children'], message: 'Add at least one child' });
    }
    if (v.maritalStatus === 'DIVORCED' && !v.divorceDecreeConfirmed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['divorceDecreeConfirmed'], message: 'Please confirm you have your divorce decree / final order' });
    }
    if (v.maritalStatus === 'WIDOWED' && !v.widowDeclarationConfirmed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['widowDeclarationConfirmed'], message: 'Please confirm the declaration' });
    }
  });

export const religionSectionSchema = z.object({
  religionId: reqText(40, 'Religion'),
  casteId: optText(60),
  casteOther: optText(80),
  subcasteId: optText(60),
  subcasteOther: optText(80),
  kulamId: optText(60),
  kulamOther: optText(80),
  gothram: optText(80),
  familyTraditions: optText(500),
  horoscopePreference: z.enum(values(HOROSCOPE_PREFERENCE)).optional(),
  nakshatra: z.enum(NAKSHATRAS as unknown as [string, ...string[]]).optional(),
  rasi: z.enum(RASIS as unknown as [string, ...string[]]).optional(),
  dosham: z.enum(values(DOSHAM_OPTIONS)).optional(),
  birthTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)').optional().or(z.literal('').transform(() => undefined)),
  birthPlace: optText(120),
  noHoroscopeChart: z.boolean().optional(),
  bloodGroup: z.enum(values(BLOOD_GROUPS)).optional(),
  disabilityStatus: optText(200),
});

export const educationSectionSchema = z.object({
  highestQualification: z.enum(values(EDUCATION_LEVELS)),
  course: reqText(120, 'Course'),
  institution: optText(150),
  specialization: optText(120),
  additionalQualifications: optText(300),
});

export const professionSectionSchema = z.object({
  employmentType: z.enum(values(EMPLOYMENT_TYPES)),
  profession: reqText(120, 'Profession'),
  company: optText(150),
  designation: optText(120),
  workLocation: optText(120),
  incomeBracket: z.enum(values(INCOME_BRACKETS)),
  annualIncomeExact: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  businessDetails: optText(500),
});

const parentSchema = z.object({
  name: optText(100),
  occupation: optText(120),
  phone: indianMobileSchema.optional().or(z.literal('').transform(() => undefined)),
  isAlive: z.boolean().optional().default(true),
});
const siblingSchema = z.object({
  name: optText(100),
  gender: z.enum(values(GENDERS)),
  maritalStatus: z.enum(['MARRIED', 'UNMARRIED']),
  occupation: optText(120),
});
export const familySectionSchema = z.object({
  father: parentSchema.default({}),
  mother: parentSchema.default({}),
  siblings: z.array(siblingSchema).max(12).default([]),
  familyType: z.enum(values(FAMILY_TYPES)),
  familyValues: z.enum(values(FAMILY_VALUES)).optional(),
  familyLocation: optText(120),
  familyBackground: publicText(1000),
});

export const lifestyleSectionSchema = z.object({
  foodPreference: z.enum(values(FOOD_PREFERENCES)),
  smoking: z.enum(values(HABIT_OPTIONS)).default('NO'),
  drinking: z.enum(values(HABIT_OPTIONS)).default('NO'),
  hobbies: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  interests: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  languagesKnown: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  aboutMe: publicText(2000),
});

export const partnerPreferenceSchema = z
  .object({
    ageMin: z.coerce.number().int().min(18).max(80),
    ageMax: z.coerce.number().int().min(18).max(80),
    heightMinCm: z.coerce.number().int().min(120).max(230).optional(),
    heightMaxCm: z.coerce.number().int().min(120).max(230).optional(),
    maritalStatuses: z.array(z.enum(values(MARITAL_STATUSES))).default([]),
    educationLevels: z.array(z.enum(values(EDUCATION_LEVELS))).default([]),
    professions: z.array(z.string().trim().max(80)).max(20).default([]),
    minIncomeBracket: z.enum(values(INCOME_BRACKETS)).optional(),
    cities: z.array(z.string().trim().max(60)).max(20).default([]),
    religionIds: z.array(z.string().max(40)).max(10).default([]),
    casteIds: z.array(z.string().max(60)).max(30).default([]),
    motherTongues: z.array(z.string().max(40)).max(10).default([]),
    foodPreferences: z.array(z.enum(values(FOOD_PREFERENCES))).default([]),
    acceptsSmoking: z.boolean().default(false),
    acceptsDrinking: z.boolean().default(false),
    familyTypes: z.array(z.enum(values(FAMILY_TYPES))).default([]),
    familyValues: z.array(z.enum(values(FAMILY_VALUES))).default([]),
    horoscopeMatchRequired: z.boolean().default(false),
    otherExpectations: publicText(1000),
  })
  .refine((v) => v.ageMin <= v.ageMax, { path: ['ageMax'], message: 'Maximum age must be at least the minimum' })
  .refine((v) => !v.heightMinCm || !v.heightMaxCm || v.heightMinCm <= v.heightMaxCm, { path: ['heightMaxCm'], message: 'Maximum height must be at least the minimum' });

export const assetsSectionSchema = z.object({
  totalAssetRange: z.enum(values(ASSET_RANGES)).optional(),
});

export const PROFILE_SECTIONS = {
  basic: basicSectionSchema,
  religion: religionSectionSchema,
  education: educationSectionSchema,
  profession: professionSectionSchema,
  family: familySectionSchema,
  lifestyle: lifestyleSectionSchema,
  partner: partnerPreferenceSchema,
  assets: assetsSectionSchema,
} as const;
export type ProfileSection = keyof typeof PROFILE_SECTIONS;
export const PROFILE_SECTION_ORDER: ProfileSection[] = ['basic', 'religion', 'education', 'profession', 'family', 'lifestyle', 'partner', 'assets'];
export const PROFILE_SECTION_TITLES: Record<ProfileSection | 'photos', string> = {
  basic: 'Basic details',
  religion: 'Religion, community & horoscope',
  education: 'Education',
  profession: 'Career',
  family: 'Family',
  lifestyle: 'Lifestyle',
  partner: 'Partner preferences',
  assets: 'Assets (private)',
  photos: 'Photos & verification',
};

export const VISIBILITY_LEVELS = ['PUBLIC', 'MEMBERS', 'ACCEPTED_INTERESTS', 'HIDDEN'] as const;
export type VisibilityLevel = (typeof VISIBILITY_LEVELS)[number];
export const VISIBILITY_LABELS: Record<VisibilityLevel, string> = {
  PUBLIC: 'Everyone on Vivahaa Elite',
  MEMBERS: 'Paid members only',
  ACCEPTED_INTERESTS: 'Only people whose interest I accepted',
  HIDDEN: 'Nobody',
};

export const privacySchema = z.object({
  profileVisibility: z.enum(['VISIBLE', 'HIDDEN']),
  photoVisibility: z.enum(VISIBILITY_LEVELS),
  contactVisibility: z.enum(VISIBILITY_LEVELS),
  horoscopeVisibility: z.enum(VISIBILITY_LEVELS),
  incomeVisibility: z.enum(VISIBILITY_LEVELS),
  familyContactVisibility: z.enum(VISIBILITY_LEVELS),
  assetVisibility: z.enum(VISIBILITY_LEVELS),
  showLastActive: z.boolean(),
  showProfileViews: z.boolean(),
  displayNameMode: z.enum(['FULL_NAME', 'FIRST_NAME', 'INITIALS']),
});
export type PrivacySettings = z.infer<typeof privacySchema>;

// ─────────────────────────── Matchmaking search ───────────────────────────

export const profileSearchSchema = z.object({
  ageMin: z.coerce.number().int().min(18).max(80).optional(),
  ageMax: z.coerce.number().int().min(18).max(80).optional(),
  religionId: z.string().max(40).optional(),
  casteId: z.string().max(60).optional(),
  subcasteId: z.string().max(60).optional(),
  motherTongue: z.string().max(40).optional(),
  maritalStatus: z.enum(values(MARITAL_STATUSES)).optional(),
  city: z.string().max(60).optional(),
  radiusCity: z.string().max(60).optional(),
  radiusKm: z.coerce.number().int().min(1).max(500).optional(),
  educationLevel: z.enum(values(EDUCATION_LEVELS)).optional(),
  profession: z.string().max(80).optional(),
  foodPreference: z.enum(values(FOOD_PREFERENCES)).optional(),
  nakshatra: z.string().max(40).optional(),
  rasi: z.string().max(40).optional(),
  incomeBracket: z.enum(values(INCOME_BRACKETS)).optional(),
  familyType: z.enum(values(FAMILY_TYPES)).optional(),
  heightMinCm: z.coerce.number().int().optional(),
  heightMaxCm: z.coerce.number().int().optional(),
  hasPhoto: queryBool,
  verifiedOnly: queryBool,
  minCompatibility: z.coerce.number().int().min(0).max(100).optional(),
  q: z.string().trim().max(60).optional(),
  sort: z.enum(['newest', 'active', 'age-asc', 'age-desc', 'compatibility']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});
export type ProfileSearchInput = z.infer<typeof profileSearchSchema>;

export const saveSearchSchema = z.object({ name: reqText(60, 'Name'), filters: profileSearchSchema.partial(), notify: z.boolean().default(false) });

export const sendInterestSchema = z.object({ toProfileId: z.string().min(1), message: z.string().trim().max(300).optional() });
export const reportProfileSchema = z.object({ reason: z.enum(REPORT_REASONS), details: z.string().trim().max(1000).optional() });

// ─────────────────────────────── Marketplace ───────────────────────────────

export const businessProfileSchema = z.object({
  businessName: reqText(150, 'Business name'),
  ownerName: reqText(100, 'Owner name'),
  description: z.string().trim().max(5000).optional(),
  phone: indianMobileSchema,
  publicEmail: emailSchema.optional().or(z.literal('').transform(() => undefined)),
  addressLine: optText(200),
  city: reqText(80, 'City'),
  state: reqText(80, 'State'),
  pincode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit PIN code').optional().or(z.literal('').transform(() => undefined)),
  serviceAreas: z.array(z.string().trim().max(60)).max(30).default([]),
  website: z.string().url().max(300).optional().or(z.literal('').transform(() => undefined)),
  instagram: z.string().url().max(300).optional().or(z.literal('').transform(() => undefined)),
  facebook: z.string().url().max(300).optional().or(z.literal('').transform(() => undefined)),
  youtube: z.string().url().max(300).optional().or(z.literal('').transform(() => undefined)),
  categorySlugs: z.array(z.string()).max(5).default([]),
  gstNumber: z.string().regex(/^[0-9A-Z]{15}$/, 'GSTIN must be 15 characters').optional().or(z.literal('').transform(() => undefined)),
  dailyCapacity: z.coerce.number().int().min(1).max(50).default(1),
  termsAndConditions: z.string().trim().max(5000).optional(),
});

export const serviceSchema = z.object({
  categorySlug: z.string().min(1),
  title: reqText(150, 'Title'),
  description: z.string().trim().max(5000).optional(),
  priceFrom: z.coerce.number().int().min(0).max(100_000_000),
  priceTo: z.coerce.number().int().min(0).max(100_000_000).optional(),
  priceUnit: z.enum(['PER_EVENT', 'PER_DAY', 'PER_PLATE', 'PER_PERSON', 'PER_HOUR', 'PER_ITEM']).default('PER_EVENT'),
  videoUrl: z.string().url().max(400).optional().or(z.literal('').transform(() => undefined)),
  isActive: z.boolean().default(true),
});

export const packageSchema = z.object({
  serviceId: z.string().min(1),
  name: reqText(100, 'Package name'),
  description: z.string().trim().max(2000).optional(),
  price: z.coerce.number().int().min(0).max(100_000_000),
  inclusions: z.array(z.string().trim().min(1).max(150)).max(40).default([]),
  exclusions: z.array(z.string().trim().min(1).max(150)).max(40).default([]),
  additionalCharges: z.string().trim().max(1000).optional(),
  isActive: z.boolean().default(true),
});

export const dealerProductSchema = z.object({
  categorySlug: z.string().optional(),
  name: reqText(150, 'Name'),
  description: z.string().trim().max(3000).optional(),
  kind: z.enum(['PRODUCT', 'SERVICE']).default('PRODUCT'),
  price: z.coerce.number().int().min(0).max(100_000_000),
  unit: z.string().trim().max(30).default('item'),
  sku: optText(60),
  trackInventory: z.boolean().default(false),
  stockQuantity: z.coerce.number().int().min(0).max(1_000_000).default(0),
  lowStockThreshold: z.coerce.number().int().min(0).max(100_000).default(5),
  isActive: z.boolean().default(true),
});

export const enquirySchema = z.object({
  businessId: z.string().min(1),
  serviceId: z.string().optional(),
  packageId: z.string().optional(),
  productId: z.string().optional(),
  eventDate: z.coerce.date().optional(),
  eventCity: optText(80),
  guestCount: z.coerce.number().int().min(0).max(100000).optional(),
  budget: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  quantity: z.coerce.number().int().min(1).max(100000).optional(),
  message: z.string().trim().min(5, 'Tell the business a little about your requirement').max(2000),
});

export const quotationItemSchema = z.object({
  description: reqText(200, 'Description'),
  quantity: z.coerce.number().min(0.01).max(100000),
  unitPrice: z.coerce.number().int().min(0).max(100_000_000),
  taxRatePct: z.coerce.number().min(0).max(28).default(0),
});
export const quotationSchema = z.object({
  enquiryId: z.string().min(1),
  items: z.array(quotationItemSchema).min(1, 'Add at least one item').max(50),
  discountAmount: z.coerce.number().int().min(0).default(0),
  additionalCharges: z.array(z.object({ label: reqText(100, 'Label'), amount: z.coerce.number().int().min(0) })).max(10).default([]),
  advancePct: z.coerce.number().min(0).max(100).default(25),
  validUntil: z.coerce.date(),
  eventDate: z.coerce.date().optional(),
  terms: z.string().trim().max(5000).optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type QuotationInput = z.infer<typeof quotationSchema>;

export const reviewSchema = z.object({
  bookingId: z.string().min(1),
  rating: z.coerce.number().int().min(1).max(5),
  title: optText(120),
  comment: z.string().trim().max(2000).optional(),
});

export const weddingPlanSchema = z.object({
  weddingDate: z.coerce.date().optional(),
  city: optText(80),
  venueNotes: optText(300),
  guestCount: z.coerce.number().int().min(0).max(100000).optional(),
  totalBudget: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  notes: z.string().trim().max(5000).optional(),
});

export const supportTicketSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES),
  subject: reqText(150, 'Subject'),
  message: z.string().trim().min(10, 'Please describe the issue').max(5000),
});

export const contactFormSchema = z.object({
  name: reqText(100, 'Name'),
  email: emailSchema,
  phone: indianMobileSchema.optional().or(z.literal('').transform(() => undefined)),
  subject: reqText(150, 'Subject'),
  message: z.string().trim().min(10).max(3000),
});

export const dealerReminderSchema = z.object({
  reason: z.enum(Object.keys(DEALER_REMINDER_REASONS) as [string, ...string[]]),
});

// ─────────────────────────────── Membership ───────────────────────────────

const featureValue = z.union([z.boolean(), z.number().int().min(-1), z.string().max(60)]);
export const membershipPlanSchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9_]{2,30}$/, 'Use capital letters, digits and underscores'),
  name: reqText(60, 'Plan name'),
  group: z.enum(['FREE', 'STANDARD', 'ELITE', 'CUSTOM']),
  description: z.string().trim().max(500).optional(),
  price: z.coerce.number().int().min(0).max(10_000_000),
  durationDays: z.coerce.number().int().min(1).max(3650),
  discountPct: z.coerce.number().int().min(0).max(90).default(0),
  discountValidUntil: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
  isPublic: z.boolean().default(true),
  isRecommended: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
  displayFeatures: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  eliteBenefits: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  features: z.record(z.string().max(40), featureValue).default({}),
});
export type MembershipPlanInput = z.infer<typeof membershipPlanSchema>;
export const checkoutSchema = z.object({ planCode: z.string().trim().min(1).max(30), acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Please accept the membership terms' }) }) });
export const grantSubscriptionSchema = z.object({
  userId: z.string().min(1),
  planCode: z.string().min(1),
  durationDays: z.coerce.number().int().min(1).max(3650).optional(),
  reason: z.string().trim().min(5, 'Record why this membership is being granted').max(500),
});

// ──────────────────────────────── Helpers ────────────────────────────────

export function ageFromDob(dob: Date, now = new Date()): number {
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  return age;
}

export const formatINR = (n: number | null | undefined) =>
  n == null ? '' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
