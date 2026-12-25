/** Domain enums shared by the API (Prisma enums mirror these) and the web app. */

export const ROLES = ['CUSTOMER', 'VENDOR', 'DEALER', 'STAFF', 'SUPER_ADMIN'] as const;
export type Role = (typeof ROLES)[number];
export const SELF_REGISTRABLE_ROLES = ['CUSTOMER', 'VENDOR', 'DEALER'] as const;

export const ROLE_HOME: Record<Role, string> = {
  CUSTOMER: '/customer/dashboard',
  VENDOR: '/vendor/dashboard',
  DEALER: '/dealer/dashboard',
  STAFF: '/admin/dashboard',
  SUPER_ADMIN: '/admin/dashboard',
};

/** Staff permissions. Only SUPER_ADMIN may grant them. */
export const PERMISSIONS = [
  'CUSTOMERS',
  'PROFILE_MODERATION',
  'VENDORS',
  'DEALERS',
  'MARKETPLACE',
  'BOOKINGS',
  'PAYMENTS',
  'MEMBERSHIPS',
  'CONTENT',
  'REPORTS',
  'SUPPORT',
  'SETTINGS',
  'AUDIT',
  'GIFTS',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  CUSTOMERS: 'Customer management',
  PROFILE_MODERATION: 'Profile moderation & verification',
  VENDORS: 'Vendor management',
  DEALERS: 'Dealer management',
  MARKETPLACE: 'Marketplace & categories',
  BOOKINGS: 'Enquiries, quotations & bookings',
  PAYMENTS: 'Payments, refunds & invoices',
  MEMBERSHIPS: 'Membership plans & subscriptions',
  CONTENT: 'Content management (CMS)',
  REPORTS: 'Reports & exports',
  SUPPORT: 'Support tickets',
  SETTINGS: 'System configuration',
  AUDIT: 'Audit logs',
  GIFTS: 'Wedding-completion gifts',
};

/** Permission presets mirroring the reference's admin roles. */
export const PERMISSION_PRESETS: Record<string, { label: string; permissions: Permission[] }> = {
  HR_ADMIN: { label: 'HR / Full Admin', permissions: [...PERMISSIONS] },
  USER_MANAGEMENT: { label: 'User Management', permissions: ['CUSTOMERS', 'PROFILE_MODERATION', 'SUPPORT'] },
  VENDOR_MANAGEMENT: { label: 'Vendor Management', permissions: ['VENDORS', 'MARKETPLACE', 'BOOKINGS'] },
  DEALER_MANAGEMENT: { label: 'Dealer Management', permissions: ['DEALERS', 'MARKETPLACE'] },
  MODERATOR: { label: 'Moderator (view & approve)', permissions: ['PROFILE_MODERATION', 'CUSTOMERS'] },
};

/** reference: the fifteen wedding-service categories, in the reference's order */
export const SERVICE_CATEGORIES = [
  { slug: 'invitation', name: 'Invitation', nameTa: 'அழைப்பிதழ்', description: 'Wedding invitation design, printing and digital invites.' },
  { slug: 'venue', name: 'Venue', nameTa: 'மண்டபம்', description: 'Marriage halls, mandapams and wedding venues.' },
  { slug: 'catering', name: 'Catering', nameTa: 'உணவு', description: 'Wedding feast and catering services.' },
  { slug: 'photography', name: 'Photography', nameTa: 'புகைப்படம்', description: 'Traditional and candid photography and videography.' },
  { slug: 'decor', name: 'Decor', nameTa: 'அலங்காரம்', description: 'Stage, mandap and venue decoration.' },
  { slug: 'makeup', name: 'Makeup', nameTa: 'ஒப்பனை', description: 'Bridal makeup and groom styling.' },
  { slug: 'honeymoon', name: 'Honeymoon', nameTa: 'தேனிலவு', description: 'Honeymoon packages and planning.' },
  { slug: 'iyer-purohit', name: 'Iyer/Purohit', nameTa: 'ஐயர் / புரோகிதர்', description: 'Priests for wedding rituals and ceremonies.' },
  { slug: 'nadhaswaram-vaathiyam', name: 'Nadhaswaram-Vaathiyam', nameTa: 'நாதஸ்வரம் - வாத்தியம்', description: 'Traditional nadhaswaram and thavil musicians.' },
  { slug: 'hotel', name: 'Hotel', nameTa: 'விடுதி', description: 'Guest accommodation and hotel stays.' },
  { slug: 'travel', name: 'Travel', nameTa: 'பயணம்', description: 'Travel arrangements for families and guests.' },
  { slug: 'wedding-planner', name: 'Wedding Planner', nameTa: 'திருமண திட்டமிடுபவர்', description: 'End-to-end wedding planning and coordination.' },
  { slug: 'dj', name: 'DJ', nameTa: 'டிஜே', description: 'DJ, music and entertainment.' },
  { slug: 'car-rental', name: 'Car Rental', nameTa: 'கார் வாடகை', description: 'Wedding cars and guest transport.' },
  { slug: 'florist', name: 'Florist', nameTa: 'பூக்கடை', description: 'Garlands, flower arrangements and floral decor.' },
] as const;
export type ServiceCategorySlug = (typeof SERVICE_CATEGORIES)[number]['slug'];

export const BUSINESS_TYPES = ['VENDOR', 'DEALER'] as const;
export const BUSINESS_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const INTEREST_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'] as const;
export type InterestStatus = (typeof INTEREST_STATUSES)[number];

export const QUOTATION_STATUSES = ['DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED'] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const BOOKING_STATUSES = [
  'ENQUIRY_RECEIVED',
  'RESPONSE_PENDING',
  'QUOTATION_SENT',
  'NEGOTIATION',
  'AWAITING_PAYMENT',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const STATUS_LABELS: Record<string, string> = {
  ENQUIRY_RECEIVED: 'Enquiry received',
  RESPONSE_PENDING: 'Response pending',
  QUOTATION_SENT: 'Quotation sent',
  NEGOTIATION: 'Negotiation',
  AWAITING_PAYMENT: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REFUND_PENDING: 'Refund pending',
  REFUNDED: 'Refunded',
  DRAFT: 'Draft',
  SENT: 'Sent',
  VIEWED: 'Viewed',
  REVISION_REQUESTED: 'Revision requested',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  SUPERSEDED: 'Superseded',
  PENDING: 'Pending',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
  PENDING_REVIEW: 'Pending review',
  CHANGES_REQUESTED: 'Changes requested',
  APPROVED: 'Approved',
  SUSPENDED: 'Suspended',
  ACTIVE: 'Active',
  PENDING_PAYMENT: 'Pending payment',
  PAID: 'Paid',
  FAILED: 'Failed',
  CREATED: 'Created',
  CAPTURED: 'Captured',
  OPEN: 'Open',
  IN_REVIEW: 'In review',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  VERIFIED: 'Verified',
  UNVERIFIED: 'Unverified',
  DEACTIVATED: 'Deactivated',
  DELETION_REQUESTED: 'Deletion requested',
  PLACED: 'Placed',
  FULFILLED: 'Fulfilled',
  DISPATCHED: 'Dispatched',
  DELIVERED: 'Delivered',
};
export const statusLabel = (s?: string | null) => (s ? STATUS_LABELS[s] ?? s.replace(/_/g, ' ').toLowerCase() : '');

/** Membership feature keys (values configured per plan by admins). */
export const PLAN_FEATURE_KEYS = {
  profileViewsPerMonth: 'Profile views per month (-1 = unlimited)',
  interestsPerDay: 'Interests per day (-1 = unlimited)',
  contactViewsPerMonth: 'Contact detail views per month (-1 = unlimited)',
  advancedFilters: 'Advanced search filters',
  horoscopeMatch: 'Horoscope (porutham) matching',
  directMessaging: 'Message without an accepted interest',
  messaging: 'Messaging after an accepted interest',
  whoViewedMe: 'See who viewed my profile',
  relationshipManager: 'Dedicated relationship manager',
  personalMatchmaker: 'Personal matchmaker',
  curatedMatches: 'Human-curated matches',
  priorityVisibility: 'Priority profile visibility',
  profileBoost: 'Priority profile boosting',
  earlyAccess: 'Early access to new profiles in my preference set',
  conciergeService: 'Concierge service',
  exclusiveEvents: 'Exclusive events',
  videoVerificationBadge: 'Video-call verification badge',
  profileEditsPerMonth: 'Profile edits per month (-1 = unlimited)',
  supportLevel: 'Support level',
} as const;
export type PlanFeatureKey = keyof typeof PLAN_FEATURE_KEYS;
export type PlanFeatures = Partial<Record<PlanFeatureKey, number | boolean | string>>;

export const NOTIFICATION_TYPES = [
  'REGISTRATION_COMPLETED',
  'EMAIL_VERIFIED',
  'PROFILE_APPROVED',
  'PROFILE_REJECTED',
  'INTEREST_RECEIVED',
  'INTEREST_ACCEPTED',
  'INTEREST_DECLINED',
  'NEW_MESSAGE',
  'PROFILE_VIEWED',
  'MATCH_SUGGESTION',
  'VENDOR_ENQUIRY',
  'ENQUIRY_RESPONSE',
  'QUOTATION_RECEIVED',
  'QUOTATION_UPDATED',
  'BOOKING_CREATED',
  'BOOKING_CONFIRMED',
  'BOOKING_STATUS',
  'BOOKING_REMINDER',
  'PAYMENT_COMPLETED',
  'PAYMENT_FAILED',
  'REFUND_PROCESSED',
  'SUBSCRIPTION_ACTIVATED',
  'SUBSCRIPTION_EXPIRING',
  'SUBSCRIPTION_EXPIRED',
  'BUSINESS_APPROVED',
  'BUSINESS_REJECTED',
  'BUSINESS_CHANGES_REQUESTED',
  'DEALER_REMINDER',
  'REVIEW_RECEIVED',
  'SUPPORT_UPDATE',
  'ORDER_UPDATE',
  'SYSTEM',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL', 'SMS', 'WHATSAPP'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** reference: dealer reminder reasons */
export const DEALER_REMINDER_REASONS = {
  FEE_DUE: 'Membership fee is due',
  RENEWAL_DUE: 'Membership renewal is coming up',
  PROFILE_INCOMPLETE: 'Profile is incomplete',
  PHOTO_MISSING: 'Profile photo is missing',
  VERIFICATION_PENDING: 'Verification documents are pending',
} as const;
export type DealerReminderReason = keyof typeof DEALER_REMINDER_REASONS;

export const SUPPORT_CATEGORIES = ['ACCOUNT', 'PROFILE', 'PAYMENT', 'BOOKING', 'SAFETY', 'TECHNICAL', 'OTHER'] as const;
export const REPORT_REASONS = ['FAKE_PROFILE', 'INAPPROPRIATE_CONTENT', 'HARASSMENT', 'SCAM', 'ALREADY_MARRIED', 'OTHER'] as const;

// ── Quotations ─────────────────────────────────────────────────────────────

export interface QuoteLineInput {
  description: string;
  quantity: number;
  unitPrice: number;
  taxRatePct: number;
}
export interface QuoteTotals {
  lines: (QuoteLineInput & { lineTotal: number; tax: number })[];
  subtotal: number;
  taxTotal: number;
  additionalChargesTotal: number;
  discountAmount: number;
  total: number;
  advanceAmount: number;
}

/** Whole-rupee quotation maths. Discount cannot take the total below zero. */
export function quoteTotals(items: QuoteLineInput[], additional: { amount: number }[], discount: number, advancePct: number): QuoteTotals {
  const lines = items.map((i) => {
    const lineTotal = Math.round(i.quantity * i.unitPrice);
    return { ...i, lineTotal, tax: Math.round((lineTotal * i.taxRatePct) / 100) };
  });
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const taxTotal = lines.reduce((s, l) => s + l.tax, 0);
  const additionalChargesTotal = additional.reduce((s, a) => s + a.amount, 0);
  const gross = subtotal + taxTotal + additionalChargesTotal;
  const discountAmount = Math.min(Math.max(0, discount), gross);
  const total = gross - discountAmount;
  const advanceAmount = Math.round((total * Math.min(100, Math.max(0, advancePct))) / 100);
  return { lines, subtotal, taxTotal, additionalChargesTotal, discountAmount, total, advanceAmount };
}
