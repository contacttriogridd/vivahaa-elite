'use client';

import { useParams } from 'next/navigation';
import { MemberDetailPage } from '@/components/dealer/members';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <MemberDetailPage id={id} />;
}
