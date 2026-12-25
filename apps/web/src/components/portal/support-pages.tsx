'use client';

import { SUPPORT_CATEGORIES, supportTicketSchema } from '@vivahaa/shared';
import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction, DataTable, ErrorNote, Field, Loading, Modal, PageHeader, Pagination, Select, Spinner, StatusBadge, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDateTime, label } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';

interface Ticket {
  id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
}
interface TicketDetail extends Ticket {
  messages: { id: string; body: string; createdAt: string; fromSupport: boolean; author: string }[];
}

const CATEGORY_OPTIONS = SUPPORT_CATEGORIES.map((c) => ({ value: c, label: label(c) }));

export function SupportList({ base }: { base: string }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const list = useApi<Page<Ticket>>('/support/tickets', { page, pageSize: 20 });
  const router = useRouter();
  return (
    <>
      <PageHeader title={t.portal.support} subtitle="Questions about your account, payments, bookings or safety. Safety reports are handled first." actions={<button type="button" className="btn-primary" onClick={() => setCreating(true)}>New request</button>} />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {list.loading && !list.data ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="You have not raised any requests."
          columns={[
            { header: 'Request', cell: (r) => <Link className="font-semibold text-burgundy hover:underline" href={`${base}/${r.id}`}>{r.ticketNumber}</Link> },
            { header: 'Subject', cell: (r) => r.subject },
            { header: 'Category', cell: (r) => label(r.category) },
            { header: t.common.status, cell: (r) => <StatusBadge status={r.status} /> },
            { header: 'Updated', cell: (r) => fmtDateTime(r.updatedAt) },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
      <Modal open={creating} onClose={() => setCreating(false)} title="New support request">
        <NewTicketForm onCreated={(id) => router.push(`${base}/${id}`)} />
      </Modal>
    </>
  );
}

function NewTicketForm({ onCreated }: { onCreated: (id: string) => void }) {
  const f = useForm({ category: 'ACCOUNT', subject: '', message: '' }, supportTicketSchema);
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await f.submit((v) => api.post<{ id: string }>('/support/tickets', v));
        if (r) onCreated(r.id);
      }}
    >
      <Field label="Topic" error={f.errors.category}>
        <Select value={f.values.category} onChange={(v) => f.set('category', v)} options={CATEGORY_OPTIONS} />
      </Field>
      {f.values.category === 'SAFETY' && <p className="rounded-xl bg-danger/5 px-3 py-2 text-xs text-danger">If you are in immediate danger, contact the police (dial 112) first.</p>}
      <Field label="Subject" error={f.errors.subject} required>
        <input className="input" value={f.values.subject} onChange={(e) => f.set('subject', e.target.value)} />
      </Field>
      <Field label="Details" error={f.errors.message} required>
        <textarea className="input min-h-32" value={f.values.message} onChange={(e) => f.set('message', e.target.value)} />
      </Field>
      {f.formError && <ErrorNote error={f.formError} />}
      <button className="btn-primary w-full" disabled={f.pending}>
        {f.pending && <Spinner />} Send request
      </button>
    </form>
  );
}

export function SupportDetail({ id, base }: { id: string; base: string }) {
  const ticket = useApi<TicketDetail>(`/support/tickets/${id}`);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const toast = useToast();
  if (ticket.error) return <ErrorNote error={ticket.error} onRetry={ticket.reload} />;
  if (!ticket.data) return <Loading />;
  const tk = ticket.data;
  const closed = tk.status === 'CLOSED' || tk.status === 'RESOLVED';
  return (
    <>
      <PageHeader
        eyebrow={tk.ticketNumber}
        title={tk.subject}
        subtitle={<>{label(tk.category)} · opened {fmtDateTime(tk.createdAt)}</>}
        actions={
          <>
            <Link href={base} className="btn-ghost btn-sm">All requests</Link>
            {!closed && (
              <ConfirmAction label="Close request" title="Close this request?" description="Close it if your question has been answered. You can raise a new request at any time." onConfirm={async () => { await api.post(`/support/tickets/${id}/close`); toast('Request closed'); void ticket.reload(); }} />
            )}
          </>
        }
      />
      <div className="mb-4"><StatusBadge status={tk.status} /></div>
      <ol className="space-y-3">
        {tk.messages.map((m) => (
          <li key={m.id} className={clsx('max-w-[85%] rounded-2xl px-4 py-3 text-sm', m.fromSupport ? 'bg-white shadow-soft' : 'ml-auto bg-burgundy-50')}>
            <p className="mb-1 text-xs font-semibold text-gold-600">{m.author}</p>
            <p className="whitespace-pre-line">{m.body}</p>
            <p className="mt-1 text-right text-[0.7rem] text-ink-soft">{fmtDateTime(m.createdAt)}</p>
          </li>
        ))}
      </ol>
      {!closed && (
        <form
          className="card mt-6 space-y-3 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reply.trim()) return;
            setSending(true);
            setError(null);
            try {
              await api.post(`/support/tickets/${id}/messages`, { body: reply.trim() });
              setReply('');
              void ticket.reload();
            } catch (err) {
              setError(err);
            } finally {
              setSending(false);
            }
          }}
        >
          <label className="label" htmlFor="reply">Add a reply</label>
          <textarea id="reply" className="input min-h-24" value={reply} onChange={(e) => setReply(e.target.value)} />
          <ErrorNote error={error} />
          <button className="btn-primary" disabled={sending || !reply.trim()}>
            {sending && <Spinner />} Send
          </button>
        </form>
      )}
    </>
  );
}
