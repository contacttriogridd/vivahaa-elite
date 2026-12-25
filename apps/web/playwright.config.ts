import { defineConfig, devices } from '@playwright/test';
import * as path from 'node:path';

/**
 * Browser journeys run against their own API (port 4100) and web server (port 3100), both pointed at the
 * TEST_DATABASE_URL database, which global-setup empties and re-seeds. Development servers are untouched.
 *
 *   npm run build -w packages/shared && npm run build -w apps/api
 *   npm run test:e2e -w apps/web
 */
const API_ROOT = path.resolve(__dirname, '../api');
try {
  process.loadEnvFile(path.join(API_ROOT, '.env'));
} catch {
  // CI sets the variables directly
}
const testDb = process.env.TEST_DATABASE_URL;
if (!testDb) throw new Error('TEST_DATABASE_URL is not set (apps/api/.env or the environment).');
if (!new URL(testDb).pathname.replace(/^\//, '').endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test.');

export const E2E = {
  web: 'http://localhost:3100',
  api: 'http://localhost:4100',
  mailDir: path.join(API_ROOT, '.e2e-mail'),
  storageDir: path.join(API_ROOT, '.e2e-storage'),
  adminEmail: 'superadmin@e2e.test',
  adminPassword: 'E2e-Admin#2026',
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: E2E.web,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: API_ROOT,
      url: `${E2E.api}/api/v1/health/live`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'test',
        PORT: '4100',
        DATABASE_URL: testDb,
        WEB_ORIGIN: E2E.web,
        API_ORIGIN: E2E.api,
        COOKIE_SECURE: 'false',
        DISABLE_BACKGROUND_JOBS: 'true',
        SMTP_HOST: '',
        DEV_MAIL_DIR: E2E.mailDir,
        STORAGE_DRIVER: 'local',
        STORAGE_LOCAL_DIR: E2E.storageDir,
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        RAZORPAY_WEBHOOK_SECRET: '',
        GOOGLE_CLIENT_ID: '',
        MSG91_AUTH_KEY: '',
        CLAMAV_HOST: '',
      },
    },
    {
      command: 'npx next dev -p 3100',
      cwd: __dirname,
      url: E2E.web,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NEXT_DIST_DIR: '.next-e2e',
        API_INTERNAL_URL: E2E.api,
        NEXT_PUBLIC_API_ORIGIN: E2E.api,
        NEXT_PUBLIC_SITE_URL: E2E.web,
      },
    },
  ],
});
