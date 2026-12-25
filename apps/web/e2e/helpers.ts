import { expect, type Browser, type Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { E2E } from '../playwright.config';

export const PASSWORD = 'Journey#2026pass';
let counter = 0;
export const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;
export const mobile = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
export const PHOTO = path.join(__dirname, 'fixtures', 'photo.jpg');

/** The newest 6-digit code emailed to `to`, read from the API's development mail folder. */
export async function emailCode(to: string, since = 0): Promise<string> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    let files: { f: string; t: number }[] = [];
    try {
      files = readdirSync(E2E.mailDir)
        .filter((f) => f.endsWith('.eml'))
        .map((f) => ({ f, t: statSync(path.join(E2E.mailDir, f)).mtimeMs }))
        .filter((x) => x.t >= since)
        .sort((a, b) => b.t - a.t);
    } catch {
      // folder not created yet
    }
    for (const { f } of files) {
      const raw = readFileSync(path.join(E2E.mailDir, f), 'utf8');
      if (!raw.includes(`To: ${to}`)) continue;
      const code = /\b(\d{6})\b/.exec(raw.split('Content-Type: text/plain')[1] ?? raw)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`No code emailed to ${to}`);
}

/** Calls the API through the web origin with the page's cookies and CSRF token, like the app does. */
export async function call<T = any>(page: Page, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', p: string, data?: unknown): Promise<{ status: number; body: T }> {
  const csrfOf = async () => (await page.context().cookies(E2E.web)).find((c) => c.name === 've_csrf')?.value;
  let csrf = await csrfOf();
  if (!csrf) {
    await page.request.get(`${E2E.web}/api/v1/auth/csrf`);
    csrf = await csrfOf();
  }
  const res = await page.request.fetch(`${E2E.web}/api/v1${p}`, { method, data, headers: { 'x-csrf-token': csrf ?? '' } });
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status(), body };
}

export async function must<T = any>(page: Page, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', p: string, data?: unknown): Promise<T> {
  const r = await call<T>(page, method, p, data);
  if (r.status >= 300) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await must(page, 'POST', '/auth/login', { email, password });
}

/** A fresh browser context (separate cookies) signed in as the super admin. */
export async function adminPage(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  await signIn(page, E2E.adminEmail, E2E.adminPassword);
  return page;
}

export const PROFILE = (gender: 'MALE' | 'FEMALE', city = 'Coimbatore') => {
  const male = gender === 'MALE';
  return {
    basic: { fullName: male ? 'Arun Kumar' : 'Divya Lakshmi', gender, dateOfBirth: male ? '1994-05-10' : '1997-03-12', profileCreatedBy: 'SELF', maritalStatus: 'NEVER_MARRIED', heightCm: male ? 175 : 162, motherTongue: 'Tamil', state: 'Tamil Nadu', city },
    religion: { religionId: 'hindu', nakshatra: male ? 'Ashwini' : 'Rohini', rasi: male ? 'Mesha' : 'Vrishabha' },
    education: { highestQualification: 'POSTGRADUATE', course: 'M.Tech' },
    profession: { employmentType: 'PRIVATE', profession: 'Software Engineer', incomeBracket: '10_20L' },
    family: { familyType: 'NUCLEAR', father: { name: 'Father' } },
    lifestyle: { foodPreference: 'VEGETARIAN', aboutMe: 'Calm, family oriented, enjoys music.' },
    partner: { ageMin: 22, ageMax: 36, religionIds: ['hindu'] },
  };
};

/** Registers a customer through the API in a new context, verifies the email and (optionally) completes the profile. */
export async function newCustomer(browser: Browser, gender: 'MALE' | 'FEMALE', opts: { complete?: boolean; name?: string; dealerCode?: string } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  const email = `${unique('member')}@example.test`;
  const since = Date.now() - 1000;
  const reg = await must<{ user: { id: string } }>(page, 'POST', '/auth/register/customer', {
    fullName: opts.name ?? (gender === 'MALE' ? 'Arun Kumar' : 'Divya Lakshmi'), email, mobile: mobile(), password: PASSWORD, gender, acceptTerms: true, dealerCode: opts.dealerCode,
  });
  await must(page, 'POST', '/auth/otp/verify', { email, purpose: 'VERIFY_EMAIL', code: await emailCode(email, since) });
  let profile: { id: string; profileCode: string; status: string } | null = null;
  if (opts.complete) {
    for (const [section, body] of Object.entries(PROFILE(gender))) await must(page, 'PUT', `/profiles/me/sections/${section}`, body);
    await must(page, 'POST', '/profiles/me/submit');
    profile = await must(page, 'GET', '/profiles/me');
  }
  return { page, email, userId: reg.user.id, profile };
}

/** Registers a vendor through the API in a new context and verifies the email. The business stays in draft. */
export async function newVendor(browser: Browser, businessName = 'Second Vendor') {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  const email = `${unique('vendor')}@example.test`;
  const since = Date.now() - 1000;
  await must(page, 'POST', '/auth/register/vendor', {
    businessName, ownerName: 'Owner Name', email, phone: mobile(), password: PASSWORD, categorySlugs: ['photography'], city: 'Madurai', state: 'Tamil Nadu', acceptTerms: true,
  });
  await must(page, 'POST', '/auth/otp/verify', { email, purpose: 'VERIFY_EMAIL', code: await emailCode(email, since) });
  return { page, email };
}

/** Clicks `button` inside the open confirmation dialog, filling the reason box first when given. */
export async function confirmDialog(page: Page, button: string, reason?: string) {
  const dialog = page.getByRole('dialog');
  if (reason !== undefined) await dialog.getByRole('textbox').fill(reason);
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** Approves a submitted profile through the admin moderation queue UI. */
export async function approveProfile(admin: Page, profileCode: string) {
  await admin.goto('/admin/moderation');
  const row = admin.getByRole('row', { name: new RegExp(profileCode) });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Approve' }).click();
  await confirmDialog(admin, 'Approve');
  await expect(admin.getByRole('row', { name: new RegExp(profileCode) })).toHaveCount(0);
}

/** Approves a member's pending photo through the admin photo queue UI. */
export async function approvePhoto(admin: Page, profileCode: string) {
  await admin.goto('/admin/moderation?tab=photos');
  const card = admin.getByRole('listitem').filter({ hasText: profileCode });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Approve' }).click();
  await confirmDialog(admin, 'Approve');
  await expect(admin.getByRole('listitem').filter({ hasText: profileCode })).toHaveCount(0);
}

/** A toast message (toasts live in the page's polite live region), so status labels with the same words do not match. */
export const toast = (page: Page, text: string) => page.locator('[aria-live="polite"]').getByText(text, { exact: true });

/** A date `days` from today, as YYYY-MM-DD. */
export const futureDay = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
