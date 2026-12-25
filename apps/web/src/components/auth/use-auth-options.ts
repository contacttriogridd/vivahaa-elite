'use client';

import { ROLE_HOME, type Role } from '@vivahaa/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface AuthOptions {
  google: { clientId: string } | null;
  emailOtp: boolean;
  phoneOtp: boolean;
}

export function useAuthOptions() {
  const [opts, setOpts] = useState<AuthOptions | null>(null);
  useEffect(() => {
    api.get<AuthOptions>('/auth/options').then(setOpts).catch(() => setOpts({ google: null, emailOtp: true, phoneOtp: false }));
  }, []);
  return opts;
}

/** Only same-site relative paths are accepted as a post-login destination. */
export function safeNext(next: string | null | undefined, role: Role): string {
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/auth')) {
    const area = next.split('/')[1];
    const allowed: Record<string, Role[]> = { customer: ['CUSTOMER'], vendor: ['VENDOR'], dealer: ['DEALER'], admin: ['STAFF', 'SUPER_ADMIN'] };
    if (!allowed[area] || allowed[area].includes(role)) return next;
  }
  return ROLE_HOME[role];
}
