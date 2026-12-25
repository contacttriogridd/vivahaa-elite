'use client';

import { useParams } from 'next/navigation';
import { QuotationDetail } from '@/components/market/workflow';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <QuotationDetail id={id} area="customer" />;
}
