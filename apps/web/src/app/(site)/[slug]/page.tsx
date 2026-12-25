import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CmsPageView } from '@/components/cms';
import { getDict } from '@/lib/i18n/server';
import { serverGet, type CmsPage } from '@/lib/server-api';

export const revalidate = 300;

/** Content pages managed in Admin → Content. Other slugs are not routed here. */
const CMS_SLUGS = ['about', 'privacy-policy', 'terms', 'refund-policy', 'cookie-policy', 'safety-tips'] as const;

export function generateStaticParams() {
  return CMS_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!CMS_SLUGS.includes(slug as (typeof CMS_SLUGS)[number])) return {};
  const page = await serverGet<CmsPage>(`/cms/pages/${slug}`);
  return { title: page?.seoTitle ?? page?.title ?? slug, description: page?.seoDescription ?? undefined, alternates: { canonical: `/${slug}` } };
}

export default async function ContentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!CMS_SLUGS.includes(slug as (typeof CMS_SLUGS)[number])) notFound();
  const [{ lang }, page] = await Promise.all([getDict(), serverGet<CmsPage>(`/cms/pages/${slug}`)]);
  if (!page) notFound();
  return <CmsPageView page={page} lang={lang} />;
}
