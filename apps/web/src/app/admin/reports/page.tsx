'use client';

import { Gate } from '@/components/admin/common';
import { ReportsAdmin } from '@/components/admin/reports';

export default function Page() {
  return (
    <Gate perm="REPORTS">
      <ReportsAdmin />
    </Gate>
  );
}
