'use client';

import { ROLE_HOME, type Permission, type Role } from '@vivahaa/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, readCookie } from './api';
import { useI18n } from './i18n';

export interface Me {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: string;
  mobile: string | null;
  preferredLanguage: string;
  emailVerified: boolean;
  mobileVerified: boolean;
  hasPassword: boolean;
  permissions: string[];
  profile: { id: string; profileCode: string; status: string; completionPct: number; gender: string } | null;
  business: { id: string; code: string; status: string; businessName: string; type: 'VENDOR' | 'DEALER'; slug: string } | null;
}

interface SessionValue {
  me: Me | null;
  loading: boolean;
  reload: () => Promise<Me | null>;
  logout: () => Promise<void>;
  can: (p: Permission) => boolean;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const m = await api.get<Me>('/auth/me');
      setMe(m);
      return m;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) console.warn('Session check failed', e);
      setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Anonymous first-time visitors have no CSRF cookie yet and therefore no session to check.
    if (readCookie('ve_csrf')) void reload();
    else setLoading(false);
  }, [reload]);

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    setMe(null);
    window.location.href = '/';
  }, []);

  const value = useMemo<SessionValue>(
    () => ({ me, loading, reload, logout, can: (p) => !!me && (me.permissions.includes('*') || me.permissions.includes(p)) }),
    [me, loading, reload, logout],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const v = useContext(SessionContext);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

export const homeFor = (role: Role) => ROLE_HOME[role];

/** Client-side gate for portal areas. The API enforces the same rules; this only shapes the UI. */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { me, loading } = useSession();
  const { t } = useI18n();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (!loading && !me) router.replace(`/auth/login?next=${encodeURIComponent(path)}`);
  }, [loading, me, path, router]);
  if (loading || !me) return <FullPageSpinner />;
  if (!roles.includes(me.role)) {
    return (
      <div className="mx-auto max-w-md py-24 text-center">
        <p className="text-lg text-wine">{t.common.accessDenied}</p>
        <Link href={homeFor(me.role)} className="btn-primary mt-6">
          {t.common.goToDashboard}
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-live="polite">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-gold border-t-transparent" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
