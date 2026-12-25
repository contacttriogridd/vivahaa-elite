/**
 * What one member may see of another member's profile. Pure so the rules are unit-tested.
 *
 * Visibility levels (set by the profile owner):
 *  PUBLIC              any signed-in member who can open the profile
 *  MEMBERS             members on a paid plan
 *  ACCEPTED_INTERESTS  only after an interest between the two was accepted
 *  HIDDEN              nobody
 *
 * Never projected: exact date of birth, account email/mobile, verification documents, moderation notes.
 */
import { ageFromDob, findCaste, findReligion, KONGU_KULAMS } from '@vivahaa/shared';

export type Level = 'PUBLIC' | 'MEMBERS' | 'ACCEPTED_INTERESTS' | 'HIDDEN';

export interface ViewerContext {
  isPaid: boolean;
  interestAccepted: boolean;
}

export function canSee(level: Level, ctx: ViewerContext): boolean {
  switch (level) {
    case 'PUBLIC':
      return true;
    case 'MEMBERS':
      return ctx.isPaid || ctx.interestAccepted;
    case 'ACCEPTED_INTERESTS':
      return ctx.interestAccepted;
    default:
      return false;
  }
}

export function displayName(fullName: string, mode: string, interestAccepted: boolean): string {
  const parts = fullName.trim().split(/\s+/);
  if (interestAccepted || mode === 'FULL_NAME') return fullName.trim();
  if (mode === 'INITIALS') return parts.map((p) => `${p[0]?.toUpperCase() ?? ''}.`).join(' ');
  return parts[0] ?? fullName;
}

interface PrivacyLike {
  photoVisibility: Level;
  contactVisibility: Level;
  horoscopeVisibility: Level;
  incomeVisibility: Level;
  familyContactVisibility: Level;
  assetVisibility: Level;
  showLastActive: boolean;
  displayNameMode: string;
}

export interface ProjectionInput {
  profile: {
    id: string;
    profileCode: string;
    gender: string;
    dateOfBirth: Date | null;
    profileCreatedBy: string;
    maritalStatus: string | null;
    hasChildren: boolean | null;
    children: unknown;
    heightCm: number | null;
    motherTongue: string | null;
    nationality: string | null;
    state: string | null;
    district: string | null;
    city: string | null;
    religionId: string | null;
    casteId: string | null;
    casteOther: string | null;
    subcasteId: string | null;
    subcasteOther: string | null;
    kulamId: string | null;
    kulamOther: string | null;
    gothram: string | null;
    familyTraditions: string | null;
    aboutMe: string | null;
    totalAssetRange: string | null;
    isVerified: boolean;
    lastActiveAt: Date | null;
    createdAt: Date;
    user: { fullName: string };
    education: { highestQualification: string; course: string; institution: string | null; specialization: string | null } | null;
    profession: { employmentType: string; profession: string; company: string | null; designation: string | null; workLocation: string | null; incomeBracket: string; annualIncomeExact: number | null } | null;
    family: {
      fatherName: string | null; fatherOccupation: string | null; fatherPhone: string | null; fatherAlive: boolean;
      motherName: string | null; motherOccupation: string | null; motherPhone: string | null; motherAlive: boolean;
      siblings: unknown; familyType: string; familyValues: string | null; familyLocation: string | null; familyBackground: string | null;
    } | null;
    lifestyle: { foodPreference: string; smoking: string; drinking: string; hobbies: string[]; interests: string[]; languagesKnown: string[] } | null;
    horoscope: { horoscopePreference: string | null; nakshatra: string | null; rasi: string | null; dosham: string | null; birthTime: string | null; birthPlace: string | null; documentFileId: string | null } | null;
    partnerPreference: Record<string, unknown> | null;
    privacy: PrivacyLike | null;
  };
  photos: { id: string; url: string | null; isPrimary: boolean }[];
  ctx: ViewerContext;
  now?: Date;
}

const DEFAULT_PRIVACY: PrivacyLike = {
  photoVisibility: 'MEMBERS', contactVisibility: 'ACCEPTED_INTERESTS', horoscopeVisibility: 'MEMBERS', incomeVisibility: 'ACCEPTED_INTERESTS',
  familyContactVisibility: 'HIDDEN', assetVisibility: 'HIDDEN', showLastActive: true, displayNameMode: 'FIRST_NAME',
};

export function projectProfile({ profile: p, photos, ctx, now = new Date() }: ProjectionInput) {
  const priv = p.privacy ?? DEFAULT_PRIVACY;
  const see = (level: Level) => canSee(level, ctx);
  const religion = findReligion(p.religionId);
  const caste = findCaste(p.religionId, p.casteId);
  const subcaste = caste?.subcastes.find((s) => s.id === p.subcasteId);
  const kulam = KONGU_KULAMS.find((k) => k.id === p.kulamId);
  const showPhotos = see(priv.photoVisibility);

  return {
    id: p.id,
    profileCode: p.profileCode,
    name: displayName(p.user.fullName, priv.displayNameMode, ctx.interestAccepted),
    gender: p.gender,
    age: p.dateOfBirth ? ageFromDob(p.dateOfBirth, now) : null,
    profileCreatedBy: p.profileCreatedBy,
    maritalStatus: p.maritalStatus,
    hasChildren: p.hasChildren,
    children: p.hasChildren ? p.children : null,
    heightCm: p.heightCm,
    motherTongue: p.motherTongue,
    nationality: p.nationality,
    location: { city: p.city, district: p.district, state: p.state },
    religion: religion ? { id: religion.id, name: religion.label } : null,
    caste: caste ? { id: caste.id, name: caste.label } : p.casteOther ? { id: null, name: p.casteOther } : null,
    subcaste: subcaste ? subcaste.label : p.subcasteOther,
    kulam: kulam ? kulam.name : p.kulamOther,
    gothram: p.gothram,
    familyTraditions: p.familyTraditions,
    aboutMe: p.aboutMe,
    isVerified: p.isVerified,
    memberSince: p.createdAt,
    lastActiveAt: priv.showLastActive ? p.lastActiveAt : null,
    education: p.education,
    profession: p.profession
      ? {
          employmentType: p.profession.employmentType,
          profession: p.profession.profession,
          company: p.profession.company,
          designation: p.profession.designation,
          workLocation: p.profession.workLocation,
          ...(see(priv.incomeVisibility) ? { incomeBracket: p.profession.incomeBracket, annualIncomeExact: p.profession.annualIncomeExact } : {}),
        }
      : null,
    incomeLocked: !see(priv.incomeVisibility),
    family: p.family
      ? {
          fatherName: p.family.fatherName, fatherOccupation: p.family.fatherOccupation, fatherAlive: p.family.fatherAlive,
          motherName: p.family.motherName, motherOccupation: p.family.motherOccupation, motherAlive: p.family.motherAlive,
          siblings: p.family.siblings, familyType: p.family.familyType, familyValues: p.family.familyValues,
          familyLocation: p.family.familyLocation, familyBackground: p.family.familyBackground,
          ...(see(priv.familyContactVisibility) ? { fatherPhone: p.family.fatherPhone, motherPhone: p.family.motherPhone } : {}),
        }
      : null,
    lifestyle: p.lifestyle,
    horoscope:
      p.horoscope && see(priv.horoscopeVisibility)
        ? {
            horoscopePreference: p.horoscope.horoscopePreference, nakshatra: p.horoscope.nakshatra, rasi: p.horoscope.rasi,
            dosham: p.horoscope.dosham, birthTime: p.horoscope.birthTime, birthPlace: p.horoscope.birthPlace,
            hasChart: !!p.horoscope.documentFileId,
          }
        : null,
    horoscopeLocked: !!p.horoscope && !see(priv.horoscopeVisibility),
    assets: see(priv.assetVisibility) ? p.totalAssetRange : null,
    partnerPreference: p.partnerPreference,
    photos: showPhotos ? photos : [],
    photosLocked: !showPhotos && photos.length > 0,
    photoCount: photos.length,
    contactAvailable: see(priv.contactVisibility),
  };
}

export type ProjectedProfile = ReturnType<typeof projectProfile>;

/** Compact card for search results and lists. */
export function projectCard(full: ProjectedProfile) {
  return {
    id: full.id,
    profileCode: full.profileCode,
    name: full.name,
    age: full.age,
    heightCm: full.heightCm,
    maritalStatus: full.maritalStatus,
    city: full.location.city,
    religion: full.religion?.name ?? null,
    caste: full.caste?.name ?? null,
    education: full.education?.highestQualification ?? null,
    profession: full.profession?.profession ?? null,
    isVerified: full.isVerified,
    lastActiveAt: full.lastActiveAt,
    photo: full.photos.find((p) => p.isPrimary) ?? full.photos[0] ?? null,
    photosLocked: full.photosLocked,
  };
}
