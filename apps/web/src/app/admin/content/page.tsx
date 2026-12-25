'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { CmsAdmin } from '@/components/admin/cms';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <CmsAdmin initialTab={sp.get('tab')} />;
}

export default function Page() {
  return (
    <Gate perm="CONTENT">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
