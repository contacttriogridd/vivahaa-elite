'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Gate } from '@/components/admin/common';
import { ModerationPage } from '@/components/admin/moderation';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <ModerationPage initialTab={sp.get('tab')} />;
}

export default function Page() {
  return (
    <Gate perm="PROFILE_MODERATION">
      <Suspense fallback={<Loading />}>
        <Inner />
      </Suspense>
    </Gate>
  );
}
