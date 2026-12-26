'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, ConfirmAction, DataTable, ErrorNote, Field, KeyValues, Loading, Modal, Notice, PageHeader, Pagination, PaymentAmount, Select, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDate, fmtDateTime, label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { FilterBar, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

const USER_STATUSES = opts(['ACTIVE', 'SUSPENDED', 'DEACTIVATED', 'DELETION_REQUESTED']);
const PROFILE_STATUSES = opts(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'CHANGES_REQUESTED', 'REJECTED', 'HIDDEN', 'SUSPENDED']);

export function CustomersList() {
  const f = useListFilters();
  const [profileStatus, setProfileStatus] = useState('');
  const list = useApi<Page<any>>('/admin/customers', { ...f.params, profileStatus: profileStatus || undefined });
  return (
    <>
      <PageHeader title="Customers" subtitle="Search by name, email, mobile or profile ID. Opening a record is written to the audit log." />
      <FilterBar f={f} statuses={USER_STATUSES} placeholder="Search customers" allLabel="Any account status">
        <Select className="max-w-xs" aria-label="Profile status" value={profileStatus} onChange={(v) => { setProfileStatus(v); f.setPage(1); }} options={PROFILE_STATUSES} placeholder="Any profile status" />
      </FilterBar>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No customers match."
          columns={[
            { header: 'Name', cell: (r) => <Link href={`/admin/customers/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.fullName}</Link> },
            { header: 'Email', cell: (r) => <span className="text-xs">{r.email}{!r.emailVerifiedAt && <span className="ml-1 text-warning">(unverified)</span>}</span> },
            { header: 'Profile', cell: (r) => (r.profile ? <span className="flex items-center gap-2">{r.profile.profileCode} <StatusBadge status={r.profile.status} /></span> : '—') },
            { header: 'Plan', cell: (r) => r.plan?.name ?? 'Free' },
            { header: 'Partner', cell: (r) => r.referredByDealer?.code ?? '—' },
            { header: 'Account', cell: (r) => <StatusBadge status={r.status} /> },
            { header: 'Joined', cell: (r) => fmtDate(r.createdAt) },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

function GrantMembership({ userId, onDone }: { userId: string; onDone: () => void }) {
  const plans = useApi<any[]>('/admin/memberships/plans');
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [planCode, setPlanCode] = useState('');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <>
      <button type="button" className="btn-outline btn-sm" onClick={() => setOpen(true)}>Grant membership</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Grant a membership">
        <div className="space-y-4">
          <Notice>Use this for payments received outside the website or for goodwill. It is recorded in the audit log with your reason. It replaces any active membership.</Notice>
          <Field label="Plan">
            <Select value={planCode} onChange={setPlanCode} options={(plans.data ?? []).filter((p) => p.group !== 'FREE').map((p) => ({ value: p.code, label: `${p.name} (${p.durationDays} days)` }))} placeholder="Choose a plan" />
          </Field>
          <Field label="Duration in days" hint="Leave blank to use the plan's duration.">
            <input className="input" type="number" min={1} max={3650} value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
          <Field label="Reason" hint="For example the offline receipt number.">
            <textarea className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error ? <ErrorNote error={error} /> : null}
          <button
            type="button"
            className="btn-primary w-full"
            disabled={pending || !planCode || reason.trim().length < 5}
            onClick={async () => {
              setPending(true);
              setError(null);
              try {
                await api.post('/admin/memberships/subscriptions/grant', { userId, planCode, durationDays: days ? Number(days) : undefined, reason: reason.trim() });
                toast('Membership granted');
                setOpen(false);
                onDone();
              } catch (e) {
                setError(e);
              } finally {
                setPending(false);
              }
            }}
          >
            Grant
          </button>
        </div>
      </Modal>
    </>
  );
}

export function CustomerDetail({ id }: { id: string }) {
  const c = useApi<any>(`/admin/customers/${id}`);
  const { can } = useSession();
  const toast = useToast();
  if (c.error) return <ErrorNote error={c.error} onRetry={c.reload} />;
  if (!c.data) return <Loading />;
  const d = c.data;
  return (
    <>
      <PageHeader
        eyebrow={d.profile?.profileCode ?? 'No profile'}
        title={d.fullName}
        subtitle={`Joined ${fmtDate(d.createdAt)} · last sign-in ${d.lastLoginAt ? fmtDateTime(d.lastLoginAt) : 'never'}`}
        actions={
          <>
            <StatusBadge status={d.status} />
            {can('MEMBERSHIPS') && <GrantMembership userId={d.id} onDone={c.reload} />}
            {d.status === 'ACTIVE' && (
              <ConfirmAction label="Suspend account" danger title={`Suspend ${d.fullName}?`} description="They are signed out everywhere and cannot sign in until reactivated." reason="required" confirmLabel="Suspend" onConfirm={async (reason) => { await api.post(`/admin/customers/${id}/suspend`, { reason }); toast('Account suspended', 'info'); void c.reload(); }} />
            )}
            {d.status === 'SUSPENDED' && (
              <ConfirmAction label="Reactivate" className="btn-primary btn-sm" title={`Reactivate ${d.fullName}?`} reason="required" confirmLabel="Reactivate" onConfirm={async (reason) => { await api.post(`/admin/customers/${id}/activate`, { reason }); toast('Account reactivated'); void c.reload(); }} />
            )}
          </>
        }
      />
      {d.suspendedReason && <div className="mb-5"><Notice tone="warn">Suspended: {d.suspendedReason}</Notice></div>}
      {d.deletionRequestedAt && <div className="mb-5"><Notice tone="warn">Deletion requested on {fmtDate(d.deletionRequestedAt)}.</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <KeyValues
            items={[
              ['Email', `${d.email}${d.emailVerifiedAt ? ' (verified)' : ' (not verified)'}`],
              ['Mobile', d.mobile ? `${d.mobile}${d.mobileVerifiedAt ? ' (verified)' : ''}` : '—'],
              ['Language', d.preferredLanguage === 'ta' ? 'Tamil' : 'English'],
              ['Linked sign-in providers', d.oauthAccounts.length ? d.oauthAccounts.map((o: any) => label(o.provider)).join(', ') : 'None'],
              ['Active sessions', d.activeSessions],
              d.referredByDealer && ['Partner', `${d.referredByDealer.businessName} (${d.referredByDealer.code})`],
            ]}
          />
        </Card>
        <Card title="Profile" actions={d.profile && can('PROFILE_MODERATION') && <Link href={`/admin/moderation/profiles/${d.profile.id}`} className="text-sm font-semibold text-burgundy">Open in moderation</Link>}>
          {d.profile ? (
            <KeyValues
              items={[
                ['Profile ID', d.profile.profileCode],
                ['Status', <StatusBadge key="s" status={d.profile.status} />],
                ['Completion', `${d.profile.completionPct}%`],
                ['ID verified', d.profile.isVerified ? 'Yes' : 'No'],
                ['City', d.profile.city ?? '—'],
                d.profile.submittedAt && ['Submitted', fmtDateTime(d.profile.submittedAt)],
                d.profile.approvedAt && ['Approved', fmtDateTime(d.profile.approvedAt)],
                d.profile.reviewNote && ['Review note', d.profile.reviewNote],
                ['Reports received', d.reportsReceived],
                ['Reports made', d.reportsMade],
              ]}
            />
          ) : (
            <p className="text-sm text-ink-soft">No matrimony profile yet.</p>
          )}
        </Card>
        <Card title="Memberships">
          <DataTable
            rows={d.subscriptions}
            rowKey={(s: any) => s.id}
            empty="No memberships."
            columns={[
              { header: 'Plan', cell: (s: any) => s.plan.name },
              { header: 'Status', cell: (s: any) => <StatusBadge status={s.status} /> },
              { header: 'Paid', cell: (s: any) => (s.amount ? rupees(s.amount) : <Badge>Granted</Badge>) },
              { header: 'Ends', cell: (s: any) => fmtDate(s.endsAt) },
            ]}
          />
        </Card>
        <Card title="Payments">
          <DataTable
            rows={d.payments}
            rowKey={(p: any) => p.id}
            empty="No payments."
            columns={[
              { header: 'Date', cell: (p: any) => fmtDate(p.createdAt) },
              { header: 'For', cell: (p: any) => label(p.purpose) },
              { header: 'Amount', cell: (p: any) => <PaymentAmount amount={p.amount} provider={p.provider} /> },
              { header: 'Status', cell: (p: any) => <StatusBadge status={p.status} /> },
            ]}
          />
        </Card>
        <Card title="Consent history">
          <DataTable
            rows={d.consents}
            rowKey={(x: any) => `${x.type}-${x.createdAt}`}
            empty="No consent records."
            columns={[
              { header: 'Type', cell: (x: any) => label(x.type) },
              { header: 'Given', cell: (x: any) => (x.granted ? 'Yes' : 'Withdrawn') },
              { header: 'Version', cell: (x: any) => x.version },
              { header: 'When', cell: (x: any) => fmtDateTime(x.createdAt) },
            ]}
          />
        </Card>
        <Card title="Recent sign-in attempts">
          <DataTable
            rows={d.recentLogins}
            rowKey={(x: any) => x.createdAt}
            empty="No sign-in attempts recorded."
            columns={[
              { header: 'When', cell: (x: any) => fmtDateTime(x.createdAt) },
              { header: 'Result', cell: (x: any) => (x.success ? <Badge tone="good">Success</Badge> : <Badge tone="bad">{label(x.reason ?? 'FAILED')}</Badge>) },
              { header: 'IP', cell: (x: any) => <span className="text-xs">{x.ip ?? '—'}</span> },
            ]}
          />
        </Card>
      </div>
      <p className="mt-6 text-xs text-ink-soft">Private messages are not available to staff.</p>
    </>
  );
}
