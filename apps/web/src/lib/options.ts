'use client';

import type { Option } from '@vivahaa/shared';
import { useCallback } from 'react';
import { useI18n } from './i18n';

/** Label for a stored option value in the current language; falls back to the raw value. */
export function useOptLabel() {
  const { label } = useI18n();
  return useCallback((list: ReadonlyArray<Option>, value?: string | null) => {
    if (!value) return '—';
    const o = list.find((x) => x.value === value);
    return o ? label(o) : value;
  }, [label]);
}

/** Plain string lists (nakshatra, rasi) as select options. */
export const asOptions = (list: ReadonlyArray<string>) => list.map((v) => ({ value: v, label: v }));

/** Form values use '' for "not chosen"; schemas expect the key to be absent. */
export function stripEmpty<T>(v: T): T {
  if (Array.isArray(v)) return v.map(stripEmpty) as T;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (x === '' || x === null || x === undefined) continue;
      out[k] = stripEmpty(x);
    }
    return out as T;
  }
  return v;
}
