'use client';

import { GENDERS, PROFILE_CREATED_BY, registerCustomerSchema } from '@vivahaa/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthSplit } from '@/components/auth/cinematic-auth';
import { GoogleButton } from '@/components/auth/google-button';
import { useAuthOptions } from '@/components/auth/use-auth-options';
import { Check, ErrorNote, Field, Select, Spinner, useForm } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';

export default function Page() {
  return (
    <AuthSplit>
      <Suspense>
        <CustomerRegistration />
      </Suspense>
    </AuthSplit>
  );
}

function CustomerRegistration() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useSession();
  const opts = useAuthOptions();
  const [googleError, setGoogleError] = useState<string | null>(null);
  const f = useForm(
    {
      fullName: '',
      email: '',
      mobile: '',
      password: '',
      gender: '',
      profileCreatedBy: 'SELF',
      preferredLanguage: lang,
      dealerCode: params.get('dealer') ?? '',
      acceptTerms: false as boolean,
      marketingConsent: false,
    },
    registerCustomerSchema,
  );
  const finish = async () => {
    await reload();
    router.replace('/auth/verify-email');
  };

  return (
    <div className="w-full max-w-lg">
      <h1 className="text-3xl">{t.auth.customerTitle}</h1>
      <p className="mt-1 text-sm text-ink-soft">{t.auth.customerText}</p>
      <form
        noValidate
        className="mt-6 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await f.submit((v) => api.post('/auth/register/customer', v))) await finish();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.auth.fullName} error={f.errors.fullName} required className="sm:col-span-2">
            <input className="input" autoComplete="name" value={f.values.fullName} onChange={(e) => f.set('fullName', e.target.value)} />
          </Field>
          <Field label={t.auth.email} error={f.errors.email} required>
            <input className="input" type="email" autoComplete="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} />
          </Field>
          <Field label={t.auth.mobile} error={f.errors.mobile} required>
            <input className="input" type="tel" inputMode="numeric" autoComplete="tel-national" value={f.values.mobile} onChange={(e) => f.set('mobile', e.target.value)} />
          </Field>
          <Field label={t.auth.gender} error={f.errors.gender} required>
            <Select value={f.values.gender} onChange={(v) => f.set('gender', v)} options={GENDERS} placeholder="Select" />
          </Field>
          <Field label="Profile created by" error={f.errors.profileCreatedBy}>
            <Select value={f.values.profileCreatedBy} onChange={(v) => f.set('profileCreatedBy', v)} options={PROFILE_CREATED_BY} />
          </Field>
          <Field label={t.auth.password} error={f.errors.password} required hint={t.auth.passwordRules} className="sm:col-span-2">
            <input className="input" type="password" autoComplete="new-password" value={f.values.password} onChange={(e) => f.set('password', e.target.value)} />
          </Field>
          <Field label={t.auth.dealerCode} error={f.errors.dealerCode} className="sm:col-span-2">
            <input className="input uppercase" value={f.values.dealerCode} onChange={(e) => f.set('dealerCode', e.target.value)} />
          </Field>
        </div>
        <Check checked={f.values.acceptTerms} onChange={(v) => f.set('acceptTerms', v)}>
          {t.auth.acceptTerms} (
          <Link href="/terms" target="_blank" className="font-semibold text-burgundy underline">{t.footer.terms}</Link>,{' '}
          <Link href="/privacy-policy" target="_blank" className="font-semibold text-burgundy underline">{t.footer.privacy}</Link>)
        </Check>
        {f.errors.acceptTerms && <p className="text-xs font-medium text-danger">{f.errors.acceptTerms}</p>}
        <Check checked={f.values.marketingConsent} onChange={(v) => f.set('marketingConsent', v)}>
          {t.auth.marketing}
        </Check>
        {f.formError && <ErrorNote error={f.formError} />}
        <button className="btn-primary w-full py-3" disabled={f.pending}>
          {f.pending && <Spinner />} {t.auth.createAccount}
        </button>
      </form>

      {opts?.google && (
        <div className="mt-6">
          <div className="mb-4 flex items-center gap-3 text-xs uppercase tracking-widest text-ink-soft">
            <span className="h-px flex-1 bg-line" /> {t.auth.or} <span className="h-px flex-1 bg-line" />
          </div>
          {f.values.acceptTerms ? (
            <GoogleButton clientId={opts.google.clientId} intent="register" acceptTerms onSignedIn={finish} onError={setGoogleError} />
          ) : (
            <p className="text-center text-xs text-ink-soft">Accept the terms above to sign up with Google.</p>
          )}
          {googleError && <div className="mt-3"><ErrorNote error={googleError} /></div>}
        </div>
      )}
      <p className="mt-6 text-sm text-ink-soft">
        {t.auth.haveAccount}{' '}
        <Link href="/auth/login" className="font-semibold text-burgundy hover:underline">
          {t.nav.signIn}
        </Link>
      </p>
    </div>
  );
}
