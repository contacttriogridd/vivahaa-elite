'use client';

import { useParams } from 'next/navigation';
import { OrderDetail } from '@/components/market/workflow';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <OrderDetail id={id} area="customer" />;
}
