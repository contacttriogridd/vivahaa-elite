'use client';

import { useParams } from 'next/navigation';
import { ProfileView } from '@/components/customer/profile-view';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <ProfileView id={id} />;
}
