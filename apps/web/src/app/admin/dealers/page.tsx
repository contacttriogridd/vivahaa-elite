'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { BusinessesList } from '@/components/admin/businesses';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <BusinessesList kind="dealers" initialStatus={sp.get('status')} />;
}

export default function Page() {
  return (
    <Gate perm="DEALERS">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
