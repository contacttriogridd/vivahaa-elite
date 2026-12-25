import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n/server';
import type { CmsPage } from '@/lib/server-api';
import { Ornament } from './brand';

type Localized = Record<string, Record<string, unknown> | undefined>;

/** Section content is stored per language; Tamil falls back to English field by field. */
export function pick<T = Record<string, unknown>>(content: unknown, lang: Lang): T {
  const c = (content ?? {}) as Localized;
  return { ...(c.en ?? {}), ...(lang === 'ta' ? (c.ta ?? {}) : {}) } as T;
}

export const paragraphs = (body: unknown): string[] =>
  Array.isArray(body) ? body.map(String) : typeof body === 'string' ? body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) : [];

export function Prose({ body }: { body: unknown }) {
  return (
    <div className="space-y-4 text-[0.97rem] leading-relaxed text-charcoal/90">
      {paragraphs(body).map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  );
}

interface Item {
  title: string;
  body: string;
}

export function FeatureGrid({ title, items }: { title?: string; items: Item[] }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-16 md:px-6">
      {title && <h2 className="text-center text-3xl md:text-4xl">{title}</h2>}
      <Ornament className="mx-auto mt-5 max-w-xs" />
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((it, i) => (
          <article key={i} className="card relative overflow-hidden p-6">
            <span className="absolute -right-3 -top-6 font-display text-7xl text-gold/15" aria-hidden>
              {String(i + 1).padStart(2, '0')}
            </span>
            <h3 className="text-lg">{it.title}</h3>
            <p className="mt-2 text-sm text-ink-soft">{it.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Steps({ title, items }: { title?: string; items: Item[] }) {
  return (
    <section className="bg-champagne/40">
      <div className="mx-auto max-w-5xl px-4 py-16 md:px-6">
        {title && <h2 className="text-center text-3xl md:text-4xl">{title}</h2>}
        <ol className="mt-10 grid gap-8 md:grid-cols-3">
          {items.map((it, i) => (
            <li key={i} className="text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-gold font-display text-lg text-burgundy">{i + 1}</span>
              <h3 className="mt-4 text-lg">{it.title}</h3>
              <p className="mt-2 text-sm text-ink-soft">{it.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** A generic CMS page: title band plus every visible section rendered by type. */
export function CmsPageView({ page, lang, children }: { page: CmsPage; lang: Lang; children?: ReactNode }) {
  return (
    <article>
      <header className="kolam-bg border-b border-line">
        <div className="mx-auto max-w-4xl px-4 py-14 text-center md:px-6">
          <h1 className="text-4xl md:text-5xl">{page.title}</h1>
          <Ornament className="mx-auto mt-6 max-w-[12rem]" />
        </div>
      </header>
      <div className="mx-auto max-w-3xl space-y-10 px-4 py-12 md:px-6">
        {page.sections.length === 0 && !children && (
          <p className="rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-ink-soft">This page is being prepared and will be published soon.</p>
        )}
        {page.sections.map((s) => {
          const c = pick<{ title?: string; body?: unknown; items?: Item[] }>(s.content, lang);
          return (
            <section key={s.key}>
              {c.title && <h2 className="mb-4 text-2xl">{c.title}</h2>}
              {c.body !== undefined && <Prose body={c.body} />}
              {Array.isArray(c.items) && (
                <ul className="mt-4 space-y-3">
                  {c.items.map((it, i) => (
                    <li key={i}>
                      <strong className="text-wine">{it.title}.</strong> <span className="text-ink-soft">{it.body}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {children}
        {page.updatedAt && <p className="text-xs text-ink-soft">Last updated {new Date(page.updatedAt).toLocaleDateString('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' })}</p>}
      </div>
    </article>
  );
}
