import { expect, test } from '@playwright/test';
import { adminPage, call, emailCode, mobile, PASSWORD, toast, unique } from './helpers';

const STAFF_PASSWORD = 'Desk#2026-secure';

test('Journey D: roles cannot be self-assigned, and staff see and reach only what they are granted', async ({ browser }) => {
  // ── A role sent with a registration is ignored ───────────────────────────
  const m = await (await browser.newContext()).newPage();
  await m.goto('/');
  const reg = await call<{ user: { role: string } }>(m, 'POST', '/auth/register/customer', {
    fullName: 'Ravi Shankar', email: `${unique('ravi')}@example.test`, mobile: mobile(), password: PASSWORD, gender: 'MALE', acceptTerms: true,
    role: 'SUPER_ADMIN', permissions: ['SETTINGS', 'PAYMENTS'],
  });
  expect(reg.status).toBeLessThan(300);
  expect(reg.body.user.role).toBe('CUSTOMER');
  for (const p of ['/admin/customers', '/admin/staff', '/admin/settings', '/admin/payments', '/admin/audit', '/business/me']) {
    expect([p, (await call(m, 'GET', p)).status]).toEqual([p, 403]);
  }
  for (const p of ['/admin/dashboard', '/admin/settings', '/vendor/dashboard', '/dealer/dashboard']) {
    await m.goto(p);
    await expect(m.getByText('You do not have access to this page.')).toBeVisible();
  }

  // ── The super admin adds a support-desk staff member ─────────────────────
  const admin = await adminPage(browser);
  const staffEmail = `${unique('desk')}@example.test`;
  await admin.goto('/admin/staff');
  await admin.getByRole('button', { name: 'Add staff member' }).click();
  let dialog = admin.getByRole('dialog');
  await dialog.getByLabel(/^Full name/).fill('Support Desk');
  await dialog.getByLabel(/^Work email/).fill(staffEmail);
  await dialog.getByLabel(/^Employee code/).fill(unique('SD').slice(0, 14));
  await dialog.getByRole('checkbox', { name: 'Support tickets' }).check();
  await dialog.getByRole('button', { name: 'Create staff account' }).click();
  await expect(toast(admin, 'Staff member added and emailed')).toBeVisible();
  const row = admin.getByRole('row').filter({ hasText: staffEmail });
  await expect(row).toBeVisible();

  // ── They set their own password ("Forgot password") and sign in ──────────
  const s = await (await browser.newContext()).newPage();
  await s.goto('/auth/forgot-password');
  await s.getByLabel(/^Email address/).fill(staffEmail);
  const since = Date.now() - 1000;
  await s.getByRole('button', { name: 'Send code' }).click();
  await s.getByLabel(/6-digit code/).fill(await emailCode(staffEmail, since));
  await s.getByLabel(/^New password/).fill(STAFF_PASSWORD);
  await s.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(s.getByText('Your password has been changed')).toBeVisible();

  await s.goto('/auth/login');
  await s.getByLabel(/^Email address/).fill(staffEmail);
  await s.getByLabel(/^Password/).fill(STAFF_PASSWORD);
  await s.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(s).toHaveURL(/\/admin\/dashboard/);

  // Only the granted section is in the menu...
  const nav = s.getByRole('navigation', { name: 'Admin navigation' });
  await expect(nav.getByRole('link', { name: 'Support' })).toBeVisible();
  for (const name of ['Customers', 'Moderation', 'Payments', 'Staff and access', 'Settings', 'Audit log']) {
    await expect(nav.getByRole('link', { name })).toHaveCount(0);
  }
  // ...other sections refuse them on screen and at the API.
  await s.goto('/admin/payments');
  await expect(s.getByText('You do not have access to this section.')).toBeVisible();
  await s.goto('/admin/staff');
  await expect(s.getByText('You do not have access to this section.')).toBeVisible();
  expect((await call(s, 'GET', '/admin/support/tickets')).status).toBe(200);
  for (const p of ['/admin/payments', '/admin/customers', '/admin/staff', '/admin/settings', '/admin/audit', '/admin/reports/payments']) {
    expect([p, (await call(s, 'GET', p)).status]).toEqual([p, 403]);
  }
  // Staff cannot create staff or change their own access.
  const self = await call(s, 'POST', '/admin/staff', { fullName: 'Another', email: `${unique('x')}@example.test`, employeeCode: 'X12345', permissions: ['SETTINGS'] });
  expect(self.status).toBe(403);

  // ── The super admin widens their access; it applies at once ──────────────
  await row.getByRole('button', { name: 'Access' }).click();
  dialog = admin.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Customer management' }).check();
  const save = dialog.getByRole('button', { name: 'Save access' });
  await expect(save).toBeDisabled(); // a reason is required
  await dialog.getByLabel(/^Reason for the change/).fill('Covering the customer desk this week');
  await save.click();
  await expect(toast(admin, 'Access updated')).toBeVisible();

  expect((await call(s, 'GET', '/admin/customers')).status).toBe(200);
  await s.goto('/admin/dashboard');
  await expect(nav.getByRole('link', { name: 'Customers' })).toBeVisible();

  // The change is in the audit log with its reason.
  await admin.goto('/admin/audit');
  await admin.getByLabel('Action').fill('STAFF_PERMISSIONS');
  await expect(admin.getByRole('row').filter({ hasText: 'Covering the customer desk this week' })).toBeVisible();

  for (const p of [admin, s, m]) await p.context().close();
});
