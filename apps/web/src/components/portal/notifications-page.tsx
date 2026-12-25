'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card, ErrorNote, Loading, PageHeader, Pagination, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, errorMessage, type Page } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import type { NotificationItem } from './shell';

type Channel = 'EMAIL' | 'SMS' | 'WHATSAPP';
interface Prefs {
  categories: string[];
  defaults: Record<string, Partial<Record<Channel, boolean>>>;
  channels: Record<Channel, boolean>;
  preferences: { category: string; channel: Channel; enabled: boolean }[];
}
const CATEGORY_LABEL: Record<string, string> = { MATCHES: 'Matches & interests', MESSAGES: 'Messages', BOOKINGS: 'Enquiries & bookings', PAYMENTS: 'Payments & membership', ACCOUNT: 'Account & security', MARKETING: 'Offers & news' };

export function NotificationsPage() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const list = useApi<Page<NotificationItem> & { unread: number }>('/notifications', { page, pageSize: 20 });
  return (
    <>
      <PageHeader
        title={t.portal.notifications}
        actions={
          (list.data?.unread ?? 0) > 0 && (
            <button type="button" className="btn-outline btn-sm" onClick={async () => { await api.post('/notifications/read-all'); void list.reload(); }}>
              Mark all read
            </button>
          )
        }
      />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {list.loading && !list.data ? (
        <Loading />
      ) : (
        <div className="card divide-y divide-line p-0">
          {list.data?.items.length === 0 && <p className="px-5 py-10 text-center text-sm text-ink-soft">No notifications yet.</p>}
          {list.data?.items.map((n) => (
            <div key={n.id} className={clsx('flex gap-4 px-5 py-4', !n.readAt && 'bg-burgundy-50/50')}>
              <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-line' : 'bg-burgundy')} aria-hidden />
              <div className="flex-1">
                <p className="font-semibold text-wine">{n.title}</p>
                <p className="text-sm text-ink-soft">{n.body}</p>
                <p className="mt-1 text-xs text-ink-soft/80">{fmtDateTime(n.createdAt)}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {n.link && (
                  <Link href={n.link} className="btn-ghost btn-sm" onClick={() => !n.readAt && api.patch(`/notifications/${n.id}/read`).catch(() => undefined)}>
                    {t.common.view}
                  </Link>
                )}
                {!n.readAt && (
                  <button type="button" className="text-xs text-ink-soft hover:text-burgundy" onClick={async () => { await api.patch(`/notifications/${n.id}/read`); void list.reload(); }}>
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
      <div className="mt-10">
        <NotificationPreferences />
      </div>
    </>
  );
}

function NotificationPreferences() {
  const prefs = useApi<Prefs>('/notifications/preferences');
  const [state, setState] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (!prefs.data) return;
    const s: Record<string, boolean> = {};
    for (const c of prefs.data.categories)
      for (const ch of ['EMAIL', 'SMS', 'WHATSAPP'] as Channel[]) {
        const row = prefs.data.preferences.find((p) => p.category === c && p.channel === ch);
        s[`${c}:${ch}`] = row ? row.enabled : !!prefs.data.defaults?.[c]?.[ch];
      }
    setState(s);
  }, [prefs.data]);
  if (!prefs.data) return prefs.error ? <ErrorNote error={prefs.error} /> : null;
  const channels = (['EMAIL', 'SMS', 'WHATSAPP'] as Channel[]).filter((c) => prefs.data!.channels[c]);
  return (
    <Card title="How we reach you" actions={<span className="text-xs text-ink-soft">In-app notifications are always on.</span>}>
      {channels.length === 0 ? (
        <p className="text-sm text-ink-soft">Email, SMS and WhatsApp delivery are not configured on this server yet, so notifications appear in the app only.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Topic</th>
                  {channels.map((c) => (
                    <th key={c} className="text-center">{c === 'WHATSAPP' ? 'WhatsApp' : c === 'SMS' ? 'SMS' : 'Email'}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {prefs.data.categories.map((cat) => (
                  <tr key={cat}>
                    <td>{CATEGORY_LABEL[cat] ?? cat}</td>
                    {channels.map((ch) => (
                      <td key={ch} className="text-center">
                        <input type="checkbox" className="h-4 w-4 accent-burgundy" aria-label={`${CATEGORY_LABEL[cat]} by ${ch}`} checked={!!state[`${cat}:${ch}`]} onChange={(e) => setState((s) => ({ ...s, [`${cat}:${ch}`]: e.target.checked }))} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {error && <ErrorNote error={error} />}
          <button
            type="button"
            className="btn-primary mt-4"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setError(null);
              try {
                const preferences = Object.entries(state)
                  .map(([k, enabled]) => ({ category: k.split(':')[0], channel: k.split(':')[1] as Channel, enabled }))
                  .filter((p) => channels.includes(p.channel));
                await api.put('/notifications/preferences', { preferences });
                toast('Preferences saved');
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving && <Spinner />} Save preferences
          </button>
        </>
      )}
    </Card>
  );
}
