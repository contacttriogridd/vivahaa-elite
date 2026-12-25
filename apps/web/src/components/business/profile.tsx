'use client';

import { businessProfileSchema, DOCUMENT_TYPES, SERVICE_CITY_NAMES } from '@vivahaa/shared';
import { CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DOCUMENT_FILE_TYPES, FileButton, IMAGE_TYPES } from '@/components/portal/file-button';
import { Card, ConfirmAction, ErrorNote, Field, Loading, MultiCheck, Notice, PageHeader, Select, StatusBadge, TagInput, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSession } from '@/lib/session';

export interface BusinessOverview {
  id: string;
  type: 'VENDOR' | 'DEALER';
  code: string;
  slug: string;
  status: 'DRAFT' | 'PENDING_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  businessName: string;
  ownerName: string;
  description: string | null;
  phone: string;
  publicEmail: string | null;
  addressLine: string | null;
  city: string;
  state: string;
  pincode: string | null;
  serviceAreas: string[];
  website: string | null;
  instagram: string | null;
  facebook: string | null;
  youtube: string | null;
  gstNumber: string | null;
  dailyCapacity: number;
  termsAndConditions: string | null;
  reviewNote: string | null;
  isVerified: boolean;
  ratingAvg: number;
  ratingCount: number;
  profileViews: number;
  commissionPct: string | number;
  categories: { id: string; slug: string; name: string; nameTa: string | null }[];
  logoUrl: string | null;
  coverUrl: string | null;
  verifications: { id: string; documentType: string; status: string; note: string | null; createdAt: string; url: string | null }[];
  checklist: { items: { key: string; label: string; done: boolean }[]; ready: boolean };
  _count: { services: number; products: number; images: number };
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
}

export const useBusiness = () => useApi<BusinessOverview>('/business/me');
export const useCategories = () => useApi<Category[]>('/marketplace/categories');

/** Business-relevant identity and registration documents. */
const BUSINESS_DOCUMENTS = DOCUMENT_TYPES.filter((d) => !['DIVORCE_DECREE', 'HOROSCOPE'].includes(d.value));
const SUBMITTABLE = ['DRAFT', 'CHANGES_REQUESTED', 'REJECTED'];

/** Where the business stands with review, and what to do next. */
export function StatusNotice({ b }: { b: BusinessOverview }) {
  switch (b.status) {
    case 'DRAFT':
      return <Notice>Complete the checklist and submit your business for review. It appears in the marketplace once our team approves it.</Notice>;
    case 'PENDING_REVIEW':
      return <Notice>Your business is with our review team. You will get a notification when a decision is made.</Notice>;
    case 'CHANGES_REQUESTED':
      return <Notice tone="warn"><strong>Changes requested.</strong> {b.reviewNote ?? ''} Update your profile, then submit it again.</Notice>;
    case 'REJECTED':
      return <Notice tone="warn"><strong>Not approved.</strong> {b.reviewNote ?? ''} You can update your profile and submit it again.</Notice>;
    case 'SUSPENDED':
      return <Notice tone="warn"><strong>Suspended.</strong> {b.reviewNote ?? ''} Your listing is hidden. Please contact support.</Notice>;
    case 'APPROVED':
      return (
        <Notice tone="good">
          Your business is live in the marketplace.{' '}
          <Link href={`/vendors/${b.slug}`} className="inline-flex items-center gap-1 font-semibold underline">
            View public page <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </Notice>
      );
  }
}

export function Checklist({ b, onSubmitted }: { b: BusinessOverview; onSubmitted: () => void }) {
  const toast = useToast();
  const { reload } = useSession();
  const canSubmit = SUBMITTABLE.includes(b.status);
  return (
    <Card title="Ready for review">
      <ul className="space-y-2 text-sm">
        {b.checklist.items.map((i) => (
          <li key={i.key} className="flex items-center gap-2">
            {i.done ? <CheckCircle2 className="h-4 w-4 text-success" aria-label="Done" /> : <Circle className="h-4 w-4 text-ink-soft" aria-label="Not done" />}
            <span className={i.done ? '' : 'text-ink-soft'}>{i.label}</span>
          </li>
        ))}
      </ul>
      {canSubmit && (
        <div className="mt-4">
          {!b.checklist.ready && <p className="mb-2 text-xs text-ink-soft">Finish every item to submit.</p>}
          <ConfirmAction
            label="Submit for review"
            className="btn-primary w-full"
            title="Submit your business for review?"
            description="Our team checks your details and documents before your business appears in the marketplace."
            confirmLabel="Submit"
            onConfirm={async () => {
              await api.post('/business/me/submit');
              toast('Submitted for review');
              await reload();
              onSubmitted();
            }}
          />
        </div>
      )}
    </Card>
  );
}

type ProfileValues = {
  businessName: string;
  ownerName: string;
  description: string;
  phone: string;
  publicEmail: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  serviceAreas: string[];
  website: string;
  instagram: string;
  facebook: string;
  youtube: string;
  categorySlugs: string[];
  gstNumber: string;
  dailyCapacity: number | string;
  termsAndConditions: string;
};

const valuesOf = (b: BusinessOverview): ProfileValues => ({
  businessName: b.businessName,
  ownerName: b.ownerName,
  description: b.description ?? '',
  phone: b.phone,
  publicEmail: b.publicEmail ?? '',
  addressLine: b.addressLine ?? '',
  city: b.city,
  state: b.state,
  pincode: b.pincode ?? '',
  serviceAreas: b.serviceAreas,
  website: b.website ?? '',
  instagram: b.instagram ?? '',
  facebook: b.facebook ?? '',
  youtube: b.youtube ?? '',
  categorySlugs: b.categories.map((c) => c.slug),
  gstNumber: b.gstNumber ?? '',
  dailyCapacity: b.dailyCapacity,
  termsAndConditions: b.termsAndConditions ?? '',
});

function ProfileForm({ b, categories, onSaved }: { b: BusinessOverview; categories: Category[]; onSaved: (b: BusinessOverview) => void }) {
  const toast = useToast();
  const { reload } = useSession();
  const f = useForm<ProfileValues>(valuesOf(b), businessProfileSchema);
  const vendor = b.type === 'VENDOR';
  const txt = (k: keyof ProfileValues, labelText: string, opts: { required?: boolean; hint?: string; type?: string; placeholder?: string; list?: string; className?: string } = {}) => (
    <Field label={labelText} required={opts.required} hint={opts.hint} error={f.errors[k]} className={opts.className}>
      <input className="input" type={opts.type ?? 'text'} list={opts.list} placeholder={opts.placeholder} value={String(f.values[k] ?? '')} onChange={(e) => f.set(k, e.target.value as never)} />
    </Field>
  );
  const suspended = b.status === 'SUSPENDED';
  return (
    <form
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await f.submit((v) => api.put<BusinessOverview>('/business/me', v));
        if (r) {
          toast('Business profile saved');
          f.setValues(valuesOf(r));
          onSaved(r);
          void reload();
        }
      }}
    >
      <Card title="About the business">
        <div className="grid gap-4 sm:grid-cols-2">
          {txt('businessName', 'Business name', { required: true })}
          {txt('ownerName', 'Owner name', { required: true })}
          <Field label="Description" className="sm:col-span-2" hint="At least 40 characters. Describe what you offer, your experience and where you work." error={f.errors.description}>
            <textarea className="input min-h-32" maxLength={5000} value={f.values.description} onChange={(e) => f.set('description', e.target.value)} />
          </Field>
          <Field label={vendor ? 'Categories (up to 5)' : 'Categories you supply (up to 5)'} required={vendor} className="sm:col-span-2" error={f.errors.categorySlugs}>
            <MultiCheck
              columns={3}
              value={f.values.categorySlugs}
              onChange={(v) => (v.length <= 5 ? f.set('categorySlugs', v) : toast('Choose up to 5 categories', 'error'))}
              options={categories.map((c) => ({ value: c.slug, label: c.name, labelTa: c.nameTa ?? undefined }))}
            />
          </Field>
          {vendor && (
            <Field label="Events per day" hint="How many bookings you can take on the same date. Customers cannot book a date once it is full." error={f.errors.dailyCapacity}>
              <input className="input" type="number" min={1} max={50} value={f.values.dailyCapacity} onChange={(e) => f.set('dailyCapacity', e.target.value)} />
            </Field>
          )}
          {txt('gstNumber', 'GSTIN', { hint: 'Optional. 15 characters.' })}
        </div>
      </Card>

      <Card title="Contact and location">
        <div className="grid gap-4 sm:grid-cols-2">
          {txt('phone', 'Business mobile', { required: true, type: 'tel', hint: 'Shared with a customer once they accept your quotation.' })}
          {txt('publicEmail', 'Public email', { type: 'email' })}
          {txt('addressLine', 'Address', { className: 'sm:col-span-2' })}
          {txt('city', 'City', { required: true, list: 'service-cities' })}
          {txt('state', 'State', { required: true })}
          {txt('pincode', 'PIN code', { placeholder: '600001' })}
          <Field label="Service areas" hint="Cities or districts you travel to, separated by commas." error={f.errors.serviceAreas}>
            <TagInput value={f.values.serviceAreas} onChange={(v) => f.set('serviceAreas', v)} placeholder="Chennai, Kanchipuram" />
          </Field>
          <datalist id="service-cities">
            {SERVICE_CITY_NAMES.map((c) => <option key={c} value={c} />)}
          </datalist>
        </div>
      </Card>

      <Card title="Online presence">
        <div className="grid gap-4 sm:grid-cols-2">
          {txt('website', 'Website', { type: 'url', placeholder: 'https://' })}
          {txt('instagram', 'Instagram', { type: 'url', placeholder: 'https://instagram.com/…' })}
          {txt('facebook', 'Facebook', { type: 'url', placeholder: 'https://facebook.com/…' })}
          {txt('youtube', 'YouTube', { type: 'url', placeholder: 'https://youtube.com/…' })}
        </div>
      </Card>

      <Card title="Standard terms">
        <Field label="Terms and conditions" hint="Used on your quotations unless you write different terms on a quotation." error={f.errors.termsAndConditions}>
          <textarea className="input min-h-28" maxLength={5000} value={f.values.termsAndConditions} onChange={(e) => f.set('termsAndConditions', e.target.value)} />
        </Field>
      </Card>

      {f.formError && <ErrorNote error={f.formError} />}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={f.pending || suspended}>
          {f.pending ? 'Saving…' : 'Save profile'}
        </button>
      </div>
    </form>
  );
}

function ImagesCard({ b, onChange }: { b: BusinessOverview; onChange: () => void }) {
  const toast = useToast();
  return (
    <Card title="Logo and cover">
      <div className="space-y-4">
        <div className="flex items-center gap-4">
          <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border border-line bg-champagne/50 text-xs text-ink-soft">
            {b.logoUrl ? <img src={b.logoUrl} alt="Business logo" className="h-full w-full object-cover" /> : 'No logo'}
          </div>
          <FileButton accept={IMAGE_TYPES} label={b.logoUrl ? 'Replace logo' : 'Upload logo'} onFile={async (file) => { await api.upload('/business/me/logo', file); toast('Logo updated'); onChange(); }} />
        </div>
        <div>
          <div className="mb-2 aspect-[3/1] overflow-hidden rounded-lg border border-line bg-champagne/50">
            {b.coverUrl ? <img src={b.coverUrl} alt="Cover" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-xs text-ink-soft">No cover image</div>}
          </div>
          <FileButton accept={IMAGE_TYPES} label={b.coverUrl ? 'Replace cover' : 'Upload cover'} onFile={async (file) => { await api.upload('/business/me/cover', file); toast('Cover updated'); onChange(); }} />
        </div>
      </div>
    </Card>
  );
}

function DocumentsCard({ b, onChange }: { b: BusinessOverview; onChange: () => void }) {
  const toast = useToast();
  const [docType, setDocType] = useState('');
  return (
    <Card title="Verification documents">
      <p className="mb-3 text-sm text-ink-soft">Only our review team can see these. They are never shown on your public page.</p>
      {b.verifications.length > 0 && (
        <ul className="mb-4 divide-y divide-line text-sm">
          {b.verifications.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-2 py-2">
              <div>
                <p className="font-medium">{BUSINESS_DOCUMENTS.find((d) => d.value === v.documentType)?.label ?? v.documentType}</p>
                <p className="text-xs text-ink-soft">Uploaded {fmtDate(v.createdAt)}{v.note ? ` · ${v.note}` : ''}</p>
              </div>
              <span className="flex items-center gap-2">
                {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="text-xs text-burgundy underline">View</a>}
                <StatusBadge status={v.status} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <Field label="Document type">
          <Select value={docType} onChange={setDocType} options={BUSINESS_DOCUMENTS} placeholder="Choose…" />
        </Field>
        <FileButton
          accept={DOCUMENT_FILE_TYPES}
          label="Upload document"
          disabled={!docType}
          onFile={async (file) => {
            await api.upload('/business/me/verifications', file, { documentType: docType });
            toast('Document uploaded for review');
            setDocType('');
            onChange();
          }}
        />
      </div>
    </Card>
  );
}

export function BusinessProfilePage() {
  const biz = useBusiness();
  const cats = useCategories();
  if (biz.error) return <ErrorNote error={biz.error} onRetry={biz.reload} />;
  if (cats.error) return <ErrorNote error={cats.error} onRetry={cats.reload} />;
  if (!biz.data || !cats.data) return <Loading />;
  const b = biz.data;
  return (
    <>
      <PageHeader
        eyebrow={b.code}
        title="Business profile"
        subtitle={b.type === 'VENDOR' ? 'What customers see on your marketplace page.' : 'Your service partner details.'}
        actions={<StatusBadge status={b.status} />}
      />
      <div className="mb-6"><StatusNotice b={b} /></div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <ProfileForm b={b} categories={cats.data} onSaved={(r) => biz.setData(r)} />
        <div className="space-y-6">
          <Checklist b={b} onSubmitted={biz.reload} />
          <ImagesCard b={b} onChange={biz.reload} />
          <DocumentsCard b={b} onChange={biz.reload} />
        </div>
      </div>
    </>
  );
}

