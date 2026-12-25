'use client';

import { Suspense } from 'react';
import { MembershipPage } from '@/components/customer/membership';
import { Loading } from '@/components/ui';

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <MembershipPage />
    </Suspense>
  );
}
