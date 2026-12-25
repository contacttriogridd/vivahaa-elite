import type { Metadata, Viewport } from 'next';
import { Fraunces, Manrope, Noto_Sans_Tamil } from 'next/font/google';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/toast';
import { I18nProvider } from '@/lib/i18n';
import { getLang } from '@/lib/i18n/server';
import { SessionProvider } from '@/lib/session';
import './globals.css';

const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-fraunces', display: 'swap', axes: ['opsz', 'SOFT'] });
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });
const tamil = Noto_Sans_Tamil({ subsets: ['tamil'], variable: '--font-tamil', display: 'swap', weight: ['400', '500', '600', '700'] });

const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
/** A demonstration deployment: every profile, business and price in its database is sample data. */
const demo = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: 'Vivahaa Elite: Tamil matrimony and wedding services', template: '%s · Vivahaa Elite' },
  description: 'Hand-verified Tamil matrimony profiles and trusted wedding service providers.',
  applicationName: 'Vivahaa Elite',
  openGraph: { type: 'website', siteName: 'Vivahaa Elite', locale: 'en_IN', alternateLocale: ['ta_IN'] },
  // A demo deployment holds only sample data, so it must not be indexed.
  robots: demo ? { index: false, follow: false } : { index: true, follow: true },
};

export const viewport: Viewport = { themeColor: '#641C32', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} className={`${fraunces.variable} ${manrope.variable} ${tamil.variable}`}>
      <body className="min-h-screen bg-ivory font-sans text-charcoal">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-wine focus:px-4 focus:py-2 focus:text-ivory">
          Skip to content
        </a>
        {demo && (
          <div role="note" className="bg-charcoal px-4 py-1.5 text-center text-xs text-champagne">
            {lang === 'ta'
              ? 'மாதிரி காட்சி: இங்கு காட்டப்படும் சுயவிவரங்கள், நிறுவனங்கள் மற்றும் விலைகள் அனைத்தும் மாதிரித் தரவுகள்.'
              : 'Demo preview: every profile, business and price shown here is sample data.'}
          </div>
        )}
        <I18nProvider initial={lang}>
          <SessionProvider>
            <ToastProvider>{children}</ToastProvider>
          </SessionProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
