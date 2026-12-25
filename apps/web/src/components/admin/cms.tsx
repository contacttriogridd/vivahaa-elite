'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Card, Check, ConfirmAction, DataTable, Empty, ErrorNote, Field, Loading, Modal, Notice, PageHeader, Select, StatusBadge, Tabs, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { FileButton, IMAGE_TYPES } from '@/components/portal/file-button';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Tab = 'pages' | 'faqs' | 'testimonials';
type Lang = 'en' | 'ta';
const SECTION_TYPES = [
  { value: 'richText', label: 'Text' },
  { value: 'features', label: 'Feature cards' },
  { value: 'steps', label: 'Numbered steps' },
  { value: 'hero', label: 'Home page banner' },
];
const publicPath = (slug: string) => (slug === 'home' ? '/' : `/${slug}`);

// ── Pages ───────────────────────────────────────────────────────────────────

function NewPage({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title="New page">
      <div className="space-y-4">
        <Field label="Title" required><input className="input" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Web address" hint="Leave empty to make one from the title. Fixed once created."><input className="input" maxLength={80} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="e.g. wedding-traditions" /></Field>
        <p className="text-xs text-ink-soft">New pages start as drafts and are not public until you publish them.</p>
        {error ? <ErrorNote error={error} /> : null}
        <button
          type="button"
          className="btn-primary w-full"
          disabled={pending || title.trim().length < 2}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              const p = await api.post<{ id: string }>('/admin/cms/pages', { title: title.trim(), slug: slug.trim() || undefined });
              onCreated(p.id);
            } catch (e) {
              setError(e);
            } finally {
              setPending(false);
            }
          }}
        >
          Create draft
        </button>
      </div>
    </Modal>
  );
}

function PagesList({ onOpen }: { onOpen: (id: string) => void }) {
  const list = useApi<any[]>('/admin/cms/pages');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">Sections marked “needs review” are hidden from the public site until someone checks and saves them. Legal pages must be written or approved by the business before launch.</p>
        <button type="button" className="btn-primary btn-sm" onClick={() => setCreating(true)}>New page</button>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          empty="No pages."
          columns={[
            { header: 'Page', cell: (r) => <button type="button" className="text-left font-semibold text-burgundy hover:underline" onClick={() => onOpen(r.id)}>{r.title}</button> },
            { header: 'Address', cell: (r) => <code className="text-xs">{publicPath(r.slug)}</code> },
            { header: 'Sections', cell: (r) => r._count.sections },
            { header: 'Review', cell: (r) => (r.needsAdminReview || r.sections.length > 0 ? <Badge tone="warn">{r.sections.length || 'Page'} needs review</Badge> : <Badge tone="good">Reviewed</Badge>) },
            { header: 'Updated', cell: (r) => <span className="text-xs">{fmtDateTime(r.updatedAt)}</span> },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
      {creating && <NewPage onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); onOpen(id); }} />}
    </>
  );
}

interface Item { title: string; body: string }
type LangContent = Record<string, unknown> & { items?: Item[] };

const textOf = (v: unknown) => (Array.isArray(v) ? v.map(String).join('\n\n') : typeof v === 'string' ? v : '');
/** Text fields this section uses, in a stable order: title and body first, then whatever else the section already has. */
function fieldsFor(content: Record<Lang, LangContent>, type: string): string[] {
  const keys = new Set<string>(type === 'hero' ? ['eyebrow', 'title', 'subtitle', 'primaryCta', 'secondaryCta', 'tagline'] : ['title', ...(type === 'richText' ? ['body'] : [])]);
  for (const lang of ['en', 'ta'] as Lang[]) for (const [k, v] of Object.entries(content[lang] ?? {})) if (k !== 'items' && (typeof v === 'string' || Array.isArray(v) && v.every((x) => typeof x === 'string'))) keys.add(k);
  return [...keys];
}
const words = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

function SectionEditor({ pageId, section, onClose, onSaved }: { pageId: string; section: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const raw = (section?.content ?? {}) as Partial<Record<Lang, LangContent>>;
  const [key, setKey] = useState<string>(section?.key ?? '');
  const [type, setType] = useState<string>(section?.type ?? 'richText');
  const [sortOrder, setSortOrder] = useState(String(section?.sortOrder ?? 0));
  const [isVisible, setVisible] = useState<boolean>(section?.isVisible ?? true);
  const [content, setContent] = useState<Record<Lang, LangContent>>({ en: { ...(raw.en ?? {}) }, ta: { ...(raw.ta ?? {}) } });
  const [lang, setLang] = useState<Lang>('en');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const hasItems = type === 'features' || type === 'steps' || Array.isArray(content.en.items) || Array.isArray(content.ta.items);
  const fields = fieldsFor(content, type);
  const cur = content[lang];
  const setField = (k: string, v: unknown) => setContent((c) => ({ ...c, [lang]: { ...c[lang], [k]: v } }));
  const items: Item[] = Array.isArray(cur.items) ? cur.items : [];

  const save = async () => {
    setPending(true);
    setError(null);
    // Empty Tamil fields are dropped so the public site falls back to English for them.
    const clean = (c: LangContent): LangContent => {
      const out: LangContent = {};
      for (const [k, v] of Object.entries(c)) {
        if (k === 'items') {
          const list = (v as Item[]).filter((i) => i.title.trim() || i.body.trim()).map((i) => ({ title: i.title.trim(), body: i.body.trim() }));
          if (list.length) out.items = list;
        } else if (typeof v === 'string') {
          if (v.trim()) out[k] = v.trim();
        } else if (v !== undefined) out[k] = v;
      }
      return out;
    };
    const body = { type, content: { en: clean(content.en), ta: clean(content.ta) }, sortOrder: Number(sortOrder) || 0, isVisible };
    try {
      await api.put(`/admin/cms/pages/${pageId}/sections/${encodeURIComponent(key.trim())}`, body);
      toast('Section saved');
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={section ? `Edit section “${section.key}”` : 'New section'} wide>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Section key" hint={section ? 'Fixed once created.' : 'Short name, e.g. intro.'}><input className="input" value={key} onChange={(e) => setKey(e.target.value)} disabled={!!section} maxLength={40} /></Field>
          <Field label="Layout"><Select value={type} onChange={setType} options={SECTION_TYPES} /></Field>
          <Field label="Order on the page"><input className="input" type="number" min={0} max={1000} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></Field>
        </div>
        <Check checked={isVisible} onChange={setVisible}>Visible on the public page</Check>
        {section?.needsAdminReview && <Notice tone="warn">This section came from the starter content and is hidden until reviewed. Check every statement is true for your business; saving marks it reviewed.</Notice>}
        <Tabs tabs={[{ key: 'en', label: 'English' }, { key: 'ta', label: 'தமிழ் (Tamil)' }]} value={lang} onChange={setLang} />
        {lang === 'ta' && <p className="text-xs text-ink-soft">Leave a Tamil field empty to show the English text in its place.</p>}
        <div className="space-y-3" lang={lang}>
          {fields.map((k) => (
            <Field key={k} label={words(k)}>
              {k === 'body' || k === 'subtitle' ? (
                <textarea className="input min-h-32" value={textOf(cur[k])} onChange={(e) => setField(k, e.target.value)} placeholder={lang === 'ta' ? textOf(content.en[k]) : undefined} />
              ) : (
                <input className="input" value={textOf(cur[k])} onChange={(e) => setField(k, e.target.value)} placeholder={lang === 'ta' ? textOf(content.en[k]) : undefined} />
              )}
            </Field>
          ))}
          {fields.includes('body') && <p className="text-xs text-ink-soft">Separate paragraphs with a blank line. Text is shown as written; HTML is not interpreted.</p>}
          {hasItems && (
            <fieldset className="rounded-xl border border-line p-3">
              <legend className="px-2 text-sm font-semibold">Items</legend>
              <ul className="space-y-3">
                {items.map((it, i) => (
                  <li key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                    <input className="input" aria-label={`Item ${i + 1} title`} placeholder="Title" value={it.title} onChange={(e) => setField('items', items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    <input className="input" aria-label={`Item ${i + 1} text`} placeholder="Text" value={it.body} onChange={(e) => setField('items', items.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setField('items', items.filter((_, j) => j !== i))}>Remove</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn-outline btn-sm mt-3" onClick={() => setField('items', [...items, { title: '', body: '' }])}>Add item</button>
              {lang === 'ta' && items.length === 0 && <p className="mt-2 text-xs text-ink-soft">With no Tamil items, the English items are shown.</p>}
            </fieldset>
          )}
        </div>
        {error ? <ErrorNote error={error} /> : null}
        <button type="button" className="btn-primary w-full" disabled={pending || !key.trim()} onClick={save}>Save section</button>
      </div>
    </Modal>
  );
}

function PageEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const p = useApi<any>(`/admin/cms/pages/${id}`);
  const toast = useToast();
  const [meta, setMeta] = useState<{ title: string; seoTitle: string; seoDescription: string } | null>(null);
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  if (p.error) return <ErrorNote error={p.error} onRetry={p.reload} />;
  if (!p.data) return <Loading />;
  const d = p.data;
  const m = meta ?? { title: d.title, seoTitle: d.seoTitle ?? '', seoDescription: d.seoDescription ?? '' };
  const saveMeta = async (extra: Record<string, unknown> = {}) => {
    await api.patch(`/admin/cms/pages/${id}`, { title: m.title.trim(), seoTitle: m.seoTitle.trim() || null, seoDescription: m.seoDescription.trim() || null, ...extra });
    toast('Page saved');
    setMeta(null);
    void p.reload();
  };
  return (
    <>
      <button type="button" className="btn-ghost btn-sm mb-3" onClick={onBack}>← All pages</button>
      <PageHeader
        eyebrow={publicPath(d.slug)}
        title={d.title}
        actions={
          <>
            <StatusBadge status={d.status} />
            {d.status === 'PUBLISHED' && <Link href={publicPath(d.slug)} target="_blank" className="btn-outline btn-sm">View</Link>}
            {d.status === 'DRAFT' ? (
              <ConfirmAction label="Publish" className="btn-primary btn-sm" title="Publish this page?" description="Only sections that are visible and reviewed are shown." confirmLabel="Publish" onConfirm={() => saveMeta({ status: 'PUBLISHED', needsAdminReview: false })} />
            ) : (
              <ConfirmAction label="Unpublish" title="Take this page offline?" description="Its address will show “not found” until republished." confirmLabel="Unpublish" onConfirm={() => saveMeta({ status: 'DRAFT' })} />
            )}
            <ConfirmAction label="Delete" danger title={`Delete ${d.title}?`} description="The page and all its sections are removed. Links to it will stop working." confirmLabel="Delete page" onConfirm={async () => { await api.del(`/admin/cms/pages/${id}`); toast('Page deleted'); onBack(); }} />
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card title="Sections" actions={<button type="button" className="btn-primary btn-sm" onClick={() => setEditing(null)}>Add section</button>}>
          {d.sections.length === 0 ? (
            <Empty title="No sections yet" />
          ) : (
            <ul className="divide-y divide-line">
              {d.sections.map((s: any) => {
                const en = (s.content?.en ?? {}) as LangContent;
                return (
                  <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{(en.title as string) || s.key} <span className="text-xs font-normal text-ink-soft">· {s.key} · {SECTION_TYPES.find((t) => t.value === s.type)?.label ?? s.type} · order {s.sortOrder}</span></p>
                      <p className="line-clamp-2 text-sm text-ink-soft">{textOf(en.body ?? en.subtitle) || (Array.isArray(en.items) ? `${en.items.length} item(s)` : '')}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {!s.isVisible && <Badge>Hidden</Badge>}
                        {s.needsAdminReview && <Badge tone="warn">Needs review: not shown</Badge>}
                        {s.content?.ta && Object.keys(s.content.ta).length > 0 ? <Badge tone="info">Tamil</Badge> : <Badge>English only</Badge>}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(s)}>Edit</button>
                      <ConfirmAction label="Delete" danger title={`Delete section “${s.key}”?`} confirmLabel="Delete" onConfirm={async () => { await api.del(`/admin/cms/pages/${id}/sections/${encodeURIComponent(s.key)}`); toast('Section deleted'); void p.reload(); }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Page details">
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); void saveMeta().catch((err) => toast(err instanceof Error ? err.message : 'Could not save', 'error')); }}>
            <Field label="Title"><input className="input" maxLength={150} value={m.title} onChange={(e) => setMeta({ ...m, title: e.target.value })} /></Field>
            <Field label="Search title" hint={`${m.seoTitle.length}/70`}><input className="input" maxLength={70} value={m.seoTitle} onChange={(e) => setMeta({ ...m, seoTitle: e.target.value })} /></Field>
            <Field label="Search description" hint={`${m.seoDescription.length}/170`}><textarea className="input min-h-20" maxLength={170} value={m.seoDescription} onChange={(e) => setMeta({ ...m, seoDescription: e.target.value })} /></Field>
            <button type="submit" className="btn-primary w-full" disabled={!meta || m.title.trim().length < 2}>Save details</button>
          </form>
          <p className="mt-3 text-xs text-ink-soft">Last changed {fmtDateTime(d.updatedAt)}</p>
        </Card>
      </div>
      {editing !== undefined && <SectionEditor pageId={id} section={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void p.reload(); }} />}
    </>
  );
}

// ── FAQs ────────────────────────────────────────────────────────────────────

interface FaqForm extends Record<string, unknown> { question: string; answer: string; category: string; sortOrder: string; isPublished: boolean }

function FaqEditor({ faq, onClose, onSaved }: { faq: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const form = useForm<FaqForm>({ question: faq?.question ?? '', answer: faq?.answer ?? '', category: faq?.category ?? 'General', sortOrder: String(faq?.sortOrder ?? 0), isPublished: faq?.isPublished ?? true });
  const v = form.values;
  const save = (e: FormEvent) => {
    e.preventDefault();
    void form.submit(async () => {
      const body = { question: v.question.trim(), answer: v.answer.trim(), category: v.category.trim() || 'General', sortOrder: Number(v.sortOrder) || 0, isPublished: v.isPublished };
      if (faq) await api.patch(`/admin/cms/faqs/${faq.id}`, body);
      else await api.post('/admin/cms/faqs', body);
      toast('Question saved');
      onSaved();
    });
  };
  return (
    <Modal open onClose={onClose} title={faq ? 'Edit question' : 'New question'} wide>
      <form onSubmit={save} className="space-y-4" noValidate>
        {faq?.needsAdminReview && <Notice tone="warn">This answer came from the starter content and is hidden until reviewed. Make sure it is accurate; saving marks it reviewed.</Notice>}
        <Field label="Question" required error={form.errors.question}><input className="input" maxLength={300} value={v.question} onChange={(e) => form.set('question', e.target.value)} /></Field>
        <Field label="Answer" required error={form.errors.answer}><textarea className="input min-h-32" maxLength={5000} value={v.answer} onChange={(e) => form.set('answer', e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" error={form.errors.category}><input className="input" maxLength={60} value={v.category} onChange={(e) => form.set('category', e.target.value)} /></Field>
          <Field label="Order" error={form.errors.sortOrder}><input className="input" type="number" min={0} value={v.sortOrder} onChange={(e) => form.set('sortOrder', e.target.value)} /></Field>
        </div>
        <Check checked={v.isPublished} onChange={(x) => form.set('isPublished', x)}>Published on the FAQ page</Check>
        {form.formError && <ErrorNote error={form.formError} />}
        <button type="submit" className="btn-primary w-full" disabled={form.pending || v.question.trim().length < 5 || v.answer.trim().length < 2}>Save</button>
      </form>
    </Modal>
  );
}

function Faqs() {
  const list = useApi<any[]>('/admin/cms/faqs');
  const toast = useToast();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  return (
    <>
      <div className="mb-4 flex justify-end"><button type="button" className="btn-primary btn-sm" onClick={() => setEditing(null)}>New question</button></div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          empty="No questions yet."
          columns={[
            { header: 'Category', cell: (r) => r.category },
            { header: 'Question', cell: (r) => <span className="flex flex-col"><span className="font-semibold">{r.question}</span><span className="line-clamp-2 text-xs text-ink-soft">{r.answer}</span></span> },
            { header: 'Order', cell: (r) => r.sortOrder },
            { header: 'Status', cell: (r) => (r.needsAdminReview ? <Badge tone="warn">Needs review</Badge> : r.isPublished ? <Badge tone="good">Published</Badge> : <Badge>Draft</Badge>) },
            {
              header: '',
              className: 'text-right',
              cell: (r) => (
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(r)}>Edit</button>
                  <ConfirmAction label="Delete" danger title="Delete this question?" confirmLabel="Delete" onConfirm={async () => { await api.del(`/admin/cms/faqs/${r.id}`); toast('Question deleted'); void list.reload(); }} />
                </div>
              ),
            },
          ]}
        />
      )}
      {editing !== undefined && <FaqEditor faq={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void list.reload(); }} />}
    </>
  );
}

// ── Testimonials ────────────────────────────────────────────────────────────

interface StoryForm extends Record<string, unknown> { coupleNames: string; story: string; city: string; year: string; source: string; sortOrder: string; consentConfirmed: boolean; isPublished: boolean }

function StoryEditor({ story, onClose, onSaved }: { story: any | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const form = useForm<StoryForm>({
    coupleNames: story?.coupleNames ?? '',
    story: story?.story ?? '',
    city: story?.city ?? '',
    year: story?.year ? String(story.year) : '',
    source: story?.source ?? '',
    sortOrder: String(story?.sortOrder ?? 0),
    consentConfirmed: story?.consentConfirmed ?? false,
    isPublished: story?.isPublished ?? false,
  });
  const v = form.values;
  const save = (e: FormEvent) => {
    e.preventDefault();
    void form.submit(async () => {
      const body = {
        coupleNames: v.coupleNames.trim(),
        story: v.story.trim(),
        city: v.city.trim() || null,
        year: v.year ? Number(v.year) : null,
        source: v.source.trim() || null,
        sortOrder: Number(v.sortOrder) || 0,
        consentConfirmed: v.consentConfirmed,
        isPublished: v.isPublished && v.consentConfirmed,
      };
      if (story) await api.patch(`/admin/cms/testimonials/${story.id}`, body);
      else await api.post('/admin/cms/testimonials', body);
      toast('Story saved');
      onSaved();
    });
  };
  return (
    <Modal open onClose={onClose} title={story ? 'Edit story' : 'New success story'} wide>
      <form onSubmit={save} className="space-y-4" noValidate>
        <Notice>Publish only real stories from real couples, in their words, with their written permission. Never write or embellish a story on their behalf.</Notice>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Couple’s names as they agreed to be shown" required error={form.errors.coupleNames} className="sm:col-span-3"><input className="input" maxLength={120} value={v.coupleNames} onChange={(e) => form.set('coupleNames', e.target.value)} /></Field>
          <Field label="City" error={form.errors.city}><input className="input" maxLength={80} value={v.city} onChange={(e) => form.set('city', e.target.value)} /></Field>
          <Field label="Year married" error={form.errors.year}><input className="input" type="number" min={2000} max={2100} value={v.year} onChange={(e) => form.set('year', e.target.value)} /></Field>
          <Field label="Order" error={form.errors.sortOrder}><input className="input" type="number" min={0} value={v.sortOrder} onChange={(e) => form.set('sortOrder', e.target.value)} /></Field>
        </div>
        <Field label="Their story" required error={form.errors.story}><textarea className="input min-h-40" maxLength={3000} value={v.story} onChange={(e) => form.set('story', e.target.value)} /></Field>
        <Field label="Where the story and consent are on record" hint="For example: signed consent form ref, email date. Internal only." error={form.errors.source}><input className="input" maxLength={200} value={v.source} onChange={(e) => form.set('source', e.target.value)} /></Field>
        <Check checked={v.consentConfirmed} onChange={(x) => form.set('consentConfirmed', x)}>Both partners have given written consent to publish this story{v.isPublished ? ' and photo' : ''}</Check>
        <Check checked={v.isPublished && v.consentConfirmed} onChange={(x) => form.set('isPublished', x)}>Publish on the website {!v.consentConfirmed && <span className="text-xs text-ink-soft">(needs consent)</span>}</Check>
        {form.errors.consentConfirmed && <p className="text-xs text-danger">{form.errors.consentConfirmed}</p>}
        {form.formError && <ErrorNote error={form.formError} />}
        <button type="submit" className="btn-primary w-full" disabled={form.pending}>Save</button>
      </form>
    </Modal>
  );
}

function Testimonials() {
  const list = useApi<any[]>('/admin/cms/testimonials');
  const toast = useToast();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  return (
    <>
      <div className="mb-4 flex justify-end"><button type="button" className="btn-primary btn-sm" onClick={() => setEditing(null)}>New story</button></div>
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : list.data!.length === 0 ? (
        <Empty title="No stories yet">The success stories section stays hidden on the website until at least one consented story is published.</Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {list.data!.map((t) => (
            <li key={t.id} className="card flex gap-4 p-4">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-champagne/40">{t.photoUrl && <img src={t.photoUrl} alt={t.coupleNames} className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{t.coupleNames}</span>
                  {t.isPublished ? <Badge tone="good">Published</Badge> : <Badge>Draft</Badge>}
                </div>
                <p className="line-clamp-3 text-ink-soft">{t.story}</p>
                <p className="text-xs">{t.consentConfirmed ? <span className="text-success">Consent recorded</span> : <span className="text-danger">No consent recorded</span>}{t.city ? ` · ${t.city}` : ''}{t.year ? ` · ${t.year}` : ''}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(t)}>Edit</button>
                  {t.consentConfirmed && (
                    <FileButton accept={IMAGE_TYPES} label={t.photoUrl ? 'Replace photo' : 'Add photo'} className="btn-ghost btn-sm" onFile={async (file) => { await api.upload(`/admin/cms/testimonials/${t.id}/photo`, file); toast('Photo saved'); void list.reload(); }} />
                  )}
                  <ConfirmAction label="Delete" danger title={`Delete the story of ${t.coupleNames}?`} description="Use this if the couple withdraws consent." confirmLabel="Delete" onConfirm={async () => { await api.del(`/admin/cms/testimonials/${t.id}`); toast('Story deleted'); void list.reload(); }} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing !== undefined && <StoryEditor story={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void list.reload(); }} />}
    </>
  );
}

export function CmsAdmin({ initialTab }: { initialTab?: string | null }) {
  const [tab, setTab] = useState<Tab>(initialTab === 'faqs' || initialTab === 'testimonials' ? initialTab : 'pages');
  const [pageId, setPageId] = useState<string | null>(null);
  return (
    <>
      {!pageId && <PageHeader title="Website content" subtitle="Pages, FAQs and success stories, in English and Tamil. Every change is recorded in the audit log." />}
      {!pageId && (
        <div className="mb-5">
          <Tabs tabs={[{ key: 'pages', label: 'Pages' }, { key: 'faqs', label: 'FAQs' }, { key: 'testimonials', label: 'Success stories' }]} value={tab} onChange={setTab} />
        </div>
      )}
      {tab === 'pages' && (pageId ? <PageEditor id={pageId} onBack={() => setPageId(null)} /> : <PagesList onOpen={setPageId} />)}
      {tab === 'faqs' && <Faqs />}
      {tab === 'testimonials' && <Testimonials />}
    </>
  );
}
