'use client';

import { PLAN_FEATURE_KEYS, membershipPlanSchema, type PlanFeatureKey } from '@vivahaa/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Card, Check, ConfirmAction, DataTable, ErrorNote, Field, Loading, Modal, Notice, PageHeader, Pagination, Select, StatusBadge, Tabs, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDate, fmtDateTime, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { FilterBar, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

const NUMERIC_FEATURES: PlanFeatureKey[] = ['profileViewsPerMonth', 'interestsPerDay', 'contactViewsPerMonth', 'profileEditsPerMonth'];
const TEXT_FEATURES: PlanFeatureKey[] = ['supportLevel'];
const FEATURE_KEYS = Object.keys(PLAN_FEATURE_KEYS) as PlanFeatureKey[];
const GROUPS = [
  { value: 'FREE', label: 'Free' },
  { value: 'STANDARD', label: 'Standard' },
  { value: 'ELITE', label: 'Elite' },
  { value: 'CUSTOM', label: 'Custom' },
];

const parseFeature = (v: string): boolean | number | string => (v === 'true' ? true : v === 'false' ? false : /^-?\d+$/.test(v) ? Number(v) : v);

interface PlanForm extends Record<string, unknown> {
  code: string;
  name: string;
  group: string;
  description: string;
  price: string;
  durationDays: string;
  discountPct: string;
  discountValidUntil: string;
  isActive: boolean;
  isPublic: boolean;
  isRecommended: boolean;
  sortOrder: string;
  displayFeatures: string;
  eliteBenefits: string;
  features: Record<string, string | boolean>;
}

function toForm(p: any | null): PlanForm {
  const features: Record<string, string | boolean> = {};
  for (const k of FEATURE_KEYS) {
    const row = p?.features?.find((f: any) => f.key === k);
    const v = row ? parseFeature(row.value) : undefined;
    features[k] = NUMERIC_FEATURES.includes(k) || TEXT_FEATURES.includes(k) ? (v === undefined ? '' : String(v)) : v === true;
  }
  return {
    code: p?.code ?? '',
    name: p?.name ?? '',
    group: p?.group ?? 'STANDARD',
    description: p?.description ?? '',
    price: String(p?.price ?? ''),
    durationDays: String(p?.durationDays ?? 30),
    discountPct: String(p?.discountPct ?? 0),
    discountValidUntil: p?.discountValidUntil ? String(p.discountValidUntil).slice(0, 10) : '',
    isActive: p?.isActive ?? true,
    isPublic: p?.isPublic ?? true,
    isRecommended: p?.isRecommended ?? false,
    sortOrder: String(p?.sortOrder ?? 0),
    displayFeatures: (p?.displayFeatures ?? []).join('\n'),
    eliteBenefits: (p?.eliteBenefits ?? []).join('\n'),
    features,
  };
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

function PlanEditor({ plan, onClose, onSaved }: { plan: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const form = useForm<PlanForm>(toForm(plan));
  const v = form.values;
  const setFeature = (k: string, val: string | boolean) => form.set('features', { ...v.features, [k]: val });

  const save = (e: FormEvent) => {
    e.preventDefault();
    const features: Record<string, boolean | number | string> = {};
    for (const k of FEATURE_KEYS) {
      const val = v.features[k];
      if (typeof val === 'boolean') {
        if (val) features[k] = true;
      } else if (val.trim() !== '') {
        features[k] = NUMERIC_FEATURES.includes(k) ? Number(val) : val.trim();
      }
    }
    const body = {
      code: v.code.trim(),
      name: v.name.trim(),
      group: v.group,
      description: v.description.trim() || undefined,
      price: v.price,
      durationDays: v.durationDays,
      discountPct: v.discountPct || 0,
      discountValidUntil: v.discountValidUntil || null,
      isActive: v.isActive,
      isPublic: v.isPublic,
      isRecommended: v.isRecommended,
      sortOrder: v.sortOrder || 0,
      displayFeatures: lines(v.displayFeatures),
      eliteBenefits: lines(v.eliteBenefits),
      features,
    };
    const parsed = membershipPlanSchema.safeParse(body);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
      form.setErrors(fe);
      form.setFormError('Please correct the highlighted fields.');
      return;
    }
    void form.submit(async () => {
      if (plan) await api.patch(`/admin/memberships/plans/${plan.id}`, { ...body, code: undefined });
      else await api.post('/admin/memberships/plans', body);
      toast(plan ? 'Plan saved' : 'Plan created');
      onSaved();
    });
  };

  return (
    <Modal open onClose={onClose} title={plan ? `Edit ${plan.name}` : 'New plan'} wide>
      <form onSubmit={save} className="space-y-5" noValidate>
        {plan && <Notice>Changes apply to new purchases only. Members who already paid keep what they bought until it ends.</Notice>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Plan code" required hint={plan ? 'Fixed once created.' : 'Capital letters, digits and underscores.'} error={form.errors.code}>
            <input className="input" value={v.code} onChange={(e) => form.set('code', e.target.value.toUpperCase())} disabled={!!plan} maxLength={30} />
          </Field>
          <Field label="Name" required error={form.errors.name}><input className="input" value={v.name} onChange={(e) => form.set('name', e.target.value)} maxLength={60} /></Field>
          <Field label="Group" error={form.errors.group}><Select value={v.group} onChange={(x) => form.set('group', x)} options={GROUPS} /></Field>
          <Field label="Price (₹)" required hint="Whether GST is added on top is set in Settings." error={form.errors.price}><input className="input" type="number" min={0} value={v.price} onChange={(e) => form.set('price', e.target.value)} /></Field>
          <Field label="Duration (days)" required error={form.errors.durationDays}><input className="input" type="number" min={1} max={3650} value={v.durationDays} onChange={(e) => form.set('durationDays', e.target.value)} /></Field>
          <Field label="Sort order" error={form.errors.sortOrder}><input className="input" type="number" min={0} value={v.sortOrder} onChange={(e) => form.set('sortOrder', e.target.value)} /></Field>
          <Field label="Discount %" error={form.errors.discountPct}><input className="input" type="number" min={0} max={90} value={v.discountPct} onChange={(e) => form.set('discountPct', e.target.value)} /></Field>
          <Field label="Discount ends" hint="Leave empty for no end date." error={form.errors.discountValidUntil}><input className="input" type="date" value={v.discountValidUntil} onChange={(e) => form.set('discountValidUntil', e.target.value)} /></Field>
        </div>
        <Field label="Description" error={form.errors.description}><textarea className="input min-h-16" maxLength={500} value={v.description} onChange={(e) => form.set('description', e.target.value)} /></Field>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Check checked={v.isActive} onChange={(x) => form.set('isActive', x)}>On sale</Check>
          <Check checked={v.isPublic} onChange={(x) => form.set('isPublic', x)}>Shown on the membership page</Check>
          <Check checked={v.isRecommended} onChange={(x) => form.set('isRecommended', x)}>Mark as recommended</Check>
        </div>

        <fieldset className="rounded-xl border border-line p-4">
          <legend className="px-2 text-sm font-semibold">What the plan unlocks</legend>
          <p className="mb-3 text-xs text-ink-soft">These values are enforced by the server. For limits, −1 means unlimited and empty means the feature is not included.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {FEATURE_KEYS.map((k) =>
              typeof v.features[k] === 'boolean' ? (
                <Check key={k} checked={v.features[k] as boolean} onChange={(x) => setFeature(k, x)}>{PLAN_FEATURE_KEYS[k]}</Check>
              ) : (
                <Field key={k} label={PLAN_FEATURE_KEYS[k]}>
                  <input className="input" type={NUMERIC_FEATURES.includes(k) ? 'number' : 'text'} min={-1} maxLength={60} value={v.features[k] as string} onChange={(e) => setFeature(k, e.target.value)} />
                </Field>
              ),
            )}
          </div>
          {form.errors.features && <p className="mt-2 text-xs text-danger">{form.errors.features}</p>}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Selling points shown on the plan card" hint="One per line. Only state what the plan actually includes." error={form.errors.displayFeatures}>
            <textarea className="input min-h-28" value={v.displayFeatures} onChange={(e) => form.set('displayFeatures', e.target.value)} />
          </Field>
          <Field label="Elite benefits" hint="One per line. Leave empty for non-elite plans." error={form.errors.eliteBenefits}>
            <textarea className="input min-h-28" value={v.eliteBenefits} onChange={(e) => form.set('eliteBenefits', e.target.value)} />
          </Field>
        </div>
        {form.formError && <ErrorNote error={form.formError} />}
        <button type="submit" className="btn-primary w-full" disabled={form.pending}>Save plan</button>
      </form>
    </Modal>
  );
}

function Plans() {
  const list = useApi<any[]>('/admin/memberships/plans');
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">Plans marked “Check before launch” were created from the starter data. Confirm their prices and limits, then save, before taking real payments.</p>
        <button type="button" className="btn-primary btn-sm" onClick={() => setEditing(null)}>New plan</button>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          empty="No plans yet."
          columns={[
            { header: 'Plan', cell: (r) => <span className="flex flex-col"><span className="font-semibold">{r.name}</span><code className="text-xs text-ink-soft">{r.code}</code></span> },
            { header: 'Group', cell: (r) => GROUPS.find((g) => g.value === r.group)?.label ?? r.group },
            { header: 'Price', cell: (r) => <span className="flex flex-col"><span>{rupees(r.price)}</span>{r.discountPct > 0 && <span className="text-xs text-success">−{r.discountPct}%{r.discountValidUntil ? ` until ${fmtDate(r.discountValidUntil)}` : ''}</span>}</span> },
            { header: 'Duration', cell: (r) => `${r.durationDays} days` },
            { header: 'Active members', cell: (r) => r._count.subscriptions },
            {
              header: 'Flags',
              cell: (r) => (
                <span className="flex flex-wrap gap-1">
                  {r.isActive ? <Badge tone="good">On sale</Badge> : <Badge>Off sale</Badge>}
                  {!r.isPublic && <Badge>Hidden</Badge>}
                  {r.isRecommended && <Badge tone="gold">Recommended</Badge>}
                  {r.needsAdminReview && <Badge tone="warn">Check before launch</Badge>}
                </span>
              ),
            },
            { header: '', className: 'text-right', cell: (r) => <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(r)}>Edit</button> },
          ]}
        />
      )}
      {editing !== undefined && <PlanEditor plan={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void list.reload(); }} />}
    </>
  );
}

function Subscriptions() {
  const f = useListFilters('ACTIVE');
  const [planCode, setPlanCode] = useState('');
  const plans = useApi<any[]>('/admin/memberships/plans');
  const list = useApi<Page<any>>('/admin/memberships/subscriptions', { ...f.params, planCode: planCode || undefined });
  const toast = useToast();
  return (
    <>
      <FilterBar f={f} statuses={opts(['ACTIVE', 'PENDING_PAYMENT', 'EXPIRED', 'CANCELLED', 'REFUNDED'])} placeholder="Member name or email">
        <Select className="max-w-[12rem]" aria-label="Plan" value={planCode} onChange={(x) => { setPlanCode(x); f.setPage(1); }} options={(plans.data ?? []).map((p) => ({ value: p.code, label: p.name }))} placeholder="All plans" />
      </FilterBar>
      <p className="mb-3 text-xs text-ink-soft">To give a member a membership (for example after an offline payment), open the member from <Link href="/admin/customers" className="underline">Customers</Link> and use “Grant membership”. Grants are recorded with your name and reason.</p>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No memberships match."
          columns={[
            { header: 'Member', cell: (r) => <Link href={`/admin/customers/${r.user.id}`} className="flex flex-col hover:underline"><span className="font-semibold text-burgundy">{r.user.fullName}</span><span className="text-xs text-ink-soft">{r.user.email}</span></Link> },
            { header: 'Plan', cell: (r) => r.plan.name },
            { header: 'Paid', cell: (r) => (r.amount > 0 ? rupees(r.amount) : <Badge>Granted</Badge>) },
            { header: 'Starts', cell: (r) => fmtDate(r.startsAt) },
            { header: 'Ends', cell: (r) => fmtDate(r.endsAt) },
            { header: 'Created', cell: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              header: '',
              className: 'text-right',
              cell: (r) =>
                r.status === 'ACTIVE' && (
                  <ConfirmAction
                    label="Cancel"
                    danger
                    title={`Cancel ${r.user.fullName}'s ${r.plan.name} membership?`}
                    description="Paid features stop immediately. This does not refund the payment; refund it from Payments if that is owed."
                    reason="required"
                    reasonLabel="Reason (audit log)"
                    reasonMin={5}
                    confirmLabel="Cancel membership"
                    onConfirm={async (reason) => { await api.post(`/admin/memberships/subscriptions/${r.id}/cancel`, { reason }); toast('Membership cancelled', 'info'); void list.reload(); }}
                  />
                ),
            },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

export function MembershipsAdmin({ initialTab }: { initialTab?: string | null }) {
  const [tab, setTab] = useState<'plans' | 'subscriptions'>(initialTab === 'subscriptions' ? 'subscriptions' : 'plans');
  return (
    <>
      <PageHeader title="Memberships" subtitle="Plans, prices and what each plan unlocks. Memberships activate only after a payment is verified by the server, or by a recorded staff grant." />
      <div className="mb-5">
        <Tabs tabs={[{ key: 'plans', label: 'Plans' }, { key: 'subscriptions', label: 'Member subscriptions' }]} value={tab} onChange={setTab} />
      </div>
      {tab === 'plans' ? <Plans /> : <Subscriptions />}
      <Card className="mt-8" title="How prices reach members">
        <p className="text-sm text-ink-soft">The membership page and checkout read these plans directly. GST is added at checkout when a seller GSTIN is configured, unless Settings say prices already include GST. Online payments stay off until Razorpay keys are configured on the server.</p>
      </Card>
    </>
  );
}
