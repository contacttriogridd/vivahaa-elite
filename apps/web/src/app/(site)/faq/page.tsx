import type { Metadata } from 'next';
import Link from 'next/link';
import { Ornament } from '@/components/brand';
import { serverGet } from '@/lib/server-api';

export const revalidate = 300;
export const metadata: Metadata = { title: 'Frequently asked questions', alternates: { canonical: '/faq' } };

type Groups = { category: string; items: { id: string; question: string; answer: string }[] }[];

export default async function FaqPage() {
  const groups = (await serverGet<Groups>('/cms/faqs')) ?? [];
  const all = groups.flatMap((g) => g.items);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: all.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
  };
  return (
    <div className="mx-auto max-w-3xl px-4 py-14 md:px-6">
      {all.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
      <h1 className="text-center text-4xl md:text-5xl">Questions, answered</h1>
      <Ornament className="mx-auto mt-6 max-w-[12rem]" />
      {groups.length === 0 ? (
        <p className="mt-10 rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-ink-soft">
          Answers are being finalised. Meanwhile, <Link href="/contact" className="font-semibold text-burgundy underline">send us your question</Link>.
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.category} className="mt-10">
            <h2 className="mb-3 text-xl">{g.category}</h2>
            <div className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-white/70">
              {g.items.map((q) => (
                <details key={q.id} className="group px-5 py-4">
                  <summary className="cursor-pointer list-none font-semibold text-wine marker:hidden">
                    <span className="flex items-center justify-between gap-4">
                      {q.question}
                      <span className="text-gold-600 transition group-open:rotate-45">+</span>
                    </span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-ink-soft">{q.answer}</p>
                </details>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
