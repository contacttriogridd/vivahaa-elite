'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorNote, Field, Notice, Select, Spinner, useForm } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDay, isoDay } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSession } from '@/lib/session';

export interface DetailForEnquiry {
  id: string;
  slug: string;
  type: 'VENDOR' | 'DEALER';
  businessName: string;
  city: string;
  services: { id: string; title: string; priceFrom: number; priceTo: number | null; priceUnit: string; description: string | null; packages: { id: string; name: string; price: number; description: string | null; inclusions: string[]; exclusions: string[] }[] }[];
  products: { id: string; name: string; price: number; unit: string; description: string | null; imageUrl: string | null; inStock: boolean }[];
  unavailableDates: string[];
}

/** Sends an enquiry. Only signed-in members (customer accounts) can enquire. */
export function EnquiryPanel({ business: b }: { business: DetailForEnquiry }) {
  const { me, loading } = useSession();
  const router = useRouter();
  const [done, setDone] = useState<string | null>(null);
  const today = isoDay(new Date());
  const f = useForm({ serviceId: b.services[0]?.id ?? '', packageId: '', productId: b.products[0]?.id ?? '', eventDate: '', eventCity: b.city, guestCount: '', budget: '', quantity: '1', message: '' });
  // The page itself is cached for a few minutes; availability is read live so a date booked meanwhile shows as full.
  const live = useApi<{ unavailableDates: string[] }>(b.type === 'VENDOR' && me?.role === 'CUSTOMER' ? `/marketplace/businesses/${b.slug}/availability` : null);
  const unavailable = live.data?.unavailableDates ?? b.unavailableDates;
  const service = b.services.find((s) => s.id === f.values.serviceId);
  const blocked = f.values.eventDate && unavailable.some((d) => d.slice(0, 10) === f.values.eventDate);

  if (loading) return <div className="card p-6"><Spinner /></div>;
  if (!me)
    return (
      <div className="card p-6 text-center">
        <p className="font-display text-xl text-wine">Interested in {b.businessName}?</p>
        <p className="mt-2 text-sm text-ink-soft">Sign in to send an enquiry and receive a quotation.</p>
        <Link href={`/auth/login?next=/vendors/${b.slug}`} className="btn-primary mt-5 w-full">
          Sign in to enquire
        </Link>
        <Link href="/auth/register/customer" className="btn-ghost mt-2 w-full">
          Create a free account
        </Link>
      </div>
    );
  if (me.role !== 'CUSTOMER') return <Notice>Enquiries are sent from member accounts.</Notice>;
  if (done)
    return (
      <Notice tone="good">
        Enquiry {done} sent. You will be notified when {b.businessName} replies.{' '}
        <Link href="/customer/enquiries" className="font-semibold underline">
          View my enquiries
        </Link>
      </Notice>
    );

  return (
    <form
      className="card space-y-4 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = f.values;
        const r = await f.submit(() =>
          api.post<{ id: string; enquiryNumber: string }>('/enquiries', {
            businessId: b.id,
            serviceId: b.type === 'VENDOR' && v.serviceId ? v.serviceId : undefined,
            packageId: v.packageId || undefined,
            productId: b.type === 'DEALER' && v.productId ? v.productId : undefined,
            eventDate: v.eventDate || undefined,
            eventCity: v.eventCity || undefined,
            guestCount: v.guestCount ? Number(v.guestCount) : undefined,
            budget: v.budget ? Number(v.budget) : undefined,
            quantity: b.type === 'DEALER' && v.quantity ? Number(v.quantity) : undefined,
            message: v.message,
          }),
        );
        if (r) {
          setDone(r.enquiryNumber);
          router.refresh();
        } else if (b.type === 'VENDOR') {
          void live.reload();
        }
      }}
    >
      <h2 className="text-xl">Request a quotation</h2>
      {b.type === 'VENDOR' && b.services.length > 0 && (
        <>
          <Field label="Service" error={f.errors.serviceId}>
            <Select value={f.values.serviceId} onChange={(v) => { f.set('serviceId', v); f.set('packageId', ''); }} options={b.services.map((s) => ({ value: s.id, label: s.title }))} />
          </Field>
          {service && service.packages.length > 0 && (
            <Field label="Package (optional)" error={f.errors.packageId}>
              <Select value={f.values.packageId} onChange={(v) => f.set('packageId', v)} placeholder="No specific package" options={service.packages.map((p) => ({ value: p.id, label: `${p.name} (₹${p.price.toLocaleString('en-IN')})` }))} />
            </Field>
          )}
        </>
      )}
      {b.type === 'DEALER' && b.products.length > 0 && (
        <div className="grid grid-cols-[1fr_90px] gap-3">
          <Field label="Product" error={f.errors.productId}>
            <Select value={f.values.productId} onChange={(v) => f.set('productId', v)} options={b.products.filter((p) => p.inStock).map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <Field label="Qty" error={f.errors.quantity}>
            <input className="input" type="number" min={1} value={f.values.quantity} onChange={(e) => f.set('quantity', e.target.value)} />
          </Field>
        </div>
      )}
      <Field label="Event date" error={f.errors.eventDate} hint={blocked ? undefined : 'We check availability when you send.'}>
        <input className="input" type="date" min={today} value={f.values.eventDate} onChange={(e) => f.set('eventDate', e.target.value)} />
      </Field>
      {blocked && <p className="-mt-2 text-xs font-medium text-danger">{fmtDay(f.values.eventDate)} is already fully booked.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="City" error={f.errors.eventCity}>
          <input className="input" value={f.values.eventCity} onChange={(e) => f.set('eventCity', e.target.value)} />
        </Field>
        <Field label="Guests" error={f.errors.guestCount}>
          <input className="input" type="number" min={0} value={f.values.guestCount} onChange={(e) => f.set('guestCount', e.target.value)} />
        </Field>
      </div>
      <Field label="Budget (₹, optional)" error={f.errors.budget}>
        <input className="input" type="number" min={0} value={f.values.budget} onChange={(e) => f.set('budget', e.target.value)} />
      </Field>
      <Field label="Your requirement" error={f.errors.message} required>
        <textarea className="input min-h-28" value={f.values.message} onChange={(e) => f.set('message', e.target.value)} placeholder="Tell them about the event and what you need." />
      </Field>
      {f.formError && <ErrorNote error={f.formError} />}
      <button className="btn-primary w-full" disabled={f.pending || !!blocked}>
        {f.pending && <Spinner />} Send enquiry
      </button>
      <p className="text-xs text-ink-soft">Your phone number and email are shared with the business only after you accept a quotation.</p>
      <SaveToPlan businessId={b.id} />
    </form>
  );
}

/** Adds the business to the member's private wedding plan for comparison. */
function SaveToPlan({ businessId }: { businessId: string }) {
  const [state, setState] = useState<'idle' | 'pending' | 'saved'>('idle');
  const [error, setError] = useState<unknown>(null);
  if (state === 'saved')
    return (
      <p className="text-center text-sm text-success">
        Saved to your <Link href="/customer/planner" className="underline">wedding plan</Link>.
      </p>
    );
  return (
    <div className="border-t border-line pt-3">
      <button
        type="button"
        className="btn-ghost btn-sm w-full"
        disabled={state === 'pending'}
        onClick={async () => {
          setState('pending');
          setError(null);
          try {
            await api.post('/planner/vendors', { businessId });
            setState('saved');
          } catch (e) {
            setError(e);
            setState('idle');
          }
        }}
      >
        {state === 'pending' && <Spinner />} Save to my wedding plan
      </button>
      <ErrorNote error={error} />
    </div>
  );
}
