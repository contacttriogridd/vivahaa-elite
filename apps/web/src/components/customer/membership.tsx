'use client';

import { PLAN_FEATURE_KEYS } from '@vivahaa/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PlanCard } from '@/components/plan-card';
import { Card, Check, DataTable, ErrorNote, KeyValues, Loading, Modal, Notice, PageHeader, Pagination, PaymentAmount, Spinner, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, download, errorMessage, type Page } from '@/lib/api';
import { fmtDate, fmtDateTime, label, rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { payWithRazorpay, type CheckoutOrder } from '@/lib/razorpay';
import { useSession } from '@/lib/session';
import type { Plan } from '@/lib/types';

interface MyMembership {
  plan: { id: string; code: string; name: string; group: string } | null;
  subscription: { id: string; startsAt: string; endsAt: string; status: string } | null;
  features: Record<string, number | boolean | string>;
  isPaid: boolean;
  usage: { profileViewsThisMonth: number; interestsToday: number; contactViewsThisMonth: number; profileEditsThisMonth: number } | null;
  upcoming: { id: string; plan: string; startsAt: string; endsAt: string }[];
  history: { id: string; plan: string; code: string; status: string; amount: number; startsAt: string | null; endsAt: string | null }[];
  paymentsEnabled: boolean;
}

const limitText = (used: number | undefined, limit: unknown) => {
  if (limit === -1 || limit === true) return `${used ?? 0} used · unlimited`;
  if (typeof limit === 'number') return `${used ?? 0} of ${limit}`;
  return 'Not included';
};

export function MembershipPage() {
  const mine = useApi<MyMembership>('/memberships/me');
  const plans = useApi<Plan[]>('/memberships/plans');
  const params = useSearchParams();
  const [chosen, setChosen] = useState<Plan | null>(null);
  const [notice, setNotice] = useState<{ tone: 'good' | 'warn'; text: string } | null>(null);

  useEffect(() => {
    const code = params.get('plan');
    if (code && plans.data && mine.data?.paymentsEnabled) {
      const p = plans.data.find((x) => x.code === code && x.group !== 'FREE');
      if (p) setChosen(p);
    }
  }, [params, plans.data, mine.data?.paymentsEnabled]);

  if (mine.error) return <ErrorNote error={mine.error} onRetry={mine.reload} />;
  if (!mine.data || !plans.data) return <Loading />;
  const m = mine.data;
  const f = m.features;
  return (
    <>
      <PageHeader title="Membership" subtitle="Plans are activated only after our server confirms your payment with Razorpay." />
      {notice && <div className="mb-5"><Notice tone={notice.tone}>{notice.text}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Your plan">
          <p className="font-display text-2xl text-wine">{m.plan?.name ?? 'No plan'}</p>
          {m.subscription ? (
            <p className="text-sm text-ink-soft">Valid until {fmtDate(m.subscription.endsAt)}</p>
          ) : (
            <p className="text-sm text-ink-soft">Free membership</p>
          )}
          {m.upcoming.map((u) => (
            <p key={u.id} className="mt-2 text-sm text-ink-soft">
              Next: {u.plan} from {fmtDate(u.startsAt)} to {fmtDate(u.endsAt)}
            </p>
          ))}
        </Card>
        <Card title="This period">
          <KeyValues
            items={[
              ['Profile views this month', limitText(m.usage?.profileViewsThisMonth, f.profileViewsPerMonth)],
              ['Interests today', limitText(m.usage?.interestsToday, f.interestsPerDay)],
              ['Contact views this month', limitText(m.usage?.contactViewsThisMonth, f.contactViewsPerMonth)],
              ['Profile edits this month', limitText(m.usage?.profileEditsThisMonth, f.profileEditsPerMonth)],
            ]}
          />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-burgundy">All plan features</summary>
            <ul className="mt-2 space-y-1 text-ink-soft">
              {(Object.keys(PLAN_FEATURE_KEYS) as (keyof typeof PLAN_FEATURE_KEYS)[])
                .filter((k) => f[k] !== undefined && f[k] !== false && f[k] !== 0)
                .map((k) => (
                  <li key={k}>
                    {PLAN_FEATURE_KEYS[k].replace(/ \(-1 = unlimited\)/, '')}
                    {typeof f[k] === 'number' ? `: ${f[k] === -1 ? 'unlimited' : f[k]}` : typeof f[k] === 'string' ? `: ${f[k]}` : ''}
                  </li>
                ))}
            </ul>
          </details>
        </Card>
      </div>

      <h2 className="mb-4 mt-10 font-display text-2xl text-wine">Plans</h2>
      {!m.paymentsEnabled && <div className="mb-4"><Notice tone="warn">Online payments are not available yet. Please contact support to upgrade.</Notice></div>}
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {plans.data.map((p) => (
          <PlanCard
            key={p.id}
            plan={p}
            current={m.plan?.code === p.code}
            action={
              p.group === 'FREE' ? null : (
                <button type="button" className={p.group === 'ELITE' ? 'btn-gold w-full' : 'btn-primary w-full'} disabled={!m.paymentsEnabled} onClick={() => setChosen(p)}>
                  {m.plan?.code === p.code ? 'Renew' : 'Choose'} {p.name}
                </button>
              )
            }
          />
        ))}
      </div>

      {m.history.length > 0 && (
        <div className="mt-10">
          <Card title="Membership history">
            <DataTable
              rows={m.history}
              rowKey={(r) => r.id}
              columns={[
                { header: 'Plan', cell: (r) => r.plan },
                { header: 'Amount', cell: (r) => rupees(r.amount) },
                { header: 'From', cell: (r) => fmtDate(r.startsAt) },
                { header: 'To', cell: (r) => fmtDate(r.endsAt) },
                { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
              ]}
            />
            <p className="mt-3 text-sm"><Link href="/customer/payments" className="text-burgundy underline">Payments and invoices</Link></p>
          </Card>
        </div>
      )}

      <CheckoutModal
        plan={chosen}
        onClose={() => setChosen(null)}
        onDone={(n) => {
          setChosen(null);
          setNotice(n);
          void mine.reload();
        }}
      />
    </>
  );
}

function CheckoutModal({ plan, onClose, onDone }: { plan: Plan | null; onClose: () => void; onDone: (n: { tone: 'good' | 'warn'; text: string }) => void }) {
  const [accept, setAccept] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { me } = useSession();
  const toast = useToast();
  useEffect(() => {
    setAccept(false);
    setError(null);
  }, [plan]);
  if (!plan) return null;
  return (
    <Modal open={!!plan} onClose={onClose} title={`${plan.name} membership`}>
      <div className="space-y-4">
        <KeyValues
          items={[
            ['Price', plan.effectivePrice < plan.price ? <><s className="text-ink-soft">{rupees(plan.price)}</s> {rupees(plan.effectivePrice)}</> : rupees(plan.price)],
            ['Duration', `${plan.durationDays} days`],
          ]}
        />
        <p className="text-xs text-ink-soft">An invoice is issued once the payment is confirmed.</p>
        {!me?.emailVerified && <Notice tone="warn">Verify your email address before buying a membership.</Notice>}
        <Check checked={accept} onChange={setAccept}>
          I agree to the <Link href="/terms" target="_blank" className="underline">terms of use</Link> and <Link href="/refund-policy" target="_blank" className="underline">refund policy</Link>.
        </Check>
        <ErrorNote error={error} />
        <button
          type="button"
          className="btn-primary w-full"
          disabled={!accept || pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              const order = await api.post<CheckoutOrder>('/memberships/checkout', { planCode: plan.code, acceptTerms: true });
              const outcome = await payWithRazorpay(order);
              if (outcome.status === 'verified') {
                toast('Payment confirmed');
                onDone({ tone: 'good', text: `Payment confirmed. Your ${plan.name} membership is active.` });
              } else if (outcome.status === 'pending') {
                onDone({ tone: 'warn', text: 'We have received your payment and are waiting for confirmation from Razorpay. Your plan will activate automatically; this page will show it once confirmed.' });
              } else {
                setPending(false);
              }
            } catch (e) {
              setError(e);
              setPending(false);
            }
          }}
        >
          {pending && <Spinner />} Pay {rupees(plan.effectivePrice)}
        </button>
      </div>
    </Modal>
  );
}

interface PaymentRow {
  id: string;
  purpose: string;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  provider: string;
  createdAt: string;
  verifiedAt: string | null;
  invoice: { invoiceNumber: string } | null;
  subscription: { plan: { name: string } } | null;
  booking: { bookingNumber: string } | null;
  order: { orderNumber: string } | null;
  refunds: { amount: number; status: string; processedAt: string | null }[];
}

export function PaymentsPage() {
  const [page, setPage] = useState(1);
  const list = useApi<Page<PaymentRow>>('/payments/me', { page, pageSize: 20 });
  const toast = useToast();
  return (
    <>
      <PageHeader title="Payments" subtitle="Every payment made through Vivahaa Elite, with invoices for confirmed payments." />
      {list.error && <ErrorNote error={list.error} onRetry={list.reload} />}
      {!list.data && !list.error ? (
        <Loading />
      ) : (
        <DataTable
          rows={list.data?.items ?? []}
          rowKey={(r) => r.id}
          empty="No payments yet."
          columns={[
            { header: 'Date', cell: (r) => fmtDateTime(r.createdAt) },
            { header: 'For', cell: (r) => r.subscription ? `${r.subscription.plan.name} membership` : r.booking ? `Booking ${r.booking.bookingNumber}` : r.order ? `Order ${r.order.orderNumber}` : label(r.purpose) },
            { header: 'Amount', cell: (r) => <PaymentAmount amount={r.amount} provider={r.provider} /> },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            { header: 'Refunds', cell: (r) => (r.refunds.length ? r.refunds.map((x) => `${rupees(x.amount)} ${label(x.status)}`).join(', ') : '—') },
            {
              header: 'Invoice',
              cell: (r) =>
                r.invoice ? (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => download(`/payments/${r.id}/invoice.pdf`, `${r.invoice!.invoiceNumber}.pdf`).catch((e) => toast(errorMessage(e), 'error'))}>
                    {r.invoice.invoiceNumber}
                  </button>
                ) : (
                  '—'
                ),
            },
          ]}
        />
      )}
      <Pagination page={page} totalPages={list.data?.totalPages ?? 1} onPage={setPage} />
    </>
  );
}
