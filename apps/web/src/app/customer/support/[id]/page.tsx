'use client';

import { useParams } from 'next/navigation';
import { SupportDetail } from '@/components/portal/support-pages';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <SupportDetail id={id} base="/customer/support" />;
}
