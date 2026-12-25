import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import * as path from 'node:path';
import { E2E } from '../playwright.config';

const API_ROOT = path.resolve(__dirname, '../../api');

/**
 * Empties and re-seeds the test database (the same reset the API integration tests use), clears the
 * captured mail, then creates the super admin the journeys sign in as. Runs after both servers are up.
 */
export default async function globalSetup() {
  rmSync(E2E.mailDir, { recursive: true, force: true });
  const env = { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL };
  execSync('npx ts-node --transpile-only -e "require(\'./test/global-setup\').default()"', { cwd: API_ROOT, env, stdio: 'pipe' });
  execSync(`npx ts-node --transpile-only scripts/create-super-admin.ts --email ${E2E.adminEmail} --name "E2E Super Admin"`, {
    cwd: API_ROOT,
    env: { ...env, SUPER_ADMIN_PASSWORD: E2E.adminPassword },
    stdio: 'pipe',
  });
}
