import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
  // A demo deployment holds only sample data: keep every crawler out.
  if (process.env.NEXT_PUBLIC_DEMO_MODE === 'true') return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    // Member profiles are never public; portals and the API are not for crawling.
    rules: [{ userAgent: '*', allow: '/', disallow: ['/customer/', '/vendor/', '/dealer/', '/admin/', '/auth/', '/api/'] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
