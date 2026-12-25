import 'server-only';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/**
 * Server-side GET for public pages (CMS, plans, marketplace). Returns null when the API is
 * unreachable or the resource is missing, so pages can render an honest "unavailable" state.
 */
export async function serverGet<T>(path: string, revalidate = 300): Promise<T | null> {
  try {
    const r = await fetch(`${API}/api/v1${path}`, { next: { revalidate }, signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export interface CmsSection {
  key: string;
  type: string;
  /** Localized content: { en: {...}, ta?: {...} } */
  content: unknown;
}
export interface CmsPage {
  slug: string;
  title: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  sections: CmsSection[];
  updatedAt?: string;
}
export type SiteSettings = Record<string, string | number | boolean | null>;
