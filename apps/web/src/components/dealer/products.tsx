'use client';

import { dealerProductSchema } from '@vivahaa/shared';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { FileButton, IMAGE_TYPES } from '@/components/portal/file-button';
import { Badge, Check, ConfirmAction, DataTable, ErrorNote, Field, Loading, Modal, PageHeader, Select, StatusBadge, useForm } from '@/components/ui';
import { useCategories, useBusiness } from '@/components/business/profile';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Product {
  id: string;
  name: string;
  description: string | null;
  kind: 'PRODUCT' | 'SERVICE';
  price: number;
  unit: string;
  sku: string | null;
  isActive: boolean;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  category: { slug: string; name: string } | null;
  inventory: { trackInventory: boolean; stockQuantity: number; lowStockThreshold: number } | null;
  imageUrl: string | null;
  lowStock: boolean;
}

const KINDS = [
  { value: 'PRODUCT', label: 'Product' },
  { value: 'SERVICE', label: 'Service' },
];

function ProductForm({ product, onDone }: { product?: Product; onDone: () => void }) {
  const toast = useToast();
  const cats = useCategories();
  const f = useForm(
    {
      categorySlug: product?.category?.slug ?? '',
      name: product?.name ?? '',
      description: product?.description ?? '',
      kind: product?.kind ?? 'PRODUCT',
      price: product?.price ?? ('' as number | string),
      unit: product?.unit ?? 'item',
      sku: product?.sku ?? '',
      trackInventory: product?.inventory?.trackInventory ?? false,
      stockQuantity: product?.inventory?.stockQuantity ?? (0 as number | string),
      lowStockThreshold: product?.inventory?.lowStockThreshold ?? (5 as number | string),
      isActive: product?.isActive ?? true,
    },
    dealerProductSchema,
  );
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit((v) => {
          // Stock on hand changes through "Adjust stock" so every change has a reason on record.
          const body = product ? { ...v, stockQuantity: undefined } : v;
          return product ? api.patch(`/business/me/products/${product.id}`, body) : api.post('/business/me/products', body);
        });
        if (ok) {
          toast(product ? 'Product updated' : 'Product added. It appears to customers once approved.');
          onDone();
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
        <Field label="Name" required error={f.errors.name}>
          <input className="input" maxLength={150} value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />
        </Field>
        <Field label="Type" error={f.errors.kind}>
          <Select value={f.values.kind} onChange={(v) => f.set('kind', v as 'PRODUCT' | 'SERVICE')} options={KINDS} />
        </Field>
      </div>
      <Field label="Category" error={f.errors.categorySlug}>
        <Select value={f.values.categorySlug} onChange={(v) => f.set('categorySlug', v)} options={(cats.data ?? []).map((c) => ({ value: c.slug, label: c.name, labelTa: c.nameTa ?? undefined }))} placeholder="None" />
      </Field>
      <Field label="Description" error={f.errors.description}>
        <textarea className="input min-h-20" maxLength={3000} value={f.values.description} onChange={(e) => f.set('description', e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Price (₹)" required error={f.errors.price}>
          <input className="input" type="number" min={0} value={f.values.price} onChange={(e) => f.set('price', e.target.value)} />
        </Field>
        <Field label="Per" hint="item, kg, set…" error={f.errors.unit}>
          <input className="input" maxLength={30} value={f.values.unit} onChange={(e) => f.set('unit', e.target.value)} />
        </Field>
        <Field label="SKU" hint="Optional" error={f.errors.sku}>
          <input className="input" maxLength={60} value={f.values.sku} onChange={(e) => f.set('sku', e.target.value)} />
        </Field>
      </div>
      <Check checked={f.values.trackInventory} onChange={(v) => f.set('trackInventory', v)}>Track stock for this item</Check>
      {f.values.trackInventory && (
        <div className="grid gap-4 sm:grid-cols-2">
          {!product && (
            <Field label="Opening stock" error={f.errors.stockQuantity}>
              <input className="input" type="number" min={0} value={f.values.stockQuantity} onChange={(e) => f.set('stockQuantity', e.target.value)} />
            </Field>
          )}
          <Field label="Low-stock alert at" error={f.errors.lowStockThreshold}>
            <input className="input" type="number" min={0} value={f.values.lowStockThreshold} onChange={(e) => f.set('lowStockThreshold', e.target.value)} />
          </Field>
        </div>
      )}
      <Check checked={f.values.isActive} onChange={(v) => f.set('isActive', v)}>Show to customers</Check>
      {f.formError && <ErrorNote error={f.formError} />}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={f.pending}>{f.pending ? 'Saving…' : product ? 'Save' : 'Add product'}</button>
      </div>
    </form>
  );
}

function StockForm({ product, onDone }: { product: Product; onDone: () => void }) {
  const toast = useToast();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const current = product.inventory?.stockQuantity ?? 0;
  const n = Number(delta);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError(null);
        try {
          await api.post(`/business/me/products/${product.id}/stock`, { delta: n, reason: reason.trim() });
          toast('Stock updated');
          onDone();
        } catch (err) {
          setError(err);
        } finally {
          setPending(false);
        }
      }}
    >
      <p className="text-sm">In stock now: <strong>{current}</strong></p>
      <Field label="Change" hint="Positive to add (for example 10), negative to remove (for example -2).">
        <input className="input" type="number" step={1} value={delta} onChange={(e) => setDelta(e.target.value)} />
      </Field>
      <Field label="Reason" hint="Kept in the audit log, for example 'New delivery' or 'Damaged'.">
        <input className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {Number.isInteger(n) && n !== 0 && <p className="text-sm text-ink-soft">New stock: {current + n}</p>}
      {error ? <ErrorNote error={error} /> : null}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={pending || !Number.isInteger(n) || n === 0 || reason.trim().length < 2 || current + n < 0}>Update stock</button>
      </div>
    </form>
  );
}

type Editing = { kind: 'product'; product?: Product } | { kind: 'stock'; product: Product } | null;

export function ProductsPage() {
  const biz = useBusiness();
  const list = useApi<Product[]>('/business/me/products');
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading />;
  const done = () => {
    setEditing(null);
    void list.reload();
  };
  return (
    <>
      <PageHeader
        title="Products and services"
        subtitle="New items are reviewed by our team before customers can see them. Customers enquire, you send a quotation, and an accepted quotation becomes an order."
        actions={<button type="button" className="btn-primary" disabled={biz.data?.status === 'SUSPENDED'} onClick={() => setEditing({ kind: 'product' })}><Plus className="h-4 w-4" /> Add item</button>}
      />
      <DataTable
        rows={list.data}
        rowKey={(p) => p.id}
        empty="No products yet."
        columns={[
          {
            header: 'Item',
            cell: (p) => (
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-line bg-champagne/40">
                  {p.imageUrl && <img src={p.imageUrl} alt="" className="h-full w-full object-cover" />}
                </div>
                <div>
                  <p className="font-semibold">{p.name} {!p.isActive && <Badge>Hidden</Badge>}</p>
                  <p className="text-xs text-ink-soft">{p.kind === 'SERVICE' ? 'Service' : 'Product'}{p.category ? ` · ${p.category.name}` : ''}{p.sku ? ` · ${p.sku}` : ''}</p>
                </div>
              </div>
            ),
          },
          { header: 'Price', cell: (p) => `${rupees(p.price)} / ${p.unit}` },
          {
            header: 'Stock',
            cell: (p) =>
              p.inventory?.trackInventory ? (
                <span className="flex items-center gap-2">{p.inventory.stockQuantity}{p.lowStock && <Badge tone="warn">Low</Badge>}</span>
              ) : (
                <span className="text-ink-soft">Not tracked</span>
              ),
          },
          { header: 'Review', cell: (p) => <StatusBadge status={p.status} /> },
          {
            header: '',
            className: 'text-right',
            cell: (p) => (
              <div className="flex flex-wrap justify-end gap-1">
                <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing({ kind: 'product', product: p })}><Pencil className="h-4 w-4" /> Edit</button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing({ kind: 'stock', product: p })}>Adjust stock</button>
                <FileButton accept={IMAGE_TYPES} className="btn-ghost btn-sm" label={p.imageUrl ? 'Replace image' : 'Add image'} onFile={async (file) => { await api.upload(`/business/me/products/${p.id}/image`, file); toast('Image updated'); void list.reload(); }} />
                <ConfirmAction label="Delete" danger className="btn-ghost btn-sm text-danger" title={`Delete "${p.name}"?`} description="It is removed from your listing. Existing enquiries and orders are not affected." confirmLabel="Delete" onConfirm={async () => { await api.del(`/business/me/products/${p.id}`); void list.reload(); }} />
              </div>
            ),
          },
        ]}
      />
      <Modal open={editing?.kind === 'product'} onClose={() => setEditing(null)} title={editing?.kind === 'product' && editing.product ? 'Edit item' : 'Add item'} wide>
        {editing?.kind === 'product' && <ProductForm product={editing.product} onDone={done} />}
      </Modal>
      <Modal open={editing?.kind === 'stock'} onClose={() => setEditing(null)} title={editing?.kind === 'stock' ? `Adjust stock: ${editing.product.name}` : 'Adjust stock'}>
        {editing?.kind === 'stock' && <StockForm product={editing.product} onDone={done} />}
      </Modal>
    </>
  );
}
