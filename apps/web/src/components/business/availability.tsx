'use client';

import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { ErrorNote, Field, Loading, Modal, Notice, PageHeader } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';

interface Day {
  date: string;
  blocked: boolean;
  note: string | null;
  booked: number;
  remaining: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Today's date in India, as YYYY-MM-DD. Bookings and blocks are by Indian calendar date. */
const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const monthName = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function DayDialog({ day, capacity, onClose, onSaved }: { day: Day; capacity: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState(day.note ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async (status: 'AVAILABLE' | 'BLOCKED') => {
    setPending(true);
    setError(null);
    try {
      await api.put('/business/me/availability', { date: day.date, status, note: status === 'BLOCKED' && note.trim() ? note.trim() : undefined });
      toast(status === 'BLOCKED' ? 'Date blocked' : 'Date opened');
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };
  const label = new Date(`${day.date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <Modal open onClose={onClose} title={label}>
      <p className="mb-4 text-sm">
        {day.booked} of {capacity} booking{capacity === 1 ? '' : 's'} held on this date.
        {day.blocked ? ' You have blocked this date.' : ` ${day.remaining} still open.`}
      </p>
      {day.booked > 0 && <div className="mb-4"><Notice>Blocking a date does not cancel bookings already held on it. It only stops new ones.</Notice></div>}
      {day.blocked ? (
        <div className="space-y-3">
          {day.note && <p className="text-sm text-ink-soft">Note: {day.note}</p>}
          <button type="button" className="btn-primary w-full" disabled={pending} onClick={() => save('AVAILABLE')}>Open this date for bookings</button>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Private note (optional)" hint="Only you can see this, for example 'Family function'.">
            <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <button type="button" className="btn-primary w-full" disabled={pending} onClick={() => save('BLOCKED')}>Block this date</button>
        </div>
      )}
      {error ? <div className="mt-3"><ErrorNote error={error} /></div> : null}
    </Modal>
  );
}

export function AvailabilityPage() {
  const today = todayIst();
  const [ty, tm] = today.split('-').map(Number);
  const [cursor, setCursor] = useState({ y: ty, m: tm - 1 });
  const lastDay = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const from = iso(cursor.y, cursor.m, 1);
  const to = iso(cursor.y, cursor.m, lastDay);
  const cal = useApi<{ dailyCapacity: number; days: Day[] }>('/business/me/availability', { from, to });
  const [open, setOpen] = useState<Day | null>(null);
  const shift = (n: number) => setCursor((c) => {
    const d = new Date(Date.UTC(c.y, c.m + n, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });
  const atStart = cursor.y === ty && cursor.m === tm - 1;
  const atEnd = (cursor.y - ty) * 12 + (cursor.m - (tm - 1)) >= 12;
  // Monday-first offset for the first of the month.
  const lead = (new Date(Date.UTC(cursor.y, cursor.m, 1)).getUTCDay() + 6) % 7;
  return (
    <>
      <PageHeader title="Availability" subtitle="Block dates you cannot take. Customers cannot accept a quotation for a date that is blocked or already full." />
      {cal.error && <ErrorNote error={cal.error} onRetry={cal.reload} />}
      <div className="card p-5">
        <div className="mb-4 flex items-center justify-between">
          <button type="button" className="btn-ghost btn-sm" onClick={() => shift(-1)} disabled={atStart} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
          <h2 className="text-lg font-semibold text-wine">{monthName(cursor.y, cursor.m)}</h2>
          <button type="button" className="btn-ghost btn-sm" onClick={() => shift(1)} disabled={atEnd} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {!cal.data ? (
          <Loading />
        ) : (
          <>
            <p className="mb-3 text-xs text-ink-soft">Up to {cal.data.dailyCapacity} booking{cal.data.dailyCapacity === 1 ? '' : 's'} per day. Change this on your business profile.</p>
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-ink-soft">
              {WEEKDAYS.map((w) => <div key={w} className="py-1">{w}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: lead }, (_, i) => <div key={`pad-${i}`} />)}
              {cal.data.days.map((d) => {
                const past = d.date < today;
                const full = !d.blocked && d.remaining === 0;
                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={past}
                    onClick={() => setOpen(d)}
                    aria-label={`${d.date}: ${d.blocked ? 'blocked' : full ? 'fully booked' : `${d.remaining} open`}`}
                    className={clsx(
                      'flex aspect-square flex-col items-center justify-center rounded-lg border text-sm transition',
                      past && 'cursor-not-allowed border-transparent text-ink-soft/50',
                      !past && d.blocked && 'border-charcoal/30 bg-charcoal/10 text-charcoal line-through',
                      !past && full && 'border-burgundy bg-burgundy text-ivory',
                      !past && !d.blocked && !full && d.booked > 0 && 'border-gold bg-gold/20',
                      !past && !d.blocked && !full && d.booked === 0 && 'border-line hover:border-burgundy',
                      d.date === today && 'ring-2 ring-gold',
                    )}
                  >
                    <span className="font-semibold">{Number(d.date.slice(8))}</span>
                    {!past && d.booked > 0 && <span className="text-[0.65rem]">{d.booked} booked</span>}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap gap-4 text-xs text-ink-soft">
              <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-line" /> Open</span>
              <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-gold bg-gold/20" /> Partly booked</span>
              <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-burgundy" /> Full</span>
              <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-charcoal/10" /> Blocked</span>
            </div>
          </>
        )}
      </div>
      {open && cal.data && <DayDialog day={open} capacity={cal.data.dailyCapacity} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void cal.reload(); }} />}
    </>
  );
}
