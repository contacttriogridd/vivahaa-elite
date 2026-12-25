'use client';

import { useParams } from 'next/navigation';
import { Gate } from '@/components/admin/common';
import { BusinessDetail } from '@/components/admin/businesses';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Gate perm="DEALERS">
      <BusinessDetail id={id} kind="dealers" />
    </Gate>
  );
}
