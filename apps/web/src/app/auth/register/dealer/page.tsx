import type { Metadata } from 'next';
import { AuthSplit } from '@/components/auth/cinematic-auth';
import { BusinessRegistration } from '@/components/auth/business-registration';

export const metadata: Metadata = { title: 'Become a service partner' };

export default function Page() {
  return (
    <AuthSplit>
      <BusinessRegistration type="DEALER" />
    </AuthSplit>
  );
}
