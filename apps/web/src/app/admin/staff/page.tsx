'use client';

import { Gate } from '@/components/admin/common';
import { StaffAdmin } from '@/components/admin/system';

export default function Page() {
  return (
    <Gate superOnly>
      <StaffAdmin />
    </Gate>
  );
}
