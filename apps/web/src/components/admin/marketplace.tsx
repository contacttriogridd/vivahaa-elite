'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Card, Check, ConfirmAction, DataTable, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Pagination, Select, StatusBadge, Tabs, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { Stars } from '@/components/business/reviews';
import { PRICE_UNITS } from '@/components/business/services';
import { api, type Page } from '@/lib/api';
import { fmtDate, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { DecisionButtons, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Tab = 'listings' | 'categories' | 'reviews';
const unit = (u: string) => PRICE_UNITS.find((p) => p.value === u)?.label ?? '';

function Listings({ initialKind }: { initialKind: 'service' | 'product' }) {
  const [kind, setKind] = useState<'service' | 'product'>(initialKind);
  const f = useListFilters('PENDING_REVIEW');
  const list = useApi<Page<any>>('/admin/marketplace/listings', { kind, page: f.page, pageSize: 10, status: f.status || undefined });
  const toast = useToast();
  const decide = (id: string, decision: 'APPROVE' | 'REJECT', reason?: string) => api.post(`/admin/marketplace/listings/${kind}/${id}/decision`, { decision, reason });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="max-w-[12rem]" aria-label="Listing type" value={kind} onChange={(v) => { setKind(v as typeof kind); f.setPage(1); }} options={[{ value: 'service', label: 'Vendor services' }, { value: 'product', label: 'Partner products' }]} />
        <Select className="max-w-[12rem]" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['PENDING_REVIEW', 'APPROVED', 'REJECTED'])} />
        <p className="text-xs text-ink-soft">A listing is shown to members only when both it and its business are approved.</p>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : list.data!.items.length === 0 ? (
        <Empty title="Nothing here" />
      ) : (
        <ul className="space-y-4">
          {list.data!.items.map((r) => (
            <li key={r.id}>
              <Card
                title={kind === 'service' ? r.title : r.name}
                actions={<StatusBadge status={r.status} />}
              >
                <div className="flex flex-col gap-4 md:flex-row">
                  {kind === 'service' ? (
                    r.images.length > 0 && (
                      <div className="grid w-full max-w-xs shrink-0 grid-cols-2 gap-2">
                        {r.images.map((i: any) => i.url && <img key={i.id} src={i.url} alt="" className="aspect-square w-full rounded object-cover" />)}
                      </div>
                    )
                  ) : (
                    r.imageUrl && <img src={r.imageUrl} alt="" className="h-32 w-32 shrink-0 rounded object-cover" />
                  )}
                  <div className="min-w-0 flex-1 space-y-2 text-sm">
                    <p className="text-ink-soft">
                      {r.business.businessName} {r.business.status !== 'APPROVED' && <Badge tone="warn">business {r.business.status.toLowerCase().replace('_', ' ')}</Badge>} · {r.category?.name ?? 'No category'}
                    </p>
                    <p className="font-semibold">
                      {kind === 'service' ? `${rupees(r.priceFrom)}${r.priceTo ? ` – ${rupees(r.priceTo)}` : ''} ${unit(r.priceUnit)}` : `${rupees(r.price)} per ${r.unit}${r.sku ? ` · SKU ${r.sku}` : ''}`}
                    </p>
                    {r.description && <p className="whitespace-pre-line">{r.description}</p>}
                    {kind === 'service' && r.videoUrl && <a href={r.videoUrl} target="_blank" rel="noreferrer nofollow" className="text-burgundy underline">Video link</a>}
                    {kind === 'service' && r.packages.length > 0 && (
                      <details>
                        <summary className="cursor-pointer font-semibold">{r.packages.length} package(s)</summary>
                        <ul className="mt-2 space-y-2">
                          {r.packages.map((p: any) => (
                            <li key={p.id} className="rounded-lg border border-line p-3">
                              <p className="font-semibold">{p.name} · {rupees(p.price)}</p>
                              {p.description && <p className="text-ink-soft">{p.description}</p>}
                              {p.inclusions.length > 0 && <p className="text-xs">Includes: {p.inclusions.join('; ')}</p>}
                              {p.exclusions.length > 0 && <p className="text-xs">Excludes: {p.exclusions.join('; ')}</p>}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {r.reviewNote && <p className="text-xs text-danger">Last note: {r.reviewNote}</p>}
                    <p className="text-xs text-ink-soft">Last changed {fmtDate(r.updatedAt)}</p>
                    {r.status !== 'APPROVED' && r.status !== 'REJECTED' && (
                      <DecisionButtons
                        subject="this listing"
                        onApprove={async () => { await decide(r.id, 'APPROVE'); toast('Listing approved'); void list.reload(); }}
                        onReject={async (reason) => { await decide(r.id, 'REJECT', reason); toast('Listing rejected', 'info'); void list.reload(); }}
                      />
                    )}
                    {r.status === 'APPROVED' && (
                      <ConfirmAction label="Withdraw approval" danger title="Withdraw approval?" description="The listing is hidden and the business is told why." reason="required" reasonLabel="Reason (shown to the business)" confirmLabel="Withdraw" onConfirm={async (reason) => { await decide(r.id, 'REJECT', reason); toast('Approval withdrawn', 'info'); void list.reload(); }} />
                    )}
                    {r.status === 'REJECTED' && (
                      <ConfirmAction label="Approve" className="btn-primary btn-sm" title="Approve this listing?" confirmLabel="Approve" onConfirm={async () => { await decide(r.id, 'APPROVE'); toast('Listing approved'); void list.reload(); }} />
                    )}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

interface CategoryForm extends Record<string, unknown> {
  name: string;
  nameTa: string;
  slug: string;
  description: string;
  sortOrder: string;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
}

function CategoryEditor({ cat, onClose, onSaved }: { cat: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const form = useForm<CategoryForm>({
    name: cat?.name ?? '',
    nameTa: cat?.nameTa ?? '',
    slug: cat?.slug ?? '',
    description: cat?.description ?? '',
    sortOrder: String(cat?.sortOrder ?? 0),
    isActive: cat?.isActive ?? true,
    seoTitle: cat?.seoTitle ?? '',
    seoDescription: cat?.seoDescription ?? '',
  });
  const v = form.values;
  const save = (e: FormEvent) => {
    e.preventDefault();
    void form.submit(async () => {
    const body = {
      name: v.name.trim(),
      nameTa: v.nameTa.trim() || undefined,
      description: v.description.trim() || undefined,
      sortOrder: Number(v.sortOrder) || 0,
      isActive: v.isActive,
      seoTitle: v.seoTitle.trim() || undefined,
      seoDescription: v.seoDescription.trim() || undefined,
    };
    if (cat) await api.patch(`/admin/marketplace/categories/${cat.id}`, body);
    else await api.post('/admin/marketplace/categories', { ...body, slug: v.slug.trim() || undefined });
    toast(cat ? 'Category saved' : 'Category created');
    onSaved();
    });
  };
  return (
    <Modal open onClose={onClose} title={cat ? `Edit ${cat.name}` : 'New category'} wide>
      <form onSubmit={save} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name (English)" required error={form.errors.name}><input className="input" maxLength={60} value={v.name} onChange={(e) => form.set('name', e.target.value)} /></Field>
          <Field label="Name (Tamil)" error={form.errors.nameTa}><input className="input" maxLength={80} value={v.nameTa} onChange={(e) => form.set('nameTa', e.target.value)} lang="ta" /></Field>
          <Field label="URL slug" hint={cat ? 'Fixed once created, because it is part of public links.' : 'Leave empty to make one from the name.'} error={form.errors.slug}>
            <input className="input" maxLength={60} value={v.slug} onChange={(e) => form.set('slug', e.target.value)} disabled={!!cat} />
          </Field>
          <Field label="Sort order" error={form.errors.sortOrder}><input className="input" type="number" min={0} max={1000} value={v.sortOrder} onChange={(e) => form.set('sortOrder', e.target.value)} /></Field>
        </div>
        <Field label="Description" error={form.errors.description}><textarea className="input min-h-20" maxLength={500} value={v.description} onChange={(e) => form.set('description', e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Search title" hint="Up to 70 characters." error={form.errors.seoTitle}><input className="input" maxLength={70} value={v.seoTitle} onChange={(e) => form.set('seoTitle', e.target.value)} /></Field>
          <Field label="Search description" hint="Up to 170 characters." error={form.errors.seoDescription}><input className="input" maxLength={170} value={v.seoDescription} onChange={(e) => form.set('seoDescription', e.target.value)} /></Field>
        </div>
        <Check checked={v.isActive} onChange={(x) => form.set('isActive', x)}>Active (shown in the marketplace and to businesses)</Check>
        {form.formError && <ErrorNote error={form.formError} />}
        <button type="submit" className="btn-primary w-full" disabled={form.pending || v.name.trim().length < 2}>Save</button>
      </form>
    </Modal>
  );
}

function Categories() {
  const list = useApi<any[]>('/admin/marketplace/categories');
  const toast = useToast();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  return (
    <>
      <div className="mb-4 flex justify-end">
        <button type="button" className="btn-primary btn-sm" onClick={() => setEditing(null)}>New category</button>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          empty="No categories yet."
          columns={[
            { header: 'Order', cell: (r) => r.sortOrder },
            { header: 'Name', cell: (r) => <span className="flex flex-col"><span className="font-semibold">{r.name}</span>{r.nameTa && <span className="text-xs text-ink-soft" lang="ta">{r.nameTa}</span>}</span> },
            { header: 'Slug', cell: (r) => <code className="text-xs">{r.slug}</code> },
            { header: 'Businesses', cell: (r) => r._count.businesses },
            { header: 'Services', cell: (r) => r._count.services },
            { header: 'Products', cell: (r) => r._count.products },
            { header: 'Status', cell: (r) => (r.isActive ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>) },
            {
              header: '',
              className: 'text-right',
              cell: (r) => {
                const inUse = r._count.businesses + r._count.services + r._count.products > 0;
                return (
                  <div className="flex justify-end gap-2">
                    <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(r)}>Edit</button>
                    {!inUse && (
                      <ConfirmAction label="Delete" danger title={`Delete ${r.name}?`} description="Only unused categories can be deleted." confirmLabel="Delete" onConfirm={async () => { await api.del(`/admin/marketplace/categories/${r.id}`); toast('Category deleted'); void list.reload(); }} />
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      )}
      {editing !== undefined && <CategoryEditor cat={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void list.reload(); }} />}
    </>
  );
}

function Reviews() {
  const f = useListFilters();
  const list = useApi<Page<any>>('/admin/marketplace/reviews', { page: f.page, pageSize: 20, status: f.status || undefined });
  const toast = useToast();
  const setStatus = async (id: string, status: 'PUBLISHED' | 'HIDDEN', reason: string) => {
    await api.patch(`/admin/marketplace/reviews/${id}`, { status, reason });
    toast(status === 'HIDDEN' ? 'Review hidden' : 'Review published');
    void list.reload();
  };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={opts(['PUBLISHED', 'HIDDEN', 'FLAGGED'])} placeholder="All reviews" />
        <p className="text-xs text-ink-soft">Reviews can only be written by the customer of a completed booking. Hide a review only if it breaks the content rules, never because it is negative.</p>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : list.data!.items.length === 0 ? (
        <Empty title="No reviews here" />
      ) : (
        <ul className="space-y-3">
          {list.data!.items.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-white p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2"><Stars value={r.rating} /><span className="font-semibold">{r.business.businessName}</span></span>
                <StatusBadge status={r.status} />
              </div>
              {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
              {r.comment && <p className="mt-1 whitespace-pre-line">{r.comment}</p>}
              {r.vendorReply && <p className="mt-2 border-l-2 border-gold pl-3 text-ink-soft">Reply: {r.vendorReply}</p>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-soft">{r.customer.fullName} · {fmtDate(r.createdAt)}</span>
                {r.status === 'HIDDEN' ? (
                  <ConfirmAction label="Publish" title="Publish this review again?" reason="required" reasonLabel="Reason (audit log)" confirmLabel="Publish" onConfirm={(reason) => setStatus(r.id, 'PUBLISHED', reason)} />
                ) : (
                  <ConfirmAction label="Hide" danger title="Hide this review?" description="It stops counting towards the business rating." reason="required" reasonLabel="Which content rule it breaks (audit log)" confirmLabel="Hide" onConfirm={(reason) => setStatus(r.id, 'HIDDEN', reason)} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

export function MarketplaceAdmin({ initialTab, initialKind }: { initialTab?: string | null; initialKind?: string | null }) {
  const [tab, setTab] = useState<Tab>(initialTab === 'categories' || initialTab === 'reviews' ? initialTab : 'listings');
  return (
    <>
      <PageHeader title="Marketplace" subtitle="Listing review, categories and customer reviews." />
      <div className="mb-5">
        <Tabs tabs={[{ key: 'listings', label: 'Listings' }, { key: 'categories', label: 'Categories' }, { key: 'reviews', label: 'Reviews' }]} value={tab} onChange={setTab} />
      </div>
      {tab === 'listings' && <Listings initialKind={initialKind === 'product' ? 'product' : 'service'} />}
      {tab === 'categories' && <Categories />}
      {tab === 'reviews' && <Reviews />}
    </>
  );
}
