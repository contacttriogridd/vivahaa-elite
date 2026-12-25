'use client';

import { useParams } from 'next/navigation';
import { BookingDetail } from '@/components/market/workflow';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <BookingDetail id={id} area="customer" />;
}
