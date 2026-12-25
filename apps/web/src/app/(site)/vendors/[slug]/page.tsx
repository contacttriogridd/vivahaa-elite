import { BadgeCheck, Globe, MapPin, Star } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Ornament } from '@/components/brand';
import { fmtDate, rupees } from '@/lib/format';
import { serverGet } from '@/lib/server-api';
import { EnquiryPanel, type DetailForEnquiry } from './enquiry-panel';

export const revalidate = 120;

interface Detail extends DetailForEnquiry {
  code: string;
  ownerName: string;
  description: string | null;
  state: string;
  serviceAreas: string[];
  website: string | null;
  instagram: string | null;
  facebook: string | null;
  youtube: string | null;
  isVerified: boolean;
  ratingAvg: string | number | null;
  ratingCount: number;
  termsAndConditions: string | null;
  categories: { slug: string; name: string }[];
  memberSince: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  portfolio: { id: string; caption: string | null; url: string | null }[];
  reviews: { id: string; rating: number; title: string | null; comment: string | null; author: string; createdAt: string; vendorReply: string | null }[];
}

const UNIT: Record<string, string> = { PER_EVENT: 'per event', PER_DAY: 'per day', PER_PLATE: 'per plate', PER_PERSON: 'per person', PER_HOUR: 'per hour', PER_ITEM: 'per item' };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const b = await serverGet<Detail>(`/marketplace/businesses/${slug}`);
  if (!b) return { title: 'Not found' };
  return { title: `${b.businessName}, ${b.city}`, description: b.description?.slice(0, 160) ?? undefined, alternates: { canonical: `/vendors/${slug}` } };
}

export default async function BusinessPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await serverGet<Detail>(`/marketplace/businesses/${slug}`, 120);
  if (!b) notFound();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: b.businessName,
    address: { '@type': 'PostalAddress', addressLocality: b.city, addressRegion: b.state, addressCountry: 'IN' },
    ...(b.ratingCount > 0 ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(b.ratingAvg).toFixed(1), reviewCount: b.ratingCount } } : {}),
  };
  const links = [
    ['Website', b.website],
    ['Instagram', b.instagram],
    ['Facebook', b.facebook],
    ['YouTube', b.youtube],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="relative h-56 bg-champagne md:h-72">
        {b.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.coverUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="kolam-bg h-full w-full" />
        )}
      </div>
      <div className="mx-auto grid max-w-7xl gap-10 px-4 md:px-6 lg:grid-cols-[1fr_380px]">
        <div className="-mt-12">
          <div className="flex items-end gap-4">
            {b.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.logoUrl} alt="" className="h-24 w-24 rounded-2xl border-4 border-ivory bg-white object-cover shadow-soft" />
            )}
            <div className="pb-1">
              <h1 className="flex items-center gap-2 text-3xl md:text-4xl">
                {b.businessName}
                {b.isVerified && <BadgeCheck className="h-6 w-6 text-gold-600" aria-label="Documents verified by our team" />}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                <span className="flex items-center gap-1">
                  <MapPin className="h-4 w-4" /> {b.city}, {b.state}
                </span>
                <span>{b.categories.map((c) => c.name).join(' · ')}</span>
                {b.ratingCount > 0 && (
                  <span className="flex items-center gap-1">
                    <Star className="h-4 w-4 fill-gold text-gold" /> {Number(b.ratingAvg).toFixed(1)} ({b.ratingCount} reviews from completed bookings)
                  </span>
                )}
              </p>
            </div>
          </div>

          {b.description && <p className="mt-8 whitespace-pre-line leading-relaxed text-charcoal/90">{b.description}</p>}
          {b.serviceAreas.length > 0 && <p className="mt-4 text-sm text-ink-soft">Serves: {b.serviceAreas.join(', ')}</p>}
          {links.length > 0 && (
            <p className="mt-3 flex flex-wrap gap-4 text-sm">
              {links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-burgundy underline">
                  <Globe className="h-3.5 w-3.5" /> {label}
                </a>
              ))}
            </p>
          )}

          {b.services.length > 0 && (
            <section className="mt-12">
              <h2 className="text-2xl">Services & packages</h2>
              <div className="mt-5 space-y-5">
                {b.services.map((s) => (
                  <article key={s.id} className="card p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-lg">{s.title}</h3>
                      <p className="font-semibold text-burgundy">
                        {rupees(s.priceFrom)}
                        {s.priceTo ? ` – ${rupees(s.priceTo)}` : '+'} <span className="text-xs font-normal text-ink-soft">{UNIT[s.priceUnit] ?? ''}</span>
                      </p>
                    </div>
                    {s.description && <p className="mt-2 whitespace-pre-line text-sm text-ink-soft">{s.description}</p>}
                    {s.packages.length > 0 && (
                      <div className="mt-4 grid gap-3 md:grid-cols-2">
                        {s.packages.map((p) => (
                          <div key={p.id} className="rounded-xl border border-line bg-ivory p-4">
                            <p className="flex justify-between font-semibold text-wine">
                              {p.name} <span>{rupees(p.price)}</span>
                            </p>
                            {p.description && <p className="mt-1 text-xs text-ink-soft">{p.description}</p>}
                            {p.inclusions.length > 0 && (
                              <ul className="mt-2 list-inside list-disc text-xs text-charcoal/80">
                                {p.inclusions.map((i) => (
                                  <li key={i}>{i}</li>
                                ))}
                              </ul>
                            )}
                            {p.exclusions.length > 0 && <p className="mt-2 text-xs text-ink-soft">Not included: {p.exclusions.join(', ')}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {b.products.length > 0 && (
            <section className="mt-12">
              <h2 className="text-2xl">Products</h2>
              <ul className="mt-5 grid gap-4 sm:grid-cols-2">
                {b.products.map((p) => (
                  <li key={p.id} className="card flex gap-4 p-4">
                    {p.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" className="h-20 w-20 rounded-xl object-cover" />
                    )}
                    <div>
                      <p className="font-semibold text-wine">{p.name}</p>
                      <p className="text-sm text-burgundy">
                        {rupees(p.price)} / {p.unit}
                      </p>
                      {!p.inStock && <p className="text-xs text-danger">Out of stock</p>}
                      {p.description && <p className="mt-1 text-xs text-ink-soft">{p.description}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {b.portfolio.length > 0 && (
            <section className="mt-12">
              <h2 className="text-2xl">Portfolio</h2>
              <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3">
                {b.portfolio.map((i) =>
                  i.url ? (
                    <li key={i.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={i.url} alt={i.caption ?? ''} className="aspect-square w-full rounded-xl object-cover" loading="lazy" />
                    </li>
                  ) : null,
                )}
              </ul>
            </section>
          )}

          <section className="mt-12">
            <h2 className="text-2xl">Reviews</h2>
            <p className="mt-1 text-xs text-ink-soft">Only customers with a completed booking can leave a review.</p>
            {b.reviews.length === 0 ? (
              <p className="mt-4 text-sm text-ink-soft">No reviews yet.</p>
            ) : (
              <ul className="mt-5 space-y-4">
                {b.reviews.map((r) => (
                  <li key={r.id} className="card p-5">
                    <p className="flex items-center gap-1 text-sm">
                      {Array.from({ length: 5 }, (_, i) => (
                        <Star key={i} className={i < r.rating ? 'h-4 w-4 fill-gold text-gold' : 'h-4 w-4 text-line'} />
                      ))}
                      <span className="ml-2 font-semibold text-wine">{r.title}</span>
                    </p>
                    {r.comment && <p className="mt-2 text-sm">{r.comment}</p>}
                    <p className="mt-2 text-xs text-ink-soft">
                      {r.author} · {fmtDate(r.createdAt)}
                    </p>
                    {r.vendorReply && <p className="mt-3 rounded-xl bg-champagne/50 p-3 text-sm">Reply from {b.businessName}: {r.vendorReply}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {b.termsAndConditions && (
            <section className="mt-12">
              <h2 className="text-xl">Terms</h2>
              <p className="mt-3 whitespace-pre-line text-sm text-ink-soft">{b.termsAndConditions}</p>
            </section>
          )}
        </div>
        <aside className="lg:pt-8">
          <div className="lg:sticky lg:top-24">
            <EnquiryPanel business={b} />
            <Ornament className="mt-6" />
            {b.memberSince && <p className="mt-3 text-center text-xs text-ink-soft">Listed since {fmtDate(b.memberSince)}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
