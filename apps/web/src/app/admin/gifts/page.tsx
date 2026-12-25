'use client';

import { Gate } from '@/components/admin/common';
import { GiftsAdmin } from '@/components/admin/system';

export default function Page() {
  return (
    <Gate perm="GIFTS">
      <GiftsAdmin />
    </Gate>
  );
}
