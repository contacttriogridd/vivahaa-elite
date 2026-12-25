'use client';

import { Copy } from 'lucide-react';
import { Card, ErrorNote, Loading, Stat } from '@/components/ui';
import { useToast } from '@/components/toast';
import { rupees } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Overview {
  business: { code: string; status: string; commissionPct: number };
  referralCode: string | null;
  members: { total: number; paid: number; pending: number; expired: number; notSubscribed: number; renewalsDueSoon: number; incompleteProfiles: number };
  commissions: { pending: number; approved: number; paid: number };
  openEnquiries: number;
  pendingOrders: number;
  lowStockProducts: number;
}

/** Dealer-only figures: referral code, referred members and commissions. */
export function DealerSummary() {
  const o = useApi<Overview>('/dealer/overview');
  const toast = useToast();
  if (o.error) return <div className="mb-6"><ErrorNote error={o.error} onRetry={o.reload} /></div>;
  if (!o.data) return <Loading />;
  const d = o.data;
  return (
    <div className="mb-6 space-y-6">
      <Card title="Your partner code">
        {d.referralCode ? (
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-lg bg-champagne/60 px-3 py-1.5 text-lg font-semibold tracking-wider text-wine">{d.referralCode}</code>
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={() => navigator.clipboard.writeText(d.referralCode!).then(() => toast('Code copied'), () => toast('Could not copy. Select the code and copy it instead.', 'error'))}
            >
              <Copy className="h-4 w-4" /> Copy
            </button>
            <p className="text-sm text-ink-soft">Members enter this code when they register. Commission rate: {d.business.commissionPct}%.</p>
          </div>
        ) : (
          <p className="text-sm text-ink-soft">Your partner code becomes active once your account is approved.</p>
        )}
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Members referred" value={d.members.total} href="/dealer/members" hint={`${d.members.paid} paid · ${d.members.pending} pending`} />
        <Stat label="Renewals due this week" value={d.members.renewalsDueSoon} href="/dealer/members" />
        <Stat label="Incomplete profiles" value={d.members.incompleteProfiles} href="/dealer/members" />
        <Stat label="Commission awaiting payout" value={rupees(d.commissions.approved)} href="/dealer/commissions" hint={`${rupees(d.commissions.pending)} pending approval`} />
      </div>
      {(d.pendingOrders > 0 || d.lowStockProducts > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {d.pendingOrders > 0 && <Stat label="Orders to process" value={d.pendingOrders} href="/dealer/orders" />}
          {d.lowStockProducts > 0 && <Stat label="Products low on stock" value={d.lowStockProducts} href="/dealer/products" />}
        </div>
      )}
    </div>
  );
}
