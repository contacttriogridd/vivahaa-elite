'use client';

import { loginSchema } from '@vivahaa/shared';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { GoogleButton } from '@/components/auth/google-button';
import { safeNext, useAuthOptions } from '@/components/auth/use-auth-options';
import { ErrorNote, Field, Notice, Spinner, Tabs, useForm } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession, type Me } from '@/lib/session';

type Method = 'password' | 'email' | 'phone';

export function LoginCard() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useSession();
  const opts = useAuthOptions();
  const [method, setMethod] = useState<Method>('password');
  const [error, setError] = useState<string | null>(null);

  const done = async (user: Pick<Me, 'role'>) => {
    await reload();
    router.replace(safeNext(params.get('next'), user.role));
  };

  const tabs: { key: Method; label: string }[] = [
    { key: 'password', label: t.auth.withPassword },
    ...(opts?.emailOtp !== false ? [{ key: 'email' as const, label: t.auth.withEmailOtp }] : []),
    ...(opts?.phoneOtp ? [{ key: 'phone' as const, label: t.auth.withPhoneOtp }] : []),
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: 'easeOut' }} className="rounded-[1.5rem] border border-gold/40 bg-ivory/95 p-7 shadow-lift backdrop-blur-md">
      <p className="eyebrow">{t.brand.name}</p>
      <h1 className="mt-1 text-3xl">{t.auth.welcomeBack}</h1>
      <p className="mt-1 text-sm text-ink-soft">{t.auth.signInLead}</p>
      {params.get('reason') === 'expired' && <Notice tone="warn">Your session ended. Please sign in again.</Notice>}

      <div className="mt-5">
        <Tabs tabs={tabs} value={method} onChange={(m) => { setMethod(m); setError(null); }} />
      </div>
      {method === 'password' && <PasswordForm onDone={done} />}
      {method === 'email' && <OtpForm kind="email" onDone={done} />}
      {method === 'phone' && <OtpForm kind="phone" onDone={done} />}

      {opts?.google && (
        <>
          <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-widest text-ink-soft">
            <span className="h-px flex-1 bg-line" /> {t.auth.or} <span className="h-px flex-1 bg-line" />
          </div>
          <GoogleButton clientId={opts.google.clientId} intent="login" onSignedIn={done} onError={setError} />
        </>
      )}
      {error && <div className="mt-4"><ErrorNote error={error} /></div>}

      <p className="mt-6 text-center text-sm text-ink-soft">
        {t.auth.noAccount}{' '}
        <Link href="/auth/register" className="font-semibold text-burgundy underline-offset-4 hover:underline">
          {t.auth.createAccount}
        </Link>
      </p>
    </motion.div>
  );
}

function PasswordForm({ onDone }: { onDone: (u: Pick<Me, 'role'>) => Promise<void> }) {
  const { t } = useI18n();
  const f = useForm({ email: '', password: '', rememberMe: false }, loginSchema);
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await f.submit((v) => api.post<{ user: Me }>('/auth/login', v));
        if (r) await onDone(r.user);
      }}
    >
      <Field label={t.auth.email} error={f.errors.email}>
        <input className="input" type="email" autoComplete="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} />
      </Field>
      <Field label={t.auth.password} error={f.errors.password}>
        <input className="input" type="password" autoComplete="current-password" value={f.values.password} onChange={(e) => f.set('password', e.target.value)} />
      </Field>
      <div className="flex items-center justify-between gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-burgundy" checked={f.values.rememberMe} onChange={(e) => f.set('rememberMe', e.target.checked)} />
          <span className="text-ink-soft">{t.auth.rememberMe}</span>
        </label>
        <Link href="/auth/forgot-password" className="shrink-0 font-semibold text-burgundy hover:underline">
          {t.auth.forgot}
        </Link>
      </div>
      {f.formError && <ErrorNote error={f.formError} />}
      <button className="btn-primary w-full py-3" disabled={f.pending}>
        {f.pending ? (
          <>
            <Spinner /> {t.auth.signingIn}
          </>
        ) : (
          t.auth.signIn
        )}
      </button>
    </form>
  );
}

function OtpForm({ kind, onDone }: { kind: 'email' | 'phone'; onDone: (u: Pick<Me, 'role'>) => Promise<void> }) {
  const { t } = useI18n();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const f = useForm({ id: '', code: '' });
  const request = () =>
    f.submit(async (v) => {
      const r = kind === 'email' ? await api.post<{ message?: string }>('/auth/otp/request', { email: v.id, purpose: 'LOGIN' }) : await api.post<{ message?: string }>('/auth/phone/otp/request', { mobile: v.id });
      setSentTo(v.id);
      setInfo(r?.message ?? null);
      return true;
    });
  const verify = () =>
    f.submit(async (v) => {
      const r = kind === 'email' ? await api.post<{ user: Me }>('/auth/otp/verify', { email: v.id, code: v.code, purpose: 'LOGIN' }) : await api.post<{ user: Me }>('/auth/phone/otp/verify', { mobile: v.id, code: v.code });
      await onDone(r.user);
      return true;
    });
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void (sentTo ? verify() : request());
      }}
    >
      <Field label={kind === 'email' ? t.auth.email : t.auth.mobile} error={f.errors.email ?? f.errors.mobile}>
        <input
          className="input"
          type={kind === 'email' ? 'email' : 'tel'}
          inputMode={kind === 'phone' ? 'numeric' : undefined}
          autoComplete={kind === 'email' ? 'email' : 'tel-national'}
          value={f.values.id}
          disabled={!!sentTo}
          onChange={(e) => f.set('id', e.target.value)}
        />
      </Field>
      {sentTo && (
        <>
          {info && <Notice>{info}</Notice>}
          <Field label={t.auth.code} error={f.errors.code}>
            <input className="input tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.values.code} onChange={(e) => f.set('code', e.target.value.replace(/\D/g, ''))} />
          </Field>
        </>
      )}
      {f.formError && <ErrorNote error={f.formError} />}
      <button className="btn-primary w-full py-3" disabled={f.pending}>
        {f.pending && <Spinner />} {sentTo ? t.auth.verify : t.auth.sendCode}
      </button>
      {sentTo && (
        <button type="button" className="btn-ghost btn-sm w-full" onClick={() => { setSentTo(null); f.set('code', ''); }}>
          {t.auth.resend}
        </button>
      )}
    </form>
  );
}
