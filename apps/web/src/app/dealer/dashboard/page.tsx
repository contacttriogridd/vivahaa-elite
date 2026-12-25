'use client';

import { BusinessDashboard } from '@/components/business/dashboard';
import { DealerSummary } from '@/components/dealer/summary';

export default function Page() {
  return <BusinessDashboard area="dealer" extra={<DealerSummary />} />;
}
