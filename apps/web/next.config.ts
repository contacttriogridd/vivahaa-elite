import type { NextConfig } from 'next';

const api = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
/**
 * Public API origin for the realtime socket (the REST API is proxied same-origin). In development it falls
 * back to the local API so the CSP matches what lib/realtime.tsx connects to.
 */
const publicApi = process.env.NEXT_PUBLIC_API_ORIGIN || (process.env.NODE_ENV === 'development' ? 'http://localhost:4000' : '');

/** Content Security Policy: same-origin by default, plus the third parties the app actually uses. */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://accounts.google.com/gsi/client" + (process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''),
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${publicApi} ${publicApi.replace(/^http/, 'ws')} https://lumberjack.razorpay.com https://accounts.google.com`.replace(/\s+/g, ' ').trim(),
  'frame-src https://api.razorpay.com https://checkout.razorpay.com https://accounts.google.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The browser tests run their own server next to the dev server; each needs its own build folder.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@vivahaa/shared'],
  async rewrites() {
    // Same-origin API: auth cookies stay first-party.
    return [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      { source: '/(customer|vendor|dealer|admin)/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
};

export default config;
