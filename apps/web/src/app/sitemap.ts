import type { MetadataRoute } from 'next';
import type { Page } from '@/lib/api';
import { serverGet } from '@/lib/server-api';
import type { BusinessCard, Category } from '@/lib/types';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
  const now = new Date();
  const fixed = ['', '/about', '/membership', '/vendors', '/faq', '/contact', '/safety-tips', '/privacy-policy', '/terms', '/refund-policy', '/cookie-policy'];
  const [cats, firstPage] = await Promise.all([serverGet<Category[]>('/marketplace/categories', 3600), serverGet<Page<BusinessCard>>('/marketplace/businesses?pageSize=48', 3600)]);
  const businesses: BusinessCard[] = [...(firstPage?.items ?? [])];
  for (let p = 2; firstPage && p <= Math.min(firstPage.totalPages, 20); p++) {
    const more = await serverGet<Page<BusinessCard>>(`/marketplace/businesses?pageSize=48&page=${p}`, 3600);
    businesses.push(...(more?.items ?? []));
  }
  return [
    ...fixed.map((path) => ({ url: `${base}${path}`, lastModified: now, changeFrequency: 'weekly' as const, priority: path === '' ? 1 : 0.6 })),
    ...(cats ?? []).filter((c) => c.businessCount > 0).map((c) => ({ url: `${base}/vendors?category=${c.slug}`, lastModified: now, changeFrequency: 'daily' as const, priority: 0.5 })),
    ...businesses.map((b) => ({ url: `${base}/vendors/${b.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.5 })),
  ];
}
