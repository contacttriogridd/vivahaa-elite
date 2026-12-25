'use client';

import { useParams } from 'next/navigation';
import { Gate } from '@/components/admin/common';
import { CustomerDetail } from '@/components/admin/customers';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Gate perm="CUSTOMERS">
      <CustomerDetail id={id} />
    </Gate>
  );
}
