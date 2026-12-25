'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { PaymentsAdmin } from '@/components/admin/payments';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <PaymentsAdmin initialTab={sp.get('tab')} />;
}

export default function Page() {
  return (
    <Gate perm="PAYMENTS">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
