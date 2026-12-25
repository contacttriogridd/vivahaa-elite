'use client';

import { Gate } from '@/components/admin/common';
import { SettingsAdmin } from '@/components/admin/system';

export default function Page() {
  return (
    <Gate perm="SETTINGS">
      <SettingsAdmin />
    </Gate>
  );
}
