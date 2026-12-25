'use client';

import { EDUCATION_LEVELS, MARITAL_STATUSES } from '@vivahaa/shared';
import clsx from 'clsx';
import { BadgeCheck, Bookmark, BookmarkCheck, Heart, Lock, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Modal, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, errorMessage } from '@/lib/api';
import { heightLabel, timeAgo } from '@/lib/format';
import { useOptLabel } from '@/lib/options';

export interface Relationship {
  sent?: string;
  received?: string;
  interestId?: string;
  shortlisted: boolean;
  contactUnlocked: boolean;
}
export interface MatchCard {
  id: string;
  profileCode: string;
  name: string;
  age: number | null;
  heightCm: number | null;
  maritalStatus: string | null;
  city: string | null;
  religion: string | null;
  caste: string | null;
  education: string | null;
  profession: string | null;
  isVerified: boolean;
  lastActiveAt: string | null;
  photo: { id: string; url: string | null; isPrimary: boolean } | null;
  photosLocked: boolean;
  relationship?: Relationship;
  compatibility?: number | null;
}

export function ProfilePhoto({ url, locked, name, className }: { url?: string | null; locked?: boolean; name: string; className?: string }) {
  return (
    <div className={clsx('relative flex items-center justify-center overflow-hidden bg-champagne/60', className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={`Photo of ${name}`} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="flex flex-col items-center gap-1 text-ink-soft">
          {locked ? <Lock className="h-6 w-6" aria-hidden /> : <UserRound className="h-10 w-10" aria-hidden />}
          {locked && <span className="px-3 text-center text-[0.7rem]">Photos visible after an accepted interest or with a paid plan</span>}
        </div>
      )}
    </div>
  );
}

export function CompatibilityBadge({ score }: { score?: number | null }) {
  if (score == null) return null;
  return <Badge tone={score >= 70 ? 'good' : score >= 45 ? 'gold' : 'muted'}>{score}% match</Badge>;
}

/** Interest state in words, from the viewer's side. */
export function relationshipText(r?: Relationship) {
  if (!r) return null;
  if (r.sent === 'ACCEPTED' || r.received === 'ACCEPTED') return 'Interest accepted';
  if (r.received === 'PENDING') return 'Sent you an interest';
  if (r.sent === 'PENDING') return 'Interest sent';
  if (r.sent === 'DECLINED') return 'Interest declined';
  return null;
}

export function InterestButton({ profileId, name, relationship, onSent, className = 'btn-primary btn-sm' }: { profileId: string; name: string; relationship?: Relationship; onSent?: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const status = relationshipText(relationship);
  if (status) return <span className="text-xs font-semibold text-burgundy">{status}</span>;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Heart className="h-4 w-4" aria-hidden /> Send interest
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Send an interest to ${name}`}>
        <p className="mb-3 text-sm text-ink-soft">They will be notified and can accept or decline. Contact details stay private until both of you agree.</p>
        <label className="label" htmlFor={`msg-${profileId}`}>Short note (optional)</label>
        <textarea id={`msg-${profileId}`} className="input min-h-20" maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} />
        <p className="mt-1 text-right text-xs text-ink-soft">{message.length}/300</p>
        {error && <p className="mt-2 rounded-xl bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              setError(null);
              try {
                await api.post('/interests', { toProfileId: profileId, message: message.trim() || undefined });
                toast('Interest sent');
                setOpen(false);
                onSent?.();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setPending(false);
              }
            }}
          >
            {pending && <Spinner />} Send
          </button>
        </div>
      </Modal>
    </>
  );
}

export function ShortlistButton({ profileId, shortlisted, onChange }: { profileId: string; shortlisted: boolean; onChange?: (v: boolean) => void }) {
  const [on, setOn] = useState(shortlisted);
  const [pending, setPending] = useState(false);
  const toast = useToast();
  return (
    <button
      type="button"
      className="btn-ghost btn-sm"
      aria-pressed={on}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          if (on) await api.del(`/shortlist/${profileId}`);
          else await api.post(`/shortlist/${profileId}`, {});
          setOn(!on);
          onChange?.(!on);
          toast(on ? 'Removed from shortlist' : 'Added to shortlist');
        } catch (e) {
          toast(errorMessage(e), 'error');
        } finally {
          setPending(false);
        }
      }}
    >
      {on ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
      {on ? 'Shortlisted' : 'Shortlist'}
    </button>
  );
}

export function ProfileCard({ p, onChange, extra }: { p: MatchCard; onChange?: () => void; extra?: React.ReactNode }) {
  const opt = useOptLabel();
  const href = `/customer/matches/${p.profileCode}`;
  return (
    <article className="card flex flex-col overflow-hidden p-0">
      <Link href={href} className="block" aria-label={`View ${p.name}'s profile`}>
        <ProfilePhoto url={p.photo?.url} locked={p.photosLocked} name={p.name} className="aspect-[4/3] w-full" />
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <Link href={href} className="font-display text-lg font-semibold text-wine hover:text-burgundy">
              {p.name}
            </Link>
            {p.isVerified && <BadgeCheck className="ml-1 inline h-4 w-4 text-gold-600" aria-label="Verified profile" />}
            <p className="text-xs text-ink-soft">{p.profileCode}</p>
          </div>
          <CompatibilityBadge score={p.compatibility} />
        </div>
        <p className="text-sm text-ink">
          {[p.age && `${p.age} yrs`, p.heightCm && heightLabel(p.heightCm), p.city].filter(Boolean).join(' · ')}
        </p>
        <p className="text-sm text-ink-soft">
          {[p.religion, p.caste].filter(Boolean).join(', ') || '—'}
          {p.maritalStatus && p.maritalStatus !== 'NEVER_MARRIED' && ` · ${opt(MARITAL_STATUSES, p.maritalStatus)}`}
        </p>
        <p className="text-sm text-ink-soft">{[p.education && opt(EDUCATION_LEVELS, p.education), p.profession].filter(Boolean).join(' · ')}</p>
        {p.lastActiveAt && <p className="text-xs text-ink-soft/80">Active {timeAgo(p.lastActiveAt)}</p>}
        {extra}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <InterestButton profileId={p.id} name={p.name} relationship={p.relationship} onSent={onChange} />
          <ShortlistButton profileId={p.id} shortlisted={!!p.relationship?.shortlisted} />
        </div>
      </div>
    </article>
  );
}

export function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;
}
