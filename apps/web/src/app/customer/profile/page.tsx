'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ProfileEditor } from '@/components/customer/profile-editor';
import { Loading } from '@/components/ui';

function Inner() {
  return <ProfileEditor initialStep={useSearchParams().get('step')} />;
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Inner />
    </Suspense>
  );
}
