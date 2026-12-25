/**
 * Creates (or, with --promote, upgrades) a SUPER_ADMIN account. Run on the server by an operator:
 *
 *   npm run admin:create -w apps/api -- --email owner@example.com --name "Owner Name"
 *
 * The password is read from the SUPER_ADMIN_PASSWORD environment variable. If it is not set, the
 * account is created without a password and the operator signs in through "Forgot password"
 * (email OTP), which requires working SMTP. Passwords are never accepted as command-line arguments,
 * so they do not end up in shell history.
 *
 * This script and an existing super admin are the only ways to create staff or admin accounts.
 */
import { PrismaClient } from '@prisma/client';
import { emailSchema, passwordSchema } from '@vivahaa/shared';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const emailRaw = arg('email');
  const name = arg('name')?.trim();
  const promote = process.argv.includes('--promote');
  if (!emailRaw || !name) {
    console.error('Usage: create-super-admin --email <email> --name "<full name>" [--promote]\nSet SUPER_ADMIN_PASSWORD in the environment to set a password.');
    process.exitCode = 2;
    return;
  }
  const email = emailSchema.parse(emailRaw);
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (password) {
    const check = passwordSchema.safeParse(password);
    if (!check.success) {
      console.error(`SUPER_ADMIN_PASSWORD is too weak: ${check.error.issues.map((i) => i.message).join('; ')}`);
      process.exitCode = 2;
      return;
    }
  }
  const passwordHash = password ? await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }) : null;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role === 'SUPER_ADMIN') {
      console.log(`${email} is already a super admin. Nothing changed.`);
      return;
    }
    if (!promote) {
      console.error(`An account with ${email} already exists (role ${existing.role}). Re-run with --promote to make it a super admin.`);
      process.exitCode = 2;
      return;
    }
    if (existing.role === 'VENDOR' || existing.role === 'DEALER') {
      console.error('Business accounts cannot be promoted. Use a separate email for the admin account.');
      process.exitCode = 2;
      return;
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: existing.id }, data: { role: 'SUPER_ADMIN', status: 'ACTIVE', ...(passwordHash ? { passwordHash } : {}) } });
      await tx.session.updateMany({ where: { userId: existing.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'ROLE_CHANGED' } });
      await tx.adminAuditLog.create({ data: { action: 'SUPER_ADMIN_PROMOTED_CLI', entityType: 'User', entityId: existing.id, details: { email, previousRole: existing.role } } });
    });
    console.log(`Promoted ${email} to super admin. Existing sessions were signed out.`);
    return;
  }

  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { email, fullName: name, role: 'SUPER_ADMIN', passwordHash, emailVerifiedAt: new Date() } });
    await tx.adminAuditLog.create({ data: { action: 'SUPER_ADMIN_CREATED_CLI', entityType: 'User', entityId: u.id, details: { email } } });
    return u;
  });
  console.log(`Created super admin ${email} (${user.id}).`);
  if (!passwordHash) console.log('No password set. Use "Forgot password" on the sign-in page to set one.');
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
