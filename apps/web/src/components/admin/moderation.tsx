'use client';

import { DOCUMENT_TYPES, labelOf } from '@vivahaa/shared';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Badge, Card, Check, ConfirmAction, DataTable, Empty, ErrorNote, Field, Loading, Modal, Notice, PageHeader, Pagination, Select, StatusBadge, Tabs } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDate, fmtDateTime, label } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { DecisionButtons, FilterBar, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Tab = 'profiles' | 'photos' | 'verifications' | 'reports';
const TABS: Tab[] = ['profiles', 'photos', 'verifications', 'reports'];

const decideProfile = (id: string, action: string, reason?: string) => api.post(`/admin/moderation/profiles/${id}/decision`, { action, reason: reason || undefined });

function ProfilesQueue() {
  const f = useListFilters();
  const list = useApi<Page<any>>('/admin/moderation/profiles', f.params);
  const toast = useToast();
  return (
    <>
      <FilterBar f={f} statuses={opts(['CHANGES_REQUESTED', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'HIDDEN', 'DRAFT'])} placeholder="Profile ID or name" allLabel="Pending review" />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="Nothing waiting. New submissions appear here."
          columns={[
            { header: 'Profile', cell: (r) => <Link href={`/admin/moderation/profiles/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.profileCode}</Link> },
            { header: 'Name', cell: (r) => r.user.fullName },
            { header: 'City', cell: (r) => r.city ?? '—' },
            { header: 'Complete', cell: (r) => `${r.completionPct}%` },
            { header: 'Photos', cell: (r) => r._count.photos },
            { header: 'Contact verified', cell: (r) => [r.user.emailVerifiedAt && 'email', r.user.mobileVerifiedAt && 'mobile'].filter(Boolean).join(', ') || 'none' },
            { header: 'Reports', cell: (r) => (r._count.reportsReceived ? <Badge tone="bad">{r._count.reportsReceived}</Badge> : '0') },
            { header: 'Submitted', cell: (r) => (r.submittedAt ? fmtDateTime(r.submittedAt) : '—') },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              header: '',
              className: 'text-right',
              cell: (r) => (
                <div className="flex justify-end gap-2">
                  <Link href={`/admin/moderation/profiles/${r.id}`} className="btn-outline btn-sm">Review</Link>
                  {['PENDING_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'].includes(r.status) && (
                    <ConfirmAction label="Approve" className="btn-primary btn-sm" title={`Approve ${r.profileCode}?`} description="The profile becomes visible to matching members." confirmLabel="Approve" onConfirm={async () => { await decideProfile(r.id, 'APPROVE'); toast('Profile approved'); void list.reload(); }} />
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

function PhotosQueue() {
  const f = useListFilters('PENDING');
  const list = useApi<Page<any>>('/admin/moderation/photos', { page: f.page, pageSize: 24, status: f.status || undefined });
  const toast = useToast();
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['PENDING', 'APPROVED', 'REJECTED'])} />
        <p className="text-xs text-ink-soft">Check only that the photo is a genuine, appropriate photo of the member. Do not judge appearance.</p>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : list.data!.items.length === 0 ? (
        <Empty title="No photos here" />
      ) : (
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {list.data!.items.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-xl border border-line bg-ivory">
              <div className="aspect-[3/4] bg-champagne/40">{p.url && <img src={p.url} alt={`Photo uploaded by ${p.profile.profileCode}`} className="h-full w-full object-cover" />}</div>
              <div className="space-y-2 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <Link href={`/admin/moderation/profiles/${p.profile.id}`} className="font-semibold text-burgundy">{p.profile.profileCode}</Link>
                  <StatusBadge status={p.moderationStatus} />
                </div>
                <p className="text-ink-soft">{fmtDateTime(p.createdAt)}{p.isPrimary ? ' · main photo' : ''}</p>
                {p.rejectionReason && <p className="text-danger">{p.rejectionReason}</p>}
                {p.moderationStatus === 'PENDING' && (
                  <DecisionButtons
                    subject="this photo"
                    onApprove={async () => { await api.post(`/admin/moderation/photos/${p.id}/decision`, { decision: 'APPROVE' }); toast('Photo approved'); void list.reload(); }}
                    onReject={async (reason) => { await api.post(`/admin/moderation/photos/${p.id}/decision`, { decision: 'REJECT', reason }); toast('Photo rejected', 'info'); void list.reload(); }}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

const VERIFICATION_TYPES: Record<string, string> = { ID_DOCUMENT: 'Identity document', EDUCATION: 'Education', INCOME: 'Income', DIVORCE_DECREE: 'Divorce decree' };

function VerificationsQueue() {
  const f = useListFilters('PENDING');
  const list = useApi<Page<any>>('/admin/moderation/verifications', { page: f.page, pageSize: 20, status: f.status || undefined });
  const toast = useToast();
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['PENDING', 'APPROVED', 'REJECTED'])} />
        <p className="text-xs text-ink-soft">Approving an identity document gives the profile its “ID verified” badge. Document links expire after 10 minutes.</p>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No documents here."
          columns={[
            { header: 'Profile', cell: (r) => <Link href={`/admin/moderation/profiles/${r.profile.id}`} className="font-semibold text-burgundy hover:underline">{r.profile.profileCode}</Link> },
            { header: 'Name', cell: (r) => r.profile.user.fullName },
            { header: 'Type', cell: (r) => VERIFICATION_TYPES[r.type] ?? label(r.type) },
            { header: 'Document', cell: (r) => labelOf(DOCUMENT_TYPES, r.documentType) || label(r.documentType) },
            { header: 'File', cell: (r) => (r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="text-burgundy underline">Open</a> : '—') },
            { header: 'Uploaded', cell: (r) => fmtDate(r.createdAt) },
            { header: 'Status', cell: (r) => <span className="flex flex-col gap-1"><StatusBadge status={r.status} />{r.note && <span className="text-xs text-ink-soft">{r.note}</span>}</span> },
            {
              header: '',
              cell: (r) =>
                r.status === 'PENDING' && (
                  <DecisionButtons
                    subject="this document"
                    onApprove={async () => { await api.post(`/admin/moderation/verifications/${r.id}/decision`, { decision: 'APPROVE' }); toast('Document verified'); void list.reload(); }}
                    onReject={async (reason) => { await api.post(`/admin/moderation/verifications/${r.id}/decision`, { decision: 'REJECT', reason }); toast('Document rejected', 'info'); void list.reload(); }}
                  />
                ),
            },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

const REPORT_REASON_TEXT: Record<string, string> = {
  FAKE_PROFILE: 'Fake profile',
  INAPPROPRIATE_CONTENT: 'Inappropriate content',
  HARASSMENT: 'Harassment',
  SCAM: 'Scam or money request',
  ALREADY_MARRIED: 'Already married',
  OTHER: 'Other',
};

function ReportDecision({ report, onClose, onDone }: { report: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<'ACTION_TAKEN' | 'DISMISSED'>('ACTION_TAKEN');
  const [resolution, setResolution] = useState('');
  const [suspend, setSuspend] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={`Resolve report on ${report.reported.profileCode}`}>
      <div className="space-y-4">
        <Field label="Outcome">
          <Select value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: 'ACTION_TAKEN', label: 'Action taken' }, { value: 'DISMISSED', label: 'Dismissed (no breach found)' }]} />
        </Field>
        <Field label="Resolution" hint="Internal record of what you checked and decided.">
          <textarea className="input min-h-24" maxLength={1000} value={resolution} onChange={(e) => setResolution(e.target.value)} />
        </Field>
        {status === 'ACTION_TAKEN' && report.reported.status !== 'SUSPENDED' && (
          <Check checked={suspend} onChange={setSuspend}>Suspend the reported profile</Check>
        )}
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending || resolution.trim().length < 3}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await api.post(`/admin/moderation/reports/${report.id}/decision`, { status, resolution: resolution.trim(), suspendProfile: status === 'ACTION_TAKEN' && suspend });
              toast('Report resolved');
              onDone();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          Save decision
        </button>
      </div>
    </Modal>
  );
}

function ReportsQueue() {
  const f = useListFilters();
  const list = useApi<Page<any>>('/admin/moderation/reports', { page: f.page, pageSize: 20, status: f.status || undefined });
  const toast = useToast();
  const [resolving, setResolving] = useState<any>(null);
  return (
    <>
      <div className="mb-4">
        <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['OPEN', 'IN_REVIEW', 'ACTION_TAKEN', 'DISMISSED'])} placeholder="Open and in review" />
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No reports here."
          columns={[
            { header: 'Reported', cell: (r) => <span className="flex flex-col"><Link href={`/admin/moderation/profiles/${r.reported.id}`} className="font-semibold text-burgundy hover:underline">{r.reported.profileCode}</Link><span className="text-xs text-ink-soft">{r.reported._count.reportsReceived} report(s) in total</span></span> },
            { header: 'Reason', cell: (r) => REPORT_REASON_TEXT[r.reason] ?? label(r.reason) },
            { header: 'Details', cell: (r) => <span className="line-clamp-3 max-w-xs text-xs">{r.details ?? '—'}</span> },
            { header: 'By', cell: (r) => r.reporter?.profileCode ?? '—' },
            { header: 'When', cell: (r) => fmtDate(r.createdAt) },
            { header: 'Status', cell: (r) => <span className="flex flex-col gap-1"><StatusBadge status={r.status} />{r.resolution && <span className="text-xs text-ink-soft">{r.resolution}</span>}</span> },
            {
              header: '',
              cell: (r) =>
                ['OPEN', 'IN_REVIEW'].includes(r.status) && (
                  <div className="flex gap-2">
                    {r.status === 'OPEN' && (
                      <button type="button" className="btn-ghost btn-sm" onClick={async () => { try { await api.post(`/admin/moderation/reports/${r.id}/decision`, { status: 'IN_REVIEW' }); void list.reload(); } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'error'); } }}>Start review</button>
                    )}
                    <button type="button" className="btn-outline btn-sm" onClick={() => setResolving(r)}>Resolve</button>
                  </div>
                ),
            },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
      {resolving && <ReportDecision report={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); void list.reload(); }} />}
    </>
  );
}

export function ModerationPage({ initialTab }: { initialTab?: string | null }) {
  const [tab, setTab] = useState<Tab>(TABS.includes(initialTab as Tab) ? (initialTab as Tab) : 'profiles');
  const q = useApi<{ profiles: number; photos: number; verifications: number; reports: number }>('/admin/moderation/queue');
  const n = (k: Tab) => (q.data && q.data[k] ? ` (${q.data[k]})` : '');
  return (
    <>
      <PageHeader title="Moderation" subtitle="Every decision is recorded in the audit log with your name. Members see the reason you give when something is not approved." />
      <div className="mb-5">
        <Tabs
          tabs={[
            { key: 'profiles', label: `Profiles${n('profiles')}` },
            { key: 'photos', label: `Photos${n('photos')}` },
            { key: 'verifications', label: `Documents${n('verifications')}` },
            { key: 'reports', label: `Reports${n('reports')}` },
          ]}
          value={tab}
          onChange={(t) => { setTab(t); void q.reload(); }}
        />
      </div>
      {tab === 'profiles' && <ProfilesQueue />}
      {tab === 'photos' && <PhotosQueue />}
      {tab === 'verifications' && <VerificationsQueue />}
      {tab === 'reports' && <ReportsQueue />}
    </>
  );
}

// ── Single profile review ───────────────────────────────────────────────────

const HIDDEN_KEYS = new Set(['id', 'profileId', 'userId', 'createdAt', 'updatedAt', 'deletedAt', 'approvedById', 'searchVector', 'documentFileId', 'documentUrl']);
const words = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

const isEnum = (s: string) => /^[A-Z][A-Z0-9_]+$/.test(s);
function show(k: string, v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' && isEnum(x) ? label(x) : String(x))).join(', ');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (/At$|^dateOf/.test(k)) return fmtDate(v as string);
  const s = String(v);
  if (!isEnum(s)) return s;
  const l = label(s);
  return l.charAt(0).toUpperCase() + l.slice(1);
}

/** Shows every filled-in field of a profile section exactly as the member wrote it. */
function Facts({ obj }: { obj: Record<string, any> | null | undefined }) {
  const rows = obj
    ? Object.entries(obj).filter(([k, v]) => {
        if (HIDDEN_KEYS.has(k) || v === null || v === undefined || v === '') return false;
        if (Array.isArray(v)) return v.length > 0;
        return typeof v !== 'object';
      })
    : [];
  if (!rows.length) return <p className="text-sm text-ink-soft">Not filled in.</p>;
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[180px_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-soft">{words(k)}</dt>
          <dd className="whitespace-pre-line break-words">{show(k, v)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ProfileReview({ id }: { id: string }) {
  const p = useApi<any>(`/admin/moderation/profiles/${id}`);
  const toast = useToast();
  if (p.error) return <ErrorNote error={p.error} onRetry={p.reload} />;
  if (!p.data) return <Loading />;
  const d = p.data;
  const act = (action: string, okText: string) => async (reason?: string) => {
    await decideProfile(id, action, reason);
    toast(okText);
    void p.reload();
  };
  const { user, education, profession, family, lifestyle, horoscope, partnerPreference, privacy, photos, verifications, reportsReceived, ...core } = d;
  const actions: ReactNode[] = [];
  if (['PENDING_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'].includes(d.status)) actions.push(<ConfirmAction key="a" label="Approve" className="btn-primary btn-sm" title="Approve this profile?" description="It becomes visible to matching members and the member is notified." confirmLabel="Approve" onConfirm={() => act('APPROVE', 'Profile approved')()} />);
  if (['PENDING_REVIEW', 'ACTIVE'].includes(d.status)) actions.push(<ConfirmAction key="c" label="Request changes" title="Ask the member for changes?" reason="required" reasonLabel="What needs to change (shown to the member)" confirmLabel="Send request" onConfirm={(r) => act('REQUEST_CHANGES', 'Changes requested')(r)} />);
  if (['PENDING_REVIEW', 'CHANGES_REQUESTED'].includes(d.status)) actions.push(<ConfirmAction key="r" label="Reject" danger title="Reject this profile?" reason="required" reasonLabel="Reason (shown to the member)" confirmLabel="Reject" onConfirm={(r) => act('REJECT', 'Profile rejected')(r)} />);
  if (['ACTIVE', 'HIDDEN', 'PENDING_REVIEW'].includes(d.status)) actions.push(<ConfirmAction key="s" label="Suspend" danger title="Suspend this profile?" description="It is hidden from all members until reinstated." reason="required" reasonLabel="Reason (shown to the member)" confirmLabel="Suspend" onConfirm={(r) => act('SUSPEND', 'Profile suspended')(r)} />);
  if (d.status === 'SUSPENDED') actions.push(<ConfirmAction key="i" label="Reinstate" className="btn-primary btn-sm" title="Reinstate this profile?" confirmLabel="Reinstate" onConfirm={() => act('REINSTATE', 'Profile reinstated')()} />);
  return (
    <>
      <PageHeader
        eyebrow={d.profileCode}
        title={user.fullName}
        subtitle={`Account created ${fmtDate(user.createdAt)} · email ${user.emailVerifiedAt ? 'verified' : 'not verified'} · mobile ${user.mobileVerifiedAt ? 'verified' : 'not verified'}`}
        actions={<><StatusBadge status={d.status} />{actions}</>}
      />
      {d.reviewNote && <div className="mb-5"><Notice tone="warn">Last review note: {d.reviewNote}</Notice></div>}
      <Notice>Opening this page was recorded in the audit log. Decide on what the member wrote and uploaded; do not rank or judge people by appearance, caste or other personal attributes.</Notice>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card title="Basic details"><Facts obj={core} /></Card>
          <Card title="Education"><Facts obj={education} /></Card>
          <Card title="Profession"><Facts obj={profession} /></Card>
          <Card title="Family"><Facts obj={family} /></Card>
          <Card title="Lifestyle"><Facts obj={lifestyle} /></Card>
          <Card title="Horoscope">
            <Facts obj={horoscope} />
            {horoscope?.documentUrl && <a href={horoscope.documentUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-burgundy underline">Open uploaded chart</a>}
          </Card>
          <Card title="Partner preferences"><Facts obj={partnerPreference} /></Card>
        </div>
        <div className="space-y-6">
          <Card title="Photos">
            {photos.length === 0 ? (
              <p className="text-sm text-ink-soft">No photos uploaded.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3">
                {photos.map((ph: any) => (
                  <li key={ph.id} className="space-y-1">
                    <div className="aspect-[3/4] overflow-hidden rounded-lg bg-champagne/40">{ph.url && <img src={ph.url} alt="Member photo" className="h-full w-full object-cover" />}</div>
                    <div className="flex items-center justify-between text-xs"><StatusBadge status={ph.moderationStatus} />{ph.isPrimary && <span>Main</span>}</div>
                    {ph.moderationStatus === 'PENDING' && (
                      <DecisionButtons
                        subject="this photo"
                        onApprove={async () => { await api.post(`/admin/moderation/photos/${ph.id}/decision`, { decision: 'APPROVE' }); void p.reload(); }}
                        onReject={async (reason) => { await api.post(`/admin/moderation/photos/${ph.id}/decision`, { decision: 'REJECT', reason }); void p.reload(); }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Documents">
            {verifications.length === 0 ? (
              <p className="text-sm text-ink-soft">No documents uploaded.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {verifications.map((v: any) => (
                  <li key={v.id} className="space-y-1 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span>{VERIFICATION_TYPES[v.type] ?? label(v.type)} · {labelOf(DOCUMENT_TYPES, v.documentType) || v.documentType}</span>
                      <StatusBadge status={v.status} />
                    </div>
                    {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="text-xs text-burgundy underline">Open document</a>}
                    {v.status === 'PENDING' && (
                      <DecisionButtons
                        subject="this document"
                        onApprove={async () => { await api.post(`/admin/moderation/verifications/${v.id}/decision`, { decision: 'APPROVE' }); void p.reload(); }}
                        onReject={async (reason) => { await api.post(`/admin/moderation/verifications/${v.id}/decision`, { decision: 'REJECT', reason }); void p.reload(); }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Privacy settings"><Facts obj={privacy} /></Card>
          <Card title="Reports received">
            {reportsReceived.length === 0 ? (
              <p className="text-sm text-ink-soft">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {reportsReceived.map((r: any) => (
                  <li key={r.id} className="flex justify-between gap-2"><span>{REPORT_REASON_TEXT[r.reason] ?? r.reason}</span><StatusBadge status={r.status} /></li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
