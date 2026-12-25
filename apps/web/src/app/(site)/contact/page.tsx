import type { Metadata } from 'next';
import { CmsPageView } from '@/components/cms';
import { getDict } from '@/lib/i18n/server';
import { serverGet, type CmsPage } from '@/lib/server-api';
import { ContactForm } from './contact-form';

export const revalidate = 300;
export const metadata: Metadata = { title: 'Contact us', description: 'Send a message to the Vivahaa Elite team.', alternates: { canonical: '/contact' } };

export default async function ContactPage() {
  const [{ lang }, page] = await Promise.all([getDict(), serverGet<CmsPage>('/cms/pages/contact')]);
  return (
    <CmsPageView page={page ?? { slug: 'contact', title: 'Contact us', sections: [] }} lang={lang}>
      <ContactForm />
    </CmsPageView>
  );
}
