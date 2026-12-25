import { SERVICE_CITY_NAMES } from '@vivahaa/shared';
import { BadgeCheck, MapPin, Star } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { rupees } from '@/lib/format';
import { getDict } from '@/lib/i18n/server';
import { serverGet } from '@/lib/server-api';
import type { BusinessCard, Category } from '@/lib/types';
import type { Page } from '@/lib/api';

export const revalidate = 120;

type SP = Record<string, string | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const sp = await searchParams;
  const cats = (await serverGet<Category[]>('/marketplace/categories')) ?? [];
  const cat = cats.find((c) => c.slug === sp.category);
  return {
    title: cat ? `${cat.name} for weddings${sp.city ? ` in ${sp.city}` : ''}` : 'Wedding services',
    description: cat?.description ?? 'Wedding venues, photographers, caterers, decorators and more, reviewed by our team.',
    alternates: { canonical: cat ? `/vendors?category=${cat.slug}` : '/vendors' },
  };
}

export default async function VendorsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { t, lang } = await getDict();
  const page = Math.max(1, Number(sp.page) || 1);
  const params = new URLSearchParams(Object.entries({ ...sp, page: String(page), pageSize: '12' }).filter(([, v]) => v) as [string, string][]);
  const [cats, list] = await Promise.all([serverGet<Category[]>('/marketplace/categories'), serverGet<Page<BusinessCard>>(`/marketplace/businesses?${params}`, 120)]);
  const link = (p: number) => `/vendors?${new URLSearchParams({ ...(sp as Record<string, string>), page: String(p) }).toString()}`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 md:px-6">
      <p className="eyebrow">{t.nav.vendors}</p>
      <h1 className="mt-2 text-4xl">{t.home.servicesTitle}</h1>
      <p className="mt-2 max-w-2xl text-ink-soft">{t.home.servicesLead}</p>

      <form className="card mt-8 grid gap-3 p-4 md:grid-cols-[1fr_1fr_1fr_auto_auto]" action="/vendors" method="get">
        <input className="input" name="q" defaultValue={sp.q} placeholder="Search by name or service" aria-label="Search" />
        <select className="input" name="category" defaultValue={sp.category ?? ''} aria-label="Category">
          <option value="">All categories</option>
          {(cats ?? []).map((c) => (
            <option key={c.slug} value={c.slug}>
              {lang === 'ta' && c.nameTa ? c.nameTa : c.name}
            </option>
          ))}
        </select>
        <select className="input" name="city" defaultValue={sp.city ?? ''} aria-label="City">
          <option value="">Any city</option>
          {SERVICE_CITY_NAMES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select className="input" name="sort" defaultValue={sp.sort ?? 'featured'} aria-label="Sort">
          <option value="featured">Featured</option>
          <option value="rating">Top rated</option>
          <option value="newest">Newest</option>
          <option value="price-asc">Lowest starting price</option>
        </select>
        <button className="btn-primary">{t.common.search}</button>
      </form>

      {!list ? (
        <p className="mt-10 text-center text-sm text-ink-soft">Listings could not be loaded right now. Please refresh in a moment.</p>
      ) : list.items.length === 0 ? (
        <div className="kolam-bg mt-10 rounded-[var(--radius-card)] border border-dashed border-line px-6 py-14 text-center">
          <p className="font-display text-xl text-wine">No approved listings match yet</p>
          <p className="mt-2 text-sm text-ink-soft">New businesses appear here after our team reviews them.</p>
          <Link href="/auth/register/vendor" className="btn-outline mt-5">
            {t.footer.becomeVendor}
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-8 text-sm text-ink-soft">{list.total} listed</p>
          <ul className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {list.items.map((b) => (
              <li key={b.id}>
                <Link href={`/vendors/${b.slug}`} className="card group block overflow-hidden p-0 transition hover:shadow-lift">
                  <div className="relative aspect-[16/9] bg-champagne">
                    {b.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={b.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="kolam-bg h-full w-full" />
                    )}
                    {b.isFeatured && <span className="absolute left-3 top-3 rounded-full bg-gold px-2.5 py-0.5 text-xs font-semibold text-wine">Featured</span>}
                  </div>
                  <div className="flex gap-3 p-4">
                    {b.logoUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={b.logoUrl} alt="" className="-mt-10 h-14 w-14 rounded-xl border-2 border-white bg-white object-cover shadow-soft" />
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 className="flex items-center gap-1.5 truncate font-display text-lg text-wine">
                        {b.businessName}
                        {b.isVerified && <BadgeCheck className="h-4 w-4 shrink-0 text-gold-600" aria-label="Documents verified" />}
                      </h2>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-soft">
                        <MapPin className="h-3.5 w-3.5" /> {b.city} · {b.categories.map((c) => c.name).join(', ')}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-sm">
                        <span className="flex items-center gap-1">
                          {b.ratingCount > 0 ? (
                            <>
                              <Star className="h-4 w-4 fill-gold text-gold" /> {Number(b.ratingAvg).toFixed(1)} <span className="text-ink-soft">({b.ratingCount})</span>
                            </>
                          ) : (
                            <span className="text-xs text-ink-soft">No reviews yet</span>
                          )}
                        </span>
                        {b.startingPrice != null && <span className="font-semibold text-burgundy">from {rupees(b.startingPrice)}</span>}
                      </div>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {list.totalPages > 1 && (
            <nav className="mt-8 flex justify-center gap-3" aria-label="Pagination">
              {page > 1 && (
                <Link className="btn-ghost btn-sm" href={link(page - 1)}>
                  {t.common.previous}
                </Link>
              )}
              <span className="self-center text-sm text-ink-soft">
                {t.common.page} {page} {t.common.of} {list.totalPages}
              </span>
              {page < list.totalPages && (
                <Link className="btn-ghost btn-sm" href={link(page + 1)}>
                  {t.common.next}
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
