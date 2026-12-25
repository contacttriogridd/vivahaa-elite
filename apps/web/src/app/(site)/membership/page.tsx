import type { Metadata } from 'next';
import Link from 'next/link';
import { Ornament } from '@/components/brand';
import { pick } from '@/components/cms';
import { PlanCard } from '@/components/plan-card';
import { getDict } from '@/lib/i18n/server';
import { serverGet, type CmsPage } from '@/lib/server-api';
import type { Plan } from '@/lib/types';

export const revalidate = 300;
export const metadata: Metadata = { title: 'Membership plans', description: 'Compare Vivahaa Elite membership plans.', alternates: { canonical: '/membership' } };

export default async function MembershipPage() {
  const { t, lang } = await getDict();
  const [plans, home] = await Promise.all([serverGet<Plan[]>('/memberships/plans'), serverGet<CmsPage>('/cms/pages/home')]);
  const intro = pick<{ standardTitle?: string; eliteTitle?: string; standardCta?: string; eliteCta?: string }>(home?.sections.find((s) => s.key === 'plans')?.content, lang);
  const standard = (plans ?? []).filter((p) => p.group !== 'ELITE');
  const elite = (plans ?? []).filter((p) => p.group === 'ELITE');
  const cta = (p: Plan, label: string) => (
    <Link href={p.group === 'FREE' ? '/auth/register' : `/customer/membership?plan=${p.code}`} className={p.group === 'ELITE' ? 'btn-gold w-full' : 'btn-primary w-full'}>
      {p.group === 'FREE' ? t.nav.register : label}
    </Link>
  );
  return (
    <div className="mx-auto max-w-7xl px-4 py-14 md:px-6">
      <header className="text-center">
        <p className="eyebrow">{t.home.plansTitle}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">{intro.standardTitle ?? t.home.plansTitle}</h1>
        <p className="mt-3 text-ink-soft">{t.home.plansLead}</p>
        <Ornament className="mx-auto mt-6 max-w-[12rem]" />
      </header>
      {!plans ? (
        <p className="mt-10 text-center text-sm text-ink-soft">Plans could not be loaded right now. Please refresh in a moment.</p>
      ) : (
        <>
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {standard.map((p) => (
              <PlanCard key={p.id} plan={p} action={cta(p, intro.standardCta ?? 'Choose plan')} />
            ))}
          </div>
          {elite.length > 0 && (
            <section className="mt-16">
              <h2 className="text-center text-3xl">{intro.eliteTitle ?? 'Elite'}</h2>
              <div className="mx-auto mt-8 grid max-w-4xl gap-6 md:grid-cols-2">
                {elite.map((p) => (
                  <PlanCard key={p.id} plan={p} action={cta(p, intro.eliteCta ?? 'Choose plan')} />
                ))}
              </div>
            </section>
          )}
          <p className="mx-auto mt-10 max-w-2xl text-center text-xs text-ink-soft">
            Prices are in Indian rupees. A plan starts only after our payment provider confirms your payment. See the{' '}
            <Link href="/refund-policy" className="underline">
              refund policy
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
