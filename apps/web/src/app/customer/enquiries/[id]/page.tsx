'use client';

import { useParams } from 'next/navigation';
import { EnquiryDetail } from '@/components/market/workflow';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <EnquiryDetail id={id} area="customer" />;
}
