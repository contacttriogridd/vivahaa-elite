'use client';

import { useState } from 'react';
import { Badge, ConfirmAction, DataTable, ErrorNote, Field, Loading, Modal, Notice, PageHeader, Pagination, SampleTag, Select, StatusBadge, Tabs } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, download, type Page } from '@/lib/api';
import { fmtDateTime, label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { FilterBar, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Tab = 'payments' | 'commissions' | 'webhooks';
const PURPOSES: Record<string, string> = { SUBSCRIPTION: 'Membership', BOOKING_ADVANCE: 'Booking advance', BOOKING_BALANCE: 'Booking balance', ORDER: 'Partner order' };

/** Money already committed to refunds that have not failed or been rejected. */
export const refundedSoFar = (p: { refunds?: Array<{ amount: number; status: string }> }) =>
  (p.refunds ?? []).filter((r) => !['REJECTED', 'FAILED'].includes(r.status)).reduce((s, r) => s + r.amount, 0);

/** Sends a refund to Razorpay. The payment only shows as refunded once Razorpay confirms it. */
export function RefundDialog({ payment, onClose, onDone }: { payment: { id: string; amount: number; refunds?: Array<{ amount: number; status: string }> }; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const max = payment.amount - refundedSoFar(payment);
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const n = Number(amount);
  const valid = Number.isInteger(n) && n >= 1 && n <= max && reason.trim().length >= 5;
  return (
    <Modal open onClose={onClose} title="Refund payment">
      <div className="space-y-4">
        <p className="text-sm">Paid {rupees(payment.amount)}. Up to {rupees(max)} can still be refunded.</p>
        <Field label="Amount (₹)">
          <input className="input" type="number" min={1} max={max} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Reason" hint="At least 5 characters. Recorded in the audit log.">
          <textarea className="input min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Notice tone="warn">The refund is sent to Razorpay straight away and cannot be undone here. The member is notified once Razorpay confirms it.</Notice>
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={!valid || pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              const r = await api.post<{ status: string }>(`/admin/payments/${payment.id}/refunds`, { amount: n, reason: reason.trim() });
              toast(r.status === 'PROCESSED' ? 'Refund processed' : 'Refund sent to Razorpay; it will update when confirmed', r.status === 'PROCESSED' ? 'success' : 'info');
              onDone();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          Refund {Number.isFinite(n) && n > 0 ? rupees(n) : ''}
        </button>
      </div>
    </Modal>
  );
}

function PaymentsTab() {
  const f = useListFilters();
  const [purpose, setPurpose] = useState('');
  const list = useApi<Page<any> & { capturedTotal: number }>('/admin/payments', { ...f.params, purpose: purpose || undefined });
  const [refunding, setRefunding] = useState<any>(null);
  return (
    <>
      <FilterBar f={f} statuses={opts(['CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED'])} placeholder="Razorpay ID or member email">
        <Select className="max-w-[12rem]" aria-label="Purpose" value={purpose} onChange={(v) => { setPurpose(v); f.setPage(1); }} options={Object.entries(PURPOSES).map(([value, l]) => ({ value, label: l }))} placeholder="All purposes" />
      </FilterBar>
      {list.data && <p className="mb-3 text-sm">Captured in this view: <strong>{rupees(list.data.capturedTotal)}</strong> across {list.data.total} payment(s).</p>}
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No payments match."
          columns={[
            { header: 'When', cell: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
            { header: 'Member', cell: (r) => <span className="flex flex-col"><span>{r.user.fullName}</span><span className="text-xs text-ink-soft">{r.user.email}</span></span> },
            { header: 'For', cell: (r) => PURPOSES[r.purpose] ?? r.purpose },
            { header: 'Amount', cell: (r) => <span className="flex flex-col items-start gap-1"><strong>{rupees(r.amount)}</strong><SampleTag provider={r.provider} />{refundedSoFar(r) > 0 && <span className="text-xs text-danger">−{rupees(refundedSoFar(r))} refunded</span>}</span> },
            { header: 'Razorpay', cell: (r) => <span className="flex flex-col font-mono text-[11px]"><span>{r.providerOrderId}</span>{r.providerPaymentId && <span>{r.providerPaymentId}</span>}</span> },
            { header: 'Verified', cell: (r) => (r.verifiedAt ? <span className="text-xs">{label(r.verifiedVia)} · {fmtDateTime(r.verifiedAt)}</span> : <span className="text-xs text-ink-soft">—</span>) },
            { header: 'Status', cell: (r) => <span className="flex flex-col gap-1"><StatusBadge status={r.status} />{r.failureReason && <span className="text-xs text-danger">{r.failureReason}</span>}{r.refunds.some((x: any) => x.status === 'PROCESSING') && <Badge tone="warn">Refund processing</Badge>}</span> },
            {
              header: '',
              className: 'text-right',
              cell: (r) => (
                <div className="flex justify-end gap-2">
                  {r.invoice && (
                    <button type="button" className="btn-ghost btn-sm" onClick={() => download(`/payments/${r.id}/invoice.pdf`, `${r.invoice.invoiceNumber}.pdf`)}>Invoice</button>
                  )}
                  {r.provider === 'RAZORPAY' && (r.status === 'CAPTURED' || r.status === 'PARTIALLY_REFUNDED') && r.amount - refundedSoFar(r) > 0 && (
                    <button type="button" className="btn-outline btn-sm" onClick={() => setRefunding(r)}>Refund</button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
      {refunding && <RefundDialog payment={refunding} onClose={() => setRefunding(null)} onDone={() => { setRefunding(null); void list.reload(); }} />}
    </>
  );
}

function CommissionsTab() {
  const f = useListFilters();
  const list = useApi<Page<any>>('/admin/payments/commissions', { page: f.page, pageSize: 20, status: f.status || undefined });
  const toast = useToast();
  const move = async (id: string, status: 'APPROVED' | 'PAID' | 'CANCELLED', note?: string) => {
    await api.patch(`/admin/payments/commissions/${id}`, { status, note: note || undefined });
    toast(`Marked ${status.toLowerCase()}`);
    void list.reload();
  };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['PENDING', 'APPROVED', 'PAID', 'CANCELLED'])} placeholder="All statuses" />
        <p className="text-xs text-ink-soft">Commissions are recorded automatically from captured payments. Pay them out by bank transfer, then mark them paid here.</p>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No commissions."
          columns={[
            { header: 'When', cell: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
            { header: 'Business', cell: (r) => <span className="flex flex-col"><span>{r.business.businessName}</span><span className="text-xs text-ink-soft">{r.business.code} · {r.business.type === 'DEALER' ? 'partner' : 'vendor'}</span></span> },
            { header: 'Source', cell: (r) => (r.sourceType === 'MEMBERSHIP' ? 'Referred membership' : 'Booking payment') },
            { header: 'Base', cell: (r) => rupees(r.baseAmount) },
            { header: 'Rate', cell: (r) => `${Number(r.ratePct)}%` },
            { header: 'Commission', cell: (r) => <strong>{rupees(r.amount)}</strong> },
            { header: 'Status', cell: (r) => <span className="flex flex-col gap-1"><StatusBadge status={r.status} />{r.paidAt && <span className="text-xs text-ink-soft">{fmtDateTime(r.paidAt)}</span>}</span> },
            {
              header: '',
              className: 'text-right',
              cell: (r) => (
                <div className="flex justify-end gap-2">
                  {r.status === 'PENDING' && <ConfirmAction label="Approve" className="btn-primary btn-sm" title="Approve this commission?" confirmLabel="Approve" onConfirm={() => move(r.id, 'APPROVED')} />}
                  {r.status === 'APPROVED' && <ConfirmAction label="Mark paid" className="btn-primary btn-sm" title="Mark as paid?" description="Only after the money has actually been transferred." reason="optional" reasonLabel="Transfer reference" confirmLabel="Mark paid" onConfirm={(note) => move(r.id, 'PAID', note)} />}
                  {(r.status === 'PENDING' || r.status === 'APPROVED') && <ConfirmAction label="Cancel" danger title="Cancel this commission?" reason="required" reasonLabel="Reason" confirmLabel="Cancel commission" onConfirm={(note) => move(r.id, 'CANCELLED', note)} />}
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

function WebhooksTab() {
  const [page, setPage] = useState(1);
  const list = useApi<Page<any>>('/admin/payments/webhooks', { page, pageSize: 30 });
  return (
    <>
      <p className="mb-4 text-xs text-ink-soft">Every Razorpay webhook received, stored once by event ID. An error here means the event was received but could not be applied; Razorpay retries automatically.</p>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No webhooks received yet."
          columns={[
            { header: 'Received', cell: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
            { header: 'Event', cell: (r) => <code className="text-xs">{r.eventType}</code> },
            { header: 'Event ID', cell: (r) => <code className="text-[11px]">{r.eventId}</code> },
            { header: 'Result', cell: (r) => (r.error ? <span className="text-xs text-danger">{r.error}</span> : r.processedAt ? <Badge tone="good">Applied</Badge> : <Badge tone="warn">Pending</Badge>) },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

export function PaymentsAdmin({ initialTab }: { initialTab?: string | null }) {
  const [tab, setTab] = useState<Tab>(initialTab === 'commissions' || initialTab === 'webhooks' ? initialTab : 'payments');
  return (
    <>
      <PageHeader title="Payments" subtitle="Payments are marked captured only after the server verifies them with Razorpay, never from the browser alone." />
      <div className="mb-5">
        <Tabs tabs={[{ key: 'payments', label: 'Payments' }, { key: 'commissions', label: 'Commissions' }, { key: 'webhooks', label: 'Webhook log' }]} value={tab} onChange={setTab} />
      </div>
      {tab === 'payments' && <PaymentsTab />}
      {tab === 'commissions' && <CommissionsTab />}
      {tab === 'webhooks' && <WebhooksTab />}
    </>
  );
}
