'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthSplit } from '@/components/auth/cinematic-auth';
import { ErrorNote, Field, Notice, Spinner, useForm } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { FullPageSpinner, homeFor, useSession } from '@/lib/session';

export default function VerifyEmailPage() {
  const { t } = useI18n();
  const { me, loading, reload } = useSession();
  const router = useRouter();
  const [info, setInfo] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const f = useForm({ code: '' });

  useEffect(() => {
    if (!loading && !me) router.replace('/auth/login?next=/auth/verify-email');
    if (me?.emailVerified) router.replace(homeFor(me.role));
  }, [loading, me, router]);
  if (loading || !me || me.emailVerified) return <FullPageSpinner />;

  return (
    <AuthSplit>
      <div className="w-full max-w-md">
        <h1 className="text-3xl">{t.auth.verifyEmailTitle}</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {t.auth.verifyEmailLead} <strong className="text-wine">{me.email}</strong>
        </p>
        <form
          noValidate
          className="mt-6 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await f.submit((v) => api.post<{ verified?: boolean; message?: string }>('/auth/otp/verify', { email: me.email, code: v.code, purpose: 'VERIFY_EMAIL' }));
            if (r?.verified) {
              const updated = await reload();
              router.replace(homeFor(updated?.role ?? me.role));
            } else if (r?.message) f.setFormError(r.message);
          }}
        >
          <Field label={t.auth.code} error={f.errors.code}>
            <input className="input tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.values.code} onChange={(e) => f.set('code', e.target.value.replace(/\D/g, ''))} />
          </Field>
          {info && <Notice tone="good">{info}</Notice>}
          {f.formError && <ErrorNote error={f.formError} />}
          {resendError && <ErrorNote error={resendError} />}
          <button className="btn-primary w-full py-3" disabled={f.pending || f.values.code.length !== 6}>
            {f.pending && <Spinner />} {t.auth.verify}
          </button>
          <button
            type="button"
            className="btn-ghost w-full"
            disabled={resending}
            onClick={async () => {
              setResending(true);
              setResendError(null);
              try {
                await api.post('/auth/otp/request', { email: me.email, purpose: 'VERIFY_EMAIL' });
                setInfo('A new code is on its way.');
              } catch (e) {
                setResendError(errorMessage(e));
              } finally {
                setResending(false);
              }
            }}
          >
            {t.auth.resend}
          </button>
          <Link href={homeFor(me.role)} className="block text-center text-sm text-ink-soft underline">
            I will do this later
          </Link>
        </form>
      </div>
    </AuthSplit>
  );
}
