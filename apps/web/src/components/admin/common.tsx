'use client';

import type { Permission } from '@vivahaa/shared';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ConfirmAction, Notice, Select } from '@/components/ui';
import { useDebounced } from '@/lib/hooks';
import { useSession } from '@/lib/session';

/** Hides a page from staff without the permission. The API enforces the same rule; this keeps the UI honest. */
export function Gate({ perm, superOnly, children }: { perm?: Permission; superOnly?: boolean; children: ReactNode }) {
  const { me, can } = useSession();
  const allowed = superOnly ? me?.role === 'SUPER_ADMIN' : !perm || can(perm);
  if (!allowed) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <Notice tone="warn">
          You do not have access to this section. Ask a super admin to grant it. <Link href="/admin/dashboard" className="font-semibold underline">Back to the dashboard</Link>
        </Notice>
      </div>
    );
  }
  return <>{children}</>;
}

/** Approve / reject pair used across moderation queues. Rejection always records a reason the other side sees. */
export function DecisionButtons({
  onApprove,
  onReject,
  approveLabel = 'Approve',
  rejectLabel = 'Reject',
  subject,
  size = 'btn-sm',
}: {
  onApprove: () => Promise<void>;
  onReject: (reason: string) => Promise<void>;
  approveLabel?: string;
  rejectLabel?: string;
  subject: string;
  size?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <ConfirmAction label={approveLabel} className={`btn-primary ${size}`} title={`${approveLabel} ${subject}?`} confirmLabel={approveLabel} onConfirm={async () => onApprove()} />
      <ConfirmAction label={rejectLabel} className={`btn-outline ${size}`} danger title={`${rejectLabel} ${subject}?`} reason="required" reasonLabel="Reason (shown to them)" confirmLabel={rejectLabel} onConfirm={async (r) => onReject(r)} />
    </div>
  );
}

/** Search + status filter state for paginated admin lists. Changing a filter returns to page 1. */
export function useListFilters(initialStatus = '') {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(initialStatus);
  const query = useDebounced(q.trim());
  return {
    page,
    setPage,
    q,
    setQ: (v: string) => { setQ(v); setPage(1); },
    status,
    setStatus: (v: string) => { setStatus(v); setPage(1); },
    params: { page, pageSize: 20, q: query || undefined, status: status || undefined },
  };
}

export function FilterBar({ f, statuses, placeholder = 'Search', allLabel = 'All statuses', children }: {
  f: ReturnType<typeof useListFilters>;
  statuses?: ReadonlyArray<{ value: string; label: string }>;
  placeholder?: string;
  allLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <input className="input max-w-xs" placeholder={placeholder} aria-label={placeholder} value={f.q} onChange={(e) => f.setQ(e.target.value)} />
      {statuses && <Select className="max-w-xs" aria-label="Status" value={f.status} onChange={f.setStatus} options={statuses} placeholder={allLabel} />}
      {children}
    </div>
  );
}

export const opts = (values: readonly string[]) => values.map((v) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') }));
