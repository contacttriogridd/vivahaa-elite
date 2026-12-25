/**
 * Two-way preference-alignment score with a per-criterion explanation.
 *
 * Fairness rules:
 *  - Only what members stated is compared. Photos, complexion and other physical traits are never inputs.
 *  - Community criteria (religion, caste, mother tongue) count ONLY when the member set them as preferences.
 *  - Criteria a member left open are excluded from their score rather than counted as matches.
 *  - The result describes how well two profiles fit each other's stated preferences. It is never a
 *    prediction of relationship success.
 */
import { EDUCATION_LEVELS, INCOME_BRACKET_ORDER, SERVICE_CITIES, distanceKm, ageFromDob } from '@vivahaa/shared';
import { computePorutham } from './porutham';

export interface MatchSide {
  gender: 'MALE' | 'FEMALE';
  dateOfBirth: Date | null;
  heightCm: number | null;
  maritalStatus: string | null;
  city: string | null;
  cityLat: number | null;
  cityLng: number | null;
  religionId: string | null;
  casteId: string | null;
  motherTongue: string | null;
  educationLevel: string | null;
  profession: string | null;
  incomeBracket: string | null;
  foodPreference: string | null;
  smoking: string | null;
  drinking: string | null;
  familyType: string | null;
  familyValues: string | null;
  nakshatra: string | null;
  rasi: string | null;
  prefs: {
    ageMin: number;
    ageMax: number;
    heightMinCm: number | null;
    heightMaxCm: number | null;
    maritalStatuses: string[];
    educationLevels: string[];
    professions: string[];
    minIncomeBracket: string | null;
    cities: string[];
    religionIds: string[];
    casteIds: string[];
    motherTongues: string[];
    foodPreferences: string[];
    acceptsSmoking: boolean;
    acceptsDrinking: boolean;
    familyTypes: string[];
    familyValues: string[];
    horoscopeMatchRequired: boolean;
  } | null;
}

export type CriterionStatus = 'match' | 'partial' | 'no_match' | 'no_preference' | 'unknown';
export interface Criterion {
  key: string;
  label: string;
  weight: number;
  status: CriterionStatus;
  points: number;
  detail: string;
}
export interface DirectionalScore {
  score: number | null; // 0-100, null when no stated preferences
  consideredWeight: number;
  criteria: Criterion[];
}
export interface CompatibilityReport {
  score: number | null;
  forViewer: DirectionalScore;
  forOther: DirectionalScore;
  limitedPreferences: boolean;
  disclaimer: string;
}

export const COMPATIBILITY_DISCLAIMER =
  'This score shows how closely two profiles match each other’s stated preferences. It is not a prediction of a successful marriage, and it never uses photographs or appearance.';

/** EDUCATION_LEVELS is listed highest first, so a larger rank means a higher qualification. */
const EDU_ORDER: string[] = EDUCATION_LEVELS.map((e) => e.value);
const eduRank = (v: string | null) => (v && EDU_ORDER.includes(v) ? EDU_ORDER.length - 1 - EDU_ORDER.indexOf(v) : -1);

function scoreDirection(seeker: MatchSide, candidate: MatchSide, now: Date): DirectionalScore {
  const p = seeker.prefs;
  const criteria: Criterion[] = [];
  const add = (key: string, label: string, weight: number, status: CriterionStatus, detail: string) => {
    const factor = status === 'match' ? 1 : status === 'partial' ? 0.5 : 0;
    criteria.push({ key, label, weight, status, points: Math.round(weight * factor * 10) / 10, detail });
  };
  if (!p) return { score: null, consideredWeight: 0, criteria };

  // Age (always stated)
  const age = candidate.dateOfBirth ? ageFromDob(candidate.dateOfBirth, now) : null;
  if (age == null) add('age', 'Age', 20, 'unknown', 'Age not provided');
  else if (age >= p.ageMin && age <= p.ageMax) add('age', 'Age', 20, 'match', `${age} is within ${p.ageMin}–${p.ageMax}`);
  else {
    const gap = age < p.ageMin ? p.ageMin - age : age - p.ageMax;
    add('age', 'Age', 20, gap <= 2 ? 'partial' : 'no_match', `${age} is ${gap} year${gap > 1 ? 's' : ''} outside ${p.ageMin}–${p.ageMax}`);
  }

  // Location
  if (!p.cities.length) add('location', 'Location', 15, 'no_preference', 'Open to any location');
  else if (candidate.city && p.cities.some((c) => c.toLowerCase() === candidate.city!.toLowerCase())) add('location', 'Location', 15, 'match', `Lives in ${candidate.city}`);
  else {
    const near = candidate.cityLat != null && candidate.cityLng != null
      ? p.cities.some((c) => {
          const k = Object.keys(SERVICE_CITIES).find((x) => x.toLowerCase() === c.toLowerCase()) as keyof typeof SERVICE_CITIES | undefined;
          return k ? distanceKm(SERVICE_CITIES[k], { lat: candidate.cityLat!, lng: candidate.cityLng! }) <= 75 : false;
        })
      : false;
    add('location', 'Location', 15, near ? 'partial' : 'no_match', near ? `${candidate.city} is near a preferred city` : `${candidate.city ?? 'Location'} is not in the preferred list`);
  }

  // Marital status
  if (!p.maritalStatuses.length) add('marital', 'Marital status', 5, 'no_preference', 'No preference');
  else add('marital', 'Marital status', 5, candidate.maritalStatus && p.maritalStatuses.includes(candidate.maritalStatus) ? 'match' : 'no_match', 'Compared with preferred marital status');

  // Height
  if (p.heightMinCm == null && p.heightMaxCm == null) add('height', 'Height', 5, 'no_preference', 'No preference');
  else if (candidate.heightCm == null) add('height', 'Height', 5, 'unknown', 'Height not provided');
  else {
    const ok = (p.heightMinCm == null || candidate.heightCm >= p.heightMinCm) && (p.heightMaxCm == null || candidate.heightCm <= p.heightMaxCm);
    add('height', 'Height', 5, ok ? 'match' : 'no_match', `${candidate.heightCm} cm`);
  }

  // Education
  if (!p.educationLevels.length) add('education', 'Education', 10, 'no_preference', 'No preference');
  else if (!candidate.educationLevel) add('education', 'Education', 10, 'unknown', 'Education not provided');
  else if (p.educationLevels.includes(candidate.educationLevel)) add('education', 'Education', 10, 'match', 'Matches preferred education');
  else {
    const minWanted = Math.min(...p.educationLevels.map(eduRank));
    add('education', 'Education', 10, eduRank(candidate.educationLevel) >= minWanted ? 'partial' : 'no_match', 'Different from preferred education');
  }

  // Profession
  if (!p.professions.length) add('profession', 'Profession', 5, 'no_preference', 'No preference');
  else {
    const prof = (candidate.profession ?? '').toLowerCase();
    const ok = !!prof && p.professions.some((x) => prof.includes(x.toLowerCase()) || x.toLowerCase().includes(prof));
    add('profession', 'Profession', 5, ok ? 'match' : 'no_match', candidate.profession ?? 'Not provided');
  }

  // Income
  if (!p.minIncomeBracket) add('income', 'Income', 5, 'no_preference', 'No preference');
  else if (!candidate.incomeBracket) add('income', 'Income', 5, 'unknown', 'Income not provided');
  else {
    const ok = INCOME_BRACKET_ORDER.indexOf(candidate.incomeBracket as never) >= INCOME_BRACKET_ORDER.indexOf(p.minIncomeBracket as never);
    add('income', 'Income', 5, ok ? 'match' : 'no_match', ok ? 'Meets the preferred income range' : 'Below the preferred income range');
  }

  // Lifestyle: food + habits
  if (!p.foodPreferences.length) add('food', 'Food preference', 6, 'no_preference', 'No preference');
  else add('food', 'Food preference', 6, candidate.foodPreference && p.foodPreferences.includes(candidate.foodPreference) ? 'match' : 'no_match', 'Compared with preferred food habits');
  const habitsOk = (p.acceptsSmoking || candidate.smoking !== 'YES') && (p.acceptsDrinking || candidate.drinking !== 'YES');
  const habitsPartial = (!p.acceptsSmoking && candidate.smoking === 'OCCASIONALLY') || (!p.acceptsDrinking && candidate.drinking === 'OCCASIONALLY');
  add('habits', 'Smoking & drinking', 4, !habitsOk ? 'no_match' : habitsPartial ? 'partial' : 'match', 'Compared with stated habits');

  // Community: only when the seeker chose to set it
  if (p.religionIds.length) add('religion', 'Religion', 8, candidate.religionId && p.religionIds.includes(candidate.religionId) ? 'match' : 'no_match', 'Based on your stated preference');
  if (p.casteIds.length) add('caste', 'Community', 4, candidate.casteId && p.casteIds.includes(candidate.casteId) ? 'match' : 'no_match', 'Based on your stated preference');
  if (p.motherTongues.length) add('motherTongue', 'Mother tongue', 3, candidate.motherTongue && p.motherTongues.includes(candidate.motherTongue) ? 'match' : 'no_match', 'Based on your stated preference');

  // Family
  if (p.familyTypes.length || p.familyValues.length) {
    const t = !p.familyTypes.length || (candidate.familyType && p.familyTypes.includes(candidate.familyType));
    const v = !p.familyValues.length || (candidate.familyValues && p.familyValues.includes(candidate.familyValues));
    add('family', 'Family', 5, t && v ? 'match' : t || v ? 'partial' : 'no_match', 'Family type and values');
  } else add('family', 'Family', 5, 'no_preference', 'No preference');

  // Horoscope: only when the seeker requires it
  if (p.horoscopeMatchRequired) {
    const girl = seeker.gender === 'FEMALE' ? seeker : candidate;
    const boy = seeker.gender === 'MALE' ? seeker : candidate;
    const rep = computePorutham({ nakshatra: girl.nakshatra, rasi: girl.rasi }, { nakshatra: boy.nakshatra, rasi: boy.rasi });
    if (!rep.applicable) add('horoscope', 'Horoscope (porutham)', 10, 'unknown', rep.reason ?? 'Not available');
    else add('horoscope', 'Horoscope (porutham)', 10, rep.status === 'Good' ? 'match' : rep.status === 'Average' ? 'partial' : 'no_match', `${rep.score} of 10 poruthams`);
  }

  const considered = criteria.filter((c) => c.status !== 'no_preference' && c.status !== 'unknown');
  const consideredWeight = considered.reduce((s, c) => s + c.weight, 0);
  const points = considered.reduce((s, c) => s + c.points, 0);
  return { score: consideredWeight ? Math.round((points / consideredWeight) * 100) : null, consideredWeight, criteria };
}

/** Relations needed to build a MatchSide; use as a Prisma `include`. */
export const MATCH_INCLUDE = {
  education: true,
  profession: true,
  family: true,
  lifestyle: true,
  horoscope: true,
  partnerPreference: true,
} as const;

interface ProfileForMatch {
  gender: 'MALE' | 'FEMALE';
  dateOfBirth: Date | null;
  heightCm: number | null;
  maritalStatus: string | null;
  city: string | null;
  cityLat: number | null;
  cityLng: number | null;
  religionId: string | null;
  casteId: string | null;
  motherTongue: string | null;
  education: { highestQualification: string } | null;
  profession: { profession: string; incomeBracket: string } | null;
  family: { familyType: string; familyValues: string | null } | null;
  lifestyle: { foodPreference: string; smoking: string; drinking: string } | null;
  horoscope: { nakshatra: string | null; rasi: string | null } | null;
  partnerPreference: MatchSide['prefs'] | (NonNullable<MatchSide['prefs']> & Record<string, unknown>) | null;
}

export function toMatchSide(p: ProfileForMatch): MatchSide {
  const pp = p.partnerPreference;
  return {
    gender: p.gender,
    dateOfBirth: p.dateOfBirth,
    heightCm: p.heightCm,
    maritalStatus: p.maritalStatus,
    city: p.city,
    cityLat: p.cityLat,
    cityLng: p.cityLng,
    religionId: p.religionId,
    casteId: p.casteId,
    motherTongue: p.motherTongue,
    educationLevel: p.education?.highestQualification ?? null,
    profession: p.profession?.profession ?? null,
    incomeBracket: p.profession?.incomeBracket ?? null,
    foodPreference: p.lifestyle?.foodPreference ?? null,
    smoking: p.lifestyle?.smoking ?? null,
    drinking: p.lifestyle?.drinking ?? null,
    familyType: p.family?.familyType ?? null,
    familyValues: p.family?.familyValues ?? null,
    nakshatra: p.horoscope?.nakshatra ?? null,
    rasi: p.horoscope?.rasi ?? null,
    prefs: pp
      ? {
          ageMin: pp.ageMin, ageMax: pp.ageMax, heightMinCm: pp.heightMinCm, heightMaxCm: pp.heightMaxCm,
          maritalStatuses: pp.maritalStatuses, educationLevels: pp.educationLevels, professions: pp.professions,
          minIncomeBracket: pp.minIncomeBracket, cities: pp.cities, religionIds: pp.religionIds, casteIds: pp.casteIds,
          motherTongues: pp.motherTongues, foodPreferences: pp.foodPreferences, acceptsSmoking: pp.acceptsSmoking,
          acceptsDrinking: pp.acceptsDrinking, familyTypes: pp.familyTypes, familyValues: pp.familyValues,
          horoscopeMatchRequired: pp.horoscopeMatchRequired,
        }
      : null,
  };
}

export function computeCompatibility(viewer: MatchSide, other: MatchSide, now = new Date()): CompatibilityReport {
  const forViewer = scoreDirection(viewer, other, now);
  const forOther = scoreDirection(other, viewer, now);
  const scores = [forViewer.score, forOther.score].filter((s): s is number => s != null);
  const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  return {
    score,
    forViewer,
    forOther,
    limitedPreferences: forViewer.consideredWeight < 35 || forOther.consideredWeight < 35,
    disclaimer: COMPATIBILITY_DISCLAIMER,
  };
}
