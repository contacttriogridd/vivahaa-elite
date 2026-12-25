import { expect, test } from '@playwright/test';
import { E2E } from '../playwright.config';
import { adminPage, call, must, newCustomer, toast } from './helpers';

/**
 * Journey B in the browser. The journeys run without Razorpay keys, so no real payment can happen here:
 * the test proves that nothing the browser sends can activate a plan, and that the only other way to
 * activate one is an audited grant by staff. The captured-payment path (checkout signature, provider
 * lookup, signed webhook, invoice, refund) is covered against a fake provider in apps/api/test.
 */
test('Journey B: a plan is never activated by the browser; staff can grant one with an audited reason', async ({ browser }) => {
  const member = await newCustomer(browser, 'FEMALE', { name: 'Meena Raj' });
  const page = member.page;

  // ── Without payment keys the page says so and offers no checkout ─────────
  await page.goto('/customer/membership');
  await expect(page.getByText('Free membership')).toBeVisible();
  await expect(page.getByText('Online payments are not available yet. Please contact support to upgrade.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose Gold' })).toBeDisabled();

  // The API refuses a checkout as well, and records nothing for it.
  const checkout = await call(page, 'POST', '/memberships/checkout', { planCode: 'GOLD', acceptTerms: true });
  expect(checkout.status).toBe(503);
  expect(checkout.body.code).toBe('PAYMENTS_NOT_CONFIGURED');

  // ── A forged "payment succeeded" from the browser activates nothing ──────
  const forged = await call(page, 'POST', '/payments/verify', {
    razorpay_order_id: 'order_forged0001',
    razorpay_payment_id: 'pay_forged0001',
    razorpay_signature: 'f'.repeat(64),
  });
  expect(forged.status).toBeGreaterThanOrEqual(400);

  // ...and neither does a webhook without a valid signature.
  const webhook = await page.request.post(`${E2E.api}/api/v1/payments/webhooks/razorpay`, {
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'not-a-signature' },
    data: JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_forged0001', order_id: 'order_forged0001', status: 'captured', amount: 69900, currency: 'INR' } } } }),
  });
  expect(webhook.status()).toBe(400);

  const still = await must<{ isPaid: boolean; plan: { code: string } | null; history: unknown[] }>(page, 'GET', '/memberships/me');
  expect(still.isPaid).toBe(false);
  expect(still.history).toHaveLength(0);

  // ── Staff grant a plan paid outside the website, with a reason ───────────
  const admin = await adminPage(browser);
  await admin.goto(`/admin/customers/${member.userId}`);
  await admin.getByRole('button', { name: 'Grant membership' }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByRole('combobox').selectOption('GOLD'); // the only drop-down: the plan
  const grant = dialog.getByRole('button', { name: 'Grant', exact: true });
  await expect(grant).toBeDisabled(); // a reason is required
  await dialog.getByLabel('Reason').fill('Paid at the Coimbatore office, receipt CBE-0042');
  await grant.click();
  await expect(toast(admin, 'Membership granted')).toBeVisible();

  // The grant is in the audit log with the reason.
  await admin.goto('/admin/audit');
  await admin.getByLabel('Action').fill('SUBSCRIPTION_GRANTED');
  await expect(admin.getByRole('row', { name: /SUBSCRIPTION_GRANTED/ }).filter({ hasText: 'receipt CBE-0042' })).toBeVisible();

  // ── The member sees the plan ─────────────────────────────────────────────
  await page.goto('/customer/membership');
  await expect(page.getByText(/^Valid until /)).toBeVisible();
  await expect(page.getByText('Profile views this month')).toBeVisible();
  const history = page.getByRole('table').getByRole('row', { name: /Gold/ });
  await expect(history).toBeVisible();
  const after = await must<{ isPaid: boolean; plan: { code: string } }>(page, 'GET', '/memberships/me');
  expect(after.isPaid).toBe(true);
  expect(after.plan.code).toBe('GOLD');

  await admin.context().close();
  await page.context().close();
});
