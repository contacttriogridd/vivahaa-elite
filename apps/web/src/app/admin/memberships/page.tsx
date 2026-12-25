'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { MembershipsAdmin } from '@/components/admin/memberships';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <MembershipsAdmin initialTab={sp.get('tab')} />;
}

export default function Page() {
  return (
    <Gate perm="MEMBERSHIPS">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
