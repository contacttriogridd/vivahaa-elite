import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import { API_ROOT, loadTestEnv } from './env';

/** Migrates the test database, empties every table, then loads the reference seed. */
export default async function globalSetup() {
  loadTestEnv();
  const env = { ...process.env };
  execSync('npx prisma migrate deploy', { cwd: API_ROOT, env, stdio: 'pipe' });

  const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  try {
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length) {
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
    }
  } finally {
    await prisma.$disconnect();
  }
  execSync('npx ts-node --transpile-only prisma/seed.ts', { cwd: API_ROOT, env, stdio: 'pipe' });
}
