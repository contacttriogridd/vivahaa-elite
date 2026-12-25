'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { InterestsPage } from '@/components/customer/interests';
import { Loading } from '@/components/ui';

function Inner() {
  return <InterestsPage initialBox={useSearchParams().get('tab')} />;
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Inner />
    </Suspense>
  );
}
