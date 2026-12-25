import { ForbiddenException, Injectable } from '@nestjs/common';
import type { MembershipPlan, Subscription } from '@prisma/client';
import { PLAN_FEATURE_KEYS, type PlanFeatureKey, type PlanFeatures } from '@vivahaa/shared';
import { PrismaService } from '../../common/prisma.service';
import { istStartOfDay, istStartOfMonth } from '../../common/time';

/**
 * Used only if the FREE plan row is missing (e.g. an unseeded database). Deliberately minimal; the real
 * free-tier limits are admin-editable on the FREE plan.
 */
const MISSING_FREE_PLAN: PlanFeatures = { profileViewsPerMonth: 10, interestsPerDay: 2, contactViewsPerMonth: 0, messaging: true, profileEditsPerMonth: 5 };

export function parseFeatureValue(v: string): number | boolean | string {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

export interface Entitlements {
  plan: Pick<MembershipPlan, 'id' | 'code' | 'name' | 'group'> | null;
  subscription: Pick<Subscription, 'id' | 'startsAt' | 'endsAt' | 'status'> | null;
  features: PlanFeatures;
  isPaid: boolean;
}

export interface Usage {
  profileViewsThisMonth: number;
  interestsToday: number;
  contactViewsThisMonth: number;
  profileEditsThisMonth: number;
}

@Injectable()
export class EntitlementsService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string, now = new Date()): Promise<Entitlements> {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gt: now } },
      orderBy: { endsAt: 'desc' },
      include: { plan: { include: { features: true } } },
    });
    if (sub) {
      return {
        plan: { id: sub.plan.id, code: sub.plan.code, name: sub.plan.name, group: sub.plan.group },
        subscription: { id: sub.id, startsAt: sub.startsAt, endsAt: sub.endsAt, status: sub.status },
        features: Object.fromEntries(sub.plan.features.map((f) => [f.key, parseFeatureValue(f.value)])) as PlanFeatures,
        isPaid: sub.plan.group !== 'FREE',
      };
    }
    const free = await this.prisma.membershipPlan.findFirst({ where: { group: 'FREE', isActive: true }, include: { features: true }, orderBy: { sortOrder: 'asc' } });
    return {
      plan: free ? { id: free.id, code: free.code, name: free.name, group: free.group } : null,
      subscription: null,
      features: free ? (Object.fromEntries(free.features.map((f) => [f.key, parseFeatureValue(f.value)])) as PlanFeatures) : MISSING_FREE_PLAN,
      isPaid: false,
    };
  }

  /** Numeric limit; -1 means unlimited, missing means 0. */
  static limit(e: Entitlements, key: PlanFeatureKey): number {
    const v = e.features[key];
    return typeof v === 'number' ? v : v === true ? -1 : 0;
  }
  static has(e: Entitlements, key: PlanFeatureKey): boolean {
    const v = e.features[key];
    return v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && v.length > 0 && v !== 'false');
  }

  async usage(profileId: string, now = new Date()): Promise<Usage> {
    const month = istStartOfMonth(now);
    const [views, interests, contacts, edits] = await Promise.all([
      this.prisma.profileView.groupBy({ by: ['viewedProfileId'], where: { viewerProfileId: profileId, viewedAt: { gte: month } } }),
      this.prisma.profileInterest.count({ where: { fromProfileId: profileId, createdAt: { gte: istStartOfDay(now) } } }),
      this.prisma.contactView.count({ where: { viewerProfileId: profileId, createdAt: { gte: month } } }),
      this.prisma.profileEdit.count({ where: { profileId, createdAt: { gte: month } } }),
    ]);
    return { profileViewsThisMonth: views.length, interestsToday: interests, contactViewsThisMonth: contacts, profileEditsThisMonth: edits };
  }

  /** Throws 403 PLAN_LIMIT when `used` has reached the plan's limit for `key`. */
  static assertWithin(e: Entitlements, key: PlanFeatureKey, used: number, what: string) {
    const max = EntitlementsService.limit(e, key);
    if (max === -1 || used < max) return;
    throw new ForbiddenException({
      code: 'PLAN_LIMIT',
      feature: key,
      limit: max,
      message:
        max === 0
          ? `${what} is not included in your ${e.plan?.name ?? 'current'} plan. Upgrade your membership to use it.`
          : `You have used all ${max} ${what.toLowerCase()} in your ${e.plan?.name ?? 'current'} plan for this period. Upgrade for more.`,
    });
  }

  static assertFeature(e: Entitlements, key: PlanFeatureKey) {
    if (EntitlementsService.has(e, key)) return;
    throw new ForbiddenException({
      code: 'PLAN_FEATURE',
      feature: key,
      message: `${PLAN_FEATURE_KEYS[key]} is not included in your ${e.plan?.name ?? 'current'} plan.`,
    });
  }
}
