import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type VerificationType } from '@prisma/client';
import {
  DOCUMENT_TYPES, findCaste, findReligion, KONGU_KULAMS, PROFILE_SECTION_ORDER, PROFILE_SECTIONS, SERVICE_CITIES,
  usesKonguKulam, type PrivacySettings, type ProfileSection,
} from '@vivahaa/shared';
import { z } from 'zod';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { istDateOnly, istStartOfMonth } from '../../common/time';
import { parseWith } from '../../common/zod';
import { AuditService } from '../audit/audit.service';
import { FilesService, type UploadedBlob } from '../files/files.service';
import { computeCompatibility, toMatchSide } from '../matchmaking/compatibility';
import { computePorutham } from '../matchmaking/porutham';
import { EntitlementsService } from '../membership/entitlements.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canSee, projectCard, projectProfile, type Level } from './projection';

/** Sections a profile needs before it can be submitted for review. Assets are optional. */
export const REQUIRED_SECTIONS: ProfileSection[] = ['basic', 'religion', 'education', 'profession', 'family', 'lifestyle', 'partner'];
const MAX_PHOTOS = 6;
const CONTACT_IN_TEXT = /(\+?\d[\d\s().-]{8,}\d)|([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i;

export const PROFILE_INCLUDE = {
  user: { select: { id: true, fullName: true, email: true, mobile: true, emailVerifiedAt: true, mobileVerifiedAt: true, status: true } },
  education: true,
  profession: true,
  family: true,
  lifestyle: true,
  horoscope: true,
  partnerPreference: true,
  privacy: true,
  photos: { orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], include: { file: true } },
} satisfies Prisma.MatrimonialProfileInclude;

export type FullProfile = Prisma.MatrimonialProfileGetPayload<{ include: typeof PROFILE_INCLUDE }>;

function rejectContactDetails(fields: Record<string, unknown>) {
  const fieldErrors: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && CONTACT_IN_TEXT.test(v)) fieldErrors[k] = 'Please remove phone numbers and email addresses. Contact details are shared through the contact section.';
  }
  if (Object.keys(fieldErrors).length) throw new BadRequestException({ message: 'Contact details are not allowed in descriptions.', fieldErrors });
}

@Injectable()
export class ProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly entitlements: EntitlementsService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ── Own profile ───────────────────────────────────────────────────────────

  async ownRow(userId: string) {
    const p = await this.prisma.matrimonialProfile.findUnique({ where: { userId }, include: PROFILE_INCLUDE });
    if (!p || p.deletedAt) throw new NotFoundException('You do not have a matrimony profile.');
    return p;
  }

  async getOwn(userId: string) {
    const p = await this.ownRow(userId);
    const [verifications, ent, usage] = await Promise.all([
      this.prisma.profileVerification.findMany({ where: { profileId: p.id }, orderBy: { createdAt: 'desc' }, include: { file: true } }),
      this.entitlements.forUser(userId),
      this.entitlements.usage(p.id),
    ]);
    const editLimit = EntitlementsService.limit(ent, 'profileEditsPerMonth');
    return {
      ...p,
      user: { fullName: p.user.fullName, email: p.user.email, mobile: p.user.mobile, emailVerified: !!p.user.emailVerifiedAt, mobileVerified: !!p.user.mobileVerifiedAt },
      photos: p.photos.map((ph) => ({ id: ph.id, url: this.files.urlFor(ph.file, 1800), isPrimary: ph.isPrimary, moderationStatus: ph.moderationStatus, rejectionReason: ph.rejectionReason })),
      horoscope: p.horoscope ? { ...p.horoscope, documentUrl: p.horoscope.documentFileId ? await this.signedUrl(p.horoscope.documentFileId) : null } : null,
      verifications: verifications.map((v) => ({ id: v.id, type: v.type, documentType: v.documentType, status: v.status, note: v.note, createdAt: v.createdAt, url: this.files.urlFor(v.file, 900) })),
      completion: this.completion(p),
      edits: p.status === 'ACTIVE' ? { used: usage.profileEditsThisMonth, limit: editLimit } : null,
      requiredSections: REQUIRED_SECTIONS,
    };
  }

  private async signedUrl(fileId: string) {
    const f = await this.prisma.storedFile.findUnique({ where: { id: fileId } });
    return this.files.urlFor(f, 900);
  }

  completion(p: { sectionsCompleted: string[]; photos: unknown[] }) {
    const done = PROFILE_SECTION_ORDER.filter((s) => p.sectionsCompleted.includes(s));
    const required = REQUIRED_SECTIONS.filter((s) => p.sectionsCompleted.includes(s)).length;
    const pct = Math.round(((required + (p.photos.length > 0 ? 1 : 0)) / (REQUIRED_SECTIONS.length + 1)) * 100);
    return { pct, done, missing: REQUIRED_SECTIONS.filter((s) => !p.sectionsCompleted.includes(s)), hasPhoto: p.photos.length > 0 };
  }

  async saveSection(userId: string, section: ProfileSection, raw: unknown) {
    const schema = PROFILE_SECTIONS[section];
    if (!schema) throw new NotFoundException('Unknown section');
    const data = parseWith(schema as z.ZodTypeAny, raw);
    const p = await this.ownRow(userId);
    if (p.status === 'SUSPENDED') throw new ForbiddenException('Your profile is suspended. Please contact support.');
    if (p.status === 'ACTIVE') {
      const [ent, usage] = await Promise.all([this.entitlements.forUser(userId), this.entitlements.usage(p.id)]);
      EntitlementsService.assertWithin(ent, 'profileEditsPerMonth', usage.profileEditsThisMonth, 'Profile edits');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.writeSection(tx, p, section, data);
      const sections = Array.from(new Set([...p.sectionsCompleted, section]));
      const completion = this.completion({ sectionsCompleted: sections, photos: p.photos });
      await tx.matrimonialProfile.update({ where: { id: p.id }, data: { sectionsCompleted: sections, completionPct: completion.pct } });
      if (p.status === 'ACTIVE') await tx.profileEdit.create({ data: { profileId: p.id, section } });
    });
    return this.getOwn(userId);
  }

  private async writeSection(tx: Tx, p: FullProfile, section: ProfileSection, d: Record<string, any>) {
    const profileId = p.id;
    switch (section) {
      case 'basic': {
        const locked = p.status === 'ACTIVE' || p.status === 'PENDING_REVIEW';
        if (locked && p.dateOfBirth && (d.gender !== p.gender || d.dateOfBirth.getTime() !== p.dateOfBirth.getTime())) {
          throw new BadRequestException({ message: 'Gender and date of birth cannot be changed after submission. Please contact support.', fieldErrors: { dateOfBirth: 'Locked after submission' } });
        }
        const cityKey = Object.keys(SERVICE_CITIES).find((c) => c.toLowerCase() === String(d.city).toLowerCase()) as keyof typeof SERVICE_CITIES | undefined;
        await tx.user.update({ where: { id: p.userId }, data: { fullName: d.fullName, ...(d.preferredLanguage ? { preferredLanguage: d.preferredLanguage } : {}) } });
        await tx.matrimonialProfile.update({
          where: { id: profileId },
          data: {
            gender: d.gender, dateOfBirth: d.dateOfBirth, profileCreatedBy: d.profileCreatedBy, maritalStatus: d.maritalStatus,
            hasChildren: d.maritalStatus === 'NEVER_MARRIED' ? false : d.hasChildren ?? false,
            children: d.hasChildren ? (d.children as Prisma.InputJsonValue) : Prisma.DbNull,
            divorceDecreeConfirmed: !!d.divorceDecreeConfirmed, widowDeclarationConfirmed: !!d.widowDeclarationConfirmed,
            heightCm: d.heightCm, weightKg: d.weightKg ?? null, motherTongue: d.motherTongue, nationality: d.nationality, country: d.country,
            state: d.state, district: d.district ?? null, city: d.city, currentLocation: d.currentLocation ?? null,
            cityLat: cityKey ? SERVICE_CITIES[cityKey].lat : null, cityLng: cityKey ? SERVICE_CITIES[cityKey].lng : null,
          },
        });
        return;
      }
      case 'religion': {
        const errors: Record<string, string> = {};
        const religion = findReligion(d.religionId);
        if (!religion) errors.religionId = 'Choose a religion from the list';
        if (d.casteId && !findCaste(d.religionId, d.casteId)) errors.casteId = 'Choose a community from the list, or use "Other"';
        const caste = findCaste(d.religionId, d.casteId);
        if (d.subcasteId && !caste?.subcastes.some((s) => s.id === d.subcasteId)) errors.subcasteId = 'Choose a sub-community from the list';
        if (d.kulamId && (!usesKonguKulam(d.religionId, d.casteId) || !KONGU_KULAMS.some((k) => k.id === d.kulamId))) errors.kulamId = 'Choose a kulam from the list';
        if (Object.keys(errors).length) throw new BadRequestException({ message: 'Please correct the highlighted fields', fieldErrors: errors });
        rejectContactDetails({ familyTraditions: d.familyTraditions });
        await tx.matrimonialProfile.update({
          where: { id: profileId },
          data: {
            religionId: d.religionId, casteId: d.casteId ?? null, casteOther: d.casteId ? null : d.casteOther ?? null,
            subcasteId: d.subcasteId ?? null, subcasteOther: d.subcasteId ? null : d.subcasteOther ?? null,
            kulamId: d.kulamId ?? null, kulamOther: d.kulamId ? null : d.kulamOther ?? null, gothram: d.gothram ?? null,
            familyTraditions: d.familyTraditions ?? null, bloodGroup: d.bloodGroup ?? null, disabilityStatus: d.disabilityStatus ?? null,
          },
        });
        const horoscope = {
          horoscopePreference: d.horoscopePreference ?? null, nakshatra: d.nakshatra ?? null, rasi: d.rasi ?? null, dosham: d.dosham ?? null,
          birthTime: d.birthTime ?? null, birthPlace: d.birthPlace ?? null, noHoroscopeChart: !!d.noHoroscopeChart,
        };
        await tx.horoscopeDetails.upsert({ where: { profileId }, create: { profileId, ...horoscope }, update: horoscope });
        return;
      }
      case 'education': {
        rejectContactDetails({ additionalQualifications: d.additionalQualifications });
        const v = { highestQualification: d.highestQualification, course: d.course, institution: d.institution ?? null, specialization: d.specialization ?? null, additionalQualifications: d.additionalQualifications ?? null };
        await tx.education.upsert({ where: { profileId }, create: { profileId, ...v }, update: v });
        return;
      }
      case 'profession': {
        rejectContactDetails({ businessDetails: d.businessDetails });
        const v = {
          employmentType: d.employmentType, profession: d.profession, company: d.company ?? null, designation: d.designation ?? null,
          workLocation: d.workLocation ?? null, incomeBracket: d.incomeBracket, annualIncomeExact: d.annualIncomeExact ?? null, businessDetails: d.businessDetails ?? null,
        };
        await tx.profession.upsert({ where: { profileId }, create: { profileId, ...v }, update: v });
        return;
      }
      case 'family': {
        rejectContactDetails({ familyBackground: d.familyBackground });
        const v = {
          fatherName: d.father.name ?? null, fatherOccupation: d.father.occupation ?? null, fatherPhone: d.father.phone ?? null, fatherAlive: d.father.isAlive ?? true,
          motherName: d.mother.name ?? null, motherOccupation: d.mother.occupation ?? null, motherPhone: d.mother.phone ?? null, motherAlive: d.mother.isAlive ?? true,
          siblings: d.siblings as Prisma.InputJsonValue, familyType: d.familyType, familyValues: d.familyValues ?? null,
          familyLocation: d.familyLocation ?? null, familyBackground: d.familyBackground ?? null,
        };
        await tx.familyDetails.upsert({ where: { profileId }, create: { profileId, ...v }, update: v });
        return;
      }
      case 'lifestyle': {
        rejectContactDetails({ aboutMe: d.aboutMe });
        const v = { foodPreference: d.foodPreference, smoking: d.smoking, drinking: d.drinking, hobbies: d.hobbies, interests: d.interests, languagesKnown: d.languagesKnown };
        await tx.lifestyleDetails.upsert({ where: { profileId }, create: { profileId, ...v }, update: v });
        await tx.matrimonialProfile.update({ where: { id: profileId }, data: { aboutMe: d.aboutMe ?? null } });
        return;
      }
      case 'partner': {
        rejectContactDetails({ otherExpectations: d.otherExpectations });
        const v = { ...d, heightMinCm: d.heightMinCm ?? null, heightMaxCm: d.heightMaxCm ?? null, minIncomeBracket: d.minIncomeBracket ?? null, otherExpectations: d.otherExpectations ?? null };
        await tx.partnerPreference.upsert({ where: { profileId }, create: { profileId, ...(v as any) }, update: v });
        return;
      }
      case 'assets':
        await tx.matrimonialProfile.update({ where: { id: profileId }, data: { totalAssetRange: d.totalAssetRange ?? null } });
        return;
    }
  }

  async submit(userId: string) {
    const p = await this.ownRow(userId);
    if (!['DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].includes(p.status)) throw new BadRequestException('Your profile has already been submitted.');
    const { missing } = this.completion(p);
    if (missing.length) throw new BadRequestException({ code: 'PROFILE_INCOMPLETE', message: 'Please complete every required section before submitting.', missing });
    if (!p.user.emailVerifiedAt) throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email address before submitting your profile.' });
    const manual = await this.settings.get('profiles.requireManualApproval');
    const status = manual ? 'PENDING_REVIEW' : 'ACTIVE';
    await this.prisma.matrimonialProfile.update({
      where: { id: p.id },
      data: { status, submittedAt: new Date(), reviewNote: null, ...(status === 'ACTIVE' ? { approvedAt: new Date() } : {}) },
    });
    return { status };
  }

  async getPrivacy(userId: string) {
    const p = await this.ownRow(userId);
    return p.privacy ?? (await this.prisma.profilePrivacy.create({ data: { profileId: p.id } }));
  }

  async updatePrivacy(userId: string, data: PrivacySettings) {
    const p = await this.ownRow(userId);
    return this.prisma.profilePrivacy.upsert({ where: { profileId: p.id }, create: { profileId: p.id, ...data }, update: data });
  }

  // ── Photos & documents ────────────────────────────────────────────────────

  async addPhoto(userId: string, blob: UploadedBlob) {
    const p = await this.ownRow(userId);
    if (p.photos.length >= MAX_PHOTOS) throw new BadRequestException(`You can upload up to ${MAX_PHOTOS} photos.`);
    const file = await this.files.store(userId, 'PROFILE_PHOTO', blob);
    const photo = await this.prisma.profilePhoto.create({ data: { profileId: p.id, fileId: file.id, isPrimary: p.photos.length === 0, sortOrder: p.photos.length } });
    await this.prisma.matrimonialProfile.update({ where: { id: p.id }, data: { completionPct: this.completion({ sectionsCompleted: p.sectionsCompleted, photos: [...p.photos, photo] }).pct } });
    return { id: photo.id, url: this.files.urlFor(file), isPrimary: photo.isPrimary, moderationStatus: photo.moderationStatus };
  }

  async setPrimaryPhoto(userId: string, photoId: string) {
    const p = await this.ownRow(userId);
    if (!p.photos.some((ph) => ph.id === photoId)) throw new NotFoundException('Photo not found');
    await this.prisma.$transaction([
      this.prisma.profilePhoto.updateMany({ where: { profileId: p.id }, data: { isPrimary: false } }),
      this.prisma.profilePhoto.update({ where: { id: photoId }, data: { isPrimary: true } }),
    ]);
    return { ok: true };
  }

  async deletePhoto(userId: string, photoId: string) {
    const p = await this.ownRow(userId);
    const photo = p.photos.find((ph) => ph.id === photoId);
    if (!photo) throw new NotFoundException('Photo not found');
    await this.prisma.profilePhoto.delete({ where: { id: photoId } });
    await this.files.remove(photo.fileId);
    const rest = p.photos.filter((ph) => ph.id !== photoId);
    if (photo.isPrimary && rest[0]) await this.prisma.profilePhoto.update({ where: { id: rest[0].id }, data: { isPrimary: true } });
    await this.prisma.matrimonialProfile.update({ where: { id: p.id }, data: { completionPct: this.completion({ sectionsCompleted: p.sectionsCompleted, photos: rest }).pct } });
    return { ok: true };
  }

  async addVerification(userId: string, type: VerificationType, documentType: string | undefined, blob: UploadedBlob) {
    const p = await this.ownRow(userId);
    if (documentType && !DOCUMENT_TYPES.some((d) => d.value === documentType)) throw new BadRequestException({ message: 'Unknown document type', fieldErrors: { documentType: 'Choose a document type' } });
    const pending = await this.prisma.profileVerification.count({ where: { profileId: p.id, status: 'PENDING' } });
    if (pending >= 5) throw new BadRequestException('You already have documents waiting for review.');
    const file = await this.files.store(userId, 'VERIFICATION_DOC', blob);
    const v = await this.prisma.profileVerification.create({ data: { profileId: p.id, type, documentType: documentType ?? null, fileId: file.id } });
    return { id: v.id, type: v.type, status: v.status };
  }

  async setHoroscopeDocument(userId: string, blob: UploadedBlob) {
    const p = await this.ownRow(userId);
    const file = await this.files.store(userId, 'HOROSCOPE', blob);
    const old = p.horoscope?.documentFileId;
    await this.prisma.horoscopeDetails.upsert({ where: { profileId: p.id }, create: { profileId: p.id, documentFileId: file.id }, update: { documentFileId: file.id, noHoroscopeChart: false } });
    if (old) await this.files.remove(old);
    return { ok: true };
  }

  // ── Viewing other members ─────────────────────────────────────────────────

  /** The caller's own profile, required to be approved before browsing others. */
  async viewer(userId: string) {
    const p = await this.prisma.matrimonialProfile.findUnique({ where: { userId }, include: PROFILE_INCLUDE });
    if (!p || p.deletedAt) throw new ForbiddenException({ code: 'NO_PROFILE', message: 'Only members with a matrimony profile can view profiles.' });
    if (p.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'PROFILE_NOT_ACTIVE',
        message: p.status === 'PENDING_REVIEW' ? 'Your profile is being reviewed. You can browse matches once it is approved.' : 'Complete and submit your profile to start browsing matches.',
      });
    }
    if (!p.lastActiveAt || Date.now() - p.lastActiveAt.getTime() > 5 * 60_000) {
      await this.prisma.matrimonialProfile.update({ where: { id: p.id }, data: { lastActiveAt: new Date() } });
    }
    return p;
  }

  /** Base filter for profiles a viewer may discover: approved, visible, opposite gender, no block either way. */
  discoverableWhere(viewer: { id: string; gender: string }): Prisma.MatrimonialProfileWhereInput {
    return {
      status: 'ACTIVE',
      deletedAt: null,
      id: { not: viewer.id },
      gender: viewer.gender === 'MALE' ? 'FEMALE' : 'MALE',
      user: { status: 'ACTIVE' },
      OR: [{ privacy: null }, { privacy: { profileVisibility: 'VISIBLE' } }],
      blocks: { none: { blockedProfileId: viewer.id } },
      blockedBy: { none: { blockerProfileId: viewer.id } },
    };
  }

  async relationships(viewerId: string, targetIds: string[]) {
    if (!targetIds.length) return new Map<string, { sent?: string; received?: string; shortlisted: boolean; contactUnlocked: boolean }>();
    const [interests, shortlists, contacts] = await Promise.all([
      this.prisma.profileInterest.findMany({
        where: { OR: [{ fromProfileId: viewerId, toProfileId: { in: targetIds } }, { toProfileId: viewerId, fromProfileId: { in: targetIds } }] },
        select: { id: true, fromProfileId: true, toProfileId: true, status: true },
      }),
      this.prisma.shortlistedProfile.findMany({ where: { ownerProfileId: viewerId, targetProfileId: { in: targetIds } }, select: { targetProfileId: true } }),
      this.prisma.contactView.findMany({ where: { viewerProfileId: viewerId, targetProfileId: { in: targetIds } }, select: { targetProfileId: true } }),
    ]);
    const map = new Map<string, { sent?: string; received?: string; interestId?: string; shortlisted: boolean; contactUnlocked: boolean }>();
    for (const id of targetIds) map.set(id, { shortlisted: false, contactUnlocked: false });
    for (const i of interests) {
      if (i.fromProfileId === viewerId) Object.assign(map.get(i.toProfileId)!, { sent: i.status, interestId: i.id });
      else Object.assign(map.get(i.fromProfileId)!, { received: i.status, interestId: i.id });
    }
    for (const s of shortlists) map.get(s.targetProfileId)!.shortlisted = true;
    for (const c of contacts) map.get(c.targetProfileId)!.contactUnlocked = true;
    return map;
  }

  private approvedPhotos(p: FullProfile) {
    return p.photos.filter((ph) => ph.moderationStatus === 'APPROVED').map((ph) => ({ id: ph.id, url: this.files.urlFor(ph.file, 900), isPrimary: ph.isPrimary }));
  }

  /** Cards for lists, honouring each target's privacy for this viewer. */
  async cards(viewer: FullProfile, targets: FullProfile[], isPaid: boolean, withScore = false) {
    const rel = await this.relationships(viewer.id, targets.map((t) => t.id));
    return targets.map((t) => {
      const r = rel.get(t.id)!;
      const accepted = r.sent === 'ACCEPTED' || r.received === 'ACCEPTED';
      const card = projectCard(projectProfile({ profile: t as never, photos: this.approvedPhotos(t), ctx: { isPaid, interestAccepted: accepted } }));
      return {
        ...card,
        relationship: r,
        ...(withScore ? { compatibility: computeCompatibility(toMatchSide(viewer as never), toMatchSide(t as never)).score } : {}),
      };
    });
  }

  private async loadTarget(viewer: FullProfile, idOrCode: string) {
    const target = await this.prisma.matrimonialProfile.findFirst({
      where: { AND: [this.discoverableWhere(viewer), { OR: [{ id: idOrCode }, { profileCode: idOrCode }] }] },
      include: PROFILE_INCLUDE,
    });
    if (!target) throw new NotFoundException('This profile is not available.');
    return target;
  }

  async view(userId: string, idOrCode: string) {
    const viewer = await this.viewer(userId);
    const target = await this.loadTarget(viewer, idOrCode);
    const ent = await this.entitlements.forUser(userId);
    const alreadyThisMonth = await this.prisma.profileView.findFirst({ where: { viewerProfileId: viewer.id, viewedProfileId: target.id, viewedAt: { gte: istStartOfMonth() } } });
    if (!alreadyThisMonth) {
      const usage = await this.entitlements.usage(viewer.id);
      EntitlementsService.assertWithin(ent, 'profileViewsPerMonth', usage.profileViewsThisMonth, 'Profile views');
    }
    await this.prisma.profileView.upsert({
      where: { viewerProfileId_viewedProfileId_viewDate: { viewerProfileId: viewer.id, viewedProfileId: target.id, viewDate: istDateOnly() } },
      create: { viewerProfileId: viewer.id, viewedProfileId: target.id, viewDate: istDateOnly() },
      update: { viewedAt: new Date() },
    });

    const rel = (await this.relationships(viewer.id, [target.id])).get(target.id)!;
    const accepted = rel.sent === 'ACCEPTED' || rel.received === 'ACCEPTED';
    const projected = projectProfile({ profile: target as never, photos: this.approvedPhotos(target), ctx: { isPaid: ent.isPaid, interestAccepted: accepted } });
    const compatibility = computeCompatibility(toMatchSide(viewer as never), toMatchSide(target as never));
    let porutham = null;
    if (projected.horoscope && EntitlementsService.has(ent, 'horoscopeMatch')) {
      const girl = viewer.gender === 'FEMALE' ? viewer : target;
      const boy = viewer.gender === 'MALE' ? viewer : target;
      porutham = computePorutham({ nakshatra: girl.horoscope?.nakshatra, rasi: girl.horoscope?.rasi }, { nakshatra: boy.horoscope?.nakshatra, rasi: boy.horoscope?.rasi });
    }
    return {
      profile: projected,
      relationship: rel,
      compatibility,
      porutham,
      poruthamLocked: !!projected.horoscope && !EntitlementsService.has(ent, 'horoscopeMatch'),
      plan: { name: ent.plan?.name ?? null, isPaid: ent.isPaid },
    };
  }

  /** Reveals contact details when the owner's contact visibility allows it, counting against the plan. */
  async contact(userId: string, idOrCode: string) {
    const viewer = await this.viewer(userId);
    const target = await this.loadTarget(viewer, idOrCode);
    const ent = await this.entitlements.forUser(userId);
    const rel = (await this.relationships(viewer.id, [target.id])).get(target.id)!;
    const accepted = rel.sent === 'ACCEPTED' || rel.received === 'ACCEPTED';
    const level = (target.privacy?.contactVisibility ?? 'ACCEPTED_INTERESTS') as Level;
    if (!canSee(level, { isPaid: ent.isPaid, interestAccepted: accepted })) {
      throw new ForbiddenException({
        code: 'CONTACT_RESTRICTED',
        message: level === 'ACCEPTED_INTERESTS' ? 'This member shares contact details only after accepting an interest.' : level === 'MEMBERS' ? 'Contact details are available to paid members.' : 'This member does not share contact details.',
      });
    }
    if (!rel.contactUnlocked) {
      const usage = await this.entitlements.usage(viewer.id);
      EntitlementsService.assertWithin(ent, 'contactViewsPerMonth', usage.contactViewsThisMonth, 'Contact views');
      await this.prisma.contactView.create({ data: { viewerProfileId: viewer.id, targetProfileId: target.id } });
    }
    return { profileCode: target.profileCode, name: target.user.fullName, mobile: target.user.mobile, email: target.user.email };
  }

  async viewers(userId: string) {
    const me = await this.ownRow(userId);
    const ent = await this.entitlements.forUser(userId);
    const since = new Date(Date.now() - 90 * 86_400_000);
    const where = { viewedProfileId: me.id, viewedAt: { gte: since }, viewer: { status: 'ACTIVE' as const, OR: [{ privacy: null }, { privacy: { showProfileViews: true } }] } };
    const distinct = await this.prisma.profileView.groupBy({ by: ['viewerProfileId'], where, _max: { viewedAt: true }, orderBy: { _max: { viewedAt: 'desc' } }, take: 100 });
    if (!EntitlementsService.has(ent, 'whoViewedMe')) {
      return { locked: true, count: distinct.length, message: 'Seeing who viewed your profile is included in Elite plans.', items: [] };
    }
    const targets = await this.prisma.matrimonialProfile.findMany({ where: { id: { in: distinct.map((d) => d.viewerProfileId) } }, include: PROFILE_INCLUDE });
    const byId = new Map(targets.map((t) => [t.id, t]));
    const ordered = distinct.map((d) => byId.get(d.viewerProfileId)).filter((t): t is FullProfile => !!t);
    const cards = await this.cards(me, ordered, ent.isPaid);
    return { locked: false, count: distinct.length, items: cards.map((c, i) => ({ ...c, viewedAt: distinct[i]._max.viewedAt })) };
  }

  async setHidden(userId: string, hidden: boolean) {
    const p = await this.ownRow(userId);
    await this.prisma.profilePrivacy.upsert({ where: { profileId: p.id }, create: { profileId: p.id, profileVisibility: hidden ? 'HIDDEN' : 'VISIBLE' }, update: { profileVisibility: hidden ? 'HIDDEN' : 'VISIBLE' } });
    return { hidden };
  }
}
