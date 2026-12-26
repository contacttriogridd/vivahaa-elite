'use client';

import { BOOKING_STATUSES } from '@vivahaa/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Card, ConfirmAction, DataTable, ErrorNote, KeyValues, Loading, Notice, PageHeader, Pagination, PaymentAmount, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { BookingProgress } from '@/components/market/workflow';
import { api, type Page } from '@/lib/api';
import { fmtDateTime, fmtDay, label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { FilterBar, opts, useListFilters } from './common';
import { RefundDialog, refundedSoFar } from './payments';

/* eslint-disable @typescript-eslint/no-explicit-any */

export function BookingsAdmin({ initialStatus, businessId }: { initialStatus?: string | null; businessId?: string | null }) {
  const f = useListFilters(initialStatus && (BOOKING_STATUSES as readonly string[]).includes(initialStatus) ? initialStatus : '');
  const list = useApi<Page<any>>('/admin/bookings', { ...f.params, businessId: businessId || undefined });
  return (
    <>
      <PageHeader title="Bookings" subtitle="Every vendor booking across the platform. Vendors and customers run their own bookings; step in only when something has gone wrong." />
      {businessId && <div className="mb-4"><Notice>Showing one business only. <Link href="/admin/bookings" className="font-semibold underline">Show all</Link></Notice></div>}
      <FilterBar f={f} statuses={opts(BOOKING_STATUSES)} placeholder="Booking number, business or customer" />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No bookings match."
          columns={[
            { header: 'Booking', cell: (r) => <Link href={`/admin/bookings/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.bookingNumber}</Link> },
            { header: 'Event date', cell: (r) => fmtDay(r.eventDate) },
            { header: 'Business', cell: (r) => <Link href={`/admin/vendors/${r.business.id}`} className="hover:underline">{r.business.businessName}</Link> },
            { header: 'Customer', cell: (r) => r.customer.fullName },
            { header: 'Total', cell: (r) => rupees(r.totalAmount) },
            { header: 'Paid', cell: (r) => rupees(r.paidAmount) },
            { header: 'Status', cell: (r) => <span className="flex flex-col gap-1"><StatusBadge status={r.status} />{r.cancellationReason && <span className="line-clamp-2 max-w-[14rem] text-xs text-ink-soft">{r.cancellationReason}</span>}</span> },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

const CANCELLABLE = ['ENQUIRY_RECEIVED', 'RESPONSE_PENDING', 'QUOTATION_SENT', 'NEGOTIATION', 'AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'];

export function BookingAdminDetail({ id }: { id: string }) {
  const b = useApi<any>(`/admin/bookings/${id}`);
  const toast = useToast();
  const { can } = useSession();
  const [refunding, setRefunding] = useState<any>(null);
  if (b.error) return <ErrorNote error={b.error} onRetry={b.reload} />;
  if (!b.data) return <Loading />;
  const d = b.data;
  const refundable = d.payments.filter((p: any) => p.provider === 'RAZORPAY' && (p.status === 'CAPTURED' || p.status === 'PARTIALLY_REFUNDED') && p.amount - refundedSoFar(p) > 0);
  return (
    <>
      <PageHeader eyebrow={d.bookingNumber} title={`${d.business.businessName} for ${d.customer.fullName}`} subtitle={`Event on ${fmtDay(d.eventDate)} · created ${fmtDateTime(d.createdAt)}`} actions={<StatusBadge status={d.status} />} />
      <div className="mb-6"><BookingProgress status={d.status} /></div>
      {d.cancellationReason && <div className="mb-5"><Notice tone="warn">Cancelled: {d.cancellationReason}</Notice></div>}
      {d.status === 'REFUND_PENDING' && (
        <div className="mb-5">
          <Notice tone="warn">
            This booking was cancelled after a payment. Decide the refund under the vendor&apos;s terms and the refund policy: refund the payment below{can('PAYMENTS') ? '' : ' (needs payments access)'}, or close the request without a refund. A full refund moves the booking to Refunded automatically.
          </Notice>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card title="Summary">
            <KeyValues
              items={[
                ['Total', rupees(d.totalAmount)],
                ['Advance', rupees(d.advanceAmount)],
                ['Paid', rupees(d.paidAmount)],
                !!d.quotation && ['Quotation', `${d.quotation.quotationNumber} (revision ${d.quotation.revision}, ${label(d.quotation.status)})`],
              ]}
            />
            {d.items.length > 0 && (
              <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
                {d.items.map((i: any) => (
                  <li key={i.id} className="flex justify-between gap-3"><span>{i.description} × {Number(i.quantity)}</span><span>{rupees(i.lineTotal)}</span></li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="History">
            <ol className="space-y-2 text-sm">
              {d.history.map((h: any) => (
                <li key={h.id} className="flex gap-3">
                  <span className="w-40 shrink-0 text-xs text-ink-soft">{fmtDateTime(h.createdAt)}</span>
                  <span><StatusBadge status={h.toStatus} /> {h.note && <span className="text-ink-soft">{h.note}</span>}</span>
                </li>
              ))}
            </ol>
          </Card>
          <Card title="Payments">
            {d.payments.length === 0 ? (
              <p className="text-sm text-ink-soft">No payments through the platform.</p>
            ) : (
              <DataTable
                rows={d.payments}
                rowKey={(r: any) => r.id}
                columns={[
                  { header: 'Date', cell: (r: any) => fmtDateTime(r.createdAt) },
                  { header: 'For', cell: (r: any) => label(r.purpose) },
                  { header: 'Amount', cell: (r: any) => <PaymentAmount amount={r.amount} provider={r.provider} /> },
                  { header: 'Refunded', cell: (r: any) => (refundedSoFar(r) ? rupees(refundedSoFar(r)) : '—') },
                  { header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
                  {
                    header: '',
                    cell: (r: any) =>
                      can('PAYMENTS') && refundable.some((p: any) => p.id === r.id) && (
                        <button type="button" className="btn-outline btn-sm" onClick={() => setRefunding(r)}>Refund</button>
                      ),
                  },
                ]}
              />
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Business">
            <KeyValues items={[['Name', <Link key="n" href={`/admin/vendors/${d.business.id}`} className="text-burgundy underline">{d.business.businessName}</Link>], ['Phone', d.business.phone], ['City', d.business.city]]} />
          </Card>
          <Card title="Customer">
            <KeyValues items={[['Name', d.customer.fullName], ['Email', d.customer.email ?? '—'], ['Mobile', d.customer.mobile ?? '—']]} />
          </Card>
          <Card title="Staff actions">
            <div className="flex flex-col gap-2">
              {CANCELLABLE.includes(d.status) && (
                <ConfirmAction
                  label="Cancel booking"
                  className="btn-outline"
                  danger
                  title="Cancel this booking?"
                  description={d.paidAmount > 0 ? 'Money has been paid, so the booking goes to the refund queue.' : 'The date is released and both sides are notified.'}
                  reason="required"
                  reasonLabel="Reason (shown to the customer and the vendor)"
                  confirmLabel="Cancel booking"
                  onConfirm={async (reason) => { await api.post(`/admin/bookings/${id}/cancel`, { reason }); toast('Booking cancelled', 'info'); void b.reload(); }}
                />
              )}
              {d.status === 'REFUND_PENDING' && (
                <ConfirmAction
                  label="Close without refund"
                  className="btn-outline"
                  title="Close the refund request without a refund?"
                  description="Only when the vendor terms and the refund policy allow no refund."
                  reason="required"
                  reasonLabel="Reason (shown to the customer and the vendor)"
                  confirmLabel="Close request"
                  onConfirm={async (reason) => { await api.post(`/admin/bookings/${id}/close-refund`, { reason }); toast('Refund request closed', 'info'); void b.reload(); }}
                />
              )}
              {!CANCELLABLE.includes(d.status) && d.status !== 'REFUND_PENDING' && <p className="text-sm text-ink-soft">No staff actions for a {label(d.status)} booking.</p>}
            </div>
          </Card>
        </div>
      </div>
      {refunding && <RefundDialog payment={refunding} onClose={() => setRefunding(null)} onDone={() => { setRefunding(null); void b.reload(); }} />}
    </>
  );
}
