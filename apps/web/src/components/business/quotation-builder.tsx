'use client';

import { quotationSchema, quoteTotals } from '@vivahaa/shared';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Card, ErrorNote, Field, KeyValues, Loading, Notice, PageHeader } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, ApiError } from '@/lib/api';
import { fmtDay, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Area = 'vendor' | 'dealer';
interface Line { description: string; quantity: string; unitPrice: string; taxRatePct: string }
interface Charge { label: string; amount: string }
interface Draft {
  items: Line[];
  additionalCharges: Charge[];
  discountAmount: string;
  advancePct: string;
  validUntil: string;
  eventDate: string;
  terms: string;
  notes: string;
}

const day = (d?: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
const EMPTY_LINE: Line = { description: '', quantity: '1', unitPrice: '', taxRatePct: '0' };

/** Builds the starting values: an existing draft, a revision of an earlier quotation, or a fresh one from the enquiry. */
function initialDraft(enquiry: any, base: any | null, area: Area): Draft {
  const defaultValid = plusDays(todayIst(), 14);
  if (base) {
    const validUntil = day(base.validUntil);
    return {
      items: base.items.map((i: any) => ({ description: i.description, quantity: String(Number(i.quantity)), unitPrice: String(i.unitPrice), taxRatePct: String(Number(i.taxRatePct)) })),
      additionalCharges: (Array.isArray(base.additionalCharges) ? base.additionalCharges : []).map((c: any) => ({ label: c.label, amount: String(c.amount) })),
      discountAmount: String(base.discountAmount ?? 0),
      advancePct: area === 'dealer' ? '0' : String(Number(base.advancePct ?? 25)),
      validUntil: base.status === 'DRAFT' ? validUntil : validUntil > defaultValid ? validUntil : defaultValid,
      eventDate: day(base.eventDate ?? enquiry.eventDate),
      terms: base.terms ?? '',
      notes: base.notes ?? '',
    };
  }
  const first: Line = enquiry.package
    ? { ...EMPTY_LINE, description: enquiry.package.name, unitPrice: String(enquiry.package.price) }
    : enquiry.product
      ? { ...EMPTY_LINE, description: enquiry.product.name, quantity: String(enquiry.quantity ?? 1), unitPrice: String(enquiry.product.price) }
      : { ...EMPTY_LINE, description: enquiry.service?.title ?? '' };
  return {
    items: [first],
    additionalCharges: [],
    discountAmount: '0',
    advancePct: area === 'dealer' ? '0' : '25',
    validUntil: defaultValid,
    eventDate: day(enquiry.eventDate),
    terms: '',
    notes: '',
  };
}

function Builder({ area, enquiry, base, editing }: { area: Area; enquiry: any; base: any | null; editing: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [d, setD] = useState<Draft>(() => initialDraft(enquiry, base, area));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const vendor = area === 'vendor';

  const patch = (p: Partial<Draft>) => setD((s) => ({ ...s, ...p }));
  const setLine = (i: number, p: Partial<Line>) => patch({ items: d.items.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const setCharge = (i: number, p: Partial<Charge>) => patch({ additionalCharges: d.additionalCharges.map((c, j) => (j === i ? { ...c, ...p } : c)) });

  const preview = useMemo(() => {
    const items = d.items.map((l) => ({ description: l.description, quantity: num(l.quantity) || 0, unitPrice: Math.round(num(l.unitPrice) || 0), taxRatePct: num(l.taxRatePct) || 0 }));
    return quoteTotals(items, d.additionalCharges.map((c) => ({ amount: Math.round(num(c.amount) || 0) })), Math.round(num(d.discountAmount) || 0), num(d.advancePct) || 0);
  }, [d]);

  const save = async () => {
    setFormError(null);
    const payload = {
      enquiryId: enquiry.id,
      items: d.items.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, taxRatePct: l.taxRatePct || '0' })),
      additionalCharges: d.additionalCharges.filter((c) => c.label.trim() || c.amount.trim()),
      discountAmount: d.discountAmount || '0',
      advancePct: vendor ? d.advancePct || '0' : '0',
      validUntil: d.validUntil,
      eventDate: d.eventDate || undefined,
      terms: d.terms.trim() || undefined,
      notes: d.notes.trim() || undefined,
    };
    const parsed = quotationSchema.safeParse(payload);
    const fe: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) fe[i.path.join('.') || '_'] ??= i.message;
    if (d.validUntil && d.validUntil < todayIst()) fe.validUntil = 'Choose a future date';
    if (vendor && !d.eventDate) fe.eventDate = 'Add the event date';
    if (!parsed.success || Object.keys(fe).length) {
      setErrors(fe);
      setFormError(fe.items ?? 'Please correct the highlighted fields.');
      return;
    }
    setErrors({});
    setPending(true);
    try {
      // Dates go as plain YYYY-MM-DD strings; the server reads them as Indian calendar dates.
      const body = { ...parsed.data, validUntil: d.validUntil, eventDate: d.eventDate || undefined };
      const r = editing ? await api.put<{ id: string }>(`/quotations/${base.id}`, body) : await api.post<{ id: string }>('/quotations', body);
      toast('Quotation saved as a draft. Review it, then send it to the customer.');
      router.push(`/${area}/quotations/${r.id}`);
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors ?? {});
        setFormError(e.message);
      } else setFormError('Something went wrong.');
    } finally {
      setPending(false);
    }
  };

  const err = (k: string) => errors[k];
  return (
    <>
      <PageHeader
        eyebrow={enquiry.enquiryNumber}
        title={editing ? 'Edit draft quotation' : base ? 'Revised quotation' : 'New quotation'}
        subtitle={`For ${enquiry.customer.fullName}${enquiry.service ? ` · ${enquiry.service.title}` : enquiry.product ? ` · ${enquiry.product.name}` : ''}`}
        actions={<Link href={`/${area}/enquiries/${enquiry.id}`} className="btn-ghost btn-sm">Back to enquiry</Link>}
      />
      {base && !editing && base.customerNote && <div className="mb-5"><Notice tone="warn"><strong>Customer asked for:</strong> {base.customerNote}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card title="Items">
            <div className="space-y-3">
              {d.items.map((l, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[1fr_90px_130px_90px_auto] sm:items-start">
                  <Field label="Description" error={err(`items.${i}.description`)}>
                    <input className="input" maxLength={200} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                  </Field>
                  <Field label="Qty" error={err(`items.${i}.quantity`)}>
                    <input className="input" type="number" min={0.01} step="any" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                  </Field>
                  <Field label="Rate (₹)" error={err(`items.${i}.unitPrice`)}>
                    <input className="input" type="number" min={0} step={1} value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} />
                  </Field>
                  <Field label="GST %" error={err(`items.${i}.taxRatePct`)}>
                    <input className="input" type="number" min={0} max={28} step="any" value={l.taxRatePct} onChange={(e) => setLine(i, { taxRatePct: e.target.value })} />
                  </Field>
                  <button type="button" className="btn-ghost btn-sm mt-6 text-danger" aria-label={`Remove item ${i + 1}`} disabled={d.items.length === 1} onClick={() => patch({ items: d.items.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <button type="button" className="btn-outline btn-sm mt-3" disabled={d.items.length >= 50} onClick={() => patch({ items: [...d.items, { ...EMPTY_LINE }] })}><Plus className="h-4 w-4" /> Add item</button>
          </Card>

          <Card title="Charges and discount">
            <div className="space-y-3">
              {d.additionalCharges.map((c, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_160px_auto] sm:items-start">
                  <Field label="Charge" error={err(`additionalCharges.${i}.label`)}>
                    <input className="input" maxLength={100} placeholder="Travel, transport…" value={c.label} onChange={(e) => setCharge(i, { label: e.target.value })} />
                  </Field>
                  <Field label="Amount (₹)" error={err(`additionalCharges.${i}.amount`)}>
                    <input className="input" type="number" min={0} step={1} value={c.amount} onChange={(e) => setCharge(i, { amount: e.target.value })} />
                  </Field>
                  <button type="button" className="btn-ghost btn-sm mt-6 text-danger" aria-label={`Remove charge ${i + 1}`} onClick={() => patch({ additionalCharges: d.additionalCharges.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              <button type="button" className="btn-outline btn-sm" disabled={d.additionalCharges.length >= 10} onClick={() => patch({ additionalCharges: [...d.additionalCharges, { label: '', amount: '' }] })}><Plus className="h-4 w-4" /> Add charge</button>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Discount (₹)" error={err('discountAmount')}>
                <input className="input" type="number" min={0} step={1} value={d.discountAmount} onChange={(e) => patch({ discountAmount: e.target.value })} />
              </Field>
              {vendor && (
                <Field label="Advance to confirm (%)" hint="The customer pays this to confirm the date. Use 0 if you take no advance." error={err('advancePct')}>
                  <input className="input" type="number" min={0} max={100} step="any" value={d.advancePct} onChange={(e) => patch({ advancePct: e.target.value })} />
                </Field>
              )}
            </div>
          </Card>

          <Card title="Dates and terms">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={vendor ? 'Event date' : 'Delivery or event date'} required={vendor} hint={vendor ? 'Accepting the quotation holds this date for the customer.' : 'Optional'} error={err('eventDate')}>
                <input className="input" type="date" min={todayIst()} value={d.eventDate} onChange={(e) => patch({ eventDate: e.target.value })} />
              </Field>
              <Field label="Valid until" required hint="After this date the customer can no longer accept it." error={err('validUntil')}>
                <input className="input" type="date" min={todayIst()} value={d.validUntil} onChange={(e) => patch({ validUntil: e.target.value })} />
              </Field>
            </div>
            <Field label="Terms" className="mt-4" hint="Leave blank to use the standard terms from your business profile." error={err('terms')}>
              <textarea className="input min-h-24" maxLength={5000} value={d.terms} onChange={(e) => patch({ terms: e.target.value })} />
            </Field>
            <Field label="Notes for the customer" className="mt-4" error={err('notes')}>
              <textarea className="input min-h-20" maxLength={2000} value={d.notes} onChange={(e) => patch({ notes: e.target.value })} />
            </Field>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card title="Summary">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{rupees(preview.subtotal)}</dd></div>
              <div className="flex justify-between"><dt>GST</dt><dd>{rupees(preview.taxTotal)}</dd></div>
              {preview.additionalChargesTotal > 0 && <div className="flex justify-between"><dt>Charges</dt><dd>{rupees(preview.additionalChargesTotal)}</dd></div>}
              {preview.discountAmount > 0 && <div className="flex justify-between text-success"><dt>Discount</dt><dd>−{rupees(preview.discountAmount)}</dd></div>}
              <div className="flex justify-between border-t border-line pt-1 text-base font-semibold text-wine"><dt>Total</dt><dd>{rupees(preview.total)}</dd></div>
              {vendor && preview.advanceAmount > 0 && <div className="flex justify-between text-ink-soft"><dt>Advance</dt><dd>{rupees(preview.advanceAmount)}</dd></div>}
            </dl>
            <p className="mt-3 text-xs text-ink-soft">Amounts are rounded to whole rupees.</p>
          </Card>
          <Card title="Enquiry">
            <KeyValues
              items={[
                enquiry.eventDate && ['Event date', fmtDay(enquiry.eventDate)],
                enquiry.eventCity && ['City', enquiry.eventCity],
                enquiry.guestCount != null && ['Guests', enquiry.guestCount],
                enquiry.budget != null && ['Budget', rupees(enquiry.budget)],
                enquiry.quantity != null && ['Quantity', enquiry.quantity],
              ]}
            />
          </Card>
          {formError && <ErrorNote error={formError} />}
          <button type="button" className="btn-primary w-full" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save draft'}</button>
          <p className="text-xs text-ink-soft">Nothing is sent until you choose “Send to customer” on the next page.</p>
        </div>
      </div>
    </>
  );
}

/** New quotation (optionally revising `fromId`) for an enquiry. */
export function NewQuotation({ area, enquiryId, fromId }: { area: Area; enquiryId: string | null; fromId: string | null }) {
  const e = useApi<any>(enquiryId ? `/enquiries/${enquiryId}` : null);
  if (!enquiryId) return <ErrorNote error="Open an enquiry first, then choose “Create quotation”." />;
  if (e.error) return <ErrorNote error={e.error} onRetry={e.reload} />;
  if (!e.data) return <Loading />;
  const base = fromId ? e.data.quotations.find((q: any) => q.id === fromId) ?? null : null;
  const draft = e.data.quotations.find((q: any) => q.status === 'DRAFT');
  if (draft) {
    return (
      <Notice tone="warn">
        There is already a draft for this enquiry. <Link href={`/${area}/quotations/${draft.id}/edit`} className="font-semibold underline">Edit the draft</Link> instead.
      </Notice>
    );
  }
  if (['DECLINED', 'CLOSED', 'CONVERTED'].includes(e.data.status)) return <Notice tone="warn">This enquiry is closed, so a new quotation cannot be created.</Notice>;
  return <Builder area={area} enquiry={e.data} base={base} editing={false} />;
}

/** Edit an existing draft. */
export function EditQuotation({ area, id }: { area: Area; id: string }) {
  const q = useApi<any>(`/quotations/${id}`);
  const e = useApi<any>(q.data ? `/enquiries/${q.data.enquiry.id}` : null);
  if (q.error) return <ErrorNote error={q.error} onRetry={q.reload} />;
  if (e.error) return <ErrorNote error={e.error} onRetry={e.reload} />;
  if (!q.data || !e.data) return <Loading />;
  if (q.data.status !== 'DRAFT') {
    return (
      <Notice tone="warn">
        Only drafts can be edited. <Link href={`/${area}/quotations/${id}`} className="font-semibold underline">Back to the quotation</Link>
      </Notice>
    );
  }
  return <Builder area={area} enquiry={e.data} base={q.data} editing />;
}
