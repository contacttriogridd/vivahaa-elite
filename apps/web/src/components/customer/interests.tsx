'use client';

import { MessageCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Card, ConfirmAction, Empty, Loading, PageHeader, Pagination, StatusBadge, Tabs } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, errorMessage, type Page } from '@/lib/api';
import { fmtDate, timeAgo } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { MatchError } from './matches';
import { CardGrid, ProfileCard, type MatchCard } from './profile-card';

interface InterestRow {
  id: string;
  status: string;
  message: string | null;
  createdAt: string;
  respondedAt: string | null;
  profile: MatchCard;
}
type Box = 'received' | 'sent';
type Status = 'PENDING' | 'ACCEPTED' | 'DECLINED' | '';

export function MessageButton({ profileId, className = 'btn-gold btn-sm' }: { profileId: string; className?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const c = await api.post<{ id: string }>('/conversations', { profileId });
          router.push(`/customer/messages/${c.id}`);
        } catch (e) {
          toast(errorMessage(e), 'error');
          setBusy(false);
        }
      }}
    >
      <MessageCircle className="h-4 w-4" /> Message
    </button>
  );
}

export function InterestsPage({ initialBox }: { initialBox?: string | null } = {}) {
  const [box, setBox] = useState<Box>(initialBox === 'sent' ? 'sent' : 'received');
  const [status, setStatus] = useState<Status>('PENDING');
  const [page, setPage] = useState(1);
  const counts = useApi<{ receivedPending: number; sentPending: number; accepted: number }>('/interests/counts');
  const list = useApi<Page<InterestRow>>(`/interests/${box}`, { status: status || undefined, page, pageSize: 12 });
  const toast = useToast();
  const reload = () => {
    void list.reload();
    void counts.reload();
  };
  const act = async (id: string, action: 'accept' | 'decline' | 'withdraw') => {
    try {
      await api.post(`/interests/${id}/${action}`);
      toast(action === 'accept' ? 'Interest accepted. You can now message each other.' : action === 'decline' ? 'Interest declined' : 'Interest withdrawn', action === 'accept' ? 'success' : 'info');
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const c = counts.data;
  return (
    <>
      <PageHeader title="Interests" subtitle="When an interest is accepted, both of you can message each other and see details shared with accepted interests." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          tabs={[
            { key: 'received', label: `Received${c?.receivedPending ? ` (${c.receivedPending} new)` : ''}` },
            { key: 'sent', label: `Sent${c?.sentPending ? ` (${c.sentPending} pending)` : ''}` },
          ]}
          value={box}
          onChange={(b) => { setBox(b); setPage(1); }}
        />
        <Tabs
          tabs={[
            { key: 'PENDING', label: 'Pending' },
            { key: 'ACCEPTED', label: `Accepted${c ? ` (${c.accepted})` : ''}` },
            { key: 'DECLINED', label: 'Declined' },
            { key: '', label: 'All' },
          ]}
          value={status}
          onChange={(s) => { setStatus(s); setPage(1); }}
        />
      </div>
      {list.error ? (
        <MatchError error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.items.length === 0 ? (
        <Empty title="Nothing here">{box === 'received' ? 'Interests other members send you will appear here.' : 'Interests you send will appear here.'}</Empty>
      ) : (
        <CardGrid>
          {list.data.items.map((r) => (
            <ProfileCard
              key={r.id}
              p={r.profile}
              onChange={reload}
              extra={
                <div className="space-y-2 rounded-xl bg-ivory p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <StatusBadge status={r.status} />
                    <span className="text-xs text-ink-soft" title={fmtDate(r.createdAt)}>{timeAgo(r.createdAt)}</span>
                  </div>
                  {r.message && <p className="italic text-ink-soft">&ldquo;{r.message}&rdquo;</p>}
                  <div className="flex flex-wrap gap-2">
                    {box === 'received' && r.status === 'PENDING' && (
                      <>
                        <button type="button" className="btn-primary btn-sm" onClick={() => act(r.id, 'accept')}>Accept</button>
                        <button type="button" className="btn-outline btn-sm" onClick={() => act(r.id, 'decline')}>Decline</button>
                      </>
                    )}
                    {box === 'sent' && r.status === 'PENDING' && (
                      <ConfirmAction label="Withdraw" title="Withdraw this interest?" confirmLabel="Withdraw" onConfirm={() => act(r.id, 'withdraw')} />
                    )}
                    {r.status === 'ACCEPTED' && <MessageButton profileId={r.profile.id} />}
                  </div>
                </div>
              }
            />
          ))}
        </CardGrid>
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

export function ShortlistPage() {
  const [page, setPage] = useState(1);
  const list = useApi<Page<MatchCard & { note: string | null; shortlistedAt: string }>>('/shortlist', { page, pageSize: 12 });
  return (
    <>
      <PageHeader title="Shortlist" subtitle="Profiles you saved to come back to. Only you can see this list." />
      {list.error ? (
        <MatchError error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.items.length === 0 ? (
        <Empty title="Your shortlist is empty">Use &ldquo;Shortlist&rdquo; on any profile to save it here.</Empty>
      ) : (
        <CardGrid>
          {list.data.items.map((p) => (
            <ProfileCard key={p.id} p={p} onChange={list.reload} extra={<p className="text-xs text-ink-soft">Saved {timeAgo(p.shortlistedAt)}{p.note ? ` · ${p.note}` : ''}</p>} />
          ))}
        </CardGrid>
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}

export function BlockedList() {
  const list = useApi<{ profileId: string; profileCode: string; blockedAt: string }[]>('/blocks');
  const toast = useToast();
  return (
    <Card title="Blocked members">
      {list.error && <MatchError error={list.error} />}
      {list.data?.length === 0 && <p className="text-sm text-ink-soft">You have not blocked anyone.</p>}
      <ul className="divide-y divide-line">
        {list.data?.map((b) => (
          <li key={b.profileId} className="flex items-center justify-between py-2 text-sm">
            <span>
              {b.profileCode} <span className="text-xs text-ink-soft">· blocked {fmtDate(b.blockedAt)}</span>
            </span>
            <button type="button" className="btn-ghost btn-sm" onClick={async () => { await api.del(`/blocks/${b.profileId}`); toast('Unblocked', 'info'); void list.reload(); }}>
              Unblock
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
