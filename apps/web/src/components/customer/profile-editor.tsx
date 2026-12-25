'use client';

import {
  ASSET_RANGES, BLOOD_GROUPS, castesFor, DOSHAM_OPTIONS, EDUCATION_LEVELS, EMPLOYMENT_TYPES, FAMILY_TYPES, FAMILY_VALUES,
  findReligion, FOOD_PREFERENCES, GENDERS, HABIT_OPTIONS, HOROSCOPE_PREFERENCE, INCOME_BRACKETS, KONGU_KULAMS, KULAM_NOTICE,
  kulamLabel, MARITAL_STATUSES, MOTHER_TONGUES, NAKSHATRAS, PROFILE_CREATED_BY, PROFILE_SECTION_ORDER, PROFILE_SECTION_TITLES,
  PROFILE_SECTIONS, RASIS, RELIGIONS, SERVICE_CITY_NAMES, subcastesFor, usesKonguKulam, type ProfileSection,
} from '@vivahaa/shared';
import clsx from 'clsx';
import { Check as CheckIcon, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Check, ConfirmAction, ErrorNote, Field, Loading, MultiCheck, Notice, PageHeader, Select, Spinner, StatusBadge, TagInput } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { asOptions, stripEmpty } from '@/lib/options';
import { useSession } from '@/lib/session';
import { PhotosPanel } from './photos-panel';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Values = Record<string, any>;

export interface OwnProfile {
  id: string;
  profileCode: string;
  status: string;
  reviewNote: string | null;
  gender: string | null;
  dateOfBirth: string | null;
  profileCreatedBy: string | null;
  maritalStatus: string | null;
  hasChildren: boolean | null;
  children: { age: number; gender?: string; livesWithMe: boolean }[] | null;
  divorceDecreeConfirmed: boolean;
  widowDeclarationConfirmed: boolean;
  heightCm: number | null;
  weightKg: number | null;
  motherTongue: string | null;
  nationality: string | null;
  country: string | null;
  state: string | null;
  district: string | null;
  city: string | null;
  currentLocation: string | null;
  religionId: string | null;
  casteId: string | null;
  casteOther: string | null;
  subcasteId: string | null;
  subcasteOther: string | null;
  kulamId: string | null;
  kulamOther: string | null;
  gothram: string | null;
  familyTraditions: string | null;
  bloodGroup: string | null;
  disabilityStatus: string | null;
  aboutMe: string | null;
  totalAssetRange: string | null;
  isVerified: boolean;
  sectionsCompleted: string[];
  user: { fullName: string; email: string; mobile: string | null; emailVerified: boolean; mobileVerified: boolean };
  education: Values | null;
  profession: Values | null;
  family: Values | null;
  lifestyle: Values | null;
  horoscope: (Values & { documentUrl: string | null }) | null;
  partnerPreference: Values | null;
  photos: { id: string; url: string | null; isPrimary: boolean; moderationStatus: string; rejectionReason: string | null }[];
  verifications: { id: string; type: string; documentType: string | null; status: string; note: string | null; createdAt: string; url: string | null }[];
  completion: { pct: number; done: string[]; missing: string[]; hasPhoto: boolean };
  edits: { used: number; limit: number } | null;
  requiredSections: string[];
}

const OTHER = '__other';
const s = (v: unknown) => (v == null ? '' : v);

function initialValues(section: ProfileSection, p: OwnProfile, fallbackName: string): Values {
  switch (section) {
    case 'basic':
      return {
        fullName: p.user.fullName || fallbackName, gender: s(p.gender), dateOfBirth: p.dateOfBirth ? p.dateOfBirth.slice(0, 10) : '',
        profileCreatedBy: p.profileCreatedBy ?? 'SELF', maritalStatus: s(p.maritalStatus), hasChildren: p.hasChildren ?? undefined,
        children: p.children ?? [], divorceDecreeConfirmed: p.divorceDecreeConfirmed, widowDeclarationConfirmed: p.widowDeclarationConfirmed,
        heightCm: s(p.heightCm), weightKg: s(p.weightKg), motherTongue: s(p.motherTongue), nationality: p.nationality ?? 'Indian',
        country: p.country ?? 'India', state: s(p.state), district: s(p.district), city: s(p.city), currentLocation: s(p.currentLocation),
      };
    case 'religion': {
      const h: Values = p.horoscope ?? {};
      return {
        religionId: s(p.religionId), casteId: p.casteId ?? (p.casteOther ? OTHER : ''), casteOther: s(p.casteOther),
        subcasteId: p.subcasteId ?? (p.subcasteOther ? OTHER : ''), subcasteOther: s(p.subcasteOther),
        kulamId: p.kulamId ?? (p.kulamOther ? OTHER : ''), kulamOther: s(p.kulamOther), gothram: s(p.gothram), familyTraditions: s(p.familyTraditions),
        horoscopePreference: s(h.horoscopePreference), nakshatra: s(h.nakshatra), rasi: s(h.rasi), dosham: s(h.dosham), birthTime: s(h.birthTime),
        birthPlace: s(h.birthPlace), noHoroscopeChart: !!h.noHoroscopeChart, bloodGroup: s(p.bloodGroup), disabilityStatus: s(p.disabilityStatus),
      };
    }
    case 'education': {
      const e: Values = p.education ?? {};
      return { highestQualification: s(e.highestQualification), course: s(e.course), institution: s(e.institution), specialization: s(e.specialization), additionalQualifications: s(e.additionalQualifications) };
    }
    case 'profession': {
      const e: Values = p.profession ?? {};
      return {
        employmentType: s(e.employmentType), profession: s(e.profession), company: s(e.company), designation: s(e.designation), workLocation: s(e.workLocation),
        incomeBracket: s(e.incomeBracket), annualIncomeExact: s(e.annualIncomeExact), businessDetails: s(e.businessDetails),
      };
    }
    case 'family': {
      const f: Values = p.family ?? {};
      return {
        father: { name: s(f.fatherName), occupation: s(f.fatherOccupation), phone: s(f.fatherPhone), isAlive: f.fatherAlive ?? true },
        mother: { name: s(f.motherName), occupation: s(f.motherOccupation), phone: s(f.motherPhone), isAlive: f.motherAlive ?? true },
        siblings: Array.isArray(f.siblings) ? f.siblings : [], familyType: s(f.familyType), familyValues: s(f.familyValues),
        familyLocation: s(f.familyLocation), familyBackground: s(f.familyBackground),
      };
    }
    case 'lifestyle': {
      const l: Values = p.lifestyle ?? {};
      return {
        foodPreference: s(l.foodPreference), smoking: l.smoking ?? 'NO', drinking: l.drinking ?? 'NO', hobbies: l.hobbies ?? [], interests: l.interests ?? [],
        languagesKnown: l.languagesKnown ?? [], aboutMe: s(p.aboutMe),
      };
    }
    case 'partner': {
      const x: Values = p.partnerPreference ?? {};
      return {
        ageMin: s(x.ageMin), ageMax: s(x.ageMax), heightMinCm: s(x.heightMinCm), heightMaxCm: s(x.heightMaxCm), maritalStatuses: x.maritalStatuses ?? [],
        educationLevels: x.educationLevels ?? [], professions: x.professions ?? [], minIncomeBracket: s(x.minIncomeBracket), cities: x.cities ?? [],
        religionIds: x.religionIds ?? [], casteIds: x.casteIds ?? [], motherTongues: x.motherTongues ?? [], foodPreferences: x.foodPreferences ?? [],
        acceptsSmoking: !!x.acceptsSmoking, acceptsDrinking: !!x.acceptsDrinking, familyTypes: x.familyTypes ?? [], familyValues: x.familyValues ?? [],
        horoscopeMatchRequired: !!x.horoscopeMatchRequired, otherExpectations: s(x.otherExpectations),
      };
    }
    case 'assets':
      return { totalAssetRange: s(p.totalAssetRange) };
  }
}

/** Converts the "Other" choice back to the free-text fields the API expects. */
function toPayload(section: ProfileSection, v: Values): Values {
  if (section !== 'religion') return v;
  const out = { ...v };
  for (const k of ['casteId', 'subcasteId', 'kulamId'] as const) {
    const otherKey = k.replace('Id', 'Other');
    if (out[k] === OTHER) out[k] = '';
    else out[otherKey] = '';
  }
  return out;
}

const getIn = (o: Values, path: string) => path.split('.').reduce<any>((x, k) => (x == null ? undefined : x[k]), o);
function setIn(o: any, keys: string[], v: unknown): any {
  if (!keys.length) return v;
  const [k, ...rest] = keys;
  const base = Array.isArray(o) ? [...o] : { ...(o ?? {}) };
  base[k as any] = setIn(o?.[k], rest, v);
  return base;
}

function useSection(section: ProfileSection, init: Values, onSaved: (p: OwnProfile) => void) {
  const { t } = useI18n();
  const [values, setValues] = useState<Values>(init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const get = (path: string) => getIn(values, path);
  const set = (path: string, v: unknown) => {
    setValues((x) => setIn(x, path.split('.'), v));
    setErrors((e) => {
      if (!e[path]) return e;
      const next = { ...e };
      delete next[path];
      return next;
    });
  };
  const save = async () => {
    setFormError(null);
    const payload = stripEmpty(toPayload(section, values));
    const parsed = (PROFILE_SECTIONS[section] as any).safeParse(payload);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const key = i.path.join('.') || '_';
        fe[key] ??= i.message === 'Required' || /received (nan|undefined)/i.test(i.message) ? t.common.required : i.message;
      }
      setErrors(fe);
      setFormError('Please correct the highlighted fields.');
      return false;
    }
    setPending(true);
    try {
      const p = await api.put<OwnProfile>(`/profiles/me/sections/${section}`, payload);
      setErrors({});
      onSaved(p);
      return true;
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors ?? {});
        setFormError(e.message);
      } else setFormError('Something went wrong.');
      return false;
    } finally {
      setPending(false);
    }
  };
  return { values, get, set, errors, formError, pending, save };
}
type SectionForm = ReturnType<typeof useSection>;

// ── Field binders ───────────────────────────────────────────────────────────

function Txt({ f, k, label, required, hint, type = 'text', max, list, className, placeholder, disabled }: { f: SectionForm; k: string; label: ReactNode; required?: boolean; hint?: ReactNode; type?: string; max?: number; list?: string; className?: string; placeholder?: string; disabled?: boolean }) {
  return (
    <Field label={label} error={f.errors[k]} required={required} hint={hint} className={className}>
      <input className="input" type={type} maxLength={max} list={list} placeholder={placeholder} disabled={disabled} value={f.get(k) ?? ''} onChange={(e) => f.set(k, e.target.value)} inputMode={type === 'number' ? 'numeric' : undefined} />
    </Field>
  );
}
function Area({ f, k, label, hint, max, className }: { f: SectionForm; k: string; label: ReactNode; hint?: ReactNode; max: number; className?: string }) {
  const v: string = f.get(k) ?? '';
  return (
    <Field label={label} error={f.errors[k]} hint={hint ?? `${v.length}/${max}`} className={className}>
      <textarea className="input min-h-28" maxLength={max} value={v} onChange={(e) => f.set(k, e.target.value)} />
    </Field>
  );
}
function Sel({ f, k, label, options, required, placeholder = 'Choose…', hint, disabled, className }: { f: SectionForm; k: string; label: ReactNode; options: ReadonlyArray<{ value: string; label: string; labelTa?: string }>; required?: boolean; placeholder?: string; hint?: ReactNode; disabled?: boolean; className?: string }) {
  return (
    <Field label={label} error={f.errors[k]} required={required} hint={hint} className={className}>
      <Select value={f.get(k)} onChange={(v) => f.set(k, v)} options={options} placeholder={placeholder} disabled={disabled} />
    </Field>
  );
}
const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="space-y-4 rounded-2xl border border-line p-4">
    <legend className="px-1 text-sm font-semibold text-wine">{title}</legend>
    {children}
  </fieldset>
);

// ── Sections ────────────────────────────────────────────────────────────────

function BasicSection({ f, locked }: { f: SectionForm; locked: boolean }) {
  const married = f.get('maritalStatus') && f.get('maritalStatus') !== 'NEVER_MARRIED';
  const children: Values[] = f.get('children') ?? [];
  return (
    <div className="space-y-5">
      <Grid>
        <Txt f={f} k="fullName" label="Full name" required max={100} />
        <Sel f={f} k="profileCreatedBy" label="Profile created by" options={PROFILE_CREATED_BY} required placeholder="" />
        <Sel f={f} k="gender" label="Gender" options={GENDERS} required disabled={locked} hint={locked ? 'Locked after submission' : undefined} />
        <Txt f={f} k="dateOfBirth" label="Date of birth" type="date" required disabled={locked} hint={locked ? 'Locked after submission' : 'Never shown to other members; they see your age.'} />
        <Sel f={f} k="maritalStatus" label="Marital status" options={MARITAL_STATUSES} required />
        <Sel f={f} k="motherTongue" label="Mother tongue" options={MOTHER_TONGUES} required />
        <Txt f={f} k="heightCm" label="Height (cm)" type="number" required hint="For example 165" />
        <Txt f={f} k="weightKg" label="Weight (kg)" type="number" />
      </Grid>
      {married && (
        <Group title="Children">
          <div className="flex gap-6 text-sm">
            {[true, false].map((v) => (
              <label key={String(v)} className="flex items-center gap-2">
                <input type="radio" className="accent-burgundy" checked={f.get('hasChildren') === v} onChange={() => f.set('hasChildren', v)} />
                {v ? 'I have children' : 'No children'}
              </label>
            ))}
          </div>
          {f.errors.hasChildren && <p className="text-xs text-danger">{f.errors.hasChildren}</p>}
          {f.get('hasChildren') === true && (
            <div className="space-y-3">
              {children.map((c, i) => (
                <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
                  <Txt f={f} k={`children.${i}.age`} label="Age" type="number" />
                  <Sel f={f} k={`children.${i}.gender`} label="Gender" options={GENDERS} placeholder="Prefer not to say" />
                  <label className="flex items-center gap-2 pb-3 text-sm">
                    <input type="checkbox" className="accent-burgundy" checked={!!c.livesWithMe} onChange={(e) => f.set(`children.${i}.livesWithMe`, e.target.checked)} />
                    Lives with me
                  </label>
                  <button type="button" className="btn-ghost btn-sm mb-2" aria-label="Remove child" onClick={() => f.set('children', children.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {f.errors.children && <p className="text-xs text-danger">{f.errors.children}</p>}
              <button type="button" className="btn-outline btn-sm" onClick={() => f.set('children', [...children, { age: '', livesWithMe: true }])}>
                <Plus className="h-4 w-4" /> Add child
              </button>
            </div>
          )}
          {f.get('maritalStatus') === 'DIVORCED' && (
            <>
              <Check checked={!!f.get('divorceDecreeConfirmed')} onChange={(v) => f.set('divorceDecreeConfirmed', v)}>
                I confirm I have my divorce decree / final court order. Our team may ask to see it during verification.
              </Check>
              {f.errors.divorceDecreeConfirmed && <p className="text-xs text-danger">{f.errors.divorceDecreeConfirmed}</p>}
            </>
          )}
          {f.get('maritalStatus') === 'WIDOWED' && (
            <>
              <Check checked={!!f.get('widowDeclarationConfirmed')} onChange={(v) => f.set('widowDeclarationConfirmed', v)}>
                I declare that the information about my marital status is true.
              </Check>
              {f.errors.widowDeclarationConfirmed && <p className="text-xs text-danger">{f.errors.widowDeclarationConfirmed}</p>}
            </>
          )}
        </Group>
      )}
      <Group title="Where you live">
        <Grid>
          <Txt f={f} k="city" label="City / town" required list="ve-cities" hint="Choose a listed city to appear in distance searches." />
          <Txt f={f} k="district" label="District" />
          <Txt f={f} k="state" label="State" required />
          <Txt f={f} k="country" label="Country" required />
          <Txt f={f} k="nationality" label="Nationality" required />
          <Txt f={f} k="currentLocation" label="Currently living in (if different)" />
        </Grid>
        <datalist id="ve-cities">
          {SERVICE_CITY_NAMES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Group>
    </div>
  );
}

function ReligionSection({ f }: { f: SectionForm }) {
  const religionId: string = f.get('religionId');
  const religion = findReligion(religionId);
  const casteId: string = f.get('casteId');
  const castes = castesFor(religionId);
  const subcastes = casteId && casteId !== OTHER ? subcastesFor(religionId, casteId) : [];
  const kongu = usesKonguKulam(religionId, casteId);
  return (
    <div className="space-y-5">
      <Grid>
        <Field label="Religion" required error={f.errors.religionId}>
          <Select
            value={religionId}
            placeholder="Choose…"
            options={RELIGIONS.map((r) => ({ value: r.id, label: r.label }))}
            onChange={(v) => {
              f.set('religionId', v);
              f.set('casteId', '');
              f.set('subcasteId', '');
              f.set('kulamId', '');
            }}
          />
        </Field>
        {religion && !religion.skipsCaste && (
          <Field label="Community / caste" error={f.errors.casteId}>
            <Select
              value={casteId}
              placeholder="Prefer not to say"
              options={[...castes.map((c) => ({ value: c.id, label: c.label })), { value: OTHER, label: 'Other (type it)' }]}
              onChange={(v) => {
                f.set('casteId', v);
                f.set('subcasteId', '');
                f.set('kulamId', '');
              }}
            />
          </Field>
        )}
        {casteId === OTHER && <Txt f={f} k="casteOther" label="Community name" max={80} />}
        {casteId && (subcastes.length > 0 || casteId === OTHER) && (
          <Sel f={f} k="subcasteId" label="Sub-community" placeholder="Prefer not to say" options={[...subcastes.map((x) => ({ value: x.id, label: x.label })), { value: OTHER, label: 'Other (type it)' }]} />
        )}
        {f.get('subcasteId') === OTHER && <Txt f={f} k="subcasteOther" label="Sub-community name" max={80} />}
        {kongu && <Sel f={f} k="kulamId" label="Kulam / koottam" placeholder="Prefer not to say" options={[...KONGU_KULAMS.map((k) => ({ value: k.id, label: kulamLabel(k) })), { value: OTHER, label: 'Other (type it)' }]} />}
        {f.get('kulamId') === OTHER && <Txt f={f} k="kulamOther" label="Kulam name" max={80} />}
        <Txt f={f} k="gothram" label="Gothram" max={80} />
      </Grid>
      {kongu && <Notice>{KULAM_NOTICE}</Notice>}
      <Area f={f} k="familyTraditions" label="Family traditions (optional)" max={500} />
      <Group title="Horoscope">
        <Grid>
          <Sel f={f} k="horoscopePreference" label="Horoscope matching" options={HOROSCOPE_PREFERENCE} placeholder="Choose…" />
          <Sel f={f} k="nakshatra" label="Nakshatra (star)" options={asOptions(NAKSHATRAS)} placeholder="Not known" />
          <Sel f={f} k="rasi" label="Rasi (moon sign)" options={asOptions(RASIS)} placeholder="Not known" />
          <Sel f={f} k="dosham" label="Dosham" options={DOSHAM_OPTIONS} placeholder="Choose…" />
          <Txt f={f} k="birthTime" label="Time of birth" type="time" />
          <Txt f={f} k="birthPlace" label="Place of birth" max={120} />
        </Grid>
        <Check checked={!!f.get('noHoroscopeChart')} onChange={(v) => f.set('noHoroscopeChart', v)}>
          I do not have a horoscope chart
        </Check>
        <p className="text-xs text-ink-soft">You can upload your horoscope chart in the Photos & verification step. Who can see it is set in your privacy settings.</p>
      </Group>
      <Grid>
        <Sel f={f} k="bloodGroup" label="Blood group" options={BLOOD_GROUPS} placeholder="Prefer not to say" />
        <Txt f={f} k="disabilityStatus" label="Physical status / disability (optional)" max={200} hint="Share only if you wish to." />
      </Grid>
    </div>
  );
}

function EducationSection({ f }: { f: SectionForm }) {
  return (
    <Grid>
      <Sel f={f} k="highestQualification" label="Highest qualification" options={EDUCATION_LEVELS} required />
      <Txt f={f} k="course" label="Degree / course" required max={120} placeholder="e.g. B.E. Computer Science" />
      <Txt f={f} k="institution" label="College / university" max={150} />
      <Txt f={f} k="specialization" label="Specialisation" max={120} />
      <Area f={f} k="additionalQualifications" label="Other qualifications" max={300} className="sm:col-span-2" />
    </Grid>
  );
}

function ProfessionSection({ f }: { f: SectionForm }) {
  return (
    <Grid>
      <Sel f={f} k="employmentType" label="Employment" options={EMPLOYMENT_TYPES} required />
      <Txt f={f} k="profession" label="Profession" required max={120} placeholder="e.g. Software engineer" />
      <Txt f={f} k="company" label="Company / organisation" max={150} />
      <Txt f={f} k="designation" label="Designation" max={120} />
      <Txt f={f} k="workLocation" label="Work location" max={120} />
      <Sel f={f} k="incomeBracket" label="Annual income" options={INCOME_BRACKETS} required hint="Who sees this is set in privacy settings." />
      <Txt f={f} k="annualIncomeExact" label="Exact annual income in ₹ (optional)" type="number" />
      {f.get('employmentType') === 'BUSINESS' && <Area f={f} k="businessDetails" label="About your business" max={500} className="sm:col-span-2" />}
    </Grid>
  );
}

function ParentFields({ f, who }: { f: SectionForm; who: 'father' | 'mother' }) {
  return (
    <Group title={who === 'father' ? 'Father' : 'Mother'}>
      <Grid>
        <Txt f={f} k={`${who}.name`} label="Name" max={100} />
        <Txt f={f} k={`${who}.occupation`} label="Occupation" max={120} />
        <Txt f={f} k={`${who}.phone`} label="Mobile" type="tel" hint="Hidden unless you choose to share family contact." />
        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" className="accent-burgundy" checked={f.get(`${who}.isAlive`) === false} onChange={(e) => f.set(`${who}.isAlive`, !e.target.checked)} />
          Late {who === 'father' ? 'father' : 'mother'}
        </label>
      </Grid>
    </Group>
  );
}

function FamilySection({ f }: { f: SectionForm }) {
  const siblings: Values[] = f.get('siblings') ?? [];
  return (
    <div className="space-y-5">
      <Grid>
        <Sel f={f} k="familyType" label="Family type" options={FAMILY_TYPES} required />
        <Sel f={f} k="familyValues" label="Family values" options={FAMILY_VALUES} placeholder="Choose…" />
        <Txt f={f} k="familyLocation" label="Family based in" max={120} />
      </Grid>
      <ParentFields f={f} who="father" />
      <ParentFields f={f} who="mother" />
      <Group title="Brothers & sisters">
        {siblings.map((_, i) => (
          <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <Txt f={f} k={`siblings.${i}.name`} label="Name" max={100} />
            <Sel f={f} k={`siblings.${i}.gender`} label="Gender" options={GENDERS} />
            <Sel f={f} k={`siblings.${i}.maritalStatus`} label="Married?" options={[{ value: 'MARRIED', label: 'Married' }, { value: 'UNMARRIED', label: 'Unmarried' }]} />
            <Txt f={f} k={`siblings.${i}.occupation`} label="Occupation" max={120} />
            <button type="button" className="btn-ghost btn-sm mb-2" aria-label="Remove sibling" onClick={() => f.set('siblings', siblings.filter((__, j) => j !== i))}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {siblings.length < 12 && (
          <button type="button" className="btn-outline btn-sm" onClick={() => f.set('siblings', [...siblings, { name: '', gender: '', maritalStatus: 'UNMARRIED', occupation: '' }])}>
            <Plus className="h-4 w-4" /> Add sibling
          </button>
        )}
      </Group>
      <Area f={f} k="familyBackground" label="About my family" max={1000} hint="Please do not include phone numbers, emails or links." />
    </div>
  );
}

function LifestyleSection({ f }: { f: SectionForm }) {
  return (
    <div className="space-y-5">
      <Grid>
        <Sel f={f} k="foodPreference" label="Food" options={FOOD_PREFERENCES} required />
        <Sel f={f} k="smoking" label="Smoking" options={HABIT_OPTIONS} placeholder="" />
        <Sel f={f} k="drinking" label="Drinking" options={HABIT_OPTIONS} placeholder="" />
      </Grid>
      <Grid>
        <Field label="Hobbies" hint="Separate with commas">
          <TagInput value={f.get('hobbies') ?? []} onChange={(v) => f.set('hobbies', v)} placeholder="Music, cooking, travel" />
        </Field>
        <Field label="Interests" hint="Separate with commas">
          <TagInput value={f.get('interests') ?? []} onChange={(v) => f.set('interests', v)} />
        </Field>
        <Field label="Languages I speak" hint="Separate with commas">
          <TagInput value={f.get('languagesKnown') ?? []} onChange={(v) => f.set('languagesKnown', v)} placeholder="Tamil, English" />
        </Field>
      </Grid>
      <Area f={f} k="aboutMe" label="About me" max={2000} hint="Write in your own words. Phone numbers, emails and links are not allowed; members share contact details once both agree." />
    </div>
  );
}

function PartnerSection({ f }: { f: SectionForm }) {
  const religionIds: string[] = f.get('religionIds') ?? [];
  const casteOptions = religionIds.flatMap((r) => castesFor(r).map((c) => ({ value: c.id, label: c.label })));
  return (
    <div className="space-y-5">
      <Notice>
        These preferences power your recommendations and compatibility explanations. Leaving a group empty means &ldquo;no preference&rdquo;.
      </Notice>
      <Grid>
        <div className="grid grid-cols-2 gap-3">
          <Txt f={f} k="ageMin" label="Age from" type="number" required />
          <Txt f={f} k="ageMax" label="Age to" type="number" required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Txt f={f} k="heightMinCm" label="Height from (cm)" type="number" />
          <Txt f={f} k="heightMaxCm" label="Height to (cm)" type="number" />
        </div>
        <Sel f={f} k="minIncomeBracket" label="Minimum income" options={INCOME_BRACKETS} placeholder="No preference" />
        <Field label="Preferred cities" hint="Separate with commas">
          <TagInput value={f.get('cities') ?? []} onChange={(v) => f.set('cities', v)} />
        </Field>
        <Field label="Preferred professions" hint="Separate with commas" className="sm:col-span-2">
          <TagInput value={f.get('professions') ?? []} onChange={(v) => f.set('professions', v)} />
        </Field>
      </Grid>
      <Group title="Marital status">
        <MultiCheck value={f.get('maritalStatuses') ?? []} onChange={(v) => f.set('maritalStatuses', v)} options={MARITAL_STATUSES} />
      </Group>
      <Group title="Education">
        <MultiCheck value={f.get('educationLevels') ?? []} onChange={(v) => f.set('educationLevels', v)} options={EDUCATION_LEVELS} />
      </Group>
      <Group title="Religion & community">
        <MultiCheck value={religionIds} onChange={(v) => f.set('religionIds', v)} options={RELIGIONS.map((r) => ({ value: r.id, label: r.label }))} columns={3} />
        {casteOptions.length > 0 && (
          <div className="max-h-64 overflow-y-auto rounded-xl border border-line p-3">
            <MultiCheck value={f.get('casteIds') ?? []} onChange={(v) => f.set('casteIds', v)} options={casteOptions} columns={3} />
          </div>
        )}
      </Group>
      <Group title="Mother tongue">
        <MultiCheck value={f.get('motherTongues') ?? []} onChange={(v) => f.set('motherTongues', v)} options={MOTHER_TONGUES} columns={3} />
      </Group>
      <Group title="Lifestyle & family">
        <MultiCheck value={f.get('foodPreferences') ?? []} onChange={(v) => f.set('foodPreferences', v)} options={FOOD_PREFERENCES} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Check checked={!!f.get('acceptsSmoking')} onChange={(v) => f.set('acceptsSmoking', v)}>Smoking is acceptable</Check>
          <Check checked={!!f.get('acceptsDrinking')} onChange={(v) => f.set('acceptsDrinking', v)}>Drinking is acceptable</Check>
        </div>
        <MultiCheck value={f.get('familyTypes') ?? []} onChange={(v) => f.set('familyTypes', v)} options={FAMILY_TYPES} columns={3} />
        <MultiCheck value={f.get('familyValues') ?? []} onChange={(v) => f.set('familyValues', v)} options={FAMILY_VALUES} columns={3} />
        <Check checked={!!f.get('horoscopeMatchRequired')} onChange={(v) => f.set('horoscopeMatchRequired', v)}>Horoscope matching is required</Check>
      </Group>
      <Area f={f} k="otherExpectations" label="Anything else you are looking for" max={1000} />
    </div>
  );
}

function AssetsSection({ f }: { f: SectionForm }) {
  return (
    <div className="max-w-md space-y-3">
      <Sel f={f} k="totalAssetRange" label="Total family assets (optional)" options={ASSET_RANGES} placeholder="Prefer not to say" />
      <p className="text-sm text-ink-soft">Hidden from everyone by default. Change who can see it in privacy settings.</p>
    </div>
  );
}

function SectionStep({ section, profile, onSaved, onNext, locked }: { section: ProfileSection; profile: OwnProfile; onSaved: (p: OwnProfile) => void; onNext: () => void; locked: boolean }) {
  const { me } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const f = useSection(section, initialValues(section, profile, me?.fullName ?? ''), onSaved);
  const body = {
    basic: <BasicSection f={f} locked={locked} />,
    religion: <ReligionSection f={f} />,
    education: <EducationSection f={f} />,
    profession: <ProfessionSection f={f} />,
    family: <FamilySection f={f} />,
    lifestyle: <LifestyleSection f={f} />,
    partner: <PartnerSection f={f} />,
    assets: <AssetsSection f={f} />,
  }[section];
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (await f.save()) {
          toast(t.common.saved);
          onNext();
        }
      }}
      className="space-y-5"
    >
      {body}
      {f.formError && <ErrorNote error={f.formError} />}
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button className="btn-primary" disabled={f.pending}>
          {f.pending && <Spinner />} Save & continue
        </button>
      </div>
    </form>
  );
}

const STATUS_TEXT: Record<string, string> = {
  DRAFT: 'Complete the required steps and submit your profile for review.',
  PENDING_REVIEW: 'Your profile is with our team for review. You will be notified once it is approved.',
  CHANGES_REQUESTED: 'Our team has asked for some changes before approving your profile.',
  REJECTED: 'Your profile was not approved. Update it and submit again, or contact support.',
  ACTIVE: 'Your profile is live and visible to matching members.',
  SUSPENDED: 'Your profile is suspended. Please contact support.',
};

export function ProfileEditor({ initialStep }: { initialStep?: string | null } = {}) {
  const own = useApi<OwnProfile>('/profiles/me');
  const { reload: reloadSession } = useSession();
  const [step, setStep] = useState<ProfileSection | 'photos'>(() => ([...PROFILE_SECTION_ORDER, 'photos'] as string[]).includes(initialStep ?? '') ? (initialStep as ProfileSection | 'photos') : 'basic');
  const [submitError, setSubmitError] = useState<unknown>(null);
  const toast = useToast();
  if (own.error) return <ErrorNote error={own.error} onRetry={own.reload} />;
  if (!own.data) return <Loading />;
  const p = own.data;
  const steps: (ProfileSection | 'photos')[] = [...PROFILE_SECTION_ORDER, 'photos'];
  const idx = steps.indexOf(step);
  const canSubmit = ['DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].includes(p.status);
  const locked = p.status === 'ACTIVE' || p.status === 'PENDING_REVIEW';
  const isDone = (x: string) => (x === 'photos' ? p.completion.hasPhoto : p.sectionsCompleted.includes(x));

  return (
    <>
      <PageHeader
        eyebrow={p.profileCode}
        title="My profile"
        subtitle={STATUS_TEXT[p.status]}
        actions={<StatusBadge status={p.status} />}
      />
      {p.reviewNote && ['CHANGES_REQUESTED', 'REJECTED'].includes(p.status) && (
        <div className="mb-5">
          <Notice tone="warn">
            <strong>Note from our team:</strong> {p.reviewNote}
          </Notice>
        </div>
      )}
      {p.edits && p.edits.limit !== -1 && (
        <p className="mb-4 text-sm text-ink-soft">
          Profile edits this month: {p.edits.used} of {p.edits.limit} on your plan. Each saved step counts as one edit.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <nav aria-label="Profile steps" className="card h-fit p-3">
          <div className="mb-3 px-2">
            <div className="flex justify-between text-xs text-ink-soft">
              <span>Complete</span>
              <span>{p.completion.pct}%</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-champagne">
              <div className="h-full rounded-full bg-burgundy" style={{ width: `${p.completion.pct}%` }} />
            </div>
          </div>
          <ol className="space-y-0.5">
            {steps.map((x, i) => (
              <li key={x}>
                <button
                  type="button"
                  onClick={() => setStep(x)}
                  aria-current={x === step ? 'step' : undefined}
                  className={clsx('flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm', x === step ? 'bg-burgundy text-ivory' : 'hover:bg-champagne/50')}
                >
                  <span className={clsx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.65rem] font-bold', isDone(x) ? 'bg-success text-white' : x === step ? 'bg-ivory text-burgundy' : 'bg-champagne text-wine')}>
                    {isDone(x) ? <CheckIcon className="h-3 w-3" /> : i + 1}
                  </span>
                  <span className="flex-1">{PROFILE_SECTION_TITLES[x]}</span>
                  {x !== 'photos' && x !== 'assets' && !isDone(x) && <span className={clsx('text-[0.65rem]', x === step ? 'text-ivory/80' : 'text-danger')}>required</span>}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <section className="card" aria-labelledby="step-title">
          <h2 id="step-title" className="mb-5 font-display text-xl text-wine">
            {idx + 1}. {PROFILE_SECTION_TITLES[step]}
          </h2>
          {step === 'photos' ? (
            <PhotosPanel profile={p} onChange={own.reload} />
          ) : (
            <SectionStep
              key={step}
              section={step}
              profile={p}
              locked={locked}
              onSaved={(np) => own.setData(np)}
              onNext={() => setStep(steps[Math.min(idx + 1, steps.length - 1)])}
            />
          )}
        </section>
      </div>
      {canSubmit && (
        <div className="card mt-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-wine">Ready to go live?</p>
            <p className="text-sm text-ink-soft">
              {p.completion.missing.length
                ? `Still required: ${p.completion.missing.map((m) => PROFILE_SECTION_TITLES[m as ProfileSection]).join(', ')}.`
                : 'All required steps are complete. Our team reviews every profile before it is shown to members.'}
            </p>
            {!p.user.emailVerified && <p className="mt-1 text-sm text-danger">Verify your email address before submitting.</p>}
            {submitError ? <div className="mt-2"><ErrorNote error={submitError} /></div> : null}
          </div>
          <ConfirmAction
            label="Submit for review"
            className="btn-primary"
            title="Submit your profile?"
            description="Gender and date of birth cannot be changed after you submit. Everything else can be edited later."
            confirmLabel="Submit"
            onConfirm={async () => {
              setSubmitError(null);
              try {
                const r = await api.post<{ status: string }>('/profiles/me/submit');
                toast(r.status === 'ACTIVE' ? 'Your profile is live' : 'Submitted for review');
                await Promise.all([own.reload(), reloadSession()]);
              } catch (e) {
                setSubmitError(e);
              }
            }}
          />
        </div>
      )}
    </>
  );
}
