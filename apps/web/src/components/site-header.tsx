'use client';

import clsx from 'clsx';
import { Languages, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { Logo } from './brand';

export function LanguageToggle({ className }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <button type="button" onClick={() => setLang(lang === 'en' ? 'ta' : 'en')} className={clsx('btn-ghost btn-sm', className)} aria-label="Switch language">
      <Languages className="h-4 w-4" /> {t.nav.language}
    </button>
  );
}

export function SiteHeader() {
  const { t } = useI18n();
  const { me, loading } = useSession();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = [
    { href: '/about', label: t.nav.about },
    { href: '/membership', label: t.nav.membership },
    { href: '/vendors', label: t.nav.vendors },
    { href: '/faq', label: t.nav.faq },
    { href: '/contact', label: t.nav.contact },
  ];
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-ivory/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 md:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={clsx('rounded-full px-3.5 py-2 text-sm font-medium transition hover:text-burgundy', path.startsWith(l.href) ? 'text-burgundy' : 'text-ink-soft')}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <LanguageToggle />
          {!loading && me ? (
            <Link href={homeFor(me.role)} className="btn-primary btn-sm">
              {t.nav.dashboard}
            </Link>
          ) : (
            <>
              <Link href="/auth/login" className="btn-ghost btn-sm">
                {t.nav.signIn}
              </Link>
              <Link href="/auth/register" className="btn-primary btn-sm">
                {t.nav.register}
              </Link>
            </>
          )}
        </div>
        <button type="button" className="rounded-full p-2 text-wine lg:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t.nav.menu}>
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>
      {open && (
        <div className="border-t border-line bg-ivory px-4 pb-6 pt-2 lg:hidden">
          <nav className="flex flex-col" aria-label="Mobile">
            {links.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="border-b border-line/60 py-3 text-base text-wine">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 flex flex-wrap gap-2">
            <LanguageToggle />
            {me ? (
              <Link href={homeFor(me.role)} className="btn-primary btn-sm" onClick={() => setOpen(false)}>
                {t.nav.dashboard}
              </Link>
            ) : (
              <>
                <Link href="/auth/login" className="btn-outline btn-sm" onClick={() => setOpen(false)}>
                  {t.nav.signIn}
                </Link>
                <Link href="/auth/register" className="btn-primary btn-sm" onClick={() => setOpen(false)}>
                  {t.nav.register}
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
