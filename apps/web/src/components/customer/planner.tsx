'use client';

import { weddingPlanSchema } from '@vivahaa/shared';
import clsx from 'clsx';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card, ErrorNote, Field, Loading, Notice, PageHeader, Spinner, Stat, StatusBadge, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, errorMessage } from '@/lib/api';
import { fmtDay, label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { stripEmpty } from '@/lib/options';

interface Planner {
  plan: { weddingDate: string | null; city: string | null; venueNotes: string | null; guestCount: number | null; totalBudget: number | null; notes: string | null };
  daysToGo: number | null;
  checklist: { id: string; title: string; phase: string; dueDate: string | null; isDone: boolean }[];
  progress: { done: number; total: number; pct: number };
  savedVendors: { businessId: string; note: string | null; available: boolean; business: { slug: string; businessName: string; city: string | null; logoUrl: string | null; categories: { name: string }[] } }[];
  bookings: { id: string; bookingNumber: string; status: string; eventDate: string; totalAmount: number; paidAmount: number; business: { businessName: string } }[];
  orders: { id: string; orderNumber: string; status: string; totalAmount: number; paidAmount: number; business: { businessName: string } }[];
  categories: { slug: string; name: string; nameTa: string | null; selected: boolean; booked: boolean }[];
  budget: { total: number | null; committed: number; paid: number; remaining: number | null; overBudget: boolean; byCategory: { category: string; committed: number; paid: number }[] };
}

const PHASES = ['PLANNING', 'VENUE', 'RITUALS', 'VENDORS', 'GUESTS', 'PERSONAL', 'FINAL'];

export function PlannerPage() {
  const data = useApi<Planner>('/planner');
  const toast = useToast();
  const { label: tl } = useI18n();
  if (data.error) return <ErrorNote error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading />;
  const d = data.data;
  return (
    <>
      <PageHeader title="Wedding planner" subtitle="Your private plan: dates, budget, checklist and the vendors you are considering." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Days to go" value={d.daysToGo == null ? '—' : d.daysToGo < 0 ? 'Married!' : d.daysToGo} hint={d.plan.weddingDate ? fmtDay(d.plan.weddingDate) : 'Set your wedding date'} />
        <Stat label="Checklist" value={`${d.progress.pct}%`} hint={`${d.progress.done} of ${d.progress.total} done`} />
        <Stat label="Committed" value={rupees(d.budget.committed)} hint={`Paid ${rupees(d.budget.paid)}`} />
        <Stat label="Budget left" value={d.budget.remaining == null ? '—' : rupees(d.budget.remaining)} hint={d.budget.total != null ? `of ${rupees(d.budget.total)}` : 'Set a budget'} />
      </div>
      {d.budget.overBudget && <div className="mb-6"><Notice tone="warn">Your bookings and orders are above the budget you set.</Notice></div>}
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Checklist d={d} reload={data.reload} />
          <Card title="Bookings & orders">
            {d.bookings.length + d.orders.length === 0 ? (
              <p className="text-sm text-ink-soft">Nothing booked yet. <Link href="/vendors" className="text-burgundy underline">Browse vendors</Link></p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {d.bookings.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/customer/bookings/${b.id}`} className="font-medium text-burgundy hover:underline">{b.business.businessName}</Link>
                    <span className="text-ink-soft">{fmtDay(b.eventDate)} · {rupees(b.totalAmount)} (paid {rupees(b.paidAmount)})</span>
                    <StatusBadge status={b.status} />
                  </li>
                ))}
                {d.orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/customer/orders/${o.id}`} className="font-medium text-burgundy hover:underline">{o.business.businessName}</Link>
                    <span className="text-ink-soft">{rupees(o.totalAmount)} (paid {rupees(o.paidAmount)})</span>
                    <StatusBadge status={o.status} />
                  </li>
                ))}
              </ul>
            )}
            {d.budget.byCategory.length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">By category</p>
                <ul className="space-y-1 text-sm">
                  {d.budget.byCategory.map((c) => (
                    <li key={c.category} className="flex justify-between"><span>{c.category}</span><span>{rupees(c.committed)}</span></li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <PlanForm d={d} onSaved={data.setData} />
          <Card title="What we still need">
            <ul className="grid grid-cols-2 gap-2">
              {d.categories.map((c) => (
                <li key={c.slug}>
                  <label className={clsx('flex items-center gap-2 rounded-xl border px-2.5 py-2 text-sm', c.booked ? 'border-success/40 bg-success/5' : 'border-line')}>
                    <input
                      type="checkbox"
                      className="accent-burgundy"
                      checked={c.selected}
                      onChange={async (e) => {
                        const next = d.categories.filter((x) => (x.slug === c.slug ? e.target.checked : x.selected)).map((x) => x.slug);
                        try {
                          await api.put('/planner/categories', { categories: next });
                          void data.reload();
                        } catch (err) {
                          toast(errorMessage(err), 'error');
                        }
                      }}
                    />
                    <span className="flex-1">{tl({ label: c.name, labelTa: c.nameTa ?? undefined })}</span>
                    {c.booked ? <span className="text-[0.65rem] font-semibold text-success">Booked</span> : c.selected && <Link href={`/vendors?category=${c.slug}`} className="text-[0.65rem] text-burgundy underline">Find</Link>}
                  </label>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Saved vendors">
            {d.savedVendors.length === 0 ? (
              <p className="text-sm text-ink-soft">Save vendors from their page to compare them here.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.savedVendors.map((v) => (
                  <li key={v.businessId} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div>
                      {v.available ? <Link href={`/vendors/${v.business.slug}`} className="font-medium text-burgundy hover:underline">{v.business.businessName}</Link> : <span className="text-ink-soft">{v.business.businessName} (no longer listed)</span>}
                      <p className="text-xs text-ink-soft">{[v.business.categories[0]?.name, v.business.city].filter(Boolean).join(' · ')}{v.note ? ` · ${v.note}` : ''}</p>
                    </div>
                    <button type="button" aria-label={`Remove ${v.business.businessName}`} className="text-ink-soft hover:text-danger" onClick={async () => { await api.del(`/planner/vendors/${v.businessId}`); void data.reload(); }}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function PlanForm({ d, onSaved }: { d: Planner; onSaved: (p: Planner) => void }) {
  const toast = useToast();
  const f = useForm<Record<string, string>>({
    weddingDate: d.plan.weddingDate ?? '', city: d.plan.city ?? '', venueNotes: d.plan.venueNotes ?? '',
    guestCount: d.plan.guestCount?.toString() ?? '', totalBudget: d.plan.totalBudget?.toString() ?? '', notes: d.plan.notes ?? '',
  });
  return (
    <Card title="The wedding">
      <form
        noValidate
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const payload = stripEmpty(f.values);
          const parsed = weddingPlanSchema.safeParse(payload);
          if (!parsed.success) {
            f.setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
            return;
          }
          const r = await f.submit(() => api.put<Planner>('/planner', payload));
          if (r) {
            onSaved(r);
            toast('Plan saved');
          }
        }}
      >
        <Field label="Wedding date" error={f.errors.weddingDate}><input className="input" type="date" value={f.values.weddingDate} onChange={(e) => f.set('weddingDate', e.target.value)} /></Field>
        <Field label="City" error={f.errors.city}><input className="input" maxLength={80} value={f.values.city} onChange={(e) => f.set('city', e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Guests" error={f.errors.guestCount}><input className="input" type="number" min={0} value={f.values.guestCount} onChange={(e) => f.set('guestCount', e.target.value)} /></Field>
          <Field label="Total budget (₹)" error={f.errors.totalBudget}><input className="input" type="number" min={0} value={f.values.totalBudget} onChange={(e) => f.set('totalBudget', e.target.value)} /></Field>
        </div>
        <Field label="Venue notes" error={f.errors.venueNotes}><input className="input" maxLength={300} value={f.values.venueNotes} onChange={(e) => f.set('venueNotes', e.target.value)} /></Field>
        <Field label="Notes" error={f.errors.notes}><textarea className="input min-h-20" maxLength={5000} value={f.values.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        {f.formError && <ErrorNote error={f.formError} />}
        <button className="btn-primary w-full" disabled={f.pending}>{f.pending && <Spinner />} Save</button>
      </form>
    </Card>
  );
}

function Checklist({ d, reload }: { d: Planner; reload: () => Promise<void> }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [phase, setPhase] = useState('PLANNING');
  const [due, setDue] = useState('');
  const [pending, setPending] = useState(false);
  const [items, setItems] = useState(d.checklist);
  useEffect(() => setItems(d.checklist), [d.checklist]);
  return (
    <Card
      title="Checklist"
      actions={
        <button
          type="button"
          className="btn-outline btn-sm"
          onClick={async () => {
            try {
              const r = await api.post<{ added: number }>('/planner/checklist/suggested');
              toast(r.added ? `Added ${r.added} suggested tasks` : 'All suggested tasks are already on your list', 'info');
              await reload();
            } catch (e) {
              toast(errorMessage(e), 'error');
            }
          }}
        >
          Add suggested tasks
        </button>
      }
    >
      <form
        className="mb-4 grid gap-2 sm:grid-cols-[1fr_140px_150px_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          if (title.trim().length < 2) return;
          setPending(true);
          try {
            await api.post('/planner/checklist', { title: title.trim(), phase, dueDate: due || undefined });
            setTitle('');
            setDue('');
            await reload();
          } catch (err) {
            toast(errorMessage(err), 'error');
          } finally {
            setPending(false);
          }
        }}
      >
        <label className="sr-only" htmlFor="task">New task</label>
        <input id="task" className="input" placeholder="Add a task" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className="input" aria-label="Phase" value={phase} onChange={(e) => setPhase(e.target.value)}>
          {PHASES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
        </select>
        <input className="input" type="date" aria-label="Due date" value={due} onChange={(e) => setDue(e.target.value)} />
        <button className="btn-primary" disabled={pending || title.trim().length < 2} aria-label="Add task">{pending ? <Spinner /> : <Plus className="h-4 w-4" />}</button>
      </form>
      {items.length === 0 ? (
        <p className="text-sm text-ink-soft">No tasks yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-burgundy"
                checked={c.isDone}
                aria-label={`Mark "${c.title}" ${c.isDone ? 'not done' : 'done'}`}
                onChange={async (e) => {
                  const isDone = e.target.checked;
                  setItems((s) => s.map((x) => (x.id === c.id ? { ...x, isDone } : x)));
                  try {
                    await api.patch(`/planner/checklist/${c.id}`, { isDone });
                    void reload();
                  } catch (err) {
                    toast(errorMessage(err), 'error');
                    setItems((s) => s.map((x) => (x.id === c.id ? { ...x, isDone: !isDone } : x)));
                  }
                }}
              />
              <span className={clsx('flex-1', c.isDone && 'text-ink-soft line-through')}>{c.title}</span>
              <span className="hidden text-xs text-ink-soft sm:inline">{label(c.phase)}</span>
              <span className={clsx('w-24 text-right text-xs', !c.isDone && c.dueDate && c.dueDate < new Date().toISOString().slice(0, 10) ? 'font-semibold text-danger' : 'text-ink-soft')}>{c.dueDate ? fmtDay(c.dueDate) : ''}</span>
              <button type="button" aria-label={`Delete "${c.title}"`} className="text-ink-soft hover:text-danger" onClick={async () => { await api.del(`/planner/checklist/${c.id}`); void reload(); }}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
