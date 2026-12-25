'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { BookingsAdmin } from '@/components/admin/bookings';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <BookingsAdmin key={sp.toString()} initialStatus={sp.get('status')} businessId={sp.get('businessId')} />;
}

export default function Page() {
  return (
    <Gate perm="BOOKINGS">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
