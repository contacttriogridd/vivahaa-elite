'use client';

import {
  ASSET_RANGES, DOSHAM_OPTIONS, EDUCATION_LEVELS, EMPLOYMENT_TYPES, FAMILY_TYPES, FAMILY_VALUES, FOOD_PREFERENCES, HABIT_OPTIONS,
  HOROSCOPE_PREFERENCE, INCOME_BRACKETS, MARITAL_STATUSES, PROFILE_CREATED_BY, REPORT_REASONS,
} from '@vivahaa/shared';
import clsx from 'clsx';
import { BadgeCheck, CheckCircle2, CircleDashed, CircleMinus, Download, Lock, MessageCircle, Phone, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Card, ConfirmAction, ErrorNote, Field, KeyValues, Loading, Modal, Notice, PageHeader, Select, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, download, errorMessage } from '@/lib/api';
import { fmtDate, heightLabel, label, timeAgo } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useOptLabel } from '@/lib/options';
import { MatchError } from './matches';
import { CompatibilityBadge, InterestButton, ProfilePhoto, ShortlistButton, type Relationship } from './profile-card';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Criterion { key: string; label: string; weight: number; status: 'match' | 'partial' | 'no_match' | 'no_preference' | 'unknown'; points: number; detail: string }
interface Directional { score: number | null; consideredWeight: number; criteria: Criterion[] }
interface Compatibility { score: number | null; forViewer: Directional; forOther: Directional; limitedPreferences: boolean; disclaimer: string }
interface Porutham { applicable: boolean; reason?: string; items: { key: string; name: string; result: 'match' | 'partial' | 'no'; essential: boolean; detail: string }[]; score: number; outOf: number; status: string; disclaimer: string }
interface ViewResponse {
  profile: Record<string, any> & {
    id: string; profileCode: string; name: string; age: number | null; photos: { id: string; url: string | null; isPrimary: boolean }[]; photosLocked: boolean; photoCount: number;
    isVerified: boolean; contactAvailable: boolean; incomeLocked: boolean; horoscopeLocked: boolean;
  };
  relationship: Relationship;
  compatibility: Compatibility;
  porutham: Porutham | null;
  poruthamLocked: boolean;
  plan: { name: string | null; isPaid: boolean };
}

const STATUS_ICON = {
  match: <CheckCircle2 className="h-4 w-4 text-success" aria-label="Matches" />,
  partial: <CircleDashed className="h-4 w-4 text-warning" aria-label="Partly matches" />,
  no_match: <XCircle className="h-4 w-4 text-danger" aria-label="Does not match" />,
  no_preference: <CircleMinus className="h-4 w-4 text-ink-soft" aria-label="No preference stated" />,
  unknown: <CircleMinus className="h-4 w-4 text-ink-soft" aria-label="Not provided" />,
};

function Criteria({ title, d }: { title: string; d: Directional }) {
  return (
    <div>
      <p className="mb-2 flex items-center justify-between text-sm font-semibold text-wine">
        {title}
        <span className="text-ink-soft">{d.score == null ? 'No preferences stated' : `${d.score}%`}</span>
      </p>
      <ul className="space-y-1.5">
        {d.criteria.map((c) => (
          <li key={c.key} className="flex gap-2 text-sm">
            <span className="mt-0.5">{STATUS_ICON[c.status]}</span>
            <span>
              <span className="font-medium">{c.label}:</span> <span className="text-ink-soft">{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Section({ title, children, locked }: { title: string; children: ReactNode; locked?: ReactNode }) {
  return (
    <Card title={title}>
      {children}
      {locked && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-soft">
          <Lock className="h-3.5 w-3.5" /> {locked}
        </p>
      )}
    </Card>
  );
}

export function ProfileView({ id }: { id: string }) {
  const view = useApi<ViewResponse>(`/profiles/${encodeURIComponent(id)}`);
  const opt = useOptLabel();
  const router = useRouter();
  const toast = useToast();
  const [photo, setPhoto] = useState(0);
  const [contact, setContact] = useState<{ name: string; mobile: string | null; email: string } | null>(null);
  const [contactError, setContactError] = useState<unknown>(null);
  const [contactPending, setContactPending] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);

  if (view.error) return <MatchError error={view.error} onRetry={view.reload} />;
  if (!view.data) return <Loading />;
  const { profile: p, relationship: rel, compatibility, porutham, poruthamLocked } = view.data;
  const accepted = rel.sent === 'ACCEPTED' || rel.received === 'ACCEPTED';
  const receivedPending = rel.received === 'PENDING' && rel.interestId;
  const loc = [p.location?.city, p.location?.district, p.location?.state].filter(Boolean).join(', ');
  const current = p.photos[photo] ?? p.photos[0];

  const respond = async (action: 'accept' | 'decline') => {
    setBusy(true);
    try {
      await api.post(`/interests/${rel.interestId}/${action}`);
      toast(action === 'accept' ? 'Interest accepted' : 'Interest declined', action === 'accept' ? 'success' : 'info');
      await view.reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow={p.profileCode} title={<span className="flex items-center gap-2">{p.name}{p.isVerified && <BadgeCheck className="h-6 w-6 text-gold-600" aria-label="Verified profile" />}</span>} subtitle={[p.age && `${p.age} years`, p.heightCm && heightLabel(p.heightCm), loc].filter(Boolean).join(' · ')} actions={<Link href="/customer/matches" className="btn-ghost btn-sm">Back to matches</Link>} />

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <div className="card overflow-hidden p-0">
            <ProfilePhoto url={current?.url} locked={p.photosLocked} name={p.name} className="aspect-[4/5] w-full" />
            {p.photos.length > 1 && (
              <div className="flex gap-2 p-3">
                {p.photos.map((ph, i) => (
                  <button key={ph.id} type="button" onClick={() => setPhoto(i)} aria-label={`Photo ${i + 1}`} className={clsx('h-14 w-14 overflow-hidden rounded-lg border-2', i === photo ? 'border-burgundy' : 'border-transparent')}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {ph.url && <img src={ph.url} alt="" className="h-full w-full object-cover" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card space-y-3">
            {receivedPending ? (
              <>
                <p className="text-sm font-semibold text-wine">{p.name} sent you an interest</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary btn-sm flex-1" disabled={busy} onClick={() => respond('accept')}>Accept</button>
                  <button type="button" className="btn-outline btn-sm flex-1" disabled={busy} onClick={() => respond('decline')}>Decline</button>
                </div>
              </>
            ) : (
              <InterestButton profileId={p.id} name={p.name} relationship={rel} onSent={view.reload} className="btn-primary w-full" />
            )}
            {accepted && (
              <button
                type="button"
                className="btn-gold w-full"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const c = await api.post<{ id: string }>('/conversations', { profileId: p.id });
                    router.push(`/customer/messages/${c.id}`);
                  } catch (e) {
                    toast(errorMessage(e), 'error');
                    setBusy(false);
                  }
                }}
              >
                <MessageCircle className="h-4 w-4" /> Message
              </button>
            )}
            <button
              type="button"
              className="btn-outline w-full"
              disabled={contactPending}
              onClick={async () => {
                setContactPending(true);
                setContactError(null);
                try {
                  setContact(await api.post(`/profiles/${p.id}/contact`));
                } catch (e) {
                  setContactError(e);
                } finally {
                  setContactPending(false);
                }
              }}
            >
              {contactPending ? <Spinner /> : <Phone className="h-4 w-4" />} View contact details
            </button>
            {contactError ? <MatchError error={contactError} /> : null}
            {!p.contactAvailable && !contactError && <p className="text-xs text-ink-soft">This member shares contact details only with people who meet their privacy setting.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <ShortlistButton profileId={p.id} shortlisted={rel.shortlisted} />
              <button type="button" className="btn-ghost btn-sm" onClick={() => download(`/profiles/${p.id}/biodata.pdf`, `biodata-${p.profileCode}.pdf`).catch((e) => toast(errorMessage(e), 'error'))}>
                <Download className="h-4 w-4" /> Biodata
              </button>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <button type="button" className="btn-ghost btn-sm text-ink-soft" onClick={() => setReporting(true)}>Report</button>
              <ConfirmAction
                label="Block"
                className="btn-ghost btn-sm text-ink-soft"
                title={`Block ${p.name}?`}
                description="You will no longer see each other in search, and pending interests between you are withdrawn. You can unblock later from settings."
                danger
                confirmLabel="Block"
                onConfirm={async () => {
                  await api.post(`/blocks/${p.id}`);
                  toast('Member blocked', 'info');
                  router.push('/customer/matches');
                }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <Card title={<span className="flex items-center gap-3">How well you match <CompatibilityBadge score={compatibility.score} /></span>}>
            {compatibility.limitedPreferences && <div className="mb-4"><Notice>One or both of you stated only a few preferences, so this score is a rough guide.</Notice></div>}
            <div className="grid gap-6 md:grid-cols-2">
              <Criteria title="Against what you are looking for" d={compatibility.forViewer} />
              <Criteria title={`Against what ${p.name} is looking for`} d={compatibility.forOther} />
            </div>
            <p className="mt-4 text-xs text-ink-soft">{compatibility.disclaimer}</p>
          </Card>

          {p.aboutMe && (
            <Section title="About">
              <p className="whitespace-pre-line text-sm leading-relaxed">{p.aboutMe}</p>
            </Section>
          )}

          <Section title="Basic details">
            <KeyValues
              items={[
                ['Age', p.age ? `${p.age} years` : '—'],
                ['Height', heightLabel(p.heightCm)],
                ['Marital status', opt(MARITAL_STATUSES, p.maritalStatus)],
                p.hasChildren && ['Children', Array.isArray(p.children) ? `${p.children.length}` : 'Yes'],
                ['Mother tongue', p.motherTongue ?? '—'],
                ['Lives in', loc || '—'],
                ['Profile created by', opt(PROFILE_CREATED_BY, p.profileCreatedBy)],
                ['Member since', fmtDate(p.memberSince)],
                p.lastActiveAt && ['Last active', timeAgo(p.lastActiveAt)],
              ]}
            />
          </Section>

          <Section title="Religion & horoscope" locked={p.horoscopeLocked ? 'Horoscope details are shared according to this member’s privacy setting.' : undefined}>
            <KeyValues
              items={[
                ['Religion', p.religion?.name ?? '—'],
                p.caste && ['Community', p.caste.name],
                p.subcaste && ['Sub-community', p.subcaste],
                p.kulam && ['Kulam', p.kulam],
                p.gothram && ['Gothram', p.gothram],
                p.horoscope && ['Horoscope matching', opt(HOROSCOPE_PREFERENCE, p.horoscope.horoscopePreference)],
                p.horoscope?.nakshatra && ['Nakshatra', p.horoscope.nakshatra],
                p.horoscope?.rasi && ['Rasi', p.horoscope.rasi],
                p.horoscope?.dosham && ['Dosham', opt(DOSHAM_OPTIONS, p.horoscope.dosham)],
                p.horoscope?.birthTime && ['Time of birth', p.horoscope.birthTime],
                p.horoscope?.birthPlace && ['Place of birth', p.horoscope.birthPlace],
              ]}
            />
            {p.familyTraditions && <p className="mt-3 text-sm text-ink-soft">{p.familyTraditions}</p>}
          </Section>

          {(porutham || poruthamLocked) && (
            <Card title="Porutham (star matching)">
              {poruthamLocked ? (
                <p className="text-sm text-ink-soft">
                  <Lock className="mr-1 inline h-4 w-4" /> Porutham matching is included in plans with horoscope matching. <Link href="/customer/membership" className="font-semibold text-burgundy underline">See plans</Link>
                </p>
              ) : porutham && !porutham.applicable ? (
                <p className="text-sm text-ink-soft">{porutham.reason}</p>
              ) : porutham ? (
                <>
                  <p className="mb-3 text-sm">
                    <strong className="text-wine">{porutham.score} / {porutham.outOf}</strong> · {porutham.status}
                  </p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {porutham.items.map((i) => (
                      <li key={i.key} className="flex gap-2 text-sm">
                        <span className="mt-0.5">{i.result === 'match' ? STATUS_ICON.match : i.result === 'partial' ? STATUS_ICON.partial : STATUS_ICON.no_match}</span>
                        <span>
                          <span className="font-medium">{i.name}{i.essential && ' *'}</span> <span className="text-ink-soft">{i.detail}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-ink-soft">* traditionally considered essential. {porutham.disclaimer}</p>
                </>
              ) : null}
            </Card>
          )}

          <Section title="Education & career" locked={p.incomeLocked ? 'Income is shared according to this member’s privacy setting.' : undefined}>
            <KeyValues
              items={[
                p.education && ['Education', `${opt(EDUCATION_LEVELS, p.education.highestQualification)} · ${p.education.course}`],
                p.education?.institution && ['Institution', p.education.institution],
                p.profession && ['Works as', p.profession.profession],
                p.profession && ['Employment', opt(EMPLOYMENT_TYPES, p.profession.employmentType)],
                p.profession?.company && ['Company', p.profession.company],
                p.profession?.workLocation && ['Work location', p.profession.workLocation],
                p.profession?.incomeBracket && ['Income', opt(INCOME_BRACKETS, p.profession.incomeBracket)],
              ]}
            />
          </Section>

          {p.family && (
            <Section title="Family">
              <KeyValues
                items={[
                  ['Family type', opt(FAMILY_TYPES, p.family.familyType)],
                  p.family.familyValues && ['Values', opt(FAMILY_VALUES, p.family.familyValues)],
                  p.family.familyLocation && ['Based in', p.family.familyLocation],
                  (p.family.fatherName || p.family.fatherOccupation) && ['Father', [p.family.fatherName, p.family.fatherOccupation, p.family.fatherAlive === false && '(late)'].filter(Boolean).join(' · ')],
                  (p.family.motherName || p.family.motherOccupation) && ['Mother', [p.family.motherName, p.family.motherOccupation, p.family.motherAlive === false && '(late)'].filter(Boolean).join(' · ')],
                  p.family.fatherPhone && ["Father's mobile", p.family.fatherPhone],
                  p.family.motherPhone && ["Mother's mobile", p.family.motherPhone],
                  Array.isArray(p.family.siblings) && p.family.siblings.length > 0 && ['Siblings', p.family.siblings.map((s: any) => `${s.gender === 'MALE' ? 'Brother' : 'Sister'}${s.maritalStatus === 'MARRIED' ? ' (married)' : ''}`).join(', ')],
                ]}
              />
              {p.family.familyBackground && <p className="mt-3 whitespace-pre-line text-sm text-ink-soft">{p.family.familyBackground}</p>}
            </Section>
          )}

          {p.lifestyle && (
            <Section title="Lifestyle">
              <KeyValues
                items={[
                  ['Food', opt(FOOD_PREFERENCES, p.lifestyle.foodPreference)],
                  ['Smoking', opt(HABIT_OPTIONS, p.lifestyle.smoking)],
                  ['Drinking', opt(HABIT_OPTIONS, p.lifestyle.drinking)],
                  p.lifestyle.hobbies?.length > 0 && ['Hobbies', p.lifestyle.hobbies.join(', ')],
                  p.lifestyle.interests?.length > 0 && ['Interests', p.lifestyle.interests.join(', ')],
                  p.lifestyle.languagesKnown?.length > 0 && ['Languages', p.lifestyle.languagesKnown.join(', ')],
                ]}
              />
            </Section>
          )}

          {p.assets && (
            <Section title="Assets">
              <p className="text-sm">{opt(ASSET_RANGES, p.assets)}</p>
            </Section>
          )}

          {p.partnerPreference && (
            <Section title={`What ${p.name} is looking for`}>
              <KeyValues
                items={[
                  ['Age', `${p.partnerPreference.ageMin}–${p.partnerPreference.ageMax} years`],
                  (p.partnerPreference.heightMinCm || p.partnerPreference.heightMaxCm) && ['Height', `${p.partnerPreference.heightMinCm ?? '—'}–${p.partnerPreference.heightMaxCm ?? '—'} cm`],
                  p.partnerPreference.maritalStatuses?.length > 0 && ['Marital status', p.partnerPreference.maritalStatuses.map((m: string) => opt(MARITAL_STATUSES, m)).join(', ')],
                  p.partnerPreference.educationLevels?.length > 0 && ['Education', p.partnerPreference.educationLevels.map((m: string) => opt(EDUCATION_LEVELS, m)).join(', ')],
                  p.partnerPreference.cities?.length > 0 && ['Cities', p.partnerPreference.cities.join(', ')],
                  p.partnerPreference.foodPreferences?.length > 0 && ['Food', p.partnerPreference.foodPreferences.map((m: string) => opt(FOOD_PREFERENCES, m)).join(', ')],
                ]}
              />
              {p.partnerPreference.otherExpectations && <p className="mt-3 whitespace-pre-line text-sm text-ink-soft">{p.partnerPreference.otherExpectations}</p>}
            </Section>
          )}
        </div>
      </div>

      <Modal open={!!contact} onClose={() => setContact(null)} title={`Contact ${contact?.name ?? ''}`}>
        {contact && (
          <div className="space-y-3 text-sm">
            <KeyValues items={[['Mobile', contact.mobile ?? 'Not provided'], ['Email', contact.email]]} />
            <p className="text-xs text-ink-soft">Please be respectful. Never send money to anyone you meet online, and report anyone who asks.</p>
          </div>
        )}
      </Modal>
      <ReportModal open={reporting} onClose={() => setReporting(false)} profileId={p.id} />
    </>
  );
}

function ReportModal({ open, onClose, profileId }: { open: boolean; onClose: () => void; profileId: string }) {
  const [reason, setReason] = useState<string>('FAKE_PROFILE');
  const [details, setDetails] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const toast = useToast();
  return (
    <Modal open={open} onClose={onClose} title="Report this profile">
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">Our safety team reviews every report. The member is not told who reported them.</p>
        <Field label="Reason"><Select value={reason} onChange={setReason} options={REPORT_REASONS.map((r) => ({ value: r, label: label(r) }))} /></Field>
        <Field label="What happened? (optional)"><textarea className="input min-h-24" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
        <ErrorNote error={error} />
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await api.post(`/profiles/${profileId}/report`, { reason, details: details.trim() || undefined });
              toast('Thank you. Our team will review this report.');
              onClose();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          {pending && <Spinner />} Send report
        </button>
      </div>
    </Modal>
  );
}
