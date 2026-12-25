/** India has no daylight saving, so IST boundaries can use a fixed +05:30 offset. */
const IST_OFFSET_MS = 330 * 60_000;
const DAY = 86_400_000;

export function istStartOfDay(now = new Date()): Date {
  const local = now.getTime() + IST_OFFSET_MS;
  return new Date(local - (local % DAY) - IST_OFFSET_MS);
}

export function istStartOfMonth(now = new Date()): Date {
  const local = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - IST_OFFSET_MS);
}

/** Calendar date (yyyy-mm-dd) in IST, as a UTC-midnight Date for @db.Date columns. */
export function istDateOnly(now = new Date()): Date {
  const local = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY);

/** Parses yyyy-mm-dd as a UTC-midnight Date (how @db.Date values are stored). */
export function parseDateOnly(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Expected yyyy-mm-dd');
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
  return d;
}

export const formatDateOnly = (d: Date) => d.toISOString().slice(0, 10);
