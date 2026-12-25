'use client';

import type { Permission } from '@vivahaa/shared';
import clsx from 'clsx';
import { Bell, LogOut, Menu, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { LanguageToggle } from '@/components/site-header';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { RealtimeProvider, usePollWhenOffline, useRealtimeEvent } from '@/lib/realtime';
import { useSession } from '@/lib/session';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
  superOnly?: boolean;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Layout for every signed-in area: navigation, notifications, language and sign-out. */
export function PortalShell({ nav, area, children, notificationsHref }: { nav: NavItem[]; area: string; children: ReactNode; notificationsHref: string }) {
  const { me, can, logout } = useSession();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const items = nav.filter((n) => (!n.permission || can(n.permission)) && (!n.superOnly || me?.role === 'SUPER_ADMIN'));

  const sidebar = (
    <nav aria-label={`${area} navigation`} className="flex flex-col gap-0.5">
      {items.map((n) => {
        const active = path === n.href || (n.href.split('/').length > 2 && path.startsWith(`${n.href}/`));
        return (
          <Link
            key={n.href}
            href={n.href}
            className={clsx(
              'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
              active ? 'bg-burgundy text-ivory shadow-soft' : 'text-charcoal/80 hover:bg-champagne/60 hover:text-burgundy',
            )}
            aria-current={active ? 'page' : undefined}
          >
            <n.icon className={clsx('h-4.5 w-4.5 shrink-0', active ? 'text-gold' : 'text-gold-600')} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <RealtimeProvider enabled={!!me}>
      <div className="min-h-screen lg:grid lg:grid-cols-[264px_1fr]">
        <aside className="hidden border-r border-line bg-white/60 lg:block">
          <div className="sticky top-0 flex h-screen flex-col overflow-y-auto px-4 py-5">
            <Logo />
            <p className="mb-4 mt-6 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-gold-600">{area}</p>
            {sidebar}
          </div>
        </aside>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal>
            <div className="absolute inset-0 bg-wine/40" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-ivory px-4 py-5 shadow-lift">
              <div className="flex items-center justify-between">
                <Logo />
                <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="rounded-full p-1.5">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-6">{sidebar}</div>
            </div>
          </div>
        )}
        <div className="min-w-0">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line bg-ivory/90 px-4 backdrop-blur md:px-8">
            <button type="button" className="rounded-full p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden text-sm text-ink-soft lg:block">
              {me && (
                <>
                  Signed in as <span className="font-semibold text-wine">{me.fullName}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1">
              <LanguageToggle />
              <NotificationBell href={notificationsHref} />
              <button type="button" onClick={logout} className="btn-ghost btn-sm" aria-label="Sign out">
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          </header>
          {me && !me.emailVerified && (
            <div className="border-b border-warning/25 bg-warning/10 px-4 py-2.5 text-center text-sm text-warning md:px-8">
              Please verify your email address to unlock every feature.{' '}
              <Link href="/auth/verify-email" className="font-semibold underline">
                Verify now
              </Link>
            </div>
          )}
          <main id="main" className="mx-auto max-w-6xl px-4 py-8 md:px-8">
            {children}
          </main>
        </div>
      </div>
    </RealtimeProvider>
  );
}

function NotificationBell({ href }: { href: string }) {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const router = useRouter();

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ items: NotificationItem[]; unread: number }>('/notifications', { pageSize: 8 });
      setItems(r.items);
      setUnread(r.unread);
    } catch {
      /* the bell is non-essential */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  usePollWhenOffline(() => void load(), 30_000);
  useRealtimeEvent<NotificationItem>('notification', (n) => {
    setItems((s) => [n, ...s].slice(0, 8));
    setUnread((u) => u + 1);
    toast(n.title, 'info');
  });
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const openItem = async (n: NotificationItem) => {
    if (!n.readAt) {
      await api.patch(`/notifications/${n.id}/read`).catch(() => undefined);
      setUnread((u) => Math.max(0, u - 1));
      setItems((s) => s.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
    }
    setOpen(false);
    if (n.link) router.push(n.link);
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" className="relative rounded-full p-2 text-burgundy hover:bg-burgundy-50" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4.5 rounded-full bg-burgundy px-1 text-center text-[0.65rem] font-bold leading-4.5 text-ivory">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-80 overflow-hidden rounded-2xl border border-line bg-white shadow-lift">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-semibold text-wine">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs font-semibold text-burgundy hover:underline"
                onClick={async () => {
                  await api.post('/notifications/read-all').catch(() => undefined);
                  setUnread(0);
                  setItems((s) => s.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-soft">You are all caught up.</li>}
            {items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => openItem(n)} className={clsx('block w-full border-b border-line/60 px-4 py-3 text-left hover:bg-champagne/30', !n.readAt && 'bg-burgundy-50/60')}>
                  <p className="text-sm font-semibold text-wine">{n.title}</p>
                  <p className="line-clamp-2 text-xs text-ink-soft">{n.body}</p>
                  <p className="mt-1 text-[0.7rem] text-ink-soft/80">{timeAgo(n.createdAt)}</p>
                </button>
              </li>
            ))}
          </ul>
          <Link href={href} onClick={() => setOpen(false)} className="block px-4 py-3 text-center text-sm font-semibold text-burgundy hover:bg-champagne/30">
            See all
          </Link>
        </div>
      )}
    </div>
  );
}
