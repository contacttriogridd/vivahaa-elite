'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api } from './api';

type Handler = (payload: unknown) => void;
interface RealtimeValue {
  connected: boolean;
  on: (event: string, h: Handler) => () => void;
  emit: (event: string, payload: unknown) => void;
}

const RealtimeContext = createContext<RealtimeValue>({ connected: false, on: () => () => undefined, emit: () => undefined });

/**
 * False when the site is built with NEXT_PUBLIC_REALTIME=off, for hosts that cannot keep WebSocket
 * connections open (such as Vercel Functions). Screens then refresh by polling; see usePollWhenOffline.
 */
export const REALTIME_ENABLED = process.env.NEXT_PUBLIC_REALTIME !== 'off';

/**
 * One Socket.IO connection per signed-in tab. Each (re)connection fetches a fresh 60-second token from
 * the API, so the long-lived session cookie never leaves the same-origin HTTP channel.
 */
export function RealtimeProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const socket = useRef<Socket | null>(null);
  const handlers = useRef(new Map<string, Set<Handler>>());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled || !REALTIME_ENABLED) return;
    const origin = process.env.NEXT_PUBLIC_API_ORIGIN || window.location.origin.replace(':3000', ':4000');
    const s = io(origin, {
      transports: ['websocket'],
      withCredentials: true,
      auth: (cb) => {
        api.get<{ token: string }>('/auth/ws-token').then((r) => cb({ token: r.token })).catch(() => cb({}));
      },
      reconnectionDelayMax: 15_000,
    });
    socket.current = s;
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.onAny((event: string, payload: unknown) => handlers.current.get(event)?.forEach((h) => h(payload)));
    return () => {
      s.removeAllListeners();
      s.disconnect();
      socket.current = null;
      setConnected(false);
    };
  }, [enabled]);

  const value: RealtimeValue = {
    connected,
    on: (event, h) => {
      const set = handlers.current.get(event) ?? new Set();
      set.add(h);
      handlers.current.set(event, set);
      return () => set.delete(h);
    },
    emit: (event, payload) => socket.current?.emit(event, payload),
  };
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export const useRealtime = () => useContext(RealtimeContext);

/** Subscribes to a realtime event for the lifetime of the component. */
export function useRealtimeEvent<T>(event: string, handler: (payload: T) => void) {
  const { on } = useRealtime();
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => on(event, (p) => latest.current(p as T)), [on, event]);
}

/**
 * Runs `refresh` every `ms` milliseconds while the live connection is down or switched off, and only while
 * the tab is visible. With a live connection, the realtime events keep the screen current instead.
 */
export function usePollWhenOffline(refresh: () => void, ms: number) {
  const { connected } = useRealtime();
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (connected) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') latest.current();
    }, ms);
    return () => clearInterval(t);
  }, [connected, ms]);
}
