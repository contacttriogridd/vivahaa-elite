'use client';

import { Star } from 'lucide-react';
import { useState } from 'react';
import { Badge, Empty, ErrorNote, Loading, PageHeader } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Review {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  status: 'PUBLISHED' | 'HIDDEN' | 'FLAGGED';
  vendorReply: string | null;
  repliedAt: string | null;
  createdAt: string;
  customer: { fullName: string };
}

export function Stars({ value, size = 'h-4 w-4' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`${size} ${i <= Math.round(value) ? 'fill-gold text-gold' : 'text-line'}`} aria-hidden />
      ))}
    </span>
  );
}

function ReplyForm({ review, onDone }: { review: Review; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(review.vendorReply ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError(null);
        try {
          await api.post(`/business/me/reviews/${review.id}/reply`, { reply: text.trim() });
          toast('Reply published');
          onDone();
        } catch (err) {
          setError(err);
        } finally {
          setPending(false);
        }
      }}
    >
      <label className="block text-sm font-medium" htmlFor={`reply-${review.id}`}>Your public reply</label>
      <textarea id={`reply-${review.id}`} className="input min-h-20" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      {error ? <ErrorNote error={error} /> : null}
      <button type="submit" className="btn-primary btn-sm" disabled={pending || text.trim().length < 2}>{review.vendorReply ? 'Update reply' : 'Publish reply'}</button>
    </form>
  );
}

export function ReviewsPage() {
  const list = useApi<Review[]>('/business/me/reviews');
  const [editing, setEditing] = useState<string | null>(null);
  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading />;
  const rows = list.data;
  const avg = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : 0;
  return (
    <>
      <PageHeader
        title="Reviews"
        subtitle="Only customers with a completed booking or fulfilled order can review you. Replies are shown publicly under the review."
        actions={rows.length > 0 && <span className="flex items-center gap-2 text-sm"><Stars value={avg} /> {avg.toFixed(1)} from {rows.length}</span>}
      />
      {rows.length === 0 ? (
        <Empty title="No reviews yet">Reviews appear here after customers complete a booking with you.</Empty>
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => (
            <li key={r.id} className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <Stars value={r.rating} />
                  <span className="text-sm font-semibold">{r.customer.fullName}</span>
                  {r.status === 'FLAGGED' && <Badge tone="warn">Under review</Badge>}
                </div>
                <span className="text-xs text-ink-soft">{fmtDate(r.createdAt)}</span>
              </div>
              {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
              {r.comment && <p className="mt-1 whitespace-pre-line text-sm">{r.comment}</p>}
              {r.vendorReply && editing !== r.id && (
                <div className="mt-3 rounded-lg bg-champagne/40 p-3 text-sm">
                  <p className="text-xs font-semibold text-wine">Your reply{r.repliedAt ? ` · ${fmtDate(r.repliedAt)}` : ''}</p>
                  <p className="mt-1 whitespace-pre-line">{r.vendorReply}</p>
                  <button type="button" className="mt-2 text-xs font-semibold text-burgundy underline" onClick={() => setEditing(r.id)}>Edit reply</button>
                </div>
              )}
              {(!r.vendorReply || editing === r.id) && <ReplyForm review={r} onDone={() => { setEditing(null); void list.reload(); }} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
