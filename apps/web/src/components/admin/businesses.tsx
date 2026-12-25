'use client';

import { BUSINESS_STATUSES, DOCUMENT_TYPES, labelOf } from '@vivahaa/shared';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Badge, Card, Check, ConfirmAction, DataTable, ErrorNote, Field, KeyValues, Loading, Modal, Notice, PageHeader, Pagination, Select, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDate, fmtDateTime, label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { DecisionButtons, FilterBar, opts, useListFilters } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

export type BizKind = 'vendors' | 'dealers';
const NOUN: Record<BizKind, { one: string; many: string }> = {
  vendors: { one: 'vendor', many: 'Vendors' },
  dealers: { one: 'service partner', many: 'Service partners' },
};

export function BusinessesList({ kind, initialStatus }: { kind: BizKind; initialStatus?: string | null }) {
  const f = useListFilters(initialStatus && (BUSINESS_STATUSES as readonly string[]).includes(initialStatus) ? initialStatus : '');
  const list = useApi<Page<any>>(`/admin/${kind}`, f.params);
  return (
    <>
      <PageHeader
        title={NOUN[kind].many}
        subtitle={kind === 'vendors' ? 'Wedding service businesses listed in the marketplace.' : 'Partners who refer and assist members, and sell wedding products.'}
      />
      <FilterBar f={f} statuses={opts(BUSINESS_STATUSES)} placeholder="Name, code or city" />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No businesses match."
          columns={[
            {
              header: 'Business',
              cell: (r) => (
                <span className="flex flex-col">
                  <Link href={`/admin/${kind}/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.businessName}</Link>
                  <span className="text-xs text-ink-soft">{r.code} · {r.ownerName}</span>
                </span>
              ),
            },
            { header: 'City', cell: (r) => r.city },
            { header: 'Categories', cell: (r) => <span className="text-xs">{r.categories.map((c: any) => c.name).join(', ') || '—'}</span> },
            { header: kind === 'vendors' ? 'Services · bookings' : 'Products · members', cell: (r) => (kind === 'vendors' ? `${r._count.services} · ${r._count.bookings}` : `${r._count.products} · ${r._count.referrals}`) },
            { header: 'Rating', cell: (r) => (r.ratingCount ? `${r.ratingAvg.toFixed(1)} (${r.ratingCount})` : '—') },
            { header: 'Commission', cell: (r) => `${r.commissionPct}%` },
            {
              header: 'Flags',
              cell: (r) => (
                <span className="flex flex-wrap gap-1">
                  {r.isVerified && <Badge tone="good">Verified</Badge>}
                  {r.isFeatured && <Badge tone="gold">Featured</Badge>}
                  {r.tier === 'PRESTIGE' && <Badge tone="info">Prestige</Badge>}
                  {r.owner.status !== 'ACTIVE' && <Badge tone="bad">Login {label(r.owner.status)}</Badge>}
                </span>
              ),
            },
            { header: 'Submitted', cell: (r) => (r.submittedAt ? fmtDate(r.submittedAt) : '—') },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
      <Pagination page={f.page} totalPages={list.data?.totalPages ?? 1} onPage={f.setPage} />
    </>
  );
}

function SettingsForm({ kind, b, onClose, onSaved }: { kind: BizKind; b: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [tier, setTier] = useState<string>(b.tier);
  const [commissionPct, setCommission] = useState(String(b.commissionPct));
  const [isFeatured, setFeatured] = useState<boolean>(b.isFeatured);
  const [featuredUntil, setFeaturedUntil] = useState<string>(b.featuredUntil ? String(b.featuredUntil).slice(0, 10) : '');
  const [dailyCapacity, setCapacity] = useState(String(b.dailyCapacity));
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const save = async () => {
    const body: Record<string, unknown> = { reason: reason.trim() };
    if (tier !== b.tier) body.tier = tier;
    if (Number(commissionPct) !== b.commissionPct) body.commissionPct = Number(commissionPct);
    if (isFeatured !== b.isFeatured) body.isFeatured = isFeatured;
    const prevUntil = b.featuredUntil ? String(b.featuredUntil).slice(0, 10) : '';
    if (featuredUntil !== prevUntil) body.featuredUntil = featuredUntil || null;
    if (kind === 'vendors' && Number(dailyCapacity) !== b.dailyCapacity) body.dailyCapacity = Number(dailyCapacity);
    if (Object.keys(body).length === 1) {
      setError('Nothing has changed.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.patch(`/admin/${kind}/${b.id}/settings`, body);
      toast('Settings saved');
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Commercial settings">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tier">
            <Select value={tier} onChange={setTier} options={[{ value: 'STANDARD', label: 'Standard' }, { value: 'PRESTIGE', label: 'Prestige' }]} />
          </Field>
          <Field label="Commission %" hint={kind === 'vendors' ? 'Charged on booking payments made through the platform.' : 'Earned on memberships bought by referred members.'}>
            <input className="input" type="number" min={0} max={50} step={0.5} value={commissionPct} onChange={(e) => setCommission(e.target.value)} />
          </Field>
          {kind === 'vendors' && (
            <Field label="Bookings per day" hint="How many events the vendor can take on one date.">
              <input className="input" type="number" min={1} max={50} value={dailyCapacity} onChange={(e) => setCapacity(e.target.value)} />
            </Field>
          )}
          <Field label="Featured until" hint="Leave empty for no end date.">
            <input className="input" type="date" value={featuredUntil} onChange={(e) => setFeaturedUntil(e.target.value)} disabled={!isFeatured} />
          </Field>
        </div>
        <Check checked={isFeatured} onChange={setFeatured}>Feature in the marketplace {b.status !== 'APPROVED' && <span className="text-xs text-ink-soft">(only approved businesses can be featured)</span>}</Check>
        <Field label="Reason for the change" hint="Recorded in the audit log.">
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
        {error ? <ErrorNote error={error} /> : null}
        <button type="button" className="btn-primary w-full" disabled={pending || reason.trim().length < 3} onClick={save}>Save settings</button>
      </div>
    </Modal>
  );
}

const DECISIONS: Array<{ action: string; from: string[]; label: string; needsReason: boolean; danger?: boolean; primary?: boolean; description: string }> = [
  { action: 'APPROVE', from: ['PENDING_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'], label: 'Approve', needsReason: false, primary: true, description: 'The business becomes active and the owner is notified.' },
  { action: 'REQUEST_CHANGES', from: ['PENDING_REVIEW', 'APPROVED'], label: 'Request changes', needsReason: true, description: 'The owner sees your note and can resubmit.' },
  { action: 'REJECT', from: ['PENDING_REVIEW', 'CHANGES_REQUESTED'], label: 'Reject', needsReason: true, danger: true, description: 'The owner is told why.' },
  { action: 'SUSPEND', from: ['APPROVED', 'PENDING_REVIEW'], label: 'Suspend', needsReason: true, danger: true, description: 'Hidden from members until reinstated. Existing bookings are not cancelled.' },
  { action: 'REINSTATE', from: ['SUSPENDED'], label: 'Reinstate', needsReason: false, primary: true, description: 'The business becomes active again.' },
];

export function BusinessDetail({ kind, id }: { kind: BizKind; id: string }) {
  const b = useApi<any>(`/admin/${kind}/${id}`);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  if (b.error) return <ErrorNote error={b.error} onRetry={b.reload} />;
  if (!b.data) return <Loading />;
  const d = b.data;
  const actions: ReactNode[] = DECISIONS.filter((x) => x.from.includes(d.status)).map((x) => (
    <ConfirmAction
      key={x.action}
      label={x.label}
      className={x.primary ? 'btn-primary btn-sm' : 'btn-outline btn-sm'}
      danger={x.danger}
      title={`${x.label}: ${d.businessName}?`}
      description={x.description}
      reason={x.needsReason ? 'required' : undefined}
      reasonLabel="Reason (shown to the owner)"
      confirmLabel={x.label}
      onConfirm={async (reason) => {
        await api.post(`/admin/${kind}/${id}/decision`, { action: x.action, reason: reason || undefined });
        toast(`${x.label}: done`);
        void b.reload();
      }}
    />
  ));
  const bookingTotal = Object.values(d.bookings as Record<string, number>).reduce((a, n) => a + n, 0);
  return (
    <>
      <PageHeader
        eyebrow={`${d.code} · ${NOUN[kind].one}`}
        title={d.businessName}
        subtitle={`Registered ${fmtDate(d.createdAt)}${d.submittedAt ? ` · submitted ${fmtDateTime(d.submittedAt)}` : ''}${d.approvedAt ? ` · approved ${fmtDate(d.approvedAt)}` : ''}`}
        actions={<><StatusBadge status={d.status} />{actions}</>}
      />
      {d.reviewNote && <div className="mb-5"><Notice tone="warn">Last review note: {d.reviewNote}</Notice></div>}
      {d.status === 'APPROVED' && kind === 'vendors' && (
        <p className="mb-5 text-sm"><Link href={`/vendors/${d.slug}`} className="text-burgundy underline" target="_blank">Open the public page</Link></p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card title="Business details">
            {(d.logoUrl || d.coverUrl) && (
              <div className="mb-4 flex gap-3">
                {d.logoUrl && <img src={d.logoUrl} alt="Logo" className="h-20 w-20 rounded-lg border border-line object-cover" />}
                {d.coverUrl && <img src={d.coverUrl} alt="Cover" className="h-20 flex-1 rounded-lg border border-line object-cover" />}
              </div>
            )}
            <KeyValues
              items={[
                ['Owner', d.ownerName],
                ['Phone', d.phone],
                !!d.publicEmail && ['Public email', d.publicEmail],
                ['Address', [d.addressLine, d.city, d.state, d.pincode].filter(Boolean).join(', ')],
                d.serviceAreas.length > 0 && ['Service areas', d.serviceAreas.join(', ')],
                ['Categories', d.categories.map((c: any) => c.name).join(', ') || '—'],
                !!d.gstNumber && ['GST number', d.gstNumber],
                !!d.website && ['Website', <a key="w" href={d.website} target="_blank" rel="noreferrer nofollow" className="text-burgundy underline">{d.website}</a>],
                !!d.instagram && ['Instagram', d.instagram],
                !!d.facebook && ['Facebook', d.facebook],
                !!d.youtube && ['YouTube', d.youtube],
              ]}
            />
            {d.description && <p className="mt-4 whitespace-pre-line text-sm">{d.description}</p>}
            {d.termsAndConditions && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-semibold">Terms and conditions</summary>
                <p className="mt-2 whitespace-pre-line text-ink-soft">{d.termsAndConditions}</p>
              </details>
            )}
          </Card>

          {kind === 'vendors' ? (
            <Card title={`Services (${d.services.length})`}>
              {d.services.length === 0 ? (
                <p className="text-sm text-ink-soft">No services yet.</p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {d.services.map((s: any) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                      <span>{s.title} <span className="text-ink-soft">· {rupees(s.priceFrom)}{s.priceTo ? ` – ${rupees(s.priceTo)}` : ''}</span>{!s.isActive && <span className="ml-2 text-xs text-ink-soft">(hidden by vendor)</span>}</span>
                      <StatusBadge status={s.status} />
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/admin/marketplace?tab=listings" className="mt-3 inline-block text-sm text-burgundy underline">Review listings</Link>
            </Card>
          ) : (
            <Card title={`Products (${d.products.length})`}>
              {d.products.length === 0 ? (
                <p className="text-sm text-ink-soft">No products yet.</p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {d.products.map((p: any) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                      <span>{p.name} <span className="text-ink-soft">· {rupees(p.price)}</span>{!p.isActive && <span className="ml-2 text-xs text-ink-soft">(hidden)</span>}</span>
                      <StatusBadge status={p.status} />
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/admin/marketplace?tab=listings&kind=product" className="mt-3 inline-block text-sm text-burgundy underline">Review listings</Link>
            </Card>
          )}

          <Card title="Documents">
            {d.verifications.length === 0 ? (
              <p className="text-sm text-ink-soft">No documents uploaded.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {d.verifications.map((v: any) => (
                  <li key={v.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>{labelOf(DOCUMENT_TYPES, v.documentType)} <span className="text-xs text-ink-soft">· {fmtDate(v.createdAt)}</span></span>
                      <StatusBadge status={v.status} />
                    </div>
                    {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="text-xs text-burgundy underline">Open document (link valid 10 minutes)</a>}
                    {v.note && <p className="text-xs text-ink-soft">{v.note}</p>}
                    {v.status === 'PENDING' && (
                      <DecisionButtons
                        subject="this document"
                        approveLabel="Accept"
                        onApprove={async () => { await api.post(`/admin/${kind}/verifications/${v.id}/decision`, { decision: 'APPROVE' }); toast('Document accepted'); void b.reload(); }}
                        onReject={async (reason) => { await api.post(`/admin/${kind}/verifications/${v.id}/decision`, { decision: 'REJECT', reason }); toast('Document rejected', 'info'); void b.reload(); }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-ink-soft">Accepting a document gives the business its “Verified” badge: it means staff checked a registration document, not that we vouch for its quality.</p>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Login account">
            <KeyValues
              items={[
                ['Name', d.owner.fullName],
                ['Email', d.owner.email ?? '—'],
                ['Mobile', d.owner.mobile ?? '—'],
                ['Email verified', d.owner.emailVerifiedAt ? fmtDate(d.owner.emailVerifiedAt) : 'No'],
                ['Account', <StatusBadge key="s" status={d.owner.status} />],
              ]}
            />
          </Card>
          <Card title="Commercial settings" actions={<button type="button" className="btn-outline btn-sm" onClick={() => setEditing(true)}>Change</button>}>
            <KeyValues
              items={[
                ['Tier', d.tier === 'PRESTIGE' ? 'Prestige' : 'Standard'],
                ['Commission', `${d.commissionPct}%`],
                ['Featured', d.isFeatured ? (d.featuredUntil ? `Until ${fmtDate(d.featuredUntil)}` : 'Yes') : 'No'],
                kind === 'vendors' && ['Bookings per day', d.dailyCapacity],
                ['Verified badge', d.isVerified ? `Since ${fmtDate(d.verifiedAt)}` : 'No'],
              ]}
            />
          </Card>
          {kind === 'vendors' ? (
            <Card title={`Bookings (${bookingTotal})`}>
              {bookingTotal === 0 ? (
                <p className="text-sm text-ink-soft">None yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {Object.entries(d.bookings as Record<string, number>).map(([s, n]) => (
                    <li key={s} className="flex justify-between"><StatusBadge status={s} /><span>{n}</span></li>
                  ))}
                </ul>
              )}
              <Link href={`/admin/bookings?businessId=${d.id}`} className="mt-3 inline-block text-sm text-burgundy underline">See bookings</Link>
            </Card>
          ) : (
            <Card title="Referred members">
              <p className="text-2xl font-semibold text-wine">{d.referralCount}</p>
            </Card>
          )}
          <Card title="Commissions">
            {Object.keys(d.commissions).length === 0 ? (
              <p className="text-sm text-ink-soft">None recorded.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {Object.entries(d.commissions as Record<string, number>).map(([s, n]) => (
                  <li key={s} className="flex justify-between"><StatusBadge status={s} /><span>{rupees(n)}</span></li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      {editing && <SettingsForm kind={kind} b={d} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void b.reload(); }} />}
    </>
  );
}
