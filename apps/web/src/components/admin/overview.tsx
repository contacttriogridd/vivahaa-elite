'use client';

import type { Permission } from '@vivahaa/shared';
import Link from 'next/link';
import { Card, ErrorNote, Loading, PageHeader, Stat } from '@/components/ui';
import { label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSession } from '@/lib/session';

interface Overview {
  customers: { total: number; newThisMonth: number; activeSubscriptions: number };
  profiles: Record<string, number>;
  queues: {
    profilesPendingReview: number;
    photosPending: number;
    verificationsPending: number;
    reportsOpen: number;
    vendorsPending: number;
    dealersPending: number;
    listingsPending: number;
    refundsPending: number;
    ticketsOpen: number;
    contactMessagesNew: number;
  };
  revenueThisMonth: { total: number; byPurpose: Record<string, number> } | null;
  bookings: Record<string, number>;
  series: { revenue: { month: string; total: number }[] | null; signups: { month: string; total: number }[] };
}

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function AdminDashboard() {
  const o = useApi<Overview>('/admin/overview');
  const { me, can } = useSession();
  if (o.error) return <ErrorNote error={o.error} onRetry={o.reload} />;
  if (!o.data) return <Loading />;
  const d = o.data;
  const queues: { label: string; value: number; href: string; perm: Permission }[] = [
    { label: 'Profiles to review', value: d.queues.profilesPendingReview, href: '/admin/moderation', perm: 'PROFILE_MODERATION' },
    { label: 'Photos to review', value: d.queues.photosPending, href: '/admin/moderation?tab=photos', perm: 'PROFILE_MODERATION' },
    { label: 'Documents to verify', value: d.queues.verificationsPending, href: '/admin/moderation?tab=verifications', perm: 'PROFILE_MODERATION' },
    { label: 'Open reports', value: d.queues.reportsOpen, href: '/admin/moderation?tab=reports', perm: 'PROFILE_MODERATION' },
    { label: 'Vendors awaiting approval', value: d.queues.vendorsPending, href: '/admin/vendors?status=PENDING_REVIEW', perm: 'VENDORS' },
    { label: 'Partners awaiting approval', value: d.queues.dealersPending, href: '/admin/dealers?status=PENDING_REVIEW', perm: 'DEALERS' },
    { label: 'Listings to review', value: d.queues.listingsPending, href: '/admin/marketplace', perm: 'MARKETPLACE' },
    { label: 'Refund decisions', value: d.queues.refundsPending, href: '/admin/bookings?status=REFUND_PENDING', perm: 'BOOKINGS' },
    { label: 'Open support tickets', value: d.queues.ticketsOpen, href: '/admin/support', perm: 'SUPPORT' },
    { label: 'New contact messages', value: d.queues.contactMessagesNew, href: '/admin/support?tab=contact', perm: 'SUPPORT' },
  ];
  const mine = queues.filter((q) => can(q.perm));
  const months = d.series.signups.map((s) => s.month);
  for (const r of d.series.revenue ?? []) if (!months.includes(r.month)) months.push(r.month);
  months.sort();
  return (
    <>
      <PageHeader eyebrow={me?.role === 'SUPER_ADMIN' ? 'Super admin' : 'Staff'} title="Overview" subtitle="Live counts from the platform. Work queues show only the areas you can act on." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Customers" value={d.customers.total.toLocaleString('en-IN')} hint={`${d.customers.newThisMonth} joined this month`} href={can('CUSTOMERS') ? '/admin/customers' : undefined} />
        <Stat label="Active premium memberships" value={d.customers.activeSubscriptions.toLocaleString('en-IN')} hint="Paid plans, including staff grants" href={can('MEMBERSHIPS') ? '/admin/memberships?tab=subscriptions' : undefined} />
        <Stat label="Live profiles" value={(d.profiles.ACTIVE ?? 0).toLocaleString('en-IN')} hint={`${d.profiles.PENDING_REVIEW ?? 0} pending review`} />
        {d.revenueThisMonth ? (
          <Stat label="Collected this month" value={rupees(d.revenueThisMonth.total)} hint="Verified payments only" href={can('PAYMENTS') ? '/admin/payments' : undefined} />
        ) : (
          <Stat label="Confirmed bookings" value={(d.bookings.CONFIRMED ?? 0).toLocaleString('en-IN')} />
        )}
      </div>
      <Card title="Work queues" className="mb-6">
        {mine.length === 0 ? (
          <p className="text-sm text-ink-soft">No queues are assigned to your account.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mine.map((q) => (
              <li key={q.label}>
                <Link href={q.href} className="flex items-center justify-between rounded-lg border border-line px-4 py-3 text-sm hover:border-burgundy">
                  <span>{q.label}</span>
                  <span className={q.value > 0 ? 'rounded-full bg-burgundy px-2.5 py-0.5 text-xs font-bold text-ivory' : 'text-ink-soft'}>{q.value}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Last six months">
          {months.length === 0 ? (
            <p className="text-sm text-ink-soft">No activity yet.</p>
          ) : (
            <table className="table-base">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="text-right">New customers</th>
                  {d.series.revenue && <th className="text-right">Collected</th>}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m}>
                    <td>{monthLabel(m)}</td>
                    <td className="text-right">{d.series.signups.find((s) => s.month === m)?.total ?? 0}</td>
                    {d.series.revenue && <td className="text-right">{rupees(d.series.revenue.find((s) => s.month === m)?.total ?? 0)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Bookings by status">
          {Object.keys(d.bookings).length === 0 ? (
            <p className="text-sm text-ink-soft">No bookings yet.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {Object.entries(d.bookings).map(([k, v]) => (
                <li key={k} className="flex justify-between py-2">
                  <span>{label(k)}</span>
                  <span className="font-semibold">{v}</span>
                </li>
              ))}
            </ul>
          )}
          {d.revenueThisMonth && Object.keys(d.revenueThisMonth.byPurpose).length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <h3 className="mb-2 text-sm font-semibold text-wine">Collected this month by purpose</h3>
              <ul className="space-y-1 text-sm">
                {Object.entries(d.revenueThisMonth.byPurpose).map(([k, v]) => (
                  <li key={k} className="flex justify-between"><span>{label(k)}</span><span>{rupees(v)}</span></li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
