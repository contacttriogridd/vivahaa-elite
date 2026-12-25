'use client';

import { Gate } from '@/components/admin/common';
import { AuditAdmin } from '@/components/admin/system';

export default function Page() {
  return (
    <Gate perm="AUDIT">
      <AuditAdmin />
    </Gate>
  );
}
