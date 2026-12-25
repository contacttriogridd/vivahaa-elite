'use client';

import { BlockedList } from '@/components/customer/interests';
import { AccountPage } from '@/components/portal/account-page';

export default function Page() {
  return (
    <>
      <AccountPage />
      <div className="mt-6">
        <BlockedList />
      </div>
    </>
  );
}
