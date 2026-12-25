import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CinematicAuth } from '@/components/auth/cinematic-auth';
import { LoginCard } from './login-card';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <CinematicAuth>
      <Suspense>
        <LoginCard />
      </Suspense>
    </CinematicAuth>
  );
}
