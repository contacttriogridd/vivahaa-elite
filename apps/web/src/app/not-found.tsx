import Link from 'next/link';
import { Logo, Ornament } from '@/components/brand';

export default function NotFound() {
  return (
    <main id="main" className="kolam-bg flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <Logo />
      <h1 className="mt-10 text-5xl">Page not found</h1>
      <Ornament className="mx-auto mt-6 w-48" />
      <p className="mt-4 max-w-md text-ink-soft">The page you were looking for has moved, or never existed.</p>
      <Link href="/" className="btn-primary mt-8">
        Back to home
      </Link>
    </main>
  );
}
