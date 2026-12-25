/**
 * Option lists. Values marked "reference" were taken from the reference site's audit
 * (docs/01-reference-content-inventory.md); the rest complete the brief's field set.
 */

export type Option<T extends string = string> = { value: T; label: string; labelTa?: string };

const opts = <T extends string>(pairs: ReadonlyArray<readonly [T, string, string?]>): Option<T>[] =>
  pairs.map(([value, label, labelTa]) => ({ value, label, ...(labelTa ? { labelTa } : {}) }));

export const labelOf = (list: ReadonlyArray<Option>, value?: string | null): string =>
  (value && list.find((o) => o.value === value)?.label) || value || '';

/** reference: the six Kongu-belt cities, with coordinates used for radius search */
export const SERVICE_CITIES = {
  Coimbatore: { lat: 11.0168, lng: 76.9558 },
  Tirupur: { lat: 11.1085, lng: 77.3411 },
  Erode: { lat: 11.341, lng: 77.7172 },
  Namakkal: { lat: 11.2189, lng: 78.1677 },
  Salem: { lat: 11.6643, lng: 78.146 },
  Dindigul: { lat: 10.3624, lng: 77.9695 },
} as const;
export type ServiceCity = keyof typeof SERVICE_CITIES;
export const SERVICE_CITY_NAMES = Object.keys(SERVICE_CITIES) as ServiceCity[];

/** Haversine distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const GENDERS = opts([
  ['MALE', 'Male', 'ஆண்'],
  ['FEMALE', 'Female', 'பெண்'],
] as const);

/** reference */
export const MARITAL_STATUSES = opts([
  ['NEVER_MARRIED', 'Never Married'],
  ['DIVORCED', 'Divorced'],
  ['AWAITING_DIVORCE', 'Awaiting Divorce'],
  ['WIDOWED', 'Widowed / Widower'],
] as const);

export const PROFILE_CREATED_BY = opts([
  ['SELF', 'Self'],
  ['PARENT', 'Parent'],
  ['SIBLING', 'Sibling'],
  ['RELATIVE', 'Relative'],
  ['FRIEND', 'Friend'],
  ['DEALER', 'Franchise partner'],
] as const);

export const MOTHER_TONGUES = opts([
  ['Tamil', 'Tamil', 'தமிழ்'],
  ['Telugu', 'Telugu'],
  ['Kannada', 'Kannada'],
  ['Malayalam', 'Malayalam'],
  ['Hindi', 'Hindi'],
  ['Saurashtra', 'Saurashtra'],
  ['Urdu', 'Urdu'],
  ['English', 'English'],
  ['Other', 'Other'],
] as const);

export const BLOOD_GROUPS = opts([
  ['A+', 'A+'], ['A-', 'A-'], ['B+', 'B+'], ['B-', 'B-'],
  ['AB+', 'AB+'], ['AB-', 'AB-'], ['O+', 'O+'], ['O-', 'O-'],
] as const);

/** reference (Nakshatra list, 27) */
export const NAKSHATRAS = [
  'Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira', 'Ardra', 'Punarvasu', 'Pushya', 'Ashlesha',
  'Magha', 'Purva Phalguni', 'Uttara Phalguni', 'Hasta', 'Chitra', 'Swati', 'Vishakha', 'Anuradha', 'Jyeshtha',
  'Mula', 'Purva Ashadha', 'Uttara Ashadha', 'Shravana', 'Dhanishta', 'Shatabhisha', 'Purva Bhadrapada',
  'Uttara Bhadrapada', 'Revati',
] as const;
export type Nakshatra = (typeof NAKSHATRAS)[number];

/** reference (Rasi list, 12) */
export const RASIS = [
  'Mesha', 'Vrishabha', 'Mithuna', 'Kataka', 'Simha', 'Kanya', 'Tula', 'Vrischika', 'Dhanus', 'Makara', 'Kumbha', 'Meena',
] as const;
export type Rasi = (typeof RASIS)[number];

export const DOSHAM_OPTIONS = opts([
  ['NONE', 'No dosham'],
  ['CHEVVAI', 'Chevvai (Mangal) dosham'],
  ['RAHU_KETHU', 'Rahu / Kethu dosham'],
  ['OTHER', 'Other'],
  ['UNKNOWN', 'Not sure'],
] as const);

export const HOROSCOPE_PREFERENCE = opts([
  ['REQUIRED', 'Horoscope matching required'],
  ['PREFERRED', 'Preferred, not essential'],
  ['NOT_REQUIRED', 'Not required'],
] as const);

export const EDUCATION_LEVELS = opts([
  ['DOCTORATE', 'Doctorate (PhD)'],
  ['POSTGRADUATE', 'Postgraduate'],
  ['PROFESSIONAL', 'Professional degree (MBBS, CA, LLB, ...)'],
  ['GRADUATE', 'Graduate'],
  ['DIPLOMA', 'Diploma'],
  ['HIGHER_SECONDARY', 'Higher secondary'],
  ['OTHER', 'Other'],
] as const);

export const EMPLOYMENT_TYPES = opts([
  ['PRIVATE', 'Private sector'],
  ['GOVERNMENT', 'Government / PSU'],
  ['BUSINESS', 'Business / Self-employed'],
  ['PROFESSIONAL', 'Professional practice'],
  ['AGRICULTURE', 'Agriculture'],
  ['NOT_WORKING', 'Not working'],
  ['STUDENT', 'Student'],
] as const);

/** reference (income brackets used by search) */
export const INCOME_BRACKETS = opts([
  ['BELOW_5L', 'Below 5 LPA'],
  ['5_10L', '5–10 LPA'],
  ['10_20L', '10–20 LPA'],
  ['20_50L', '20–50 LPA'],
  ['ABOVE_50L', '50 LPA+'],
] as const);
export const INCOME_BRACKET_ORDER = INCOME_BRACKETS.map((o) => o.value);

/** reference (asset ranges; private by default) */
export const ASSET_RANGES = opts([
  ['BELOW_1CR', 'Below ₹1 Cr'],
  ['1_5CR', '₹1 Cr – ₹5 Cr'],
  ['5_10CR', '₹5 Cr – ₹10 Cr'],
  ['10_20CR', '₹10 Cr – ₹20 Cr'],
  ['20_50CR', '₹20 Cr – ₹50 Cr'],
  ['50_100CR', '₹50 Cr – ₹100 Cr'],
  ['100_200CR', '₹100 Cr – ₹200 Cr'],
  ['200_500CR', '₹200 Cr – ₹500 Cr'],
  ['ABOVE_500CR', 'Above ₹500 Cr'],
] as const);

export const FAMILY_TYPES = opts([
  ['NUCLEAR', 'Nuclear family'],
  ['JOINT', 'Joint family'],
  ['EXTENDED', 'Extended family'],
] as const);

export const FAMILY_VALUES = opts([
  ['TRADITIONAL', 'Traditional'],
  ['MODERATE', 'Moderate'],
  ['LIBERAL', 'Liberal'],
] as const);

export const FOOD_PREFERENCES = opts([
  ['VEGETARIAN', 'Vegetarian'],
  ['EGGETARIAN', 'Eggetarian'],
  ['NON_VEGETARIAN', 'Non-vegetarian'],
  ['VEGAN', 'Vegan'],
] as const);

export const HABIT_OPTIONS = opts([
  ['NO', 'No'],
  ['OCCASIONALLY', 'Occasionally'],
  ['YES', 'Yes'],
] as const);

/** reference (search sort orders) */
export const PROFILE_SORTS = opts([
  ['newest', 'Newest profiles'],
  ['active', 'Recently active'],
  ['age-asc', 'Age (youngest first)'],
  ['age-desc', 'Age (oldest first)'],
  ['compatibility', 'Best compatibility'],
] as const);

/** reference (dealer KYC documents) and general verification documents */
export const DOCUMENT_TYPES = opts([
  ['AADHAAR', 'Aadhaar'],
  ['PAN', 'PAN card'],
  ['GST', 'GST certificate'],
  ['PASSPORT', 'Passport'],
  ['DRIVING_LICENCE', 'Driving licence'],
  ['VOTER_ID', 'Voter ID'],
  ['BUSINESS_REGISTRATION', 'Business registration'],
  ['DIVORCE_DECREE', 'Divorce decree / final order'],
  ['HOROSCOPE', 'Horoscope'],
  ['OTHER', 'Other'],
] as const);

/** reference (couriers for wedding-completion gifts) */
export const COURIERS = ['DTDC', 'FedEx', 'India Post', 'Delhivery'] as const;
