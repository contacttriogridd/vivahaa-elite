'use client';

import { useParams } from 'next/navigation';
import { Gate } from '@/components/admin/common';
import { ProfileReview } from '@/components/admin/moderation';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Gate perm="PROFILE_MODERATION">
      <ProfileReview id={id} />
    </Gate>
  );
}
