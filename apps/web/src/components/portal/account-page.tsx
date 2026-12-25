'use client';

import { changePasswordSchema } from '@vivahaa/shared';
import { useState } from 'react';
import { Card, ConfirmAction, ErrorNote, Field, KeyValues, Notice, PageHeader, Spinner, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, download, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';

interface Session {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  current: boolean;
}
interface Consents {
  current: { type: string; granted: boolean; version: string; at: string }[];
  history: { type: string; granted: boolean; version: string; at: string }[];
}

const device = (ua: string | null) => {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${os ? ` on ${os}` : ''}`;
};

/**
 * Account security and personal-data rights (DPDP Act): password, sessions, consent, export, deletion.
 * Staff accounts get only the security part; their data is managed by the organisation.
 */
export function AccountPage({ staff = false }: { staff?: boolean } = {}) {
  const { t } = useI18n();
  const { me, logout, reload } = useSession();
  const toast = useToast();
  const sessions = useApi<Session[]>('/auth/sessions');
  const consents = useApi<Consents>(staff ? null : '/account/consents');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const pw = useForm({ currentPassword: '', newPassword: '' }, changePasswordSchema);
  const marketing = consents.data?.current.find((c) => c.type === 'MARKETING')?.granted ?? false;
  if (!me) return null;
  const deletionPending = me.status === 'DELETION_REQUESTED';

  return (
    <>
      <PageHeader title={t.portal.settings} subtitle={staff ? "Manage how you sign in to the admin console." : "Manage how you sign in and how your personal data is used."} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <KeyValues items={[['Name', me.fullName], ['Email', `${me.email}${me.emailVerified ? ' (verified)' : ' (not verified)'}`], ['Mobile', me.mobile ? `${me.mobile}${me.mobileVerified ? ' (verified)' : ''}` : '—'], ['Account type', me.role.toLowerCase()]]} />
        </Card>

        <Card title={me.hasPassword ? 'Change password' : 'Password'}>
          {!me.hasPassword ? (
            <p className="text-sm text-ink-soft">You sign in with Google or a one-time code. To add a password, sign out and use “Forgot password” on the sign-in page.</p>
          ) : (
            <form
              noValidate
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await pw.submit((v) => api.post('/auth/password/change', v))) {
                  pw.setValues({ currentPassword: '', newPassword: '' });
                  toast('Password changed. Other devices were signed out.');
                  void sessions.reload();
                }
              }}
            >
              <Field label="Current password" error={pw.errors.currentPassword}>
                <input className="input" type="password" autoComplete="current-password" value={pw.values.currentPassword} onChange={(e) => pw.set('currentPassword', e.target.value)} />
              </Field>
              <Field label={t.auth.newPassword} error={pw.errors.newPassword} hint={t.auth.passwordRules}>
                <input className="input" type="password" autoComplete="new-password" value={pw.values.newPassword} onChange={(e) => pw.set('newPassword', e.target.value)} />
              </Field>
              {pw.formError && <ErrorNote error={pw.formError} />}
              <button className="btn-primary" disabled={pw.pending}>
                {pw.pending && <Spinner />} Update password
              </button>
            </form>
          )}
        </Card>

        <Card title="Where you are signed in" className="lg:col-span-2">
          {sessions.error && <ErrorNote error={sessions.error} />}
          <ul className="divide-y divide-line">
            {sessions.data?.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-wine">
                    {device(s.userAgent)} {s.current && <span className="ml-1 rounded-full bg-success/10 px-2 py-0.5 text-xs text-success">This device</span>}
                  </p>
                  <p className="text-xs text-ink-soft">Signed in {fmtDateTime(s.createdAt)} · last active {fmtDateTime(s.lastUsedAt ?? s.createdAt)}</p>
                </div>
                {!s.current && (
                  <button type="button" className="btn-outline btn-sm" onClick={async () => { await api.del(`/auth/sessions/${s.id}`); toast('Signed out of that device'); void sessions.reload(); }}>
                    Sign out
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>

        {!staff && (
        <>
        <Card title="Your consents">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-burgundy"
              checked={marketing}
              disabled={consents.loading}
              onChange={async (e) => {
                try {
                  await api.put('/account/consents/marketing', { granted: e.target.checked });
                  toast(e.target.checked ? 'You will receive occasional offers' : 'Marketing messages switched off');
                  void consents.reload();
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              }}
            />
            <span>Send me occasional offers and news. You can withdraw this at any time; withdrawing switches off marketing on every channel.</span>
          </label>
          {consents.data && consents.data.history.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-burgundy">Consent history</summary>
              <ul className="mt-2 space-y-1 text-xs text-ink-soft">
                {consents.data.history.map((c, i) => (
                  <li key={i}>
                    {fmtDateTime(c.at)}: {c.type.replace(/_/g, ' ').toLowerCase()} {c.granted ? 'given' : 'withdrawn'} (terms {c.version})
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>

        <Card title="Download your data">
          <p className="text-sm text-ink-soft">A JSON file with your account, profile, preferences, interests, messages you sent, enquiries, bookings and payments. Other members appear only by profile code.</p>
          {exportError && <div className="mt-3"><ErrorNote error={exportError} /></div>}
          <button
            type="button"
            className="btn-outline mt-4"
            disabled={exporting}
            onClick={async () => {
              setExporting(true);
              setExportError(null);
              try {
                await download('/account/data-export', 'vivahaa-my-data.json');
              } catch (e) {
                setExportError(errorMessage(e));
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting && <Spinner />} Download my data
          </button>
        </Card>

        <Card title="Pause or delete your account" className="lg:col-span-2">
          {deletionPending ? (
            <div className="space-y-3">
              <Notice tone="warn">Your account is scheduled for deletion. It is hidden now and will be erased permanently at the end of the 14-day grace period.</Notice>
              <ConfirmAction label="Keep my account" className="btn-primary" title="Cancel the deletion request?" confirmLabel="Keep my account" onConfirm={async () => { await api.post('/account/deletion/cancel'); toast('Deletion cancelled'); await reload(); }} />
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <ConfirmAction
                label="Deactivate"
                title="Deactivate your account?"
                description="Your profile is hidden and you are signed out everywhere. Sign in again at any time to reactivate."
                confirmLabel="Deactivate"
                onConfirm={async () => { await api.post('/account/deactivate'); await logout(); }}
              />
              <ConfirmAction
                label="Delete my account"
                danger
                className="btn-danger btn-sm"
                title="Delete your account?"
                description={
                  <>
                    <p>Your profile is hidden immediately and erased after 14 days. Within that time you can sign in and cancel.</p>
                    <p className="mt-2">Payment and invoice records are kept as required by tax law. Accounts with an upcoming booking or open order must cancel or complete it first.</p>
                  </>
                }
                reason="optional"
                reasonLabel="Tell us why (optional)"
                reasonMin={0}
                confirmLabel="Schedule deletion"
                onConfirm={async (reason) => {
                  await api.post('/account/deletion', { confirm: 'DELETE', reason: reason || undefined });
                  await reload();
                }}
              />
            </div>
          )}
        </Card>
        </>
        )}
      </div>
    </>
  );
}
