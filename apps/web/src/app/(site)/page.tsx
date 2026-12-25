import type { Metadata } from 'next';
import Link from 'next/link';
import { Ornament } from '@/components/brand';
import { FeatureGrid, pick, Steps } from '@/components/cms';
import { MandapIllustration } from '@/components/mandap-illustration';
import { PlanCard } from '@/components/plan-card';
import { getDict } from '@/lib/i18n/server';
import { serverGet, type CmsPage } from '@/lib/server-api';
import type { Category, Plan } from '@/lib/types';

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const page = await serverGet<CmsPage>('/cms/pages/home');
  return {
    title: { absolute: page?.seoTitle ?? 'Vivahaa Elite: Tamil matrimony and wedding services' },
    description: page?.seoDescription ?? undefined,
    alternates: { canonical: '/' },
  };
}

/** Published only with the couple's recorded consent (enforced by the API). */
interface Story {
  id: string;
  coupleNames: string;
  story: string;
  city: string | null;
  year: number | null;
  photoUrl: string | null;
}

interface Hero {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  primaryCta?: string;
  secondaryCta?: string;
  tagline?: string;
  brand?: string;
}

export default async function HomePage() {
  const { t, lang } = await getDict();
  const [page, plans, categories, stories] = await Promise.all([
    serverGet<CmsPage>('/cms/pages/home'),
    serverGet<Plan[]>('/memberships/plans'),
    serverGet<Category[]>('/marketplace/categories'),
    serverGet<Story[]>('/cms/testimonials'),
  ]);
  const section = (key: string) => page?.sections.find((s) => s.key === key);
  const hero = pick<Hero>(section('hero')?.content, lang);
  const why = pick<{ title?: string; items?: { title: string; body: string }[] }>(section('why')?.content, lang);
  const how = pick<{ title?: string; items?: { title: string; body: string }[] }>(section('how')?.content, lang);
  const intro = pick<{ standardTitle?: string; eliteTitle?: string }>(section('plans')?.content, lang);
  const featuredPlans = (plans ?? []).filter((p) => p.group !== 'FREE').slice(0, 3);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Vivahaa Elite',
    url: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
    slogan: hero.tagline,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="kolam-bg absolute inset-0 opacity-60" aria-hidden />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-16 pt-12 md:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:pt-20">
          <div>
            {hero.eyebrow && <p className="eyebrow">{hero.eyebrow}</p>}
            <h1 className="mt-4 text-4xl leading-[1.08] md:text-6xl">{hero.title ?? t.brand.name}</h1>
            {hero.subtitle && <p className="mt-6 max-w-xl text-lg text-ink-soft">{hero.subtitle}</p>}
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/auth/register" className="btn-primary px-7 py-3 text-base">
                {hero.primaryCta ?? t.home.exploreMatches}
              </Link>
              <Link href="/auth/login" className="btn-outline px-7 py-3 text-base">
                {hero.secondaryCta ?? t.nav.signIn}
              </Link>
            </div>
            {(hero.tagline || hero.brand) && (
              <div className="mt-10 max-w-md">
                <Ornament />
                <p className="mt-3 text-center font-display text-lg italic text-burgundy">{hero.tagline}</p>
              </div>
            )}
          </div>
          <div className="relative mx-auto w-full max-w-md">
            <MandapIllustration />
          </div>
        </div>
      </section>

      {why.items?.length ? <FeatureGrid title={why.title} items={why.items} /> : null}
      {how.items?.length ? <Steps title={how.title} items={how.items} /> : null}

      {/* Plans preview */}
      {featuredPlans.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-16 md:px-6">
          <div className="text-center">
            <p className="eyebrow">{t.home.plansTitle}</p>
            <h2 className="mt-2 text-3xl md:text-4xl">{intro.standardTitle ?? t.home.plansLead}</h2>
            <p className="mt-3 text-ink-soft">{t.home.plansLead}</p>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {featuredPlans.map((p) => (
              <PlanCard key={p.id} plan={p} />
            ))}
          </div>
          <div className="mt-8 text-center">
            <Link href="/membership" className="btn-outline">
              {t.home.viewPlans}
            </Link>
          </div>
        </section>
      )}

      {/* Wedding services */}
      {categories && categories.length > 0 && (
        <section className="bg-wine text-ivory">
          <div className="mx-auto max-w-7xl px-4 py-16 md:px-6">
            <p className="eyebrow">{t.nav.vendors}</p>
            <h2 className="mt-2 text-3xl !text-ivory md:text-4xl">{t.home.servicesTitle}</h2>
            <p className="mt-2 max-w-xl text-champagne/80">{t.home.servicesLead}</p>
            <ul className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {categories.map((c) => (
                <li key={c.id}>
                  <Link href={`/vendors?category=${c.slug}`} className="block rounded-2xl border border-gold/25 px-4 py-4 transition hover:border-gold hover:bg-white/5">
                    <span className="block font-display text-lg">{lang === 'ta' && c.nameTa ? c.nameTa : c.name}</span>
                    <span className="mt-1 block text-xs text-champagne/70">{c.businessCount > 0 ? `${c.businessCount} listed` : 'Listings coming soon'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Success stories: shown only when couples have consented and an admin has published them */}
      {stories && stories.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-16 md:px-6">
          <h2 className="text-center text-3xl md:text-4xl">{t.home.storiesTitle}</h2>
          <p className="mt-2 text-center text-sm text-ink-soft">{t.home.storiesLead}</p>
          <Ornament className="mx-auto mt-5 max-w-xs" />
          <ul className="mt-10 grid gap-6 md:grid-cols-3">
            {stories.slice(0, 6).map((s) => (
              <li key={s.id} className="card overflow-hidden">
                {s.photoUrl && <img src={s.photoUrl} alt={s.coupleNames} className="aspect-[4/3] w-full object-cover" loading="lazy" />}
                <div className="p-6">
                  <h3 className="text-lg">{s.coupleNames}</h3>
                  {(s.city || s.year) && <p className="text-xs text-ink-soft">{[s.city, s.year].filter(Boolean).join(' · ')}</p>}
                  <p className="mt-3 line-clamp-6 whitespace-pre-line text-sm text-charcoal/90">{s.story}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!page && (
        <p className="mx-auto max-w-xl px-4 py-10 text-center text-sm text-ink-soft">Some content could not be loaded right now. Please refresh in a moment.</p>
      )}
    </>
  );
}
