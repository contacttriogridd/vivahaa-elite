'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { NewQuotation } from '@/components/business/quotation-builder';
import { Loading } from '@/components/ui';

function Inner() {
  const sp = useSearchParams();
  return <NewQuotation area="vendor" enquiryId={sp.get('enquiry')} fromId={sp.get('from')} />;
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Inner />
    </Suspense>
  );
}
