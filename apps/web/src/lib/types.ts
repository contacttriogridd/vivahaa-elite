/** Response shapes shared by several pages. */
export interface Plan {
  id: string;
  code: string;
  name: string;
  group: 'FREE' | 'STANDARD' | 'ELITE';
  description: string | null;
  price: number;
  effectivePrice: number;
  discountPct: number | null;
  discountValidUntil: string | null;
  durationDays: number;
  isRecommended: boolean;
  displayFeatures: string[];
  eliteBenefits: string[];
  features: Record<string, string>;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  businessCount: number;
}

export interface BusinessCard {
  id: string;
  slug: string;
  type: 'VENDOR' | 'DEALER';
  businessName: string;
  city: string;
  excerpt: string | null;
  ratingAvg: number | string | null;
  ratingCount: number;
  isVerified: boolean;
  isFeatured: boolean;
  tier: string;
  logoUrl: string | null;
  coverUrl: string | null;
  categories: { slug: string; name: string }[];
  startingPrice: number | null;
}
