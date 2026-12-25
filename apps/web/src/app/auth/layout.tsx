import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { LanguageToggle } from '@/components/site-header';

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="fixed inset-x-0 top-0 z-40">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 md:px-6">
          <div className="rounded-full bg-ivory/90 px-3 py-1 shadow-soft backdrop-blur">
            <Logo />
          </div>
          <div className="rounded-full bg-ivory/90 shadow-soft backdrop-blur">
            <LanguageToggle />
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
    </>
  );
}
