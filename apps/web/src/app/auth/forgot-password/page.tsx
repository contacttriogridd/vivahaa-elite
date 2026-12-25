'use client';

import { passwordSchema } from '@vivahaa/shared';
import Link from 'next/link';
import { useState } from 'react';
import { AuthSplit } from '@/components/auth/cinematic-auth';
import { ErrorNote, Field, Notice, Spinner, useForm } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [stage, setStage] = useState<'request' | 'reset' | 'done'>('request');
  const f = useForm({ email: '', code: '', newPassword: '' });

  return (
    <AuthSplit>
      <div className="w-full max-w-md">
        <h1 className="text-3xl">{t.auth.resetTitle}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t.auth.resetLead}</p>
        {stage === 'done' ? (
          <div className="mt-6 space-y-4">
            <Notice tone="good">Your password has been changed and other devices were signed out.</Notice>
            <Link href="/auth/login" className="btn-primary w-full">
              {t.nav.signIn}
            </Link>
          </div>
        ) : (
          <form
            noValidate
            className="mt-6 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (stage === 'request') {
                if (await f.submit((v) => api.post('/auth/password/forgot', { email: v.email }))) setStage('reset');
              } else {
                const pw = passwordSchema.safeParse(f.values.newPassword);
                if (!pw.success) {
                  f.setErrors({ newPassword: pw.error.issues[0].message });
                  return;
                }
                if (await f.submit((v) => api.post('/auth/password/reset', v))) setStage('done');
              }
            }}
          >
            <Field label={t.auth.email} error={f.errors.email}>
              <input className="input" type="email" autoComplete="email" value={f.values.email} disabled={stage === 'reset'} onChange={(e) => f.set('email', e.target.value)} />
            </Field>
            {stage === 'reset' && (
              <>
                <Notice>If an account exists for this email, we have sent it a 6-digit code. It expires in 10 minutes.</Notice>
                <Field label={t.auth.code} error={f.errors.code}>
                  <input className="input tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.values.code} onChange={(e) => f.set('code', e.target.value.replace(/\D/g, ''))} />
                </Field>
                <Field label={t.auth.newPassword} error={f.errors.newPassword} hint={t.auth.passwordRules}>
                  <input className="input" type="password" autoComplete="new-password" value={f.values.newPassword} onChange={(e) => f.set('newPassword', e.target.value)} />
                </Field>
              </>
            )}
            {f.formError && <ErrorNote error={f.formError} />}
            <button className="btn-primary w-full py-3" disabled={f.pending}>
              {f.pending && <Spinner />} {stage === 'request' ? t.auth.sendCode : t.common.save}
            </button>
            <Link href="/auth/login" className="btn-ghost w-full">
              {t.common.back}
            </Link>
          </form>
        )}
      </div>
    </AuthSplit>
  );
}
