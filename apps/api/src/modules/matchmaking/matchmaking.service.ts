import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { SERVICE_CITIES, type ProfileSearchInput } from '@vivahaa/shared';
import { paginate } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { EntitlementsService, type Entitlements } from '../membership/entitlements.service';
import { PROFILE_INCLUDE, ProfilesService, type FullProfile } from '../profiles/profiles.service';
import { canSee, type Level } from '../profiles/projection';
import { computeCompatibility, toMatchSide } from './compatibility';
import { computePorutham } from './porutham';

/** Filters that need the advancedFilters plan feature. */
const ADVANCED: (keyof ProfileSearchInput)[] = [
  'educationLevel', 'profession', 'foodPreference', 'nakshatra', 'rasi', 'incomeBracket', 'familyType',
  'heightMinCm', 'heightMaxCm', 'verifiedOnly', 'radiusCity', 'radiusKm', 'minCompatibility', 'subcasteId',
];
const CANDIDATE_POOL = 400;

const yearsAgo = (years: number, now = new Date()) => new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));

/** Levels whose data this viewer may filter on (pairwise ACCEPTED_INTERESTS cannot be filtered in bulk). */
const filterableLevels = (isPaid: boolean): Level[] => (isPaid ? ['PUBLIC', 'MEMBERS'] : ['PUBLIC']);

@Injectable()
export class MatchmakingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
    private readonly entitlements: EntitlementsService,
  ) {}

  buildWhere(viewer: FullProfile, f: Partial<ProfileSearchInput>, ent: Entitlements): Prisma.MatrimonialProfileWhereInput {
    const and: Prisma.MatrimonialProfileWhereInput[] = [this.profiles.discoverableWhere(viewer)];
    const now = new Date();
    if (f.ageMin) and.push({ dateOfBirth: { lte: yearsAgo(f.ageMin, now) } });
    if (f.ageMax) and.push({ dateOfBirth: { gt: yearsAgo(f.ageMax + 1, now) } });
    if (f.religionId) and.push({ religionId: f.religionId });
    if (f.casteId) and.push({ casteId: f.casteId });
    if (f.subcasteId) and.push({ subcasteId: f.subcasteId });
    if (f.motherTongue) and.push({ motherTongue: { equals: f.motherTongue, mode: 'insensitive' } });
    if (f.maritalStatus) and.push({ maritalStatus: f.maritalStatus });
    if (f.city) and.push({ city: { equals: f.city, mode: 'insensitive' } });
    if (f.q) and.push({ profileCode: { equals: f.q.toUpperCase() } });
    if (f.hasPhoto) and.push({ photos: { some: { moderationStatus: 'APPROVED' } } });
    if (f.verifiedOnly) and.push({ isVerified: true });
    if (f.educationLevel) and.push({ education: { highestQualification: f.educationLevel } });
    if (f.profession) and.push({ profession: { profession: { contains: f.profession, mode: 'insensitive' } } });
    if (f.foodPreference) and.push({ lifestyle: { foodPreference: f.foodPreference } });
    if (f.familyType) and.push({ family: { familyType: f.familyType } });
    if (f.heightMinCm) and.push({ heightCm: { gte: f.heightMinCm } });
    if (f.heightMaxCm) and.push({ heightCm: { lte: f.heightMaxCm } });
    const levels = filterableLevels(ent.isPaid);
    if (f.nakshatra || f.rasi) {
      and.push({ horoscope: { ...(f.nakshatra ? { nakshatra: f.nakshatra } : {}), ...(f.rasi ? { rasi: f.rasi } : {}) } });
      and.push({ OR: [{ privacy: null }, { privacy: { horoscopeVisibility: { in: levels } } }] });
    }
    if (f.incomeBracket) {
      and.push({ profession: { incomeBracket: f.incomeBracket } });
      and.push({ privacy: { incomeVisibility: { in: levels } } });
    }
    if (f.radiusCity && f.radiusKm) {
      const key = Object.keys(SERVICE_CITIES).find((c) => c.toLowerCase() === f.radiusCity!.toLowerCase()) as keyof typeof SERVICE_CITIES | undefined;
      if (!key) throw new BadRequestException({ message: 'Radius search works from one of our service cities.', fieldErrors: { radiusCity: 'Choose a service city' } });
      const c = SERVICE_CITIES[key];
      const dLat = f.radiusKm / 111;
      const dLng = f.radiusKm / (111 * Math.cos((c.lat * Math.PI) / 180));
      and.push({ cityLat: { gte: c.lat - dLat, lte: c.lat + dLat }, cityLng: { gte: c.lng - dLng, lte: c.lng + dLng } });
    }
    return { AND: and };
  }

  async search(userId: string, f: ProfileSearchInput) {
    const viewer = await this.profiles.viewer(userId);
    const ent = await this.entitlements.forUser(userId);
    const usedAdvanced = ADVANCED.filter((k) => f[k] !== undefined && f[k] !== false);
    if (usedAdvanced.length || f.sort === 'compatibility') EntitlementsService.assertFeature(ent, 'advancedFilters');
    const where = this.buildWhere(viewer, f, ent);

    if (f.sort === 'compatibility' || f.minCompatibility) {
      const pool = await this.prisma.matrimonialProfile.findMany({ where, include: PROFILE_INCLUDE, orderBy: { lastActiveAt: { sort: 'desc', nulls: 'last' } }, take: CANDIDATE_POOL });
      const scored = pool
        .map((t) => ({ t, score: computeCompatibility(toMatchSide(viewer as never), toMatchSide(t as never)).score ?? 0 }))
        .filter((x) => !f.minCompatibility || x.score >= f.minCompatibility)
        .sort((a, b) => b.score - a.score);
      const page = scored.slice((f.page - 1) * f.pageSize, f.page * f.pageSize);
      const cards = await this.profiles.cards(viewer, page.map((x) => x.t), ent.isPaid, true);
      return { ...paginate(cards, scored.length, f.page, f.pageSize), truncated: pool.length === CANDIDATE_POOL };
    }

    const orderBy: Prisma.MatrimonialProfileOrderByWithRelationInput[] = [{ boostedUntil: { sort: 'desc', nulls: 'last' } }];
    if (f.sort === 'active') orderBy.push({ lastActiveAt: { sort: 'desc', nulls: 'last' } });
    else if (f.sort === 'age-asc') orderBy.push({ dateOfBirth: 'desc' });
    else if (f.sort === 'age-desc') orderBy.push({ dateOfBirth: 'asc' });
    else orderBy.push({ approvedAt: { sort: 'desc', nulls: 'last' } });
    orderBy.push({ id: 'asc' });

    const [items, total] = await Promise.all([
      this.prisma.matrimonialProfile.findMany({ where, include: PROFILE_INCLUDE, orderBy, skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
      this.prisma.matrimonialProfile.count({ where }),
    ]);
    return paginate(await this.profiles.cards(viewer, items, ent.isPaid, true), total, f.page, f.pageSize);
  }

  /** Lists with a fixed order and no filters beyond discoverability. */
  async list(userId: string, kind: 'latest' | 'active' | 'verified' | 'nearby', page: number, pageSize: number) {
    const viewer = await this.profiles.viewer(userId);
    const ent = await this.entitlements.forUser(userId);
    const base = this.profiles.discoverableWhere(viewer);
    let where: Prisma.MatrimonialProfileWhereInput = base;
    let orderBy: Prisma.MatrimonialProfileOrderByWithRelationInput = { approvedAt: { sort: 'desc', nulls: 'last' } };
    if (kind === 'active') {
      where = { AND: [base, { lastActiveAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }] };
      orderBy = { lastActiveAt: 'desc' };
    } else if (kind === 'verified') {
      where = { AND: [base, { isVerified: true }] };
    } else if (kind === 'nearby') {
      if (viewer.cityLat == null || viewer.cityLng == null) {
        where = { AND: [base, { city: { equals: viewer.city ?? '__none__', mode: 'insensitive' } }] };
      } else {
        const d = 60 / 111;
        where = { AND: [base, { cityLat: { gte: viewer.cityLat - d, lte: viewer.cityLat + d }, cityLng: { gte: viewer.cityLng - d, lte: viewer.cityLng + d } }] };
      }
    }
    const [items, total] = await Promise.all([
      this.prisma.matrimonialProfile.findMany({ where, include: PROFILE_INCLUDE, orderBy: [orderBy, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.matrimonialProfile.count({ where }),
    ]);
    return paginate(await this.profiles.cards(viewer, items, ent.isPaid, true), total, page, pageSize);
  }

  /**
   * Recommended: candidates within the member's stated age range (±2 years) and marital-status preference,
   * ranked by two-way preference alignment. Curated picks from staff or the member's dealer come first.
   */
  async recommended(userId: string) {
    const viewer = await this.profiles.viewer(userId);
    const ent = await this.entitlements.forUser(userId);
    const prefs = viewer.partnerPreference;
    const and: Prisma.MatrimonialProfileWhereInput[] = [this.profiles.discoverableWhere(viewer)];
    if (prefs) {
      and.push({ dateOfBirth: { lte: yearsAgo(Math.max(18, prefs.ageMin - 2)), gt: yearsAgo(prefs.ageMax + 3) } });
      if (prefs.maritalStatuses.length) and.push({ maritalStatus: { in: prefs.maritalStatuses as never } });
    }
    const [pool, curatedRows] = await Promise.all([
      this.prisma.matrimonialProfile.findMany({ where: { AND: and }, include: PROFILE_INCLUDE, orderBy: { lastActiveAt: { sort: 'desc', nulls: 'last' } }, take: CANDIDATE_POOL }),
      this.prisma.matchRecommendation.findMany({
        where: { profileId: viewer.id, source: { in: ['CURATED', 'DEALER'] }, dismissedAt: null, recommended: this.profiles.discoverableWhere(viewer) },
        orderBy: { createdAt: 'desc' },
        include: { recommended: { include: PROFILE_INCLUDE } },
        take: 20,
      }),
    ]);
    const curatedIds = new Set(curatedRows.map((r) => r.recommendedProfileId));
    const scored = pool
      .filter((t) => !curatedIds.has(t.id))
      .map((t) => ({ t, report: computeCompatibility(toMatchSide(viewer as never), toMatchSide(t as never)) }))
      .filter((x) => (x.report.score ?? 0) >= 40)
      .sort((a, b) => (b.report.score ?? 0) - (a.report.score ?? 0))
      .slice(0, 30);
    const curatedCards = await this.profiles.cards(viewer, curatedRows.map((r) => r.recommended), ent.isPaid, true);
    const algoCards = await this.profiles.cards(viewer, scored.map((x) => x.t), ent.isPaid, true);
    return {
      curated: curatedCards.map((c, i) => ({ ...c, recommendationId: curatedRows[i].id, source: curatedRows[i].source, note: curatedRows[i].note })),
      algorithmic: algoCards,
      needsPreferences: !prefs,
      explanation: 'Ranked by how closely each profile matches your stated partner preferences and theirs match you. Photos and appearance are never used.',
    };
  }

  async dismissRecommendation(userId: string, id: string) {
    const viewer = await this.profiles.viewer(userId);
    const res = await this.prisma.matchRecommendation.updateMany({ where: { id, profileId: viewer.id }, data: { dismissedAt: new Date() } });
    if (!res.count) throw new NotFoundException('Recommendation not found');
    return { ok: true };
  }

  async compatibility(userId: string, idOrCode: string) {
    const viewer = await this.profiles.viewer(userId);
    const target = await this.prisma.matrimonialProfile.findFirst({ where: { AND: [this.profiles.discoverableWhere(viewer), { OR: [{ id: idOrCode }, { profileCode: idOrCode }] }] }, include: PROFILE_INCLUDE });
    if (!target) throw new NotFoundException('This profile is not available.');
    return computeCompatibility(toMatchSide(viewer as never), toMatchSide(target as never));
  }

  async porutham(userId: string, idOrCode: string) {
    const viewer = await this.profiles.viewer(userId);
    const ent = await this.entitlements.forUser(userId);
    EntitlementsService.assertFeature(ent, 'horoscopeMatch');
    const target = await this.prisma.matrimonialProfile.findFirst({ where: { AND: [this.profiles.discoverableWhere(viewer), { OR: [{ id: idOrCode }, { profileCode: idOrCode }] }] }, include: PROFILE_INCLUDE });
    if (!target) throw new NotFoundException('This profile is not available.');
    const rel = (await this.profiles.relationships(viewer.id, [target.id])).get(target.id)!;
    const accepted = rel.sent === 'ACCEPTED' || rel.received === 'ACCEPTED';
    if (!canSee((target.privacy?.horoscopeVisibility ?? 'MEMBERS') as Level, { isPaid: ent.isPaid, interestAccepted: accepted })) {
      return { applicable: false, reason: 'This member has not shared horoscope details with you.' };
    }
    const girl = viewer.gender === 'FEMALE' ? viewer : target;
    const boy = viewer.gender === 'MALE' ? viewer : target;
    return computePorutham({ nakshatra: girl.horoscope?.nakshatra, rasi: girl.horoscope?.rasi }, { nakshatra: boy.horoscope?.nakshatra, rasi: boy.horoscope?.rasi });
  }

  // ── Saved searches ────────────────────────────────────────────────────────

  async savedSearches(userId: string) {
    const viewer = await this.profiles.ownRow(userId);
    return this.prisma.savedSearch.findMany({ where: { profileId: viewer.id }, orderBy: { createdAt: 'desc' } });
  }

  async saveSearch(userId: string, input: { name: string; filters: Partial<ProfileSearchInput>; notify: boolean }) {
    const viewer = await this.profiles.ownRow(userId);
    const count = await this.prisma.savedSearch.count({ where: { profileId: viewer.id } });
    if (count >= 10) throw new BadRequestException('You can keep up to 10 saved searches.');
    return this.prisma.savedSearch.create({ data: { profileId: viewer.id, name: input.name, filters: input.filters as Prisma.InputJsonValue, notify: input.notify } });
  }

  async deleteSearch(userId: string, id: string) {
    const viewer = await this.profiles.ownRow(userId);
    const res = await this.prisma.savedSearch.deleteMany({ where: { id, profileId: viewer.id } });
    if (!res.count) throw new NotFoundException('Saved search not found');
    return { ok: true };
  }
}
