'use client';

import {
  castesFor, EDUCATION_LEVELS, FAMILY_TYPES, FOOD_PREFERENCES, INCOME_BRACKETS, MARITAL_STATUSES, MOTHER_TONGUES, NAKSHATRAS,
  PROFILE_SORTS, RASIS, RELIGIONS, SERVICE_CITY_NAMES,
} from '@vivahaa/shared';
import { Lock, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Check, Empty, ErrorNote, Field, Loading, Modal, Notice, PageHeader, Pagination, Select, Spinner, Tabs } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, ApiError, type Page } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { asOptions, stripEmpty } from '@/lib/options';
import { CardGrid, ProfileCard, type MatchCard } from './profile-card';

type Tab = 'recommended' | 'search' | 'latest' | 'active' | 'verified' | 'nearby';
const TABS: { key: Tab; label: string }[] = [
  { key: 'recommended', label: 'Recommended' },
  { key: 'search', label: 'Search' },
  { key: 'latest', label: 'Newest' },
  { key: 'active', label: 'Recently active' },
  { key: 'verified', label: 'Verified' },
  { key: 'nearby', label: 'Near me' },
];

interface Membership {
  plan: { name: string; group: string } | null;
  features: Record<string, number | boolean | string>;
  isPaid: boolean;
}

/** Explains the "profile not approved yet" and plan-limit errors instead of showing a bare message. */
export function MatchError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error instanceof ApiError && (error.code === 'PROFILE_NOT_ACTIVE' || error.code === 'NO_PROFILE')) {
    return (
      <Empty title="Matches open once your profile is approved" action={<Link href="/customer/profile" className="btn-primary">Go to my profile</Link>}>
        {error.message}
      </Empty>
    );
  }
  if (error instanceof ApiError && (error.code === 'PLAN_FEATURE' || error.code === 'PLAN_LIMIT')) {
    return (
      <Notice tone="warn">
        {error.message} <Link href="/customer/membership" className="font-semibold underline">See plans</Link>
      </Notice>
    );
  }
  return <ErrorNote error={error} onRetry={onRetry} />;
}

export function MatchesPage() {
  const [tab, setTab] = useState<Tab>('recommended');
  const membership = useApi<Membership>('/memberships/me');
  return (
    <>
      <PageHeader title="Matches" subtitle="Suggestions are based only on the preferences you and other members state. Photos and appearance are never used to rank anyone." />
      <div className="mb-6">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
      </div>
      {tab === 'recommended' && <Recommended />}
      {tab === 'search' && <Search advanced={!!membership.data?.features.advancedFilters} />}
      {(['latest', 'active', 'verified', 'nearby'] as Tab[]).includes(tab) && <QuickList key={tab} kind={tab} />}
    </>
  );
}

function QuickList({ kind }: { kind: Tab }) {
  const [page, setPage] = useState(1);
  const list = useApi<Page<MatchCard>>(`/matches/${kind}`, { page, pageSize: 12 });
  if (list.error) return <MatchError error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading />;
  if (!list.data.items.length) return <Empty title="No profiles here yet">Check back soon, or widen your search.</Empty>;
  return (
    <>
      <CardGrid>
        {list.data.items.map((p) => (
          <ProfileCard key={p.id} p={p} onChange={list.reload} />
        ))}
      </CardGrid>
      <Pagination page={page} totalPages={list.data.totalPages} onPage={setPage} />
    </>
  );
}

interface Recommendations {
  curated: (MatchCard & { recommendationId: string; source: string; note: string | null })[];
  algorithmic: MatchCard[];
  needsPreferences: boolean;
  explanation: string;
}

function Recommended() {
  const rec = useApi<Recommendations>('/matches/recommended');
  const toast = useToast();
  if (rec.error) return <MatchError error={rec.error} onRetry={rec.reload} />;
  if (!rec.data) return <Loading />;
  const { curated, algorithmic, needsPreferences, explanation } = rec.data;
  return (
    <div className="space-y-8">
      {needsPreferences && (
        <Notice tone="warn">
          Add your partner preferences to get recommendations. <Link href="/customer/profile" className="font-semibold underline">Edit preferences</Link>
        </Notice>
      )}
      {curated.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-xl text-wine">Picked for you by our matchmakers</h2>
          <CardGrid>
            {curated.map((p) => (
              <ProfileCard
                key={p.recommendationId}
                p={p}
                onChange={rec.reload}
                extra={
                  <div className="flex items-start justify-between gap-2 rounded-xl bg-gold-100/60 p-2 text-xs text-wine">
                    <span>{p.note || 'Suggested by our team'}</span>
                    <button
                      type="button"
                      aria-label="Dismiss suggestion"
                      className="shrink-0 text-ink-soft hover:text-danger"
                      onClick={async () => {
                        await api.post(`/matches/recommendations/${p.recommendationId}/dismiss`);
                        toast('Suggestion dismissed', 'info');
                        void rec.reload();
                      }}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                }
              />
            ))}
          </CardGrid>
        </section>
      )}
      <section>
        <h2 className="font-display text-xl text-wine">Based on your preferences</h2>
        <p className="mb-4 text-sm text-ink-soft">{explanation}</p>
        {algorithmic.length ? (
          <CardGrid>
            {algorithmic.map((p) => (
              <ProfileCard key={p.id} p={p} onChange={rec.reload} />
            ))}
          </CardGrid>
        ) : (
          <Empty title="No recommendations right now">New members join every day. Try the search tab or broaden your preferences.</Empty>
        )}
      </section>
    </div>
  );
}

type Filters = Record<string, string | boolean | number | undefined>;
const BASIC_DEFAULT: Filters = { sort: 'newest' };

interface SavedSearch {
  id: string;
  name: string;
  filters: Filters;
  notify: boolean;
  createdAt: string;
}

function Search({ advanced }: { advanced: boolean }) {
  const [draft, setDraft] = useState<Filters>(BASIC_DEFAULT);
  const [applied, setApplied] = useState<Filters>(BASIC_DEFAULT);
  const [page, setPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const saved = useApi<SavedSearch[]>('/matches/saved-searches');
  const results = useApi<Page<MatchCard> & { truncated?: boolean }>('/matches/search', { ...(stripEmpty(applied) as Record<string, string>), page, pageSize: 12 });
  const set = (k: string, v: string | boolean | undefined) => setDraft((d) => ({ ...d, [k]: v }));
  const v = (k: string) => (draft[k] as string | undefined) ?? '';
  const castes = castesFor(v('religionId'));
  const lockHint = advanced ? undefined : <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" /> Paid plans</span>;
  const sortOptions = PROFILE_SORTS.filter((o) => advanced || o.value !== 'compatibility');

  return (
    <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
      <form
        className="card h-fit space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(draft);
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Age from"><input className="input" type="number" min={18} max={80} value={v('ageMin')} onChange={(e) => set('ageMin', e.target.value)} /></Field>
          <Field label="to"><input className="input" type="number" min={18} max={80} value={v('ageMax')} onChange={(e) => set('ageMax', e.target.value)} /></Field>
        </div>
        <Field label="Religion">
          <Select value={v('religionId')} placeholder="Any" options={RELIGIONS.map((r) => ({ value: r.id, label: r.label }))} onChange={(x) => setDraft((d) => ({ ...d, religionId: x, casteId: '' }))} />
        </Field>
        {castes.length > 0 && (
          <Field label="Community"><Select value={v('casteId')} placeholder="Any" options={castes.map((c) => ({ value: c.id, label: c.label }))} onChange={(x) => set('casteId', x)} /></Field>
        )}
        <Field label="Mother tongue"><Select value={v('motherTongue')} placeholder="Any" options={MOTHER_TONGUES} onChange={(x) => set('motherTongue', x)} /></Field>
        <Field label="Marital status"><Select value={v('maritalStatus')} placeholder="Any" options={MARITAL_STATUSES} onChange={(x) => set('maritalStatus', x)} /></Field>
        <Field label="City"><input className="input" list="ve-search-cities" value={v('city')} onChange={(e) => set('city', e.target.value)} /></Field>
        <Field label="Profile code or keyword"><input className="input" value={v('q')} onChange={(e) => set('q', e.target.value)} placeholder="e.g. VE12345" /></Field>
        <Check checked={draft.hasPhoto === true} onChange={(x) => set('hasPhoto', x || undefined)}>With photo only</Check>

        <details className="rounded-xl border border-line p-3" open={advanced}>
          <summary className="cursor-pointer text-sm font-semibold text-wine">More filters {!advanced && <span className="ml-1 text-xs font-normal text-ink-soft">(paid plans)</span>}</summary>
          <fieldset disabled={!advanced} className="mt-3 space-y-3 disabled:opacity-60">
            <Field label="Education" hint={lockHint}><Select value={v('educationLevel')} placeholder="Any" options={EDUCATION_LEVELS} onChange={(x) => set('educationLevel', x)} /></Field>
            <Field label="Profession"><input className="input" value={v('profession')} onChange={(e) => set('profession', e.target.value)} /></Field>
            <Field label="Minimum income"><Select value={v('incomeBracket')} placeholder="Any" options={INCOME_BRACKETS} onChange={(x) => set('incomeBracket', x)} /></Field>
            <Field label="Food"><Select value={v('foodPreference')} placeholder="Any" options={FOOD_PREFERENCES} onChange={(x) => set('foodPreference', x)} /></Field>
            <Field label="Family type"><Select value={v('familyType')} placeholder="Any" options={FAMILY_TYPES} onChange={(x) => set('familyType', x)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Height from (cm)"><input className="input" type="number" value={v('heightMinCm')} onChange={(e) => set('heightMinCm', e.target.value)} /></Field>
              <Field label="to"><input className="input" type="number" value={v('heightMaxCm')} onChange={(e) => set('heightMaxCm', e.target.value)} /></Field>
            </div>
            <Field label="Nakshatra"><Select value={v('nakshatra')} placeholder="Any" options={asOptions(NAKSHATRAS)} onChange={(x) => set('nakshatra', x)} /></Field>
            <Field label="Rasi"><Select value={v('rasi')} placeholder="Any" options={asOptions(RASIS)} onChange={(x) => set('rasi', x)} /></Field>
            <div className="grid grid-cols-[1fr_90px] gap-3">
              <Field label="Within distance of"><Select value={v('radiusCity')} placeholder="Choose city" options={SERVICE_CITY_NAMES.map((c) => ({ value: c, label: c }))} onChange={(x) => set('radiusCity', x)} /></Field>
              <Field label="km"><input className="input" type="number" min={1} max={500} value={v('radiusKm')} onChange={(e) => set('radiusKm', e.target.value)} /></Field>
            </div>
            <Field label="Minimum compatibility %"><input className="input" type="number" min={0} max={100} value={v('minCompatibility')} onChange={(e) => set('minCompatibility', e.target.value)} /></Field>
            <Check checked={draft.verifiedOnly === true} onChange={(x) => set('verifiedOnly', x || undefined)}>Verified profiles only</Check>
          </fieldset>
          {!advanced && (
            <p className="mt-3 text-xs text-ink-soft">
              <Link href="/customer/membership" className="font-semibold text-burgundy underline">Upgrade</Link> to use these filters.
            </p>
          )}
        </details>
        <Field label="Sort by"><Select value={v('sort')} options={sortOptions} onChange={(x) => set('sort', x)} /></Field>
        <datalist id="ve-search-cities">
          {SERVICE_CITY_NAMES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <div className="flex gap-2">
          <button className="btn-primary flex-1">Search</button>
          <button type="button" className="btn-ghost" onClick={() => { setDraft(BASIC_DEFAULT); setApplied(BASIC_DEFAULT); setPage(1); }}>Reset</button>
        </div>
        <button type="button" className="btn-outline btn-sm w-full" onClick={() => setSaving(true)}>Save this search</button>
        {saved.data && saved.data.length > 0 && (
          <div className="border-t border-line pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Saved searches</p>
            <ul className="space-y-1">
              {saved.data.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                  <button type="button" className="text-left text-burgundy hover:underline" onClick={() => { const f = { ...BASIC_DEFAULT, ...s.filters }; setDraft(f); setApplied(f); setPage(1); }}>
                    {s.name}
                  </button>
                  <button type="button" aria-label={`Delete saved search ${s.name}`} className="text-ink-soft hover:text-danger" onClick={async () => { await api.del(`/matches/saved-searches/${s.id}`); void saved.reload(); }}>
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
      <div>
        {results.error ? (
          <MatchError error={results.error} onRetry={results.reload} />
        ) : !results.data ? (
          <Loading />
        ) : results.data.items.length === 0 ? (
          <Empty title="No profiles match these filters">Try removing a filter or widening the age range.</Empty>
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-soft">
              {results.data.total} {results.data.total === 1 ? 'profile' : 'profiles'}
              {results.data.truncated && ' (compatibility sorting looks at the most recent matching profiles)'}
            </p>
            <CardGrid>
              {results.data.items.map((p) => (
                <ProfileCard key={p.id} p={p} onChange={results.reload} />
              ))}
            </CardGrid>
            <Pagination page={page} totalPages={results.data.totalPages} onPage={setPage} />
          </>
        )}
      </div>
      <SaveSearchModal open={saving} onClose={() => setSaving(false)} filters={draft} onSaved={() => { setSaving(false); void saved.reload(); }} />
    </div>
  );
}

function SaveSearchModal({ open, onClose, filters, onSaved }: { open: boolean; onClose: () => void; filters: Filters; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [notify, setNotify] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal open={open} onClose={onClose} title="Save this search">
      <div className="space-y-4">
        <Field label="Name"><input className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={`Search ${fmtDate(new Date())}`} /></Field>
        <Check checked={notify} onChange={setNotify}>Tell me when new profiles match</Check>
        <ErrorNote error={error} />
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              const { sort, ...rest } = stripEmpty(filters);
              await api.post('/matches/saved-searches', { name: name.trim() || `Search ${fmtDate(new Date())}`, filters: { ...rest, sort }, notify });
              setName('');
              onSaved();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          {pending && <Spinner />} Save
        </button>
      </div>
    </Modal>
  );
}
