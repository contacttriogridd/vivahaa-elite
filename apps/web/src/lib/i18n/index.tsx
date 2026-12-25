'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { en, type Dict } from './en';
import { ta } from './ta';

export type Lang = 'en' | 'ta';
export const LANG_COOKIE = 've_lang';
export const dictionaries: Record<Lang, Dict> = { en, ta };

interface I18nValue {
  lang: Lang;
  t: Dict;
  setLang: (l: Lang) => void;
  /** Picks the Tamil label of an option when the UI is in Tamil and one exists. */
  label: (o: { label: string; labelTa?: string; nameTa?: string; name?: string }) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const router = useRouter();
  const setLang = useCallback(
    (l: Lang) => {
      document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = l;
      setLangState(l);
      router.refresh(); // server components re-render in the new language
    },
    [router],
  );
  const value = useMemo<I18nValue>(
    () => ({
      lang,
      t: dictionaries[lang],
      setLang,
      label: (o) => (lang === 'ta' ? (o.labelTa ?? o.nameTa ?? o.label ?? o.name ?? '') : (o.label ?? o.name ?? '')),
    }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const v = useContext(I18nContext);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
