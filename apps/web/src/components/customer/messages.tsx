'use client';

import clsx from 'clsx';
import { ArrowLeft, Check, CheckCheck, Send, Trash2, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, ErrorNote, Loading, Notice, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { usePollWhenOffline, useRealtime, useRealtimeEvent } from '@/lib/realtime';
import { useSession } from '@/lib/session';

interface Conversation {
  id: string;
  other: { userId: string; profileId: string | null; profileCode: string | null; name: string; available: boolean; photo: string | null; online: boolean };
  lastMessage: { body: string | null; senderId: string; createdAt: string } | null;
  unread: number;
}
interface Message {
  id: string;
  conversationId?: string;
  senderId: string;
  body: string | null;
  kind?: string;
  createdAt: string;
  readAt: string | null;
  deleted?: boolean;
}
interface Thread {
  items: Message[];
  canSend: boolean;
  cannotSendReason: string | null;
}

function Avatar({ url, name }: { url: string | null; name: string }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-champagne text-wine">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" aria-label={name} />}
    </span>
  );
}

export function MessagesLayout({ activeId }: { activeId?: string }) {
  const list = useApi<Conversation[]>('/conversations');
  const { me } = useSession();
  const reload = list.reload;
  useRealtimeEvent<Message>('message:new', () => void reload());
  useRealtimeEvent('message:read', () => void reload());
  const setList = list.setData;
  usePollWhenOffline(() => {
    api.get<Conversation[]>('/conversations').then(setList).catch(() => undefined);
  }, 10_000);
  const active = list.data?.find((c) => c.id === activeId);
  return (
    <div className="card grid h-[calc(100dvh-11rem)] min-h-[480px] grid-cols-1 overflow-hidden p-0 md:grid-cols-[300px_1fr]">
      <aside className={clsx('flex flex-col border-r border-line', activeId && 'hidden md:flex')}>
        <div className="border-b border-line px-4 py-3">
          <h1 className="font-display text-xl text-wine">Messages</h1>
        </div>
        <div className="flex-1 overflow-y-auto">
          {list.error && <div className="p-4"><ErrorNote error={list.error} onRetry={list.reload} /></div>}
          {!list.data && !list.error && <Loading />}
          {list.data?.length === 0 && (
            <p className="p-6 text-sm text-ink-soft">
              No conversations yet. You can message a member once one of you accepts the other&rsquo;s interest.
            </p>
          )}
          <ul>
            {list.data?.map((c) => (
              <li key={c.id}>
                <Link href={`/customer/messages/${c.id}`} className={clsx('flex items-center gap-3 border-b border-line/60 px-4 py-3 hover:bg-champagne/40', c.id === activeId && 'bg-champagne/60')}>
                  <span className="relative">
                    <Avatar url={c.other.photo} name={c.other.name} />
                    {c.other.online && <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-success" aria-label="Online" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold text-wine">{c.other.name}</span>
                      {c.lastMessage && <span className="shrink-0 text-[0.7rem] text-ink-soft">{timeAgo(c.lastMessage.createdAt)}</span>}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm text-ink-soft">
                        {c.lastMessage ? (c.lastMessage.body === null ? <em>Message deleted</em> : `${c.lastMessage.senderId === me?.id ? 'You: ' : ''}${c.lastMessage.body}`) : 'Say hello'}
                      </span>
                      {c.unread > 0 && <span className="rounded-full bg-burgundy px-1.5 text-[0.7rem] font-bold text-ivory">{c.unread}</span>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <section className={clsx('flex min-h-0 flex-col', !activeId && 'hidden md:flex')}>
        {activeId ? (
          <ThreadView key={activeId} id={activeId} conversation={active} onActivity={reload} />
        ) : (
          <div className="flex flex-1 items-center justify-center p-8">
            <Empty title="Choose a conversation">Messages are private between the two of you. Staff tools do not show message content. If someone makes you uncomfortable, block or report them from their profile.</Empty>
          </div>
        )}
      </section>
    </div>
  );
}

function ThreadView({ id, conversation, onActivity }: { id: string; conversation?: Conversation; onActivity: () => void }) {
  const { me } = useSession();
  const { emit, connected } = useRealtime();
  const toast = useToast();
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);

  const markRead = useCallback(() => {
    api.post(`/conversations/${id}/read`).then(onActivity).catch(() => undefined);
  }, [id, onActivity]);

  useEffect(() => {
    let alive = true;
    api
      .get<Thread>(`/conversations/${id}/messages`, { limit: 30 })
      .then((t) => {
        if (!alive) return;
        setThread(t);
        setHasOlder(t.items.length === 30);
        markRead();
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [id, markRead]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [thread?.items.length]);

  // Without a live connection, fetch the latest messages every few seconds and merge them in.
  const myId = me?.id;
  usePollWhenOffline(() => {
    api
      .get<Thread>(`/conversations/${id}/messages`, { limit: 30 })
      .then((latest) => {
        setThread((cur) => {
          if (!cur) return latest;
          const fresh = new Map(latest.items.map((m) => [m.id, m]));
          const known = new Set(cur.items.map((m) => m.id));
          const items = [...cur.items.map((m) => fresh.get(m.id) ?? m), ...latest.items.filter((m) => !known.has(m.id))];
          return { ...cur, items, canSend: latest.canSend, cannotSendReason: latest.cannotSendReason };
        });
        if (latest.items.some((m) => m.senderId !== myId && !m.readAt)) markRead();
      })
      .catch(() => undefined);
  }, 4_000);

  useRealtimeEvent<Message>('message:new', (m) => {
    if (m.conversationId !== id) return;
    setThread((t) => (t && !t.items.some((x) => x.id === m.id) ? { ...t, items: [...t.items, m] } : t));
    if (m.senderId !== me?.id) {
      setOtherTyping(false);
      markRead();
    }
  });
  useRealtimeEvent<{ conversationId: string; readAt: string }>('message:read', (r) => {
    if (r.conversationId !== id) return;
    setThread((t) => (t ? { ...t, items: t.items.map((m) => (m.senderId === me?.id && !m.readAt ? { ...m, readAt: r.readAt } : m)) } : t));
  });
  useRealtimeEvent<{ conversationId: string; id: string }>('message:deleted', (r) => {
    if (r.conversationId !== id) return;
    setThread((t) => (t ? { ...t, items: t.items.map((m) => (m.id === r.id ? { ...m, body: null, deleted: true } : m)) } : t));
  });
  useRealtimeEvent<{ conversationId: string; isTyping: boolean }>('typing', (e) => {
    if (e.conversationId !== id) return;
    setOtherTyping(e.isTyping);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (e.isTyping) typingTimer.current = setTimeout(() => setOtherTyping(false), 6000);
  });

  const onType = (v: string) => {
    setText(v);
    const now = Date.now();
    if (connected && v && now - lastTypingSent.current > 2500) {
      lastTypingSent.current = now;
      emit('typing', { conversationId: id, isTyping: true });
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const m = await api.post<Message>(`/conversations/${id}/messages`, { body });
      setText('');
      emit('typing', { conversationId: id, isTyping: false });
      setThread((t) => (t && !t.items.some((x) => x.id === m.id) ? { ...t, items: [...t.items, m] } : t));
      onActivity();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setSending(false);
    }
  };

  const loadOlder = async () => {
    if (!thread?.items.length) return;
    setOlderLoading(true);
    try {
      const older = await api.get<Thread>(`/conversations/${id}/messages`, { before: thread.items[0].createdAt, limit: 30 });
      setHasOlder(older.items.length === 30);
      setThread((t) => (t ? { ...t, items: [...older.items, ...t.items] } : t));
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setOlderLoading(false);
    }
  };

  if (error) return <div className="p-6"><ErrorNote error={error} /></div>;
  if (!thread) return <Loading />;
  const other = conversation?.other;
  return (
    <>
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Link href="/customer/messages" className="btn-ghost btn-sm md:hidden" aria-label="Back to conversations">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        {other && <Avatar url={other.photo} name={other.name} />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-wine">{other?.name ?? 'Conversation'}</p>
          <p className="text-xs text-ink-soft">{otherTyping ? 'typing…' : other?.online ? 'Online' : other?.profileCode ?? ''}</p>
        </div>
        {other?.profileCode && (
          <Link href={`/customer/matches/${other.profileCode}`} className="btn-ghost btn-sm">View profile</Link>
        )}
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto bg-ivory/60 px-4 py-4" aria-live="polite">
        {hasOlder && (
          <div className="text-center">
            <button type="button" className="btn-ghost btn-sm" disabled={olderLoading} onClick={loadOlder}>
              {olderLoading && <Spinner />} Load earlier messages
            </button>
          </div>
        )}
        {thread.items.length === 0 && <p className="py-10 text-center text-sm text-ink-soft">No messages yet. Introduce yourself.</p>}
        {thread.items.map((m) => {
          const mine = m.senderId === me?.id;
          const gone = m.deleted || m.body === null;
          return (
            <div key={m.id} className={clsx('group flex', mine ? 'justify-end' : 'justify-start')}>
              <div className={clsx('max-w-[78%] rounded-2xl px-3.5 py-2 text-sm shadow-soft', mine ? 'rounded-br-md bg-burgundy text-ivory' : 'rounded-bl-md bg-white text-ink')}>
                {gone ? <em className="opacity-70">Message deleted</em> : <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                <p className={clsx('mt-0.5 flex items-center justify-end gap-1 text-[0.65rem]', mine ? 'text-ivory/70' : 'text-ink-soft')}>
                  <span title={fmtDateTime(m.createdAt)}>{new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
                  {mine && !gone && (m.readAt ? <CheckCheck className="h-3.5 w-3.5" aria-label="Read" /> : <Check className="h-3.5 w-3.5" aria-label="Sent" />)}
                </p>
              </div>
              {mine && !gone && (
                <button
                  type="button"
                  aria-label="Delete message"
                  className="ml-1 self-center text-ink-soft opacity-0 transition group-hover:opacity-100 focus:opacity-100"
                  onClick={async () => {
                    if (!window.confirm('Delete this message for both of you?')) return;
                    try {
                      await api.del(`/conversations/messages/${m.id}`);
                      setThread((t) => (t ? { ...t, items: t.items.map((x) => (x.id === m.id ? { ...x, body: null, deleted: true } : x)) } : t));
                    } catch (e) {
                      toast(errorMessage(e), 'error');
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      {thread.canSend ? (
        <form
          className="flex items-end gap-2 border-t border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label htmlFor="msg" className="sr-only">Message</label>
          <textarea
            id="msg"
            rows={1}
            maxLength={2000}
            className="input max-h-36 min-h-11 flex-1 resize-none"
            placeholder="Write a message"
            value={text}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button className="btn-primary" disabled={sending || !text.trim()} aria-label="Send">
            {sending ? <Spinner /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      ) : (
        <div className="border-t border-line p-3">
          <Notice tone="warn">
            {thread.cannotSendReason ?? 'You cannot send messages in this conversation.'}{' '}
            <Link href="/customer/membership" className="font-semibold underline">See plans</Link>
          </Notice>
        </div>
      )}
    </>
  );
}
