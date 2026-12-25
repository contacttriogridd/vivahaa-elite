'use client';

import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { Me } from '@/lib/session';

interface GoogleId {
  accounts: {
    id: {
      initialize: (o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string; context?: string }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleId;
  }
}

function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(s);
  });
}

/**
 * Google Identity Services button. The ID token goes to the API, which verifies it with Google before
 * creating a session; nothing is trusted from the browser.
 */
export function GoogleButton({ clientId, intent, acceptTerms, onSignedIn, onError }: {
  clientId: string;
  intent: 'login' | 'register';
  acceptTerms?: boolean;
  onSignedIn: (user: Pick<Me, 'role'>) => void;
  onError: (message: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef({ intent, acceptTerms, onSignedIn, onError });
  latest.current = { intent, acceptTerms, onSignedIn, onError };

  useEffect(() => {
    let cancelled = false;
    loadGsi()
      .then(() => {
        if (cancelled || !el.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          context: intent === 'register' ? 'signup' : 'signin',
          callback: async ({ credential }) => {
            const l = latest.current;
            try {
              const r = await api.post<{ user: Pick<Me, 'role'> }>('/auth/google', { credential, intent: l.intent, acceptTerms: l.acceptTerms });
              l.onSignedIn(r.user);
            } catch (e) {
              l.onError(errorMessage(e));
            }
          },
        });
        window.google.accounts.id.renderButton(el.current, { theme: 'outline', size: 'large', shape: 'pill', text: intent === 'register' ? 'signup_with' : 'continue_with', width: 320 });
        setReady(true);
      })
      .catch((e) => latest.current.onError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [clientId, intent]);

  return <div ref={el} className="flex min-h-11 justify-center" aria-busy={!ready} />;
}
