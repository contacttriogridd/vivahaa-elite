'use client';

import { useState } from 'react';
import { Badge, Card, Check, ConfirmAction, DataTable, ErrorNote, Field, Loading, Modal, MultiCheck, Notice, PageHeader, Pagination, Select, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, type Page } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { opts } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */

// ── Staff (super admin only) ────────────────────────────────────────────────

interface StaffList {
  staff: any[];
  permissions: Array<{ key: string; label: string }>;
  presets: Record<string, { label: string; permissions: string[] }>;
}

function PermissionPicker({ data, preset, setPreset, perms, setPerms }: { data: StaffList; preset: string; setPreset: (v: string) => void; perms: string[]; setPerms: (v: string[]) => void }) {
  return (
    <>
      <Field label="Start from a role" hint="Picking a role ticks its permissions; you can then add or remove any.">
        <Select
          value={preset}
          onChange={(v) => { setPreset(v); if (v) setPerms([...new Set([...data.presets[v].permissions])]); }}
          options={Object.entries(data.presets).map(([value, p]) => ({ value, label: p.label }))}
          placeholder="Custom"
        />
      </Field>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Permissions</legend>
        <MultiCheck value={perms} onChange={setPerms} options={data.permissions.map((p) => ({ value: p.key, label: p.label }))} />
      </fieldset>
    </>
  );
}

function NewStaff({ data, onClose, onDone }: { data: StaffList; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ fullName: '', email: '', mobile: '', employeeCode: '', designation: '', department: '' });
  const [preset, setPreset] = useState('');
  const [perms, setPerms] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title="Add a staff member" wide>
      <div className="space-y-4">
        <Notice>Staff accounts can only be created here. They sign in by choosing “Forgot password” with this email to set their own password. Give only the access their job needs.</Notice>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required><input className="input" value={v.fullName} onChange={set('fullName')} maxLength={100} /></Field>
          <Field label="Work email" required><input className="input" type="email" value={v.email} onChange={set('email')} /></Field>
          <Field label="Mobile" hint="Optional. Indian mobile number."><input className="input" value={v.mobile} onChange={set('mobile')} inputMode="tel" /></Field>
          <Field label="Employee code" required><input className="input" value={v.employeeCode} onChange={set('employeeCode')} maxLength={20} /></Field>
          <Field label="Designation"><input className="input" value={v.designation} onChange={set('designation')} maxLength={80} /></Field>
          <Field label="Department"><input className="input" value={v.department} onChange={set('department')} maxLength={80} /></Field>
        </div>
        <PermissionPicker data={data} preset={preset} setPreset={setPreset} perms={perms} setPerms={setPerms} />
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending || !v.fullName.trim() || !v.email.trim() || !v.employeeCode.trim()}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await api.post('/admin/staff', {
                fullName: v.fullName.trim(),
                email: v.email.trim(),
                mobile: v.mobile.trim() || undefined,
                employeeCode: v.employeeCode.trim(),
                designation: v.designation.trim() || undefined,
                department: v.department.trim() || undefined,
                preset: preset || undefined,
                permissions: perms,
              });
              toast('Staff member added and emailed');
              onDone();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          Create staff account
        </button>
      </div>
    </Modal>
  );
}

function EditPermissions({ data, member, onClose, onDone }: { data: StaffList; member: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [preset, setPreset] = useState<string>(member.staffProfile?.preset ?? '');
  const [perms, setPerms] = useState<string[]>(member.permissions);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={`Access for ${member.fullName}`} wide>
      <div className="space-y-4">
        <PermissionPicker data={data} preset={preset} setPreset={setPreset} perms={perms} setPerms={setPerms} />
        <Field label="Reason for the change" hint="Recorded in the audit log."><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
        <p className="text-xs text-ink-soft">The change applies immediately, including to anyone already signed in.</p>
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending || reason.trim().length < 3}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await api.put(`/admin/staff/${member.id}/permissions`, { permissions: perms, preset, reason: reason.trim() });
              toast('Access updated');
              onDone();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          Save access
        </button>
      </div>
    </Modal>
  );
}

function StaffTab() {
  const list = useApi<StaffList>('/admin/staff');
  const { me } = useSession();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading />;
  const data = list.data;
  const labelOf = (k: string) => data.permissions.find((p) => p.key === k)?.label ?? k;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">Only super admins see this page. Super admin accounts are created on the server, never through the app.</p>
        <button type="button" className="btn-primary btn-sm" onClick={() => setAdding(true)}>Add staff member</button>
      </div>
      <DataTable
        rows={data.staff}
        rowKey={(r) => r.id}
        empty="No staff yet."
        columns={[
          { header: 'Name', cell: (r) => <span className="flex flex-col"><span className="font-semibold">{r.fullName}</span><span className="text-xs text-ink-soft">{r.email}</span></span> },
          { header: 'Role', cell: (r) => (r.role === 'SUPER_ADMIN' ? <Badge tone="gold">Super admin</Badge> : <span className="flex flex-col text-xs"><span>{r.staffProfile?.designation ?? 'Staff'}</span><span className="text-ink-soft">{r.staffProfile?.employeeCode}{r.staffProfile?.department ? ` · ${r.staffProfile.department}` : ''}</span></span>) },
          {
            header: 'Access',
            cell: (r) =>
              r.role === 'SUPER_ADMIN' ? (
                <span className="text-xs">Everything</span>
              ) : r.permissions.length === 0 ? (
                <span className="text-xs text-danger">No access</span>
              ) : (
                <span className="flex max-w-md flex-wrap gap-1">{r.permissions.map((p: string) => <Badge key={p} tone="info">{labelOf(p)}</Badge>)}</span>
              ),
          },
          { header: 'Last sign-in', cell: (r) => <span className="text-xs">{r.lastLoginAt ? fmtDateTime(r.lastLoginAt) : 'Never'}</span> },
          { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          {
            header: '',
            className: 'text-right',
            cell: (r) =>
              r.role === 'STAFF' && r.id !== me?.id && (
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(r)}>Access</button>
                  {r.status === 'ACTIVE' ? (
                    <ConfirmAction label="Deactivate" danger title={`Deactivate ${r.fullName}?`} description="They are signed out everywhere and cannot sign in until reactivated." reason="required" reasonLabel="Reason (audit log)" confirmLabel="Deactivate" onConfirm={async (reason) => { await api.post(`/admin/staff/${r.id}/deactivate`, { reason }); toast('Staff member deactivated', 'info'); void list.reload(); }} />
                  ) : (
                    <ConfirmAction label="Reactivate" title={`Reactivate ${r.fullName}?`} reason="required" reasonLabel="Reason (audit log)" confirmLabel="Reactivate" onConfirm={async (reason) => { await api.post(`/admin/staff/${r.id}/activate`, { reason }); toast('Staff member reactivated'); void list.reload(); }} />
                  )}
                </div>
              ),
          },
        ]}
      />
      {adding && <NewStaff data={data} onClose={() => setAdding(false)} onDone={() => { setAdding(false); void list.reload(); }} />}
      {editing && <EditPermissions data={data} member={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); void list.reload(); }} />}
    </>
  );
}

// ── Audit log ───────────────────────────────────────────────────────────────

const ENTITY_TYPES = ['User', 'MatrimonialProfile', 'ProfilePhoto', 'ProfileVerification', 'ProfileReport', 'Business', 'BusinessVerification', 'Service', 'DealerProduct', 'BusinessCategory', 'BusinessReview', 'Booking', 'Payment', 'Commission', 'MembershipPlan', 'Subscription', 'CMSPage', 'CMSSection', 'FAQ', 'Testimonial', 'SupportTicket', 'ContactSubmission', 'PlatformSetting', 'Report', 'GiftCatalogItem', 'GiftDispatch'];

function AuditTab() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const action = useDebounced(q.trim());
  const id = useDebounced(entityId.trim());
  const list = useApi<Page<any>>('/admin/audit', { page, pageSize: 50, q: action || undefined, entityType: entityType || undefined, entityId: id || undefined, from: from || undefined, to: to ? `${to}T23:59:59.999+05:30` : undefined });
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };
  return (
    <>
      <div className="mb-4 grid gap-3 md:grid-cols-5">
        <input className="input" placeholder="Action, e.g. APPROVE" aria-label="Action" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
        <Select aria-label="Record type" value={entityType} onChange={reset(setEntityType)} options={ENTITY_TYPES.map((t) => ({ value: t, label: t }))} placeholder="All record types" />
        <input className="input" placeholder="Record ID" aria-label="Record ID" value={entityId} onChange={(e) => reset(setEntityId)(e.target.value)} />
        <input className="input" type="date" aria-label="From" value={from} onChange={(e) => reset(setFrom)(e.target.value)} />
        <input className="input" type="date" aria-label="To" value={to} onChange={(e) => reset(setTo)(e.target.value)} />
      </div>
      <p className="mb-3 text-xs text-ink-soft">The audit log cannot be edited or deleted from the app. It records staff decisions, record views of private data, setting changes and exports.</p>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No entries match."
          columns={[
            { header: 'When', cell: (r) => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.createdAt)}</span> },
            { header: 'Who', cell: (r) => <span className="text-xs">{r.actor?.fullName ?? 'System'}</span> },
            { header: 'Action', cell: (r) => <code className="text-xs">{r.action}</code> },
            { header: 'Record', cell: (r) => <span className="flex flex-col text-xs"><span>{r.entityType}</span>{r.entityId && <button type="button" className="text-left font-mono text-[11px] text-burgundy hover:underline" onClick={() => { setEntityId(r.entityId); setPage(1); }}>{r.entityId}</button>}</span> },
            { header: 'Reason', cell: (r) => <span className="line-clamp-3 max-w-xs text-xs">{r.reason ?? '—'}</span> },
            {
              header: 'Details',
              cell: (r) =>
                r.details ? (
                  <details className="max-w-xs text-xs">
                    <summary className="cursor-pointer text-burgundy">Show</summary>
                    <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-ivory p-2">{JSON.stringify(r.details, null, 2)}</pre>
                  </details>
                ) : (
                  '—'
                ),
            },
            { header: 'IP', cell: (r) => <span className="font-mono text-[11px]">{r.ip ?? '—'}</span> },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

// ── Settings ────────────────────────────────────────────────────────────────

const SETTING_INFO: Record<string, { label: string; hint?: string; group: string }> = {
  'contact.supportEmail': { group: 'Contact details shown on the website', label: 'Support email', hint: 'Contact-form messages are also sent here.' },
  'contact.supportPhone': { group: 'Contact details shown on the website', label: 'Support phone' },
  'contact.whatsapp': { group: 'Contact details shown on the website', label: 'WhatsApp number' },
  'contact.address': { group: 'Contact details shown on the website', label: 'Office address' },
  'contact.serviceCities': { group: 'Contact details shown on the website', label: 'Cities served', hint: 'Comma-separated.' },
  'social.instagram': { group: 'Contact details shown on the website', label: 'Instagram link' },
  'social.facebook': { group: 'Contact details shown on the website', label: 'Facebook link' },
  'social.youtube': { group: 'Contact details shown on the website', label: 'YouTube link' },
  'billing.legalName': { group: 'Billing and tax', label: 'Legal business name', hint: 'Printed on invoices and receipts.' },
  'billing.address': { group: 'Billing and tax', label: 'Registered address', hint: 'Printed on invoices and receipts.' },
  'billing.sellerGstin': { group: 'Billing and tax', label: 'Seller GSTIN', hint: 'Leave empty if not registered for GST; receipts then show no tax.' },
  'billing.gstRatePct': { group: 'Billing and tax', label: 'GST rate %' },
  'billing.pricesIncludeGst': { group: 'Billing and tax', label: 'Listed prices already include GST' },
  'marketplace.defaultVendorCommissionPct': { group: 'Marketplace', label: 'Default vendor commission %', hint: 'Applied to new vendors; change per vendor on their page.' },
  'marketplace.defaultDealerCommissionPct': { group: 'Marketplace', label: 'Default partner commission %', hint: 'Applied to new service partners.' },
  'profiles.requireManualApproval': { group: 'Members', label: 'Profiles need staff approval before they are visible' },
  'notifications.renewalReminderDays': { group: 'Members', label: 'Renewal reminder days before expiry', hint: 'Comma-separated numbers, e.g. 7, 1.' },
  'security.maxLoginAttempts': { group: 'Security', label: 'Failed sign-ins before lockout' },
  'security.lockoutMinutes': { group: 'Security', label: 'Lockout minutes' },
  'security.sessionHoursDefault': { group: 'Security', label: 'Session length (hours)' },
  'security.sessionDaysRememberMe': { group: 'Security', label: '“Remember me” session length (days)' },
};

function SettingRow({ s, onSaved }: { s: any; onSaved: () => void }) {
  const toast = useToast();
  const info = SETTING_INFO[s.key] ?? { label: s.key, group: 'Other' };
  const kind = typeof s.default === 'boolean' ? 'bool' : typeof s.default === 'number' ? 'number' : Array.isArray(s.default) ? (typeof s.default[0] === 'number' ? 'numbers' : 'strings') : 'text';
  const initial = kind === 'bool' ? s.value : Array.isArray(s.value) ? s.value.join(', ') : String(s.value ?? '');
  const [value, setValue] = useState<any>(initial);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const dirty = value !== initial;
  const save = async () => {
    setPending(true);
    setError(null);
    const parsed =
      kind === 'bool' ? value
      : kind === 'number' ? Number(value)
      : kind === 'numbers' ? String(value).split(',').map((x) => x.trim()).filter(Boolean).map(Number)
      : kind === 'strings' ? String(value).split(',').map((x) => x.trim()).filter(Boolean)
      : String(value);
    try {
      await api.put(`/admin/settings/${encodeURIComponent(s.key)}`, { value: parsed, reason: reason.trim() });
      toast('Setting saved');
      setReason('');
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };
  return (
    <li className="grid gap-3 py-4 md:grid-cols-[1fr_1fr_auto] md:items-start">
      <div>
        <p className="text-sm font-semibold">{info.label} {s.needsAdminReview && <Badge tone="warn">Not set</Badge>}</p>
        {info.hint && <p className="text-xs text-ink-soft">{info.hint}</p>}
        <p className="font-mono text-[11px] text-ink-soft">{s.key}{s.updatedAt ? ` · changed ${fmtDateTime(s.updatedAt)}` : ' · default'}</p>
      </div>
      <div className="space-y-2">
        {kind === 'bool' ? (
          <Check checked={!!value} onChange={setValue}>{value ? 'Yes' : 'No'}</Check>
        ) : (
          <input className="input" aria-label={info.label} type={kind === 'number' ? 'number' : 'text'} min={0} value={value} onChange={(e) => setValue(e.target.value)} />
        )}
        {dirty && <input className="input" aria-label={`Reason for changing ${info.label}`} placeholder="Reason for the change (audit log)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}
        {error ? <ErrorNote error={error} /> : null}
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-primary btn-sm" disabled={!dirty || pending || reason.trim().length < 3} onClick={save}>Save</button>
        {dirty && <button type="button" className="btn-ghost btn-sm" onClick={() => { setValue(initial); setError(null); }}>Undo</button>}
      </div>
    </li>
  );
}

function SettingsTab() {
  const list = useApi<any[]>('/admin/settings');
  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading />;
  const groups = new Map<string, any[]>();
  for (const s of list.data) {
    const g = SETTING_INFO[s.key]?.group ?? 'Other';
    groups.set(g, [...(groups.get(g) ?? []), s]);
  }
  return (
    <div className="space-y-6">
      <Notice>Blank contact details are simply left off the website; nothing is invented to fill them. Payment provider keys, email and SMS credentials live in the server environment, not here.</Notice>
      {[...groups.entries()].map(([g, rows]) => (
        <Card key={g} title={g}>
          <ul className="divide-y divide-line">
            {rows.map((s) => <SettingRow key={`${s.key}:${s.updatedAt ?? ''}`} s={s} onSaved={list.reload} />)}
          </ul>
        </Card>
      ))}
    </div>
  );
}

// ── Gifts ───────────────────────────────────────────────────────────────────

function GiftCatalogEditor({ gift, onClose, onDone }: { gift: any | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState<string>(gift?.name ?? '');
  const [description, setDescription] = useState<string>(gift?.description ?? '');
  const [isActive, setActive] = useState<boolean>(gift?.isActive ?? true);
  const [sortOrder, setSortOrder] = useState(String(gift?.sortOrder ?? 0));
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={gift ? `Edit ${gift.name}` : 'New gift'}>
      <div className="space-y-4">
        <Field label="Name" required><input className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description"><textarea className="input min-h-20" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Order"><input className="input" type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></Field>
        <Check checked={isActive} onChange={setActive}>Available to send</Check>
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={name.trim().length < 2}
          onClick={async () => {
            setError(null);
            try {
              const body = { name: name.trim(), description: description.trim() || undefined, isActive, sortOrder: Number(sortOrder) || 0 };
              if (gift) await api.patch(`/admin/gifts/${gift.id}`, body);
              else await api.post('/admin/gifts', body);
              toast('Gift saved');
              onDone();
            } catch (e) {
              setError(e);
            }
          }}
        >
          Save
        </button>
      </div>
    </Modal>
  );
}

function NewDispatch({ catalog, onClose, onDone }: { catalog: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [giftId, setGiftId] = useState('');
  const [recipient, setRecipient] = useState('');
  const [shippingAddress, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title="Send a wedding gift">
      <div className="space-y-4">
        <Field label="Gift" required><Select value={giftId} onChange={setGiftId} options={catalog.filter((g) => g.isActive).map((g) => ({ value: g.id, label: g.name }))} placeholder="Choose a gift" /></Field>
        <Field label="Member’s profile ID" required hint="For example VE123456."><input className="input" value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={60} /></Field>
        <Field label="Shipping address" required hint="Confirm the address with the member first."><textarea className="input min-h-24" maxLength={500} value={shippingAddress} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label="Note"><input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending || !giftId || !recipient.trim() || shippingAddress.trim().length < 10}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await api.post('/admin/gifts/dispatches', { giftId, recipient: recipient.trim(), shippingAddress: shippingAddress.trim(), note: note.trim() || undefined });
              toast('Dispatch created');
              onDone();
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          Create dispatch
        </button>
      </div>
    </Modal>
  );
}

function ShipDialog({ d, couriers, onClose, onDone }: { d: any; couriers: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [courier, setCourier] = useState<string>(d.courier ?? '');
  const [trackingNumber, setTracking] = useState<string>(d.trackingNumber ?? '');
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={`Mark ${d.gift.name} as dispatched`}>
      <div className="space-y-4">
        <Field label="Courier" required><Select value={courier} onChange={setCourier} options={couriers.map((c) => ({ value: c, label: c }))} placeholder="Choose" /></Field>
        <Field label="Tracking number" required><input className="input" maxLength={60} value={trackingNumber} onChange={(e) => setTracking(e.target.value)} /></Field>
        <p className="text-xs text-ink-soft">The member is notified with the courier and tracking number.</p>
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={!courier || !trackingNumber.trim()}
          onClick={async () => {
            setError(null);
            try {
              await api.patch(`/admin/gifts/dispatches/${d.id}`, { status: 'DISPATCHED', courier, trackingNumber: trackingNumber.trim() });
              toast('Marked as dispatched');
              onDone();
            } catch (e) {
              setError(e);
            }
          }}
        >
          Mark dispatched
        </button>
      </div>
    </Modal>
  );
}

function GiftsTab() {
  const cat = useApi<{ catalog: any[]; couriers: string[]; dispatchCounts: Record<string, number> }>('/admin/gifts');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useApi<Page<any>>('/admin/gifts/dispatches', { page, pageSize: 20, status: status || undefined });
  const toast = useToast();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [shipping, setShipping] = useState<any>(null);
  const refresh = () => { void cat.reload(); void list.reload(); };
  if (cat.error) return <ErrorNote error={cat.error} onRetry={cat.reload} />;
  if (!cat.data) return <Loading />;
  return (
    <div className="space-y-6">
      <Card title="Gift catalogue" actions={<button type="button" className="btn-outline btn-sm" onClick={() => setEditing(null)}>Add gift</button>}>
        {cat.data.catalog.length === 0 ? (
          <p className="text-sm text-ink-soft">No gifts yet. Add the items you actually send to couples.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {cat.data.catalog.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-3 py-2">
                <span><strong>{g.name}</strong>{g.description && <span className="text-ink-soft"> · {g.description}</span>}</span>
                <span className="flex items-center gap-2">{g.isActive ? <Badge tone="good">Available</Badge> : <Badge>Unavailable</Badge>}<button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(g)}>Edit</button></span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Dispatches" actions={<button type="button" className="btn-primary btn-sm" disabled={!cat.data.catalog.some((g) => g.isActive)} onClick={() => setSending(true)}>Send a gift</button>}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Select className="max-w-xs" aria-label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={opts(['PENDING', 'DISPATCHED', 'DELIVERED', 'CANCELLED'])} placeholder="All" />
          <span className="text-xs text-ink-soft">{Object.entries(cat.data.dispatchCounts).map(([k, n]) => `${k.toLowerCase()}: ${n}`).join(' · ')}</span>
        </div>
        {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
        {!list.data && !list.error ? (
          <Loading />
        ) : (
          <DataTable
            rows={list.data?.items ?? []}
            rowKey={(r) => r.id}
            empty="No dispatches."
            columns={[
              { header: 'Created', cell: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
              { header: 'Gift', cell: (r) => r.gift.name },
              { header: 'Member', cell: (r) => <span className="flex flex-col"><span>{r.recipient.fullName}</span><span className="text-xs text-ink-soft">{r.recipient.profile?.profileCode ?? ''}</span></span> },
              { header: 'Address', cell: (r) => <span className="line-clamp-3 max-w-xs whitespace-pre-line text-xs">{r.shippingAddress}</span> },
              { header: 'Courier', cell: (r) => (r.courier ? <span className="text-xs">{r.courier} · {r.trackingNumber}</span> : '—') },
              { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
              {
                header: '',
                className: 'text-right',
                cell: (r) => (
                  <div className="flex justify-end gap-2">
                    {r.status === 'PENDING' && <button type="button" className="btn-primary btn-sm" onClick={() => setShipping(r)}>Dispatched</button>}
                    {r.status === 'DISPATCHED' && <ConfirmAction label="Delivered" className="btn-primary btn-sm" title="Mark as delivered?" confirmLabel="Delivered" onConfirm={async () => { await api.patch(`/admin/gifts/dispatches/${r.id}`, { status: 'DELIVERED' }); toast('Marked as delivered'); refresh(); }} />}
                    {(r.status === 'PENDING' || r.status === 'DISPATCHED') && <ConfirmAction label="Cancel" danger title="Cancel this dispatch?" reason="optional" reasonLabel="Note" confirmLabel="Cancel dispatch" onConfirm={async (note) => { await api.patch(`/admin/gifts/dispatches/${r.id}`, { status: 'CANCELLED', note: note || undefined }); toast('Dispatch cancelled', 'info'); refresh(); }} />}
                  </div>
                ),
              },
            ]}
          />
        )}
        <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
      </Card>
      {editing !== undefined && <GiftCatalogEditor gift={editing} onClose={() => setEditing(undefined)} onDone={() => { setEditing(undefined); refresh(); }} />}
      {sending && <NewDispatch catalog={cat.data.catalog} onClose={() => setSending(false)} onDone={() => { setSending(false); refresh(); }} />}
      {shipping && <ShipDialog d={shipping} couriers={cat.data.couriers} onClose={() => setShipping(null)} onDone={() => { setShipping(null); refresh(); }} />}
    </div>
  );
}

export function StaffAdmin() {
  return (
    <>
      <PageHeader title="Staff and access" subtitle="Who can use the admin portal and what each person can do." />
      <StaffTab />
    </>
  );
}

export function AuditAdmin() {
  return (
    <>
      <PageHeader title="Audit log" subtitle="A permanent record of staff actions." />
      <AuditTab />
    </>
  );
}

export function SettingsAdmin() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Platform configuration. Every change needs a reason and is recorded in the audit log." />
      <SettingsTab />
    </>
  );
}

export function GiftsAdmin() {
  return (
    <>
      <PageHeader title="Wedding gifts" subtitle="Gifts sent to couples whose wedding was arranged through Vivahaa Elite." />
      <GiftsTab />
    </>
  );
}
