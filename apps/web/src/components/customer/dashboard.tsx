'use client';

import { PROFILE_SECTION_TITLES, type ProfileSection } from '@vivahaa/shared';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import { Card, ErrorNote, Loading, Notice, PageHeader, Stat, StatusBadge } from '@/components/ui';
import type { Page } from '@/lib/api';
import { fmtDay, timeAgo } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { CardGrid, ProfileCard, type MatchCard } from './profile-card';
import type { OwnProfile } from './profile-editor';

interface Viewers {
  locked: boolean;
  count: number;
  message?: string;
  items: (MatchCard & { viewedAt: string })[];
}

const NEXT_STEP: Record<string, { text: string; cta: string; href: string; tone: 'info' | 'warn' | 'good' }> = {
  DRAFT: { text: 'Complete your profile and submit it for review to start receiving matches.', cta: 'Continue my profile', href: '/customer/profile', tone: 'info' },
  CHANGES_REQUESTED: { text: 'Our team asked for a few changes before approving your profile.', cta: 'See what to change', href: '/customer/profile', tone: 'warn' },
  REJECTED: { text: 'Your profile was not approved. Update it and submit again, or contact support.', cta: 'Update my profile', href: '/customer/profile', tone: 'warn' },
  PENDING_REVIEW: { text: 'Your profile is with our team for review. We will notify you as soon as it is approved.', cta: 'Review my profile', href: '/customer/profile', tone: 'info' },
  SUSPENDED: { text: 'Your profile is suspended. Please contact support.', cta: 'Contact support', href: '/customer/support', tone: 'warn' },
};

export function CustomerDashboard() {
  const { me } = useSession();
  const { t } = useI18n();
  const own = useApi<OwnProfile>('/profiles/me');
  const active = own.data?.status === 'ACTIVE';
  const counts = useApi<{ receivedPending: number; sentPending: number; accepted: number }>(active ? '/interests/counts' : null);
  const membership = useApi<{ plan: { name: string } | null; subscription: { endsAt: string } | null; isPaid: boolean }>('/memberships/me');
  const viewers = useApi<Viewers>(active ? '/profiles/me/viewers' : null);
  const rec = useApi<{ algorithmic: MatchCard[]; curated: MatchCard[] }>(active ? '/matches/recommended' : null);
  const bookings = useApi<Page<{ id: string; bookingNumber: string; status: string; eventDate: string; business: { businessName: string } }>>('/bookings', { upcoming: true, pageSize: 3 });

  if (own.error) return <ErrorNote error={own.error} onRetry={own.reload} />;
  if (!own.data) return <Loading />;
  const p = own.data;
  const step = NEXT_STEP[p.status];
  const picks = [...(rec.data?.curated ?? []), ...(rec.data?.algorithmic ?? [])].slice(0, 3);

  return (
    <>
      <PageHeader eyebrow={p.profileCode} title={`Vanakkam, ${me?.fullName.split(' ')[0] ?? ''}`} subtitle={t.portal.dashboard} actions={<StatusBadge status={p.status} />} />
      {step && (
        <div className="mb-6">
          <Notice tone={step.tone}>
            {step.text}{' '}
            <Link href={step.href} className="font-semibold underline">{step.cta}</Link>
          </Notice>
        </div>
      )}
      {p.status !== 'ACTIVE' && p.completion.missing.length > 0 && (
        <p className="mb-6 text-sm text-ink-soft">Still to complete: {p.completion.missing.map((m) => PROFILE_SECTION_TITLES[m as ProfileSection]).join(', ')}{!p.completion.hasPhoto && ', a photo (recommended)'}.</p>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Profile complete" value={`${p.completion.pct}%`} href="/customer/profile" />
        <Stat label="New interests" value={counts.data?.receivedPending ?? '—'} hint={counts.data ? `${counts.data.sentPending} sent, awaiting reply` : undefined} href="/customer/interests" />
        <Stat label="Accepted" value={counts.data?.accepted ?? '—'} hint="You can message these members" href="/customer/messages" />
        <Stat label="Plan" value={membership.data?.plan?.name ?? '—'} hint={membership.data?.subscription ? `Until ${fmtDay(membership.data.subscription.endsAt)}` : 'Upgrade for more features'} href="/customer/membership" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-display text-xl text-wine">Recommended for you</h2>
            {active && <Link href="/customer/matches" className="text-sm text-burgundy underline">See all matches</Link>}
          </div>
          {!active ? (
            <Card><p className="text-sm text-ink-soft">Recommendations appear once your profile is approved.</p></Card>
          ) : rec.error ? (
            <ErrorNote error={rec.error} />
          ) : !rec.data ? (
            <Loading />
          ) : picks.length === 0 ? (
            <Card><p className="text-sm text-ink-soft">No recommendations right now. Make sure your partner preferences are filled in, or try the search.</p></Card>
          ) : (
            <CardGrid>{picks.map((m) => <ProfileCard key={m.id} p={m} onChange={rec.reload} />)}</CardGrid>
          )}
        </section>
        <div className="space-y-6">
          <Card title="Who viewed my profile">
            {!active ? (
              <p className="text-sm text-ink-soft">Available once your profile is live.</p>
            ) : !viewers.data ? (
              viewers.error ? <ErrorNote error={viewers.error} /> : <Loading />
            ) : viewers.data.locked ? (
              <div className="text-sm">
                <p className="font-display text-3xl text-wine">{viewers.data.count}</p>
                <p className="text-ink-soft">members viewed your profile in the last 90 days.</p>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-soft"><Lock className="h-3.5 w-3.5" /> {viewers.data.message} <Link href="/customer/membership" className="text-burgundy underline">See plans</Link></p>
              </div>
            ) : viewers.data.items.length === 0 ? (
              <p className="text-sm text-ink-soft">No views in the last 90 days yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {viewers.data.items.slice(0, 6).map((v) => (
                  <li key={v.id} className="flex items-center justify-between py-2 text-sm">
                    <Link href={`/customer/matches/${v.profileCode}`} className="text-burgundy hover:underline">{v.name}, {v.age}</Link>
                    <span className="text-xs text-ink-soft">{timeAgo(v.viewedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Upcoming bookings" actions={<Link href="/customer/planner" className="text-sm text-burgundy underline">Planner</Link>}>
            {bookings.data?.items.length ? (
              <ul className="divide-y divide-line">
                {bookings.data.items.map((b) => (
                  <li key={b.id} className="py-2 text-sm">
                    <Link href={`/customer/bookings/${b.id}`} className="flex items-center justify-between gap-2">
                      <span><span className="font-medium text-burgundy">{b.business.businessName}</span><br /><span className="text-xs text-ink-soft">{fmtDay(b.eventDate)}</span></span>
                      <StatusBadge status={b.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-soft">No upcoming bookings. <Link href="/vendors" className="text-burgundy underline">Find wedding services</Link></p>
            )}
          </Card>
          {membership.data && !membership.data.isPaid && (
            <Card title="Upgrade">
              <p className="text-sm text-ink-soft">Paid plans add more profile views, contact details, horoscope matching and advanced search.</p>
              <Link href="/customer/membership" className="btn-gold mt-3 w-full">Compare plans</Link>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
