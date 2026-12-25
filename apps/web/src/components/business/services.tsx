'use client';

import { packageSchema, serviceSchema } from '@vivahaa/shared';
import { Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Check, ConfirmAction, Empty, ErrorNote, Field, Loading, Modal, Notice, PageHeader, Select, StatusBadge, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useBusiness, type BusinessOverview } from './profile';

export const PRICE_UNITS = [
  { value: 'PER_EVENT', label: 'per event' },
  { value: 'PER_DAY', label: 'per day' },
  { value: 'PER_PLATE', label: 'per plate' },
  { value: 'PER_PERSON', label: 'per person' },
  { value: 'PER_HOUR', label: 'per hour' },
  { value: 'PER_ITEM', label: 'per item' },
] as const;
const unitLabel = (u: string) => PRICE_UNITS.find((p) => p.value === u)?.label ?? '';

interface Pkg {
  id: string;
  name: string;
  description: string | null;
  price: number;
  inclusions: string[];
  exclusions: string[];
  additionalCharges: string | null;
  isActive: boolean;
}
interface ServiceRow {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  priceFrom: number;
  priceTo: number | null;
  priceUnit: string;
  videoUrl: string | null;
  isActive: boolean;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  reviewNote: string | null;
  category: { slug: string; name: string };
  packages: Pkg[];
  images: { id: string; caption: string | null; url: string | null }[];
}

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

function ServiceForm({ service, b, onDone }: { service?: ServiceRow; b: BusinessOverview; onDone: () => void }) {
  const toast = useToast();
  const f = useForm(
    {
      categorySlug: service?.category.slug ?? (b.categories.length === 1 ? b.categories[0].slug : ''),
      title: service?.title ?? '',
      description: service?.description ?? '',
      priceFrom: service?.priceFrom ?? ('' as number | string),
      priceTo: service?.priceTo ?? ('' as number | string),
      priceUnit: service?.priceUnit ?? 'PER_EVENT',
      videoUrl: service?.videoUrl ?? '',
      isActive: service?.isActive ?? true,
    },
    serviceSchema,
  );
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit((v) => (service ? api.patch(`/business/me/services/${service.id}`, v) : api.post('/business/me/services', v)));
        if (ok) {
          toast(service ? 'Service updated' : 'Service added. It appears publicly once approved.');
          onDone();
        }
      }}
    >
      <Field label="Category" required error={f.errors.categorySlug}>
        <Select value={f.values.categorySlug} onChange={(v) => f.set('categorySlug', v)} options={b.categories.map((c) => ({ value: c.slug, label: c.name, labelTa: c.nameTa ?? undefined }))} placeholder="Choose…" />
      </Field>
      <Field label="Title" required error={f.errors.title}>
        <input className="input" maxLength={150} value={f.values.title} onChange={(e) => f.set('title', e.target.value)} />
      </Field>
      <Field label="Description" error={f.errors.description}>
        <textarea className="input min-h-24" maxLength={5000} value={f.values.description} onChange={(e) => f.set('description', e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Price from (₹)" required error={f.errors.priceFrom}>
          <input className="input" type="number" min={0} value={f.values.priceFrom} onChange={(e) => f.set('priceFrom', e.target.value)} />
        </Field>
        <Field label="Price to (₹)" hint="Optional" error={f.errors.priceTo}>
          <input className="input" type="number" min={0} value={f.values.priceTo} onChange={(e) => f.set('priceTo', e.target.value)} />
        </Field>
        <Field label="Pricing unit" error={f.errors.priceUnit}>
          <Select value={f.values.priceUnit} onChange={(v) => f.set('priceUnit', v)} options={PRICE_UNITS} />
        </Field>
      </div>
      <Field label="Video link" hint="Optional. A YouTube or Vimeo link to your work." error={f.errors.videoUrl}>
        <input className="input" type="url" value={f.values.videoUrl} onChange={(e) => f.set('videoUrl', e.target.value)} />
      </Field>
      <Check checked={f.values.isActive} onChange={(v) => f.set('isActive', v)}>Show this service to customers</Check>
      {f.formError && <ErrorNote error={f.formError} />}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={f.pending}>{f.pending ? 'Saving…' : service ? 'Save service' : 'Add service'}</button>
      </div>
    </form>
  );
}

function PackageForm({ serviceId, pkg, onDone }: { serviceId: string; pkg?: Pkg; onDone: () => void }) {
  const toast = useToast();
  const [inclusions, setInclusions] = useState((pkg?.inclusions ?? []).join('\n'));
  const [exclusions, setExclusions] = useState((pkg?.exclusions ?? []).join('\n'));
  const f = useForm({
    serviceId,
    name: pkg?.name ?? '',
    description: pkg?.description ?? '',
    price: pkg?.price ?? ('' as number | string),
    additionalCharges: pkg?.additionalCharges ?? '',
    isActive: pkg?.isActive ?? true,
  });
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = packageSchema.safeParse({ ...f.values, inclusions: lines(inclusions), exclusions: lines(exclusions) });
        if (!parsed.success) {
          const fe: Record<string, string> = {};
          for (const i of parsed.error.issues) fe[String(i.path[0] ?? '_')] ??= i.message;
          f.setErrors(fe);
          return;
        }
        const ok = await f.submit(() => (pkg ? api.patch(`/business/me/packages/${pkg.id}`, parsed.data) : api.post('/business/me/packages', parsed.data)));
        if (ok) {
          toast(pkg ? 'Package updated' : 'Package added');
          onDone();
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
        <Field label="Package name" required error={f.errors.name}>
          <input className="input" maxLength={100} value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />
        </Field>
        <Field label="Price (₹)" required error={f.errors.price}>
          <input className="input" type="number" min={0} value={f.values.price} onChange={(e) => f.set('price', e.target.value)} />
        </Field>
      </div>
      <Field label="Description" error={f.errors.description}>
        <textarea className="input min-h-20" maxLength={2000} value={f.values.description} onChange={(e) => f.set('description', e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Included" hint="One item per line" error={f.errors.inclusions}>
          <textarea className="input min-h-28" value={inclusions} onChange={(e) => setInclusions(e.target.value)} />
        </Field>
        <Field label="Not included" hint="One item per line" error={f.errors.exclusions}>
          <textarea className="input min-h-28" value={exclusions} onChange={(e) => setExclusions(e.target.value)} />
        </Field>
      </div>
      <Field label="Additional charges" hint="For example travel outside the city, overtime or extra hours." error={f.errors.additionalCharges}>
        <textarea className="input" maxLength={1000} value={f.values.additionalCharges} onChange={(e) => f.set('additionalCharges', e.target.value)} />
      </Field>
      <Check checked={f.values.isActive} onChange={(v) => f.set('isActive', v)}>Show this package to customers</Check>
      {f.formError && <ErrorNote error={f.formError} />}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={f.pending}>{f.pending ? 'Saving…' : pkg ? 'Save package' : 'Add package'}</button>
      </div>
    </form>
  );
}

type Editing = { kind: 'service'; service?: ServiceRow } | { kind: 'package'; serviceId: string; pkg?: Pkg } | null;

export function ServicesPage() {
  const biz = useBusiness();
  const list = useApi<ServiceRow[]>('/business/me/services');
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  if (biz.error) return <ErrorNote error={biz.error} onRetry={biz.reload} />;
  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (!biz.data || !list.data) return <Loading />;
  const b = biz.data;
  const done = () => {
    setEditing(null);
    void list.reload();
  };
  const noCategories = b.categories.length === 0;
  return (
    <>
      <PageHeader
        title="Services and packages"
        subtitle="Each new service is reviewed by our team before it appears on your public page."
        actions={<button type="button" className="btn-primary" disabled={noCategories || b.status === 'SUSPENDED'} onClick={() => setEditing({ kind: 'service' })}><Plus className="h-4 w-4" /> Add service</button>}
      />
      {noCategories && (
        <div className="mb-5">
          <Notice tone="warn">Choose at least one category on your <Link href="/vendor/business" className="underline">business profile</Link> before adding services.</Notice>
        </div>
      )}
      {list.data.length === 0 ? (
        <Empty title="No services yet">Add the services you offer, with a starting price, and then packages customers can enquire about.</Empty>
      ) : (
        <div className="space-y-5">
          {list.data.map((s) => (
            <Card
              key={s.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {s.title}
                  <StatusBadge status={s.status} />
                  {!s.isActive && <Badge>Hidden</Badge>}
                </span>
              }
              actions={
                <div className="flex gap-2">
                  <button type="button" className="btn-outline btn-sm" onClick={() => setEditing({ kind: 'service', service: s })}><Pencil className="h-4 w-4" /> Edit</button>
                  <ConfirmAction label="Delete" danger title={`Delete "${s.title}"?`} description="The service and its packages are removed from your page. Existing enquiries and bookings are not affected." confirmLabel="Delete" onConfirm={async () => { await api.del(`/business/me/services/${s.id}`); toast('Service deleted', 'info'); void list.reload(); }} />
                </div>
              }
            >
              <p className="text-sm text-ink-soft">
                {s.category.name} · from {rupees(s.priceFrom)}{s.priceTo ? ` to ${rupees(s.priceTo)}` : ''} {unitLabel(s.priceUnit)}
              </p>
              {s.status === 'REJECTED' && s.reviewNote && <div className="mt-3"><Notice tone="warn">Not approved: {s.reviewNote}. Editing the service sends it for review again.</Notice></div>}
              {s.description && <p className="mt-3 whitespace-pre-line text-sm">{s.description}</p>}
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-wine">Packages</h3>
                  <button type="button" className="btn-ghost btn-sm" disabled={s.packages.length >= 10} onClick={() => setEditing({ kind: 'package', serviceId: s.id })}><Plus className="h-4 w-4" /> Add package</button>
                </div>
                {s.packages.length === 0 ? (
                  <p className="text-sm text-ink-soft">No packages. Customers can still enquire about the service.</p>
                ) : (
                  <ul className="grid gap-3 md:grid-cols-2">
                    {s.packages.map((p) => (
                      <li key={p.id} className="rounded-lg border border-line p-3 text-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold">{p.name} {!p.isActive && <Badge>Hidden</Badge>}</p>
                            <p className="text-wine">{rupees(p.price)}</p>
                          </div>
                          <div className="flex gap-1">
                            <button type="button" className="btn-ghost btn-sm" aria-label={`Edit ${p.name}`} onClick={() => setEditing({ kind: 'package', serviceId: s.id, pkg: p })}><Pencil className="h-4 w-4" /></button>
                            {p.isActive ? (
                              <ConfirmAction label="Hide" title={`Hide "${p.name}"?`} description="Customers will no longer see this package. You can show it again later." confirmLabel="Hide" onConfirm={async () => { await api.del(`/business/me/packages/${p.id}`); void list.reload(); }} className="btn-ghost btn-sm" />
                            ) : (
                              <button type="button" className="btn-ghost btn-sm" onClick={async () => { try { await api.patch(`/business/me/packages/${p.id}`, { isActive: true }); void list.reload(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not update', 'error'); } }}>Show</button>
                            )}
                          </div>
                        </div>
                        {p.inclusions.length > 0 && <p className="mt-2 text-xs text-ink-soft">Includes: {p.inclusions.join(', ')}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      <Modal open={editing?.kind === 'service'} onClose={() => setEditing(null)} title={editing?.kind === 'service' && editing.service ? 'Edit service' : 'Add service'} wide>
        {editing?.kind === 'service' && <ServiceForm b={b} service={editing.service} onDone={done} />}
      </Modal>
      <Modal open={editing?.kind === 'package'} onClose={() => setEditing(null)} title={editing?.kind === 'package' && editing.pkg ? 'Edit package' : 'Add package'} wide>
        {editing?.kind === 'package' && <PackageForm serviceId={editing.serviceId} pkg={editing.pkg} onDone={done} />}
      </Modal>
    </>
  );
}
