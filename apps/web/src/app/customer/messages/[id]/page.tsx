'use client';

import { useParams } from 'next/navigation';
import { MessagesLayout } from '@/components/customer/messages';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <MessagesLayout activeId={id} />;
}
