'use client';

import { useParams } from 'next/navigation';
import { Gate } from '@/components/admin/common';
import { TicketAdminDetail } from '@/components/admin/support';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Gate perm="SUPPORT">
      <TicketAdminDetail id={id} />
    </Gate>
  );
}
