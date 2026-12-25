'use client';

import { Gate } from '@/components/admin/common';
import { CustomersList } from '@/components/admin/customers';

export default function Page() {
  return (
    <Gate perm="CUSTOMERS">
      <CustomersList />
    </Gate>
  );
}
