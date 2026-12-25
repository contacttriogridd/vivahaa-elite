import { statusLabel } from '@vivahaa/shared';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** Whole rupees, Indian grouping: ₹1,25,000. */
export const rupees = (n: number | null | undefined) => (n == null ? '—' : inr.format(n));

const IST = 'Asia/Kolkata';
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST }) : '—';
export const fmtDateTime = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: IST }) : '—';
/** Date-only API values are stored at UTC midnight; show them without shifting the day. */
export const fmtDay = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function timeAgo(d: string | Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days} d ago` : fmtDate(d);
}

export const label = (s?: string | null) => statusLabel(s ?? undefined);

export const heightLabel = (cm?: number | null) => {
  if (!cm) return '—';
  const inches = Math.round(cm / 2.54);
  return `${cm} cm (${Math.floor(inches / 12)}′${inches % 12}″)`;
};
