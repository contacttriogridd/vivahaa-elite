import { cookies } from 'next/headers';
import { en, type Dict } from './en';
import { ta } from './ta';

export type Lang = 'en' | 'ta';

export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get('ve_lang')?.value;
  return v === 'ta' ? 'ta' : 'en';
}

export async function getDict(): Promise<{ lang: Lang; t: Dict }> {
  const lang = await getLang();
  return { lang, t: lang === 'ta' ? ta : en };
}
