'use client';

import { BOOKING_STATUSES, BUSINESS_STATUSES } from '@vivahaa/shared';
import { useState } from 'react';
import { Card, ErrorNote, Field, Loading, PageHeader, Select } from '@/components/ui';
import { useToast } from '@/components/toast';
import { download, errorMessage, qs } from '@/lib/api';
import { fmtDate, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { opts } from './common';

const REPORTS: Record<string, { title: string; about: string; dateNote: string; statuses: readonly string[] }> = {
  registrations: { title: 'Customer registrations', about: 'New member accounts with profile progress and referring partner.', dateNote: 'By sign-up date', statuses: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED', 'DELETION_REQUESTED'] },
  subscriptions: { title: 'Memberships', about: 'Memberships bought or granted, with plan, amount and dates.', dateNote: 'By purchase date', statuses: ['ACTIVE', 'EXPIRED', 'CANCELLED', 'REFUNDED'] },
  payments: { title: 'Payments', about: 'Verified payments, refunds and failures with Razorpay references.', dateNote: 'By payment date', statuses: ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED'] },
  bookings: { title: 'Bookings', about: 'Vendor bookings with amounts and status.', dateNote: 'By event date', statuses: BOOKING_STATUSES },
  businesses: { title: 'Vendors and service partners', about: 'Registered businesses with status, tier and ratings.', dateNote: 'By registration date', statuses: BUSINESS_STATUSES },
  commissions: { title: 'Commissions', about: 'Commission owed on booking payments and referred memberships.', dateNote: 'By date recorded', statuses: ['PENDING', 'APPROVED', 'PAID', 'CANCELLED'] },
};

interface Preview {
  title: string;
  columns: Array<{ key: string; label: string; kind?: 'money' | 'date' | 'text' | 'number' }>;
  summary: [string, string][];
  total: number;
  rows: Array<Record<string, string | number | null>>;
}

const cell = (v: string | number | null | undefined, kind?: string) => (v == null || v === '' ? '—' : kind === 'money' ? rupees(Number(v)) : kind === 'date' ? fmtDate(String(v)) : String(v));

export function ReportsAdmin() {
  const toast = useToast();
  const [type, setType] = useState('registrations');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const query = { from: from || undefined, to: to || undefined, status: status || undefined };
  const preview = useApi<Preview>(`/admin/reports/${type}`, { ...query, format: 'json' });
  const r = REPORTS[type];

  const get = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setBusy(format);
    try {
      await download(`/admin/reports/${type}${qs({ ...query, format })}`, `${type}-${new Date().toISOString().slice(0, 10)}.${format}`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title="Reports" subtitle="Exports are built from live data and every download is recorded in the audit log." />
      <Card>
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Report">
            <Select value={type} onChange={(v) => { setType(v); setStatus(''); }} options={Object.entries(REPORTS).map(([value, x]) => ({ value, label: x.title }))} />
          </Field>
          <Field label="From" hint={r.dateNote}>
            <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Status">
            <Select value={status} onChange={setStatus} options={opts(r.statuses)} placeholder="All" />
          </Field>
        </div>
        <p className="mt-3 text-sm text-ink-soft">{r.about}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn-primary btn-sm" disabled={!!busy} onClick={() => get('xlsx')}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel'}</button>
          <button type="button" className="btn-outline btn-sm" disabled={!!busy} onClick={() => get('csv')}>{busy === 'csv' ? 'Preparing…' : 'Download CSV'}</button>
          <button type="button" className="btn-outline btn-sm" disabled={!!busy} onClick={() => get('pdf')}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
        </div>
        <p className="mt-2 text-xs text-ink-soft">PDF exports are limited to the first 2,000 rows; use Excel or CSV for larger periods.</p>
      </Card>

      <div className="mt-6">
        {preview.error && <ErrorNote error={preview.error} onRetry={preview.reload} />}
        {!preview.data && !preview.error ? (
          <Loading />
        ) : preview.data ? (
          <Card title={`Preview: ${preview.data.total} row(s)${preview.data.total > preview.data.rows.length ? `, first ${preview.data.rows.length} shown` : ''}`}>
            {preview.data.summary.length > 0 && (
              <dl className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {preview.data.summary.map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-line p-3">
                    <dt className="text-xs text-ink-soft">{k}</dt>
                    <dd className="text-lg font-semibold text-wine">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {preview.data.rows.length === 0 ? (
              <p className="text-sm text-ink-soft">No rows for these filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      {preview.data.columns.map((c) => <th key={c.key} className="whitespace-nowrap px-2 py-2 font-semibold">{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.data.rows.map((row, i) => (
                      <tr key={i} className="border-b border-line/60">
                        {preview.data!.columns.map((c) => <td key={c.key} className="whitespace-nowrap px-2 py-1.5">{cell(row[c.key], c.kind)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : null}
      </div>
    </>
  );
}
