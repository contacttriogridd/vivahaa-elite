'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { SupportAdmin } from '@/components/admin/support';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <SupportAdmin initialTab={sp.get('tab')} />;
}

export default function Page() {
  return (
    <Gate perm="SUPPORT">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
