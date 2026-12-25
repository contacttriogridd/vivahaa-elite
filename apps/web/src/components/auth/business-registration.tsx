'use client';

import { registerDealerSchema, registerVendorSchema, SERVICE_CATEGORIES } from '@vivahaa/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ErrorNote, Field, MultiCheck, Spinner, useForm } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';

/** Vendor and service-partner sign-up. The role is fixed by the endpoint, never by the form. */
export function BusinessRegistration({ type }: { type: 'VENDOR' | 'DEALER' }) {
  const { t } = useI18n();
  const router = useRouter();
  const { reload } = useSession();
  const f = useForm(
    { businessName: '', ownerName: '', email: '', phone: '', password: '', categorySlugs: [] as string[], city: '', state: 'Tamil Nadu', acceptTerms: false as boolean, marketingConsent: false },
    type === 'VENDOR' ? registerVendorSchema : registerDealerSchema,
  );
  const options = SERVICE_CATEGORIES.map((c) => ({ value: c.slug, label: c.name, labelTa: c.nameTa }));
  return (
    <div className="w-full max-w-xl">
      <h1 className="text-3xl">{type === 'VENDOR' ? t.auth.vendorTitle : t.auth.dealerTitle}</h1>
      <p className="mt-1 text-sm text-ink-soft">{type === 'VENDOR' ? t.auth.vendorText : t.auth.dealerText}</p>
      <form
        noValidate
        className="mt-6 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await f.submit((v) => api.post(`/auth/register/${type === 'VENDOR' ? 'vendor' : 'dealer'}`, v))) {
            await reload();
            router.replace('/auth/verify-email');
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.auth.businessName} error={f.errors.businessName} required>
            <input className="input" autoComplete="organization" value={f.values.businessName} onChange={(e) => f.set('businessName', e.target.value)} />
          </Field>
          <Field label={t.auth.ownerName} error={f.errors.ownerName} required>
            <input className="input" autoComplete="name" value={f.values.ownerName} onChange={(e) => f.set('ownerName', e.target.value)} />
          </Field>
          <Field label={t.auth.email} error={f.errors.email} required>
            <input className="input" type="email" autoComplete="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} />
          </Field>
          <Field label={t.auth.mobile} error={f.errors.phone} required>
            <input className="input" type="tel" inputMode="numeric" autoComplete="tel-national" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} />
          </Field>
          <Field label={t.auth.city} error={f.errors.city} required>
            <input className="input" value={f.values.city} onChange={(e) => f.set('city', e.target.value)} />
          </Field>
          <Field label={t.auth.state} error={f.errors.state} required>
            <input className="input" value={f.values.state} onChange={(e) => f.set('state', e.target.value)} />
          </Field>
          <Field label={t.auth.password} error={f.errors.password} required hint={t.auth.passwordRules} className="sm:col-span-2">
            <input className="input" type="password" autoComplete="new-password" value={f.values.password} onChange={(e) => f.set('password', e.target.value)} />
          </Field>
        </div>
        <fieldset>
          <legend className="label">
            {t.auth.categories}
            {type === 'VENDOR' && <span className="text-danger"> *</span>}
          </legend>
          <MultiCheck value={f.values.categorySlugs} onChange={(v) => f.set('categorySlugs', v.slice(0, 5))} options={options} columns={3} />
          {f.errors.categorySlugs && <p className="mt-1 text-xs font-medium text-danger">{f.errors.categorySlugs}</p>}
          <p className="mt-1 text-xs text-ink-soft">Up to five.</p>
        </fieldset>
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
        <p className="text-xs text-ink-soft">Your business appears in the marketplace after our team reviews your details and documents.</p>
      </form>
    </div>
  );
}
