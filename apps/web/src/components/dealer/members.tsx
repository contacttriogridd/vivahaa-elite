'use client';

import { DEALER_REMINDER_REASONS, PROFILE_SECTION_TITLES, type DealerReminderReason } from '@vivahaa/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, ConfirmAction, DataTable, Empty, ErrorNote, Field, KeyValues, Loading, Modal, Notice, PageHeader, Pagination, Select, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';

type FeeStatus = 'PAID' | 'PENDING' | 'EXPIRED' | 'NOT_SUBSCRIBED';
interface Member {
  userId: string;
  name: string;
  joinedAt: string;
  accountStatus: string;
  profileCode: string | null;
  gender: string | null;
  age: number | null;
  city: string | null;
  profileStatus: string;
  plan: { code: string; name: string } | null;
  feeStatus: FeeStatus;
  planEndsAt: string | null;
  renewalDueSoon: boolean;
  readiness: { completionPct: number; missingSections: string[]; photoMissing: boolean; verificationPending: boolean };
}
interface MemberDetail extends Member {
  reminders: { id: string; reason: string; label: string; createdAt: string }[];
  suggestions: { id: string; createdAt: string; dismissed: boolean; note: string | null; score: number | null; profileCode: string; name: string; city: string | null }[];
}
interface Candidate {
  profileId: string;
  profileCode: string;
  name: string;
  age: number | null;
  city: string | null;
  score: number | null;
  limitedPreferences: boolean;
  alreadySuggested: boolean;
}

const FEE_OPTIONS = [
  { value: 'PAID', label: 'Paid' },
  { value: 'PENDING', label: 'Payment pending' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'NOT_SUBSCRIBED', label: 'Free plan' },
];
const FEE_TONE: Record<FeeStatus, 'good' | 'warn' | 'bad' | 'muted'> = { PAID: 'good', PENDING: 'warn', EXPIRED: 'bad', NOT_SUBSCRIBED: 'muted' };
const feeLabel = (f: FeeStatus) => FEE_OPTIONS.find((o) => o.value === f)?.label ?? f;

/** The reminders that apply to this member right now; mirrors the server's rule so we only offer valid ones. */
function applicableReminders(m: Member): DealerReminderReason[] {
  const out: DealerReminderReason[] = [];
  if (m.feeStatus !== 'PAID') out.push('FEE_DUE');
  if (m.feeStatus === 'PAID' && m.renewalDueSoon) out.push('RENEWAL_DUE');
  if (m.readiness.missingSections.length > 0) out.push('PROFILE_INCOMPLETE');
  if (m.readiness.photoMissing) out.push('PHOTO_MISSING');
  if (m.readiness.verificationPending) out.push('VERIFICATION_PENDING');
  return out;
}

export function MembersPage() {
  const [page, setPage] = useState(1);
  const [fee, setFee] = useState('');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = useApi<Page<Member>>('/dealer/members', { page, pageSize: 20, fee: fee || undefined, q: query || undefined });
  return (
    <>
      <PageHeader title="Members" subtitle="People who registered with your partner code. You see their plan and profile progress only; contact details, photos and messages stay private." />
      <div className="mb-4 flex flex-wrap gap-3">
        <input className="input max-w-xs" placeholder="Search by name or profile ID" aria-label="Search members" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select className="max-w-xs" aria-label="Fee status" value={fee} onChange={(v) => { setFee(v); setPage(1); }} options={FEE_OPTIONS} placeholder="All fee statuses" />
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(m) => m.userId}
          empty="No members match. Share your partner code so people can register with it."
          columns={[
            { header: 'Member', cell: (m) => <Link href={`/dealer/members/${m.userId}`} className="font-semibold text-burgundy hover:underline">{m.name}</Link> },
            { header: 'Profile', cell: (m) => (m.profileCode ? <span className="flex items-center gap-2">{m.profileCode} <StatusBadge status={m.profileStatus} /></span> : <span className="text-ink-soft">Not started</span>) },
            { header: 'City', cell: (m) => m.city ?? '—' },
            { header: 'Plan', cell: (m) => <span className="flex items-center gap-2">{m.plan?.name ?? 'Free'} <Badge tone={FEE_TONE[m.feeStatus]}>{feeLabel(m.feeStatus)}</Badge>{m.renewalDueSoon && <Badge tone="warn">Renewal due</Badge>}</span> },
            { header: 'Ready', cell: (m) => `${m.readiness.completionPct}%` },
            { header: 'Joined', cell: (m) => fmtDate(m.joinedAt) },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

function SuggestDialog({ member, onClose, onDone }: { member: MemberDetail; onClose: () => void; onDone: () => void }) {
  const list = useApi<Candidate[]>(`/dealer/members/${member.userId}/candidates`);
  const toast = useToast();
  const [notes, setNotes] = useState<Record<string, string>>({});
  return (
    <Modal open onClose={onClose} title={`Suggest a match to ${member.name}`} wide>
      <p className="mb-4 text-sm text-ink-soft">
        Candidates are other members you referred, on the same plan, with approved and visible profiles. They are ordered by how well their stated preferences fit each other. Photos and appearance are not used.
      </p>
      {list.error ? (
        <ErrorNote error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title="No eligible candidates">There are no other approved members on the same plan to suggest yet.</Empty>
      ) : (
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
          {list.data.map((c) => (
            <li key={c.profileId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <p className="font-semibold">{c.name} <span className="font-normal text-ink-soft">· {c.profileCode}</span></p>
                <p className="text-xs text-ink-soft">
                  {[c.age != null ? `${c.age} yrs` : null, c.city].filter(Boolean).join(' · ')}
                  {c.score != null ? ` · ${c.score}% preference fit${c.limitedPreferences ? ' (few preferences set)' : ''}` : ''}
                </p>
              </div>
              {c.alreadySuggested ? (
                <Badge>Already suggested</Badge>
              ) : (
                <div className="flex items-center gap-2">
                  <input className="input h-9 w-48 text-xs" maxLength={300} placeholder="Note (optional)" aria-label={`Note for ${c.profileCode}`} value={notes[c.profileId] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [c.profileId]: e.target.value }))} />
                  <ConfirmAction
                    label="Suggest"
                    className="btn-primary btn-sm"
                    title={`Suggest ${c.profileCode} to ${member.name}?`}
                    description={`${member.name} gets a notification with the profile ID. They decide whether to send an interest.`}
                    confirmLabel="Send suggestion"
                    onConfirm={async () => {
                      await api.post(`/dealer/members/${member.userId}/suggestions`, { profileId: c.profileId, note: notes[c.profileId]?.trim() || undefined });
                      toast('Suggestion sent');
                      onDone();
                    }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export function MemberDetailPage({ id }: { id: string }) {
  const m = useApi<MemberDetail>(`/dealer/members/${id}`);
  const toast = useToast();
  const [suggesting, setSuggesting] = useState(false);
  if (m.error) return <ErrorNote error={m.error} onRetry={m.reload} />;
  if (!m.data) return <Loading />;
  const d = m.data;
  const reminders = applicableReminders(d);
  return (
    <>
      <PageHeader
        eyebrow={d.profileCode ?? 'No profile yet'}
        title={d.name}
        subtitle={`Joined ${fmtDate(d.joinedAt)}`}
        actions={<Link href="/dealer/members" className="btn-ghost btn-sm">All members</Link>}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Membership and profile">
          <KeyValues
            items={[
              ['Plan', d.plan?.name ?? 'Free'],
              ['Fee status', <Badge key="f" tone={FEE_TONE[d.feeStatus]}>{feeLabel(d.feeStatus)}</Badge>],
              !!d.planEndsAt && [d.feeStatus === 'PAID' ? 'Renews / ends' : 'Ended', fmtDate(d.planEndsAt)],
              ['Profile status', <StatusBadge key="s" status={d.profileStatus} />],
              ['Readiness', `${d.readiness.completionPct}%`],
              ['Photo', d.readiness.photoMissing ? 'Missing' : 'Added'],
              ['Verification', d.readiness.verificationPending ? 'Pending' : 'Verified'],
              !!d.city && ['City', d.city],
              d.age != null && ['Age', d.age],
            ]}
          />
          {d.readiness.missingSections.length > 0 && (
            <p className="mt-3 text-sm text-ink-soft">Steps left: {d.readiness.missingSections.map((s) => PROFILE_SECTION_TITLES[s as keyof typeof PROFILE_SECTION_TITLES] ?? s).join(', ')}</p>
          )}
        </Card>
        <Card title="Send a reminder">
          <p className="mb-3 text-sm text-ink-soft">The member gets an in-app notification from you. Each reminder can be sent once every 24 hours.</p>
          {reminders.length === 0 ? (
            <Notice tone="good">Nothing to remind this member about right now.</Notice>
          ) : (
            <div className="flex flex-wrap gap-2">
              {reminders.map((r) => (
                <ConfirmAction
                  key={r}
                  label={DEALER_REMINDER_REASONS[r]}
                  title="Send this reminder?"
                  description={`${d.name} will be notified: "${DEALER_REMINDER_REASONS[r]}".`}
                  confirmLabel="Send"
                  onConfirm={async () => {
                    await api.post(`/dealer/members/${id}/reminders`, { reason: r });
                    toast('Reminder sent');
                    void m.reload();
                  }}
                />
              ))}
            </div>
          )}
          {d.reminders.length > 0 && (
            <ul className="mt-4 divide-y divide-line text-sm">
              {d.reminders.map((r) => (
                <li key={r.id} className="flex justify-between gap-2 py-2"><span>{r.label}</span><span className="text-xs text-ink-soft">{fmtDateTime(r.createdAt)}</span></li>
              ))}
            </ul>
          )}
        </Card>
        <Card
          title="Match suggestions"
          className="lg:col-span-2"
          actions={d.profileStatus === 'ACTIVE' && <button type="button" className="btn-primary btn-sm" onClick={() => setSuggesting(true)}>Suggest a match</button>}
        >
          {d.profileStatus !== 'ACTIVE' && <p className="mb-3 text-sm text-ink-soft">You can suggest matches once this member’s profile is approved.</p>}
          {d.suggestions.length === 0 ? (
            <p className="text-sm text-ink-soft">No suggestions sent yet.</p>
          ) : (
            <DataTable
              rows={d.suggestions}
              rowKey={(s) => s.id}
              columns={[
                { header: 'Profile', cell: (s) => `${s.name} · ${s.profileCode}` },
                { header: 'City', cell: (s) => s.city ?? '—' },
                { header: 'Fit', cell: (s) => (s.score != null ? `${s.score}%` : '—') },
                { header: 'Note', cell: (s) => s.note ?? '—' },
                { header: 'Sent', cell: (s) => fmtDate(s.createdAt) },
                { header: '', cell: (s) => (s.dismissed ? <Badge>Dismissed by member</Badge> : null) },
              ]}
            />
          )}
        </Card>
      </div>
      {suggesting && <SuggestDialog member={d} onClose={() => setSuggesting(false)} onDone={() => { setSuggesting(false); void m.reload(); }} />}
    </>
  );
}

interface CommissionRow {
  id: string;
  sourceType: string;
  baseAmount: number;
  ratePct: number;
  amount: number;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'CANCELLED';
  paidAt: string | null;
  createdAt: string;
  member: string;
  purpose: string;
}

export function CommissionsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const list = useApi<Page<CommissionRow> & { totals: Record<string, number> }>('/dealer/commissions', { page, pageSize: 20, status: status || undefined });
  const totals = list.data?.totals ?? {};
  const fmt = (n?: number) => (n ? `₹${n.toLocaleString('en-IN')}` : '₹0');
  return (
    <>
      <PageHeader title="Commissions" subtitle="Earned on payments made by members you referred, at the rate agreed with Vivahaa Elite. Our finance team approves and pays them." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-ink-soft">Pending approval</p><p className="text-2xl font-semibold text-wine">{fmt(totals.PENDING)}</p></div>
        <div className="card p-4"><p className="text-xs text-ink-soft">Approved, awaiting payout</p><p className="text-2xl font-semibold text-wine">{fmt(totals.APPROVED)}</p></div>
        <div className="card p-4"><p className="text-xs text-ink-soft">Paid</p><p className="text-2xl font-semibold text-wine">{fmt(totals.PAID)}</p></div>
      </div>
      <div className="mb-4">
        <Field label="Status" className="max-w-xs">
          <Select value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ value: 'PENDING', label: 'Pending' }, { value: 'APPROVED', label: 'Approved' }, { value: 'PAID', label: 'Paid' }, { value: 'CANCELLED', label: 'Cancelled' }]} placeholder="All" />
        </Field>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No commissions yet. They appear when members you referred make a payment."
          columns={[
            { header: 'Date', cell: (r) => fmtDate(r.createdAt) },
            { header: 'Member', cell: (r) => r.member },
            { header: 'For', cell: (r) => r.purpose.toLowerCase().replace(/_/g, ' ') },
            { header: 'Payment', cell: (r) => fmt(r.baseAmount) },
            { header: 'Rate', cell: (r) => `${r.ratePct}%` },
            { header: 'Commission', cell: (r) => <strong>{fmt(r.amount)}</strong> },
            { header: 'Status', cell: (r) => <span className="flex items-center gap-2"><StatusBadge status={r.status} />{r.paidAt && <span className="text-xs text-ink-soft">{fmtDate(r.paidAt)}</span>}</span> },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}
