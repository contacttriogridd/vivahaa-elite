import * as path from 'path';

export const API_ROOT = path.resolve(__dirname, '..');

/** Test-only secrets for the fake payment provider. They are not real credentials. */
export const TEST_RAZORPAY = { keyId: 'rzp_test_e2e', keySecret: 'e2e_checkout_secret', webhookSecret: 'e2e_webhook_secret' };

/**
 * Points the app at the test database and disables every outbound integration. Refuses to run
 * against a database whose name does not end in `_test`, so a test run can never wipe development data.
 */
export function loadTestEnv() {
  try {
    process.loadEnvFile(path.join(API_ROOT, '.env'));
  } catch {
    // CI provides variables directly.
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set. Add it to apps/api/.env (see .env.example).');
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) throw new Error(`Refusing to run tests against "${dbName}": the test database name must end in _test.`);

  Object.assign(process.env, {
    DATABASE_URL: url,
    NODE_ENV: 'test',
    DISABLE_BACKGROUND_JOBS: 'true',
    COOKIE_SECURE: 'false',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: path.join(API_ROOT, '.test-storage'),
    RAZORPAY_KEY_ID: TEST_RAZORPAY.keyId,
    RAZORPAY_KEY_SECRET: TEST_RAZORPAY.keySecret,
    RAZORPAY_WEBHOOK_SECRET: TEST_RAZORPAY.webhookSecret,
  });
  for (const k of ['GOOGLE_CLIENT_ID', 'MSG91_AUTH_KEY', 'WHATSAPP_ACCESS_TOKEN', 'CLAMAV_HOST', 'COOKIE_DOMAIN']) delete process.env[k];
}
