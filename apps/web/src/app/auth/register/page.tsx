'use client';

import { Briefcase, HeartHandshake, Store } from 'lucide-react';
import Link from 'next/link';
import { AuthSplit } from '@/components/auth/cinematic-auth';
import { useI18n } from '@/lib/i18n';

export default function RegisterChooser() {
  const { t } = useI18n();
  const options = [
    { href: '/auth/register/customer', icon: HeartHandshake, title: t.auth.customerTitle, text: t.auth.customerText },
    { href: '/auth/register/vendor', icon: Store, title: t.auth.vendorTitle, text: t.auth.vendorText },
    { href: '/auth/register/dealer', icon: Briefcase, title: t.auth.dealerTitle, text: t.auth.dealerText },
  ];
  return (
    <AuthSplit>
      <div className="w-full max-w-lg">
        <h1 className="text-3xl md:text-4xl">{t.auth.createAccount}</h1>
        <p className="mt-2 text-ink-soft">{t.auth.chooseAccount}</p>
        <ul className="mt-8 space-y-4">
          {options.map((o) => (
            <li key={o.href}>
              <Link href={o.href} className="card flex items-start gap-4 p-5 transition hover:border-gold hover:shadow-lift">
                <span className="rounded-full bg-burgundy-50 p-3 text-burgundy">
                  <o.icon className="h-6 w-6" />
                </span>
                <span>
                  <span className="block font-display text-xl text-wine">{o.title}</span>
                  <span className="mt-1 block text-sm text-ink-soft">{o.text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-ink-soft">
          {t.auth.haveAccount}{' '}
          <Link href="/auth/login" className="font-semibold text-burgundy hover:underline">
            {t.nav.signIn}
          </Link>
        </p>
      </div>
    </AuthSplit>
  );
}
