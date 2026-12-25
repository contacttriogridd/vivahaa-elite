'use client';

import { PrivacyPanel } from '@/components/customer/privacy-panel';
import { PageHeader } from '@/components/ui';

export default function Page() {
  return (
    <>
      <PageHeader title="Privacy" subtitle="Decide who sees each part of your profile. Changes apply immediately." />
      <PrivacyPanel />
    </>
  );
}
