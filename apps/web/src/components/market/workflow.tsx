'use client';

import clsx from 'clsx';
import { Download, Star } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Card, ConfirmAction, DataTable, ErrorNote, Field, KeyValues, Loading, Notice, PageHeader, Pagination, PaymentAmount, Spinner, StatusBadge, Tabs } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, download, errorMessage, type Page } from '@/lib/api';
import { fmtDateTime, fmtDay, label, rupees, timeAgo } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { payWithRazorpay, type CheckoutOrder } from '@/lib/razorpay';
import { useSession } from '@/lib/session';

/** Which portal is showing the page; decides links and the actions offered. */
export type Area = 'customer' | 'vendor' | 'dealer';
const isBusinessArea = (a: Area) => a !== 'customer';

/* eslint-disable @typescript-eslint/no-explicit-any */

// ── Payments ────────────────────────────────────────────────────────────────

function PayButton({ label: text, path, body, onDone, className = 'btn-primary' }: { label: string; path: string; body?: unknown; onDone: (msg: string, tone: 'good' | 'warn') => void; className?: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <div>
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setError(null);
          try {
            const order = await api.post<CheckoutOrder>(path, body);
            const r = await payWithRazorpay(order);
            if (r.status === 'verified') onDone('Payment confirmed.', 'good');
            else if (r.status === 'pending') onDone('Payment received. We are waiting for confirmation from Razorpay; this page will update once it is confirmed.', 'warn');
          } catch (e) {
            setError(e);
          } finally {
            setPending(false);
          }
        }}
      >
        {pending && <Spinner />} {text}
      </button>
      {error ? <div className="mt-2"><ErrorNote error={error} /></div> : null}
    </div>
  );
}

function Thread({ messages, me, onSend, closed }: { messages: { id: string; body: string; createdAt: string; sender: { id: string; fullName: string } }[]; me?: string; onSend: (body: string) => Promise<void>; closed: boolean }) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Card title="Conversation">
      <ol className="max-h-[28rem] space-y-2 overflow-y-auto">
        {messages.length === 0 && <li className="text-sm text-ink-soft">No messages yet.</li>}
        {messages.map((m) => (
          <li key={m.id} className={clsx('max-w-[85%] rounded-2xl px-3.5 py-2 text-sm', m.sender.id === me ? 'ml-auto bg-burgundy-50' : 'bg-champagne/50')}>
            <p className="mb-0.5 text-xs font-semibold text-wine">{m.sender.id === me ? 'You' : m.sender.fullName}</p>
            <p className="whitespace-pre-line">{m.body}</p>
            <p className="mt-0.5 text-right text-[0.65rem] text-ink-soft">{fmtDateTime(m.createdAt)}</p>
          </li>
        ))}
      </ol>
      {!closed && (
        <form
          className="mt-4 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            setPending(true);
            setError(null);
            try {
              await onSend(text.trim());
              setText('');
            } catch (err) {
              setError(err);
            } finally {
              setPending(false);
            }
          }}
        >
          <label htmlFor="enq-msg" className="sr-only">Message</label>
          <textarea id="enq-msg" className="input min-h-20" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" />
          <ErrorNote error={error} />
          <button className="btn-primary btn-sm" disabled={pending || !text.trim()}>{pending && <Spinner />} Send</button>
        </form>
      )}
    </Card>
  );
}

// ── Enquiries ───────────────────────────────────────────────────────────────

interface EnquiryRow {
  id: string;
  enquiryNumber: string;
  status: string;
  eventDate: string | null;
  createdAt: string;
  business: { businessName: string; slug: string; type: string };
  customer: { fullName: string };
  service: { title: string } | null;
  product: { name: string } | null;
  booking: { id: string; status: string; bookingNumber: string } | null;
  latestQuotation: { id: string; status: string; total: number; revision: number } | null;
  unreadMessages: number;
}

export function EnquiriesList({ area }: { area: Area }) {
  const [page, setPage] = useState(1);
  const list = useApi<Page<EnquiryRow>>('/enquiries', { page, pageSize: 20 });
  const biz = isBusinessArea(area);
  return (
    <>
      <PageHeader
        title="Enquiries"
        subtitle={biz ? 'Requests from customers. Their contact details are shared once they accept a quotation.' : 'Your requests to wedding service providers.'}
        actions={!biz && <Link href="/vendors" className="btn-primary">Find vendors</Link>}
      />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty={biz ? 'No enquiries yet. Customers find you once your business is approved.' : 'You have not sent any enquiries yet.'}
          columns={[
            { header: 'Enquiry', cell: (r) => <Link className="font-semibold text-burgundy hover:underline" href={`/${area}/enquiries/${r.id}`}>{r.enquiryNumber}</Link> },
            { header: biz ? 'Customer' : 'Business', cell: (r) => (biz ? r.customer.fullName : r.business.businessName) },
            { header: 'For', cell: (r) => r.service?.title ?? r.product?.name ?? '—' },
            { header: 'Event date', cell: (r) => fmtDay(r.eventDate) },
            { header: 'Quotation', cell: (r) => (r.latestQuotation ? <span>{rupees(r.latestQuotation.total)} <StatusBadge status={r.latestQuotation.status} /></span> : '—') },
            { header: 'Status', cell: (r) => <span className="flex items-center gap-2"><StatusBadge status={r.status} />{r.unreadMessages > 0 && <span className="rounded-full bg-burgundy px-1.5 text-[0.65rem] font-bold text-ivory">{r.unreadMessages}</span>}</span> },
            { header: 'Received', cell: (r) => timeAgo(r.createdAt) },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

export function EnquiryDetail({ id, area }: { id: string; area: Area }) {
  const e = useApi<any>(`/enquiries/${id}`);
  const { me } = useSession();
  const toast = useToast();
  if (e.error) return <ErrorNote error={e.error} onRetry={e.reload} />;
  if (!e.data) return <Loading />;
  const d = e.data;
  const biz = d.viewerRole === 'BUSINESS';
  const closed = ['DECLINED', 'CLOSED'].includes(d.status);
  const canQuote = biz && !['DECLINED', 'CLOSED', 'CONVERTED'].includes(d.status);
  const hasDraft = d.quotations.some((q: any) => q.status === 'DRAFT');
  return (
    <>
      <PageHeader
        eyebrow={d.enquiryNumber}
        title={biz ? `Enquiry from ${d.customer.fullName}` : `Enquiry to ${d.business.businessName}`}
        subtitle={`Sent ${fmtDateTime(d.createdAt)}`}
        actions={
          <>
            <StatusBadge status={d.status} />
            {canQuote && !hasDraft && <Link href={`/${area}/quotations/new?enquiry=${d.id}`} className="btn-primary btn-sm">Create quotation</Link>}
            {biz && !['DECLINED', 'CLOSED', 'CONVERTED'].includes(d.status) && (
              <ConfirmAction label="Decline" title="Decline this enquiry?" reason="required" reasonLabel="Reason (shared with the customer)" danger confirmLabel="Decline" onConfirm={async (reason) => { await api.post(`/enquiries/${id}/decline`, { reason }); toast('Enquiry declined', 'info'); void e.reload(); }} />
            )}
            {!biz && !['DECLINED', 'CLOSED', 'CONVERTED'].includes(d.status) && (
              <ConfirmAction label="Close enquiry" title="Close this enquiry?" description="Any open quotation is declined and the business is told you no longer need it." reason="optional" reasonMin={0} confirmLabel="Close enquiry" onConfirm={async (reason) => { await api.post(`/enquiries/${id}/close`, { reason: reason || undefined }); toast('Enquiry closed', 'info'); void e.reload(); }} />
            )}
          </>
        }
      />
      {d.closedReason && closed && <div className="mb-5"><Notice tone="warn">{d.closedReason}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card title="Request">
            <KeyValues
              items={[
                d.service && ['Service', d.service.title],
                d.package && ['Package', `${d.package.name} · ${rupees(d.package.price)}`],
                d.product && ['Product', `${d.product.name} · ${rupees(d.product.price)}${d.product.unit ? ` / ${d.product.unit}` : ''}`],
                d.eventDate && ['Event date', fmtDay(d.eventDate)],
                d.eventCity && ['City', d.eventCity],
                d.guestCount != null && ['Guests', d.guestCount],
                d.budget != null && ['Budget', rupees(d.budget)],
                d.quantity != null && ['Quantity', d.quantity],
              ]}
            />
            <p className="mt-4 whitespace-pre-line text-sm">{d.message}</p>
          </Card>
          <Thread messages={d.messages} me={me?.id} closed={closed} onSend={async (body) => { await api.post(`/enquiries/${id}/messages`, { body }); await e.reload(); }} />
        </div>
        <div className="space-y-6">
          <Card title={biz ? 'Customer' : 'Business'}>
            {biz ? (
              <KeyValues items={[['Name', d.customer.fullName], ['Email', d.customer.email ?? 'Shared after a quotation is accepted'], ['Mobile', d.customer.mobile ?? (d.customer.email ? '—' : 'Shared after a quotation is accepted')]]} />
            ) : (
              <>
                <KeyValues items={[['Name', <Link key="n" href={`/vendors/${d.business.slug}`} className="text-burgundy underline">{d.business.businessName}</Link>], ['City', d.business.city ?? '—'], d.business.publicEmail && ['Email', d.business.publicEmail], d.business.phone && ['Phone', d.business.phone]]} />
                {!d.business.phone && <p className="mt-2 text-xs text-ink-soft">The phone number is shared once you accept a quotation.</p>}
              </>
            )}
          </Card>
          <Card title="Quotations">
            {d.quotations.length === 0 ? (
              <p className="text-sm text-ink-soft">{biz ? 'No quotation yet.' : 'The business has not sent a quotation yet.'}</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.quotations.map((q: any) => (
                  <li key={q.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/${area}/quotations/${q.id}`} className="font-semibold text-burgundy hover:underline">
                      {q.quotationNumber} <span className="font-normal text-ink-soft">rev {q.revision}</span>
                    </Link>
                    <span className="flex items-center gap-2">{rupees(q.total)} <StatusBadge status={q.status} /></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {d.booking && (
            <Card title="Booking">
              <Link href={`/${area}/bookings/${d.booking.id}`} className="flex items-center justify-between text-sm">
                <span className="font-semibold text-burgundy">{d.booking.bookingNumber}</span>
                <StatusBadge status={d.booking.status} />
              </Link>
            </Card>
          )}
          {d.order && (
            <Card title="Order">
              <Link href={`/${area}/orders/${d.order.id}`} className="flex items-center justify-between text-sm">
                <span className="font-semibold text-burgundy">{d.order.orderNumber}</span>
                <StatusBadge status={d.order.status} />
              </Link>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// ── Quotations ──────────────────────────────────────────────────────────────

export function QuotationSummary({ q }: { q: any }) {
  const charges: { label: string; amount: number }[] = Array.isArray(q.additionalCharges) ? q.additionalCharges : [];
  return (
    <>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Item</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Rate</th>
              <th className="text-right">Tax</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {q.items.map((i: any) => (
              <tr key={i.id}>
                <td>{i.description}</td>
                <td className="text-right">{Number(i.quantity)}</td>
                <td className="text-right">{rupees(i.unitPrice)}</td>
                <td className="text-right">{Number(i.taxRatePct)}%</td>
                <td className="text-right">{rupees(i.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{rupees(q.subtotal)}</dd></div>
        <div className="flex justify-between"><dt>Tax</dt><dd>{rupees(q.taxTotal)}</dd></div>
        {charges.map((c, i) => (
          <div key={i} className="flex justify-between"><dt>{c.label}</dt><dd>{rupees(c.amount)}</dd></div>
        ))}
        {q.discountAmount > 0 && <div className="flex justify-between text-success"><dt>Discount</dt><dd>−{rupees(q.discountAmount)}</dd></div>}
        <div className="flex justify-between border-t border-line pt-1 text-base font-semibold text-wine"><dt>Total</dt><dd>{rupees(q.total)}</dd></div>
        {q.advanceAmount > 0 && <div className="flex justify-between text-ink-soft"><dt>Advance ({Number(q.advancePct)}%)</dt><dd>{rupees(q.advanceAmount)}</dd></div>}
      </dl>
    </>
  );
}

export function QuotationDetail({ id, area }: { id: string; area: Area }) {
  const q = useApi<any>(`/quotations/${id}`);
  const router = useRouter();
  const toast = useToast();
  if (q.error) return <ErrorNote error={q.error} onRetry={q.reload} />;
  if (!q.data) return <Loading />;
  const d = q.data;
  const biz = d.viewerRole === 'BUSINESS';
  return (
    <>
      <PageHeader
        eyebrow={`${d.quotationNumber} · revision ${d.revision}`}
        title={biz ? `Quotation for ${d.customer.fullName}` : `Quotation from ${d.business.businessName}`}
        subtitle={<>Valid until {fmtDay(d.validUntil)}{d.eventDate ? ` · event on ${fmtDay(d.eventDate)}` : ''}</>}
        actions={
          <>
            <StatusBadge status={d.status} />
            <Link href={`/${area}/enquiries/${d.enquiry.id}`} className="btn-ghost btn-sm">Enquiry {d.enquiry.enquiryNumber}</Link>
            {d.status !== 'DRAFT' && (
              <button type="button" className="btn-outline btn-sm" onClick={() => download(`/quotations/${id}/pdf`, `${d.quotationNumber}.pdf`).catch((e) => toast(errorMessage(e), 'error'))}>
                <Download className="h-4 w-4" /> PDF
              </button>
            )}
          </>
        }
      />
      {d.customerNote && <div className="mb-5"><Notice tone="warn"><strong>Customer note:</strong> {d.customerNote}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card title="Details">
          <QuotationSummary q={d} />
          {d.terms && (
            <div className="mt-6">
              <h3 className="mb-1 text-sm font-semibold text-wine">Terms</h3>
              <p className="whitespace-pre-line text-sm text-ink-soft">{d.terms}</p>
            </div>
          )}
          {d.notes && (
            <div className="mt-4">
              <h3 className="mb-1 text-sm font-semibold text-wine">Notes</h3>
              <p className="whitespace-pre-line text-sm text-ink-soft">{d.notes}</p>
            </div>
          )}
        </Card>
        <div className="space-y-4">
          {!biz && d.canRespond && (
            <Card title="Your decision">
              <p className="mb-4 text-sm text-ink-soft">
                {d.business.type === 'VENDOR'
                  ? d.advanceAmount > 0
                    ? `Accepting holds ${fmtDay(d.eventDate)} for you. Pay the advance of ${rupees(d.advanceAmount)} to confirm the booking.`
                    : 'Accepting confirms the booking for the event date.'
                  : 'Accepting places an order with this service partner.'}
              </p>
              <div className="flex flex-col gap-2">
                <ConfirmAction
                  label="Accept quotation"
                  className="btn-primary"
                  title="Accept this quotation?"
                  confirmLabel="Accept"
                  onConfirm={async () => {
                    const r = await api.post<{ kind: 'BOOKING' | 'ORDER'; id: string }>(`/quotations/${id}/accept`);
                    toast('Quotation accepted');
                    router.push(r.kind === 'ORDER' ? `/customer/orders/${r.id}` : `/customer/bookings/${r.id}`);
                  }}
                />
                <ConfirmAction label="Ask for changes" className="btn-outline" title="Request a revised quotation" reason="required" reasonLabel="What would you like changed?" confirmLabel="Send request" onConfirm={async (note) => { await api.post(`/quotations/${id}/request-revision`, { note }); toast('Request sent'); void q.reload(); }} />
                <ConfirmAction label="Decline" className="btn-ghost text-danger" title="Decline this quotation?" description="This closes the enquiry." reason="optional" reasonMin={0} danger confirmLabel="Decline" onConfirm={async (note) => { await api.post(`/quotations/${id}/reject`, { note: note || undefined }); toast('Quotation declined', 'info'); void q.reload(); }} />
              </div>
            </Card>
          )}
          {biz && d.status === 'DRAFT' && (
            <Card title="Draft">
              <div className="flex flex-col gap-2">
                <Link href={`/${area}/quotations/${id}/edit`} className="btn-outline">Edit</Link>
                <ConfirmAction label="Send to customer" className="btn-primary" title="Send this quotation?" description="The customer is notified and can accept, decline or ask for changes until it expires." confirmLabel="Send" onConfirm={async () => { await api.post(`/quotations/${id}/send`); toast('Quotation sent'); void q.reload(); }} />
                <ConfirmAction label="Delete draft" className="btn-ghost text-danger" danger title="Delete this draft?" confirmLabel="Delete" onConfirm={async () => { await api.del(`/quotations/${id}`); router.push(`/${area}/enquiries/${d.enquiry.id}`); }} />
              </div>
            </Card>
          )}
          {biz && d.status === 'REVISION_REQUESTED' && (
            <Card title="Revision requested">
              <Link href={`/${area}/quotations/new?enquiry=${d.enquiry.id}&from=${id}`} className="btn-primary w-full">Prepare revised quotation</Link>
            </Card>
          )}
          {d.booking && (
            <Card title="Booking">
              <Link href={`/${area}/bookings/${d.booking.id}`} className="flex items-center justify-between text-sm">
                <span className="font-semibold text-burgundy">{d.booking.bookingNumber}</span>
                <StatusBadge status={d.booking.status} />
              </Link>
            </Card>
          )}
          <Card title="Timeline">
            <KeyValues
              items={[
                ['Created', fmtDateTime(d.createdAt)],
                d.sentAt && ['Sent', fmtDateTime(d.sentAt)],
                d.viewedAt && ['Viewed', fmtDateTime(d.viewedAt)],
                d.respondedAt && ['Responded', fmtDateTime(d.respondedAt)],
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

// ── Bookings ────────────────────────────────────────────────────────────────

const BOOKING_FLOW = ['ENQUIRY_RECEIVED', 'RESPONSE_PENDING', 'QUOTATION_SENT', 'NEGOTIATION', 'AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];

export function BookingsList({ area }: { area: Area }) {
  const [tab, setTab] = useState<'upcoming' | 'all'>('upcoming');
  const [page, setPage] = useState(1);
  const list = useApi<Page<any>>('/bookings', { page, pageSize: 20, upcoming: tab === 'upcoming' ? true : undefined });
  const biz = isBusinessArea(area);
  return (
    <>
      <PageHeader title="Bookings" subtitle="A date is held only after a quotation is accepted, and confirmed once the advance is paid or the vendor confirms it." />
      <div className="mb-4">
        <Tabs tabs={[{ key: 'upcoming', label: 'Upcoming' }, { key: 'all', label: 'All' }]} value={tab} onChange={(t) => { setTab(t); setPage(1); }} />
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty={tab === 'upcoming' ? 'No upcoming bookings.' : 'No bookings yet.'}
          columns={[
            { header: 'Booking', cell: (r) => <Link className="font-semibold text-burgundy hover:underline" href={`/${area}/bookings/${r.id}`}>{r.bookingNumber}</Link> },
            { header: 'Event date', cell: (r) => fmtDay(r.eventDate) },
            { header: biz ? 'Customer' : 'Business', cell: (r) => (biz ? r.customer.fullName : r.business.businessName) },
            { header: 'Service', cell: (r) => r.service?.title ?? '—' },
            { header: 'Total', cell: (r) => rupees(r.totalAmount) },
            { header: 'Paid', cell: (r) => rupees(r.paidAmount) },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

export function BookingProgress({ status }: { status: string }) {
  const off = ['CANCELLED', 'REFUND_PENDING', 'REFUNDED'].includes(status);
  const idx = BOOKING_FLOW.indexOf(status);
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label="Booking progress">
      {BOOKING_FLOW.map((s, i) => (
        <li key={s} className={clsx('rounded-full px-2.5 py-1 text-[0.7rem] font-semibold', off ? 'bg-champagne/40 text-ink-soft' : i < idx ? 'bg-success/15 text-success' : i === idx ? 'bg-burgundy text-ivory' : 'bg-champagne/50 text-ink-soft')} aria-current={i === idx ? 'step' : undefined}>
          {label(s)}
        </li>
      ))}
      {off && <li className="rounded-full bg-danger/10 px-2.5 py-1 text-[0.7rem] font-semibold text-danger">{label(status)}</li>}
    </ol>
  );
}

function ReviewForm({ bookingId, onDone }: { bookingId: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!rating) return setError(new Error('Choose a rating from 1 to 5 stars.'));
        setPending(true);
        setError(null);
        try {
          await api.post('/reviews', { bookingId, rating, title: title.trim() || undefined, comment: comment.trim() || undefined });
          onDone();
        } catch (err) {
          setError(err);
        } finally {
          setPending(false);
        }
      }}
    >
      <div className="flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)}>
            <Star className={clsx('h-7 w-7', n <= rating ? 'fill-gold text-gold' : 'text-line')} />
          </button>
        ))}
      </div>
      <Field label="Title (optional)"><input className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Your experience (optional)"><textarea className="input min-h-24" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <p className="text-xs text-ink-soft">Reviews are checked by our team before they are published.</p>
      <ErrorNote error={error} />
      <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Submit review</button>
    </form>
  );
}

export function BookingDetail({ id, area }: { id: string; area: Area }) {
  const b = useApi<any>(`/bookings/${id}`);
  const toast = useToast();
  const [notice, setNotice] = useState<{ text: string; tone: 'good' | 'warn' } | null>(null);
  if (b.error) return <ErrorNote error={b.error} onRetry={b.reload} />;
  if (!b.data) return <Loading />;
  const d = b.data;
  const biz = d.viewerRole === 'BUSINESS';
  const paid = (text: string, tone: 'good' | 'warn') => {
    setNotice({ text, tone });
    void b.reload();
  };
  const today = new Date().toISOString().slice(0, 10);
  const eventDay = String(d.eventDate).slice(0, 10);
  const customerCancellable = ['ENQUIRY_RECEIVED', 'RESPONSE_PENDING', 'QUOTATION_SENT', 'NEGOTIATION', 'AWAITING_PAYMENT', 'CONFIRMED'].includes(d.status);
  const vendorCancellable = !['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'].includes(d.status);
  return (
    <>
      <PageHeader
        eyebrow={d.bookingNumber}
        title={biz ? `Booking for ${d.customer.fullName}` : `Booking with ${d.business.businessName}`}
        subtitle={`Event on ${fmtDay(d.eventDate)}${d.enquiry?.eventCity ? ` · ${d.enquiry.eventCity}` : ''}`}
        actions={<StatusBadge status={d.status} />}
      />
      <div className="mb-6"><BookingProgress status={d.status} /></div>
      {notice && <div className="mb-5"><Notice tone={notice.tone}>{notice.text}</Notice></div>}
      {d.cancellationReason && <div className="mb-5"><Notice tone="warn">Cancelled: {d.cancellationReason}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card title="Summary">
            <KeyValues
              items={[
                d.service && ['Service', d.service.title],
                d.package && ['Package', d.package.name],
                d.enquiry?.guestCount != null && ['Guests', d.enquiry.guestCount],
                ['Total', rupees(d.totalAmount)],
                ['Advance', rupees(d.advanceAmount)],
                ['Paid so far', rupees(d.paidAmount)],
                ['Balance', rupees(d.balanceDue)],
                d.quotation && ['Quotation', <Link key="q" href={`/${area}/quotations/${d.quotation.id}`} className="text-burgundy underline">{d.quotation.quotationNumber}</Link>],
                d.enquiry && ['Enquiry', <Link key="e" href={`/${area}/enquiries/${d.enquiry.id}`} className="text-burgundy underline">{d.enquiry.enquiryNumber}</Link>],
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
                  <span className="w-36 shrink-0 text-xs text-ink-soft">{fmtDateTime(h.createdAt)}</span>
                  <span>
                    <StatusBadge status={h.toStatus} /> {h.note && <span className="text-ink-soft">{h.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
          {d.payments.length > 0 && (
            <Card title="Payments">
              <DataTable
                rows={d.payments}
                rowKey={(r: any) => r.id}
                columns={[
                  { header: 'Date', cell: (r: any) => fmtDateTime(r.createdAt) },
                  { header: 'For', cell: (r: any) => label(r.purpose) },
                  { header: 'Amount', cell: (r: any) => <PaymentAmount amount={r.amount} provider={r.provider} /> },
                  { header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
                ]}
              />
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card title={biz ? 'Customer' : 'Business'}>
            {biz ? (
              <KeyValues items={[['Name', d.customer.fullName], ['Email', d.customer.email ?? '—'], ['Mobile', d.customer.mobile ?? '—']]} />
            ) : (
              <KeyValues items={[['Name', <Link key="n" href={`/vendors/${d.business.slug}`} className="text-burgundy underline">{d.business.businessName}</Link>], d.business.phone && ['Phone', d.business.phone], d.business.publicEmail && ['Email', d.business.publicEmail], d.business.addressLine && ['Address', `${d.business.addressLine}, ${d.business.city ?? ''}`]]} />
            )}
          </Card>

          {!biz && (d.advanceDue > 0 || (['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(d.status) && d.balanceDue > 0)) && (
            <Card title="Payment due">
              {!d.paymentsEnabled ? (
                <p className="text-sm text-ink-soft">Online payment is not available yet. Please arrange payment with the vendor.</p>
              ) : d.advanceDue > 0 ? (
                <>
                  <p className="mb-3 text-sm text-ink-soft">Pay the advance to confirm your date. If it is not paid within 72 hours of accepting, the date is released.</p>
                  <PayButton label={`Pay advance ${rupees(d.advanceDue)}`} path={`/bookings/${id}/pay`} body={{ kind: 'ADVANCE' }} onDone={paid} />
                </>
              ) : (
                <PayButton label={`Pay balance ${rupees(d.balanceDue)}`} path={`/bookings/${id}/pay`} body={{ kind: 'BALANCE' }} onDone={paid} className="btn-outline" />
              )}
            </Card>
          )}

          {biz && (
            <Card title="Actions">
              <div className="flex flex-col gap-2">
                {d.status === 'AWAITING_PAYMENT' && (
                  <ConfirmAction label="Confirm (advance received offline)" className="btn-outline" title="Confirm without online payment?" description="Use this only if the customer paid the advance directly to you. It is recorded in the booking history." reason="required" reasonLabel="How was the advance received?" confirmLabel="Confirm booking" onConfirm={async (note) => { await api.post(`/bookings/${id}/confirm-offline`, { note }); toast('Booking confirmed'); void b.reload(); }} />
                )}
                {d.status === 'CONFIRMED' && eventDay <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) && (
                  <ConfirmAction label="Mark as started" className="btn-outline" title="Mark this booking as in progress?" confirmLabel="Start" onConfirm={async () => { await api.post(`/bookings/${id}/start`); void b.reload(); }} />
                )}
                {['CONFIRMED', 'IN_PROGRESS'].includes(d.status) && eventDay <= today && (
                  <ConfirmAction label="Mark as completed" className="btn-primary" title="Mark this booking as completed?" description="The customer is invited to leave a review." confirmLabel="Complete" onConfirm={async () => { await api.post(`/bookings/${id}/complete`); toast('Booking completed'); void b.reload(); }} />
                )}
                {vendorCancellable && (
                  <ConfirmAction label="Cancel booking" className="btn-ghost text-danger" danger title="Cancel this booking?" description={d.paidAmount > 0 ? 'The customer has paid; our team will review the refund.' : undefined} reason="required" reasonLabel="Reason (shared with the customer)" confirmLabel="Cancel booking" onConfirm={async (reason) => { await api.post(`/bookings/${id}/cancel`, { reason }); toast('Booking cancelled', 'info'); void b.reload(); }} />
                )}
                {!vendorCancellable && d.status !== 'CONFIRMED' && !['IN_PROGRESS'].includes(d.status) && <p className="text-sm text-ink-soft">No actions available.</p>}
              </div>
            </Card>
          )}

          {!biz && customerCancellable && (
            <ConfirmAction label="Cancel booking" className="btn-ghost w-full text-danger" danger title="Cancel this booking?" description={d.paidAmount > 0 ? 'You have paid towards this booking. Our team reviews the refund according to the vendor terms and our refund policy.' : 'The date will be released.'} reason="required" reasonLabel="Reason" confirmLabel="Cancel booking" onConfirm={async (reason) => { await api.post(`/bookings/${id}/cancel`, { reason }); toast('Booking cancelled', 'info'); void b.reload(); }} />
          )}

          {!biz && d.status === 'COMPLETED' && (
            <Card title="Your review">
              {d.review ? (
                <div className="text-sm">
                  <p className="flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={clsx('h-4 w-4', n <= d.review.rating ? 'fill-gold text-gold' : 'text-line')} />)}</p>
                  {d.review.title && <p className="mt-1 font-semibold">{d.review.title}</p>}
                  {d.review.comment && <p className="mt-1 text-ink-soft">{d.review.comment}</p>}
                  <p className="mt-2"><StatusBadge status={d.review.status} /></p>
                  {d.review.vendorReply && <p className="mt-2 rounded-xl bg-champagne/50 p-2 text-xs"><strong>Reply:</strong> {d.review.vendorReply}</p>}
                </div>
              ) : (
                <ReviewForm bookingId={id} onDone={() => { toast('Thank you for your review'); void b.reload(); }} />
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// ── Orders (service partners) ───────────────────────────────────────────────

export function OrdersList({ area }: { area: Area }) {
  const [page, setPage] = useState(1);
  const list = useApi<Page<any>>('/orders', { page, pageSize: 20 });
  const biz = isBusinessArea(area);
  return (
    <>
      <PageHeader title="Orders" subtitle={biz ? 'Orders placed when customers accept your quotations.' : 'Products ordered from service partners.'} />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No orders yet."
          columns={[
            { header: 'Order', cell: (r) => <Link className="font-semibold text-burgundy hover:underline" href={`/${area}/orders/${r.id}`}>{r.orderNumber}</Link> },
            { header: biz ? 'Customer' : 'Partner', cell: (r) => (biz ? r.customer.fullName : r.business.businessName) },
            { header: 'Items', cell: (r) => r.items.map((i: any) => `${i.name} × ${i.quantity}`).join(', ') },
            { header: 'Total', cell: (r) => rupees(r.totalAmount) },
            { header: 'Paid', cell: (r) => rupees(r.paidAmount) },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            { header: 'Placed', cell: (r) => fmtDateTime(r.createdAt) },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

const ORDER_NEXT: Record<string, { to: string; label: string }[]> = {
  PLACED: [{ to: 'CONFIRMED', label: 'Confirm order' }],
  CONFIRMED: [{ to: 'DISPATCHED', label: 'Mark dispatched' }, { to: 'FULFILLED', label: 'Mark fulfilled' }],
  DISPATCHED: [{ to: 'FULFILLED', label: 'Mark fulfilled' }],
};

export function OrderDetail({ id, area }: { id: string; area: Area }) {
  const o = useApi<any>(`/orders/${id}`);
  const toast = useToast();
  const [notice, setNotice] = useState<{ text: string; tone: 'good' | 'warn' } | null>(null);
  if (o.error) return <ErrorNote error={o.error} onRetry={o.reload} />;
  if (!o.data) return <Loading />;
  const d = o.data;
  const biz = isBusinessArea(area);
  const setStatus = async (status: string, note?: string) => {
    await api.patch(`/orders/${id}/status`, { status, note: note || undefined });
    toast('Order updated');
    void o.reload();
  };
  const actions: ReactNode[] = [];
  if (biz) {
    for (const n of ORDER_NEXT[d.status] ?? []) {
      actions.push(<ConfirmAction key={n.to} label={n.label} className="btn-primary btn-sm" title={`${n.label}?`} reason="optional" reasonMin={0} reasonLabel="Note for the customer (optional)" confirmLabel={n.label} onConfirm={(note) => setStatus(n.to, note)} />);
    }
    if (['PLACED', 'CONFIRMED'].includes(d.status)) {
      actions.push(<ConfirmAction key="cancel" label="Cancel order" className="btn-ghost btn-sm text-danger" danger title="Cancel this order?" reason="required" reasonLabel="Reason (shared with the customer)" confirmLabel="Cancel order" onConfirm={(note) => setStatus('CANCELLED', note)} />);
    }
  } else if (d.status === 'PLACED') {
    actions.push(<ConfirmAction key="cancel" label="Cancel order" className="btn-ghost btn-sm text-danger" danger title="Cancel this order?" reason="optional" reasonMin={0} confirmLabel="Cancel order" onConfirm={(note) => setStatus('CANCELLED', note)} />);
  }
  return (
    <>
      <PageHeader eyebrow={d.orderNumber} title={biz ? `Order from ${d.customer.fullName}` : `Order with ${d.business.businessName}`} subtitle={`Placed ${fmtDateTime(d.createdAt)}`} actions={<><StatusBadge status={d.status} />{actions}</>} />
      {notice && <div className="mb-5"><Notice tone={notice.tone}>{notice.text}</Notice></div>}
      {d.statusNote && <div className="mb-5"><Notice>{d.statusNote}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card title="Items">
          <DataTable
            rows={d.items}
            rowKey={(r: any) => r.id}
            columns={[
              { header: 'Item', cell: (r: any) => r.name },
              { header: 'Qty', cell: (r: any) => r.quantity },
              { header: 'Rate', cell: (r: any) => rupees(r.unitPrice) },
              { header: 'Amount', cell: (r: any) => rupees(r.lineTotal) },
            ]}
          />
          <p className="mt-4 text-right text-sm">Total <strong className="text-wine">{rupees(d.totalAmount)}</strong> · paid {rupees(d.paidAmount)}</p>
        </Card>
        <div className="space-y-4">
          <Card title={biz ? 'Customer' : 'Service partner'}>
            {biz ? (
              <KeyValues items={[['Name', d.customer.fullName], ['Email', d.customer.email], ['Mobile', d.customer.mobile ?? '—']]} />
            ) : (
              <KeyValues items={[['Name', d.business.businessName], d.business.phone && ['Phone', d.business.phone], d.business.publicEmail && ['Email', d.business.publicEmail]]} />
            )}
          </Card>
          {!biz && d.balanceDue > 0 && !['CANCELLED'].includes(d.status) && (
            <Card title="Payment">
              {d.paymentsEnabled ? (
                <PayButton label={`Pay ${rupees(d.balanceDue)}`} path={`/orders/${id}/pay`} onDone={(text, tone) => { setNotice({ text, tone }); void o.reload(); }} />
              ) : (
                <p className="text-sm text-ink-soft">Online payment is not available yet. Please arrange payment with the partner.</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
