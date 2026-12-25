'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, DataTable, ErrorNote, Loading, PageHeader, Stat, StatusBadge } from '@/components/ui';
import type { Page } from '@/lib/api';
import { fmtDay, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { Checklist, StatusNotice, useBusiness } from './profile';

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Analytics {
  profileViews: number;
  rating: { average: number; count: number };
  enquiries: Record<string, number>;
  quotations: Record<string, number>;
  bookings: Record<string, number>;
  orders: Record<string, number>;
  revenueCollectedOnline: number;
  conversionRatePct: number;
  enquiriesByMonth: { month: string; count: number }[];
}

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function BusinessDashboard({ area, extra }: { area: 'vendor' | 'dealer'; extra?: ReactNode }) {
  const biz = useBusiness();
  const stats = useApi<Analytics>('/business/me/analytics');
  const upcoming = useApi<Page<any>>(area === 'vendor' ? '/bookings' : '/orders', area === 'vendor' ? { upcoming: true, pageSize: 5 } : { pageSize: 5 });
  if (biz.error) return <ErrorNote error={biz.error} onRetry={biz.reload} />;
  if (!biz.data) return <Loading />;
  const b = biz.data;
  const a = stats.data;
  const openEnquiries = a ? (a.enquiries.NEW ?? 0) + (a.enquiries.RESPONDED ?? 0) : null;
  const awaitingReply = a ? a.quotations.REVISION_REQUESTED ?? 0 : null;
  return (
    <>
      <PageHeader eyebrow={b.code} title={b.businessName} subtitle={area === 'vendor' ? 'Your enquiries, quotations and bookings at a glance.' : 'Your enquiries, orders and members at a glance.'} actions={<StatusBadge status={b.status} />} />
      <div className="mb-6"><StatusNotice b={b} /></div>
      {b.status !== 'APPROVED' && b.status !== 'SUSPENDED' && (
        <div className="mb-6 grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card title="Get listed">
            <p className="text-sm text-ink-soft">
              Fill in your <Link href={`/${area}/business`} className="font-semibold text-burgundy underline">business profile</Link>, upload a logo and a verification document, then submit for review.
              {area === 'vendor' && <> Add <Link href="/vendor/services" className="font-semibold text-burgundy underline">services</Link> and <Link href="/vendor/portfolio" className="font-semibold text-burgundy underline">portfolio images</Link> so customers know what you offer.</>}
              {area === 'dealer' && <> Add <Link href="/dealer/products" className="font-semibold text-burgundy underline">products</Link> customers can order.</>}
            </p>
          </Card>
          <Checklist b={b} onSubmitted={biz.reload} />
        </div>
      )}
      {stats.error && <ErrorNote error={stats.error} onRetry={stats.reload} />}
      {a && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Open enquiries" value={openEnquiries} href={`/${area}/enquiries`} hint={awaitingReply ? `${awaitingReply} quotation revision${awaitingReply === 1 ? '' : 's'} requested` : undefined} />
          <Stat label="Profile views" value={a.profileViews.toLocaleString('en-IN')} />
          <Stat label="Rating" value={a.rating.count ? a.rating.average.toFixed(1) : '—'} hint={`${a.rating.count} review${a.rating.count === 1 ? '' : 's'}`} href={area === 'vendor' ? '/vendor/reviews' : undefined} />
          <Stat label="Enquiry conversion" value={`${a.conversionRatePct}%`} hint={`${rupees(a.revenueCollectedOnline)} collected online`} />
        </div>
      )}
      {extra}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={area === 'vendor' ? 'Upcoming bookings' : 'Recent orders'} actions={<Link href={`/${area}/${area === 'vendor' ? 'bookings' : 'orders'}`} className="text-sm font-semibold text-burgundy">View all</Link>}>
          {upcoming.error ? (
            <ErrorNote error={upcoming.error} onRetry={upcoming.reload} />
          ) : !upcoming.data ? (
            <Loading />
          ) : (
            <DataTable
              rows={upcoming.data.items}
              rowKey={(r) => r.id}
              empty={area === 'vendor' ? 'No upcoming bookings.' : 'No orders yet.'}
              columns={
                area === 'vendor'
                  ? [
                      { header: 'Booking', cell: (r) => <Link href={`/vendor/bookings/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.bookingNumber}</Link> },
                      { header: 'Date', cell: (r) => fmtDay(r.eventDate) },
                      { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
                    ]
                  : [
                      { header: 'Order', cell: (r) => <Link href={`/dealer/orders/${r.id}`} className="font-semibold text-burgundy hover:underline">{r.orderNumber}</Link> },
                      { header: 'Total', cell: (r) => rupees(r.total) },
                      { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
                    ]
              }
            />
          )}
        </Card>
        <Card title="Enquiries per month">
          {!a ? (
            <Loading />
          ) : a.enquiriesByMonth.length === 0 ? (
            <p className="text-sm text-ink-soft">No enquiries in the last six months.</p>
          ) : (
            <table className="table-base">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="text-right">Enquiries</th>
                </tr>
              </thead>
              <tbody>
                {a.enquiriesByMonth.map((m) => (
                  <tr key={m.month}>
                    <td>{monthLabel(m.month)}</td>
                    <td className="text-right">{m.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
