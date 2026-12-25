'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Check, DataTable, ErrorNote, Field, KeyValues, Loading, PageHeader, Pagination, Select, StatusBadge, Tabs } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDateTime, label } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { FilterBar, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'AWAITING_USER', 'RESOLVED', 'CLOSED'] as const;
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
const PRIORITY_TONE: Record<string, 'muted' | 'info' | 'warn' | 'bad'> = { LOW: 'muted', NORMAL: 'info', HIGH: 'warn', URGENT: 'bad' };
const ROLE_NAME: Record<string, string> = { CUSTOMER: 'Member', VENDOR: 'Vendor', DEALER: 'Service partner', STAFF: 'Staff', SUPER_ADMIN: 'Super admin' };

function Tickets() {
  const f = useListFilters();
  const list = useApi<Page<any>>('/admin/support/tickets', f.params);
  return (
    <>
      <FilterBar f={f} statuses={opts(TICKET_STATUSES)} placeholder="Ticket number, subject or name" allLabel="Open, in progress or awaiting reply" />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No tickets here."
          columns={[
            { header: 'Ticket', cell: (r) => <Link href={`/admin/support/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.ticketNumber}</Link> },
            { header: 'Subject', cell: (r) => <span className="flex flex-col"><span>{r.subject}</span><span className="text-xs text-ink-soft">{label(r.category)} · {r._count.messages} message(s)</span></span> },
            { header: 'From', cell: (r) => <span className="flex flex-col"><span>{r.user.fullName}</span><span className="text-xs text-ink-soft">{ROLE_NAME[r.user.role] ?? r.user.role}</span></span> },
            { header: 'Priority', cell: (r) => <Badge tone={PRIORITY_TONE[r.priority] ?? 'muted'}>{label(r.priority)}</Badge> },
            { header: 'Assigned', cell: (r) => r.assignedTo?.fullName ?? <span className="text-ink-soft">Nobody</span> },
            { header: 'Last activity', cell: (r) => <span className="text-xs">{fmtDateTime(r.updatedAt)}</span> },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

function ContactMessages() {
  const f = useListFilters();
  const list = useApi<Page<any>>('/admin/support/contact-messages', { page: f.page, pageSize: 20, status: f.status || undefined });
  const toast = useToast();
  const setStatus = async (id: string, status: string) => {
    try {
      await api.patch(`/admin/support/contact-messages/${id}`, { status });
      toast(`Marked ${label(status)}`);
      void list.reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update', 'error');
    }
  };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['NEW', 'IN_PROGRESS', 'RESOLVED', 'SPAM'])} placeholder="New and in progress" />
        <p className="text-xs text-ink-soft">Messages from the public contact form. Reply from the support mailbox; these people may not have an account.</p>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : list.data!.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-soft">No messages here.</p>
      ) : (
        <ul className="space-y-3">
          {list.data!.items.map((m) => (
            <li key={m.id} className="rounded-xl border border-line bg-white p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{m.subject}</p>
                  <p className="text-xs text-ink-soft">
                    {m.name} · <a href={`mailto:${m.email}`} className="underline">{m.email}</a>{m.phone ? ` · ${m.phone}` : ''} · {fmtDateTime(m.createdAt)} · ref {m.id.slice(-8).toUpperCase()}
                  </p>
                </div>
                <StatusBadge status={m.status} />
              </div>
              <p className="mt-3 whitespace-pre-line">{m.message}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {m.status !== 'IN_PROGRESS' && m.status !== 'RESOLVED' && <button type="button" className="btn-outline btn-sm" onClick={() => setStatus(m.id, 'IN_PROGRESS')}>Mark in progress</button>}
                {m.status !== 'RESOLVED' && <button type="button" className="btn-primary btn-sm" onClick={() => setStatus(m.id, 'RESOLVED')}>Mark resolved</button>}
                {m.status !== 'SPAM' && <button type="button" className="btn-ghost btn-sm" onClick={() => setStatus(m.id, 'SPAM')}>Spam</button>}
                {(m.status === 'RESOLVED' || m.status === 'SPAM') && <button type="button" className="btn-ghost btn-sm" onClick={() => setStatus(m.id, 'NEW')}>Reopen</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

export function SupportAdmin({ initialTab }: { initialTab?: string | null }) {
  const [tab, setTab] = useState<'tickets' | 'contact'>(initialTab === 'contact' ? 'contact' : 'tickets');
  return (
    <>
      <PageHeader title="Support" subtitle="Requests from members, vendors and partners, plus public contact-form messages." />
      <div className="mb-5">
        <Tabs tabs={[{ key: 'tickets', label: 'Tickets' }, { key: 'contact', label: 'Contact form' }]} value={tab} onChange={setTab} />
      </div>
      {tab === 'tickets' ? <Tickets /> : <ContactMessages />}
    </>
  );
}

export function TicketAdminDetail({ id }: { id: string }) {
  const t = useApi<any>(`/admin/support/tickets/${id}`);
  const { me } = useSession();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (t.error) return <ErrorNote error={t.error} onRetry={t.reload} />;
  if (!t.data) return <Loading />;
  const d = t.data;
  const update = async (patch: Record<string, unknown>, ok: string) => {
    try {
      await api.patch(`/admin/support/tickets/${id}`, patch);
      toast(ok);
      void t.reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update', 'error');
    }
  };
  const send = async () => {
    setPending(true);
    setError(null);
    try {
      await api.post(`/admin/support/tickets/${id}/messages`, { body: body.trim(), isInternal: internal });
      setBody('');
      toast(internal ? 'Internal note added' : 'Reply sent');
      void t.reload();
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <PageHeader eyebrow={d.ticketNumber} title={d.subject} subtitle={`${label(d.category)} · opened ${fmtDateTime(d.createdAt)}`} actions={<StatusBadge status={d.status} />} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <ol className="space-y-3">
            {d.messages.map((m: any) => {
              const staff = m.author.role === 'STAFF' || m.author.role === 'SUPER_ADMIN';
              return (
                <li key={m.id} className={m.isInternal ? 'rounded-xl border border-dashed border-warning/60 bg-warning/5 p-4' : staff ? 'ml-8 rounded-xl border border-gold/40 bg-champagne/30 p-4' : 'mr-8 rounded-xl border border-line bg-white p-4'}>
                  <p className="text-xs text-ink-soft">
                    <strong className="text-charcoal">{m.author.fullName}</strong> · {staff ? 'Support team' : ROLE_NAME[m.author.role]} · {fmtDateTime(m.createdAt)}
                    {m.isInternal && <> · <Badge tone="warn">Internal note</Badge></>}
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm">{m.body}</p>
                </li>
              );
            })}
          </ol>
          <Card title="Reply">
            <div className="space-y-3">
              <Field label={internal ? 'Internal note (only staff can see this)' : 'Reply to the requester'}>
                <textarea className="input min-h-32" maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
              </Field>
              <Check checked={internal} onChange={setInternal}>Internal note: do not send to the requester</Check>
              {error ? <ErrorNote error={error} /> : null}
              <button type="button" className="btn-primary" disabled={pending || !body.trim()} onClick={send}>{internal ? 'Add note' : 'Send reply'}</button>
              {!internal && <p className="text-xs text-ink-soft">Sending a reply sets the ticket to “awaiting user” and notifies them.</p>}
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Requester">
            <KeyValues
              items={[
                ['Name', d.user.fullName],
                ['Type', ROLE_NAME[d.user.role] ?? d.user.role],
                ['Email', d.user.email ?? '—'],
                ['Mobile', d.user.mobile ?? '—'],
                ['Account', <StatusBadge key="s" status={d.user.status} />],
              ]}
            />
            {d.user.role === 'CUSTOMER' && <Link href={`/admin/customers/${d.user.id}`} className="mt-3 inline-block text-sm text-burgundy underline">Open member record</Link>}
          </Card>
          <Card title="Ticket">
            <div className="space-y-3">
              <Field label="Status">
                <Select value={d.status} onChange={(v) => update({ status: v }, 'Status updated')} options={opts(TICKET_STATUSES)} />
              </Field>
              <Field label="Priority">
                <Select value={d.priority} onChange={(v) => update({ priority: v }, 'Priority updated')} options={opts(PRIORITIES)} />
              </Field>
              <div className="text-sm">
                <p className="text-ink-soft">Assigned to</p>
                <p className="font-semibold">{d.assignedTo?.fullName ?? 'Nobody'}</p>
                <div className="mt-2 flex gap-2">
                  {me && d.assignedTo?.id !== me.id && <button type="button" className="btn-outline btn-sm" onClick={() => update({ assignedToId: me.id }, 'Assigned to you')}>Assign to me</button>}
                  {d.assignedTo && <button type="button" className="btn-ghost btn-sm" onClick={() => update({ assignedToId: null }, 'Unassigned')}>Unassign</button>}
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
