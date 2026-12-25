import type { Metadata } from 'next';
import { AuthSplit } from '@/components/auth/cinematic-auth';
import { BusinessRegistration } from '@/components/auth/business-registration';

export const metadata: Metadata = { title: 'Register your wedding service' };

export default function Page() {
  return (
    <AuthSplit>
      <BusinessRegistration type="VENDOR" />
    </AuthSplit>
  );
}
