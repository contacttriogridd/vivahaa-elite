'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { MarketplaceAdmin } from '@/components/admin/marketplace';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <MarketplaceAdmin initialTab={sp.get('tab')} initialKind={sp.get('kind')} />;
}

export default function Page() {
  return (
    <Gate perm="MARKETPLACE">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
