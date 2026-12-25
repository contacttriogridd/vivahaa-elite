'use client';

import { useParams } from 'next/navigation';
import { Gate } from '@/components/admin/common';
import { BookingAdminDetail } from '@/components/admin/bookings';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Gate perm="BOOKINGS">
      <BookingAdminDetail id={id} />
    </Gate>
  );
}
