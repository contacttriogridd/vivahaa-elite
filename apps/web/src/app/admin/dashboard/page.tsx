'use client';

import { Gate } from '@/components/admin/common';
import { AdminDashboard } from '@/components/admin/overview';

export default function Page() {
  return (
    <Gate>
      <AdminDashboard />
    </Gate>
  );
}
