import { expect, test, type Page } from '@playwright/test';
import { adminPage, approvePhoto, approveProfile, emailCode, mobile, must, newCustomer, PASSWORD, PHOTO, unique } from './helpers';

/** Saves the current wizard step and waits for the next one to open. */
async function saveStep(page: Page, nextTitle: RegExp) {
  await page.getByRole('button', { name: 'Save & continue' }).click();
  await expect(page.getByRole('heading', { level: 2, name: nextTitle })).toBeVisible();
}

test('Journey A: a member registers, builds a profile, is approved, matches, connects and chats', async ({ page, browser }) => {
  // ── Registration through the form, with the emailed code ────────────────
  const email = `${unique('divya')}@example.test`;
  await page.goto('/auth/register/customer');
  await page.getByLabel(/^Full name/).fill('Divya Lakshmi');
  await page.getByLabel(/^Email address/).fill(email);
  await page.getByLabel(/^Mobile number/).fill(mobile());
  await page.getByLabel(/^Gender/).selectOption('FEMALE');
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByText('I agree to the Terms of use and Privacy policy').click();
  const since = Date.now() - 1000;
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(/\/auth\/verify-email/);
  await page.getByLabel(/6-digit code/).fill(await emailCode(email, since));
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page).toHaveURL(/\/customer\/dashboard/);
  await expect(page.getByText('Complete your profile and submit it for review')).toBeVisible();

  // ── The eight-step profile wizard ────────────────────────────────────────
  await page.goto('/customer/profile');
  await expect(page.getByRole('heading', { level: 2, name: /1\. Basic details/ })).toBeVisible();
  await page.getByLabel(/^Date of birth/).fill('1997-03-12');
  await page.getByLabel(/^Marital status/).selectOption('NEVER_MARRIED');
  await page.getByLabel(/^Mother tongue/).selectOption('Tamil');
  await page.getByLabel(/^Height \(cm\)/).fill('162');
  await page.getByLabel(/^City \/ town/).fill('Coimbatore');
  await page.getByLabel(/^State/).fill('Tamil Nadu');
  await saveStep(page, /2\. Religion/);

  await page.getByLabel(/^Religion/).first().selectOption('hindu');
  await page.getByLabel(/^Nakshatra/).selectOption('Rohini');
  await page.getByLabel(/^Rasi/).selectOption('Vrishabha');
  await saveStep(page, /3\. Education/);

  await page.getByLabel(/^Highest qualification/).selectOption('POSTGRADUATE');
  await page.getByLabel(/^Degree \/ course/).fill('M.Sc Mathematics');
  await saveStep(page, /4\. Career/);

  await page.getByLabel(/^Employment/).selectOption('PRIVATE');
  await page.getByLabel(/^Profession/).fill('Data analyst');
  await page.getByLabel(/^Annual income/).selectOption('10_20L');
  await saveStep(page, /5\. Family/);

  await page.getByLabel(/^Family type/).selectOption('NUCLEAR');
  await saveStep(page, /6\. Lifestyle/);

  // Contact details in public text are refused, so members cannot bypass contact privacy.
  await page.getByLabel(/^Food/).selectOption('VEGETARIAN');
  await page.getByLabel(/^About me/).fill('Call me on 98765 43210 any time');
  await page.getByRole('button', { name: 'Save & continue' }).click();
  await expect(page.getByText(/Please remove phone numbers, email addresses and links/)).toBeVisible();
  await page.getByLabel(/^About me/).fill('Calm and cheerful, close to my family, enjoys Carnatic music.');
  await saveStep(page, /7\. Partner preferences/);

  await page.getByLabel(/^Age from/).fill('25');
  await page.getByLabel(/^Age to/).fill('35');
  await saveStep(page, /8\. Assets/);
  await saveStep(page, /9\. Photos & verification/);

  await page.locator('input[type="file"][accept^="image/"]').setInputFiles(PHOTO);
  await expect(page.getByText('Photo uploaded. It will appear to members once approved.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Your profile photo' })).toBeVisible();

  await page.getByRole('button', { name: 'Submit for review' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Submitted for review')).toBeVisible();
  await expect(page.getByText('Your profile is with our team for review')).toBeVisible();

  // Browsing is closed until approval.
  await page.goto('/customer/matches');
  await expect(page.getByText('Matches open once your profile is approved')).toBeVisible();

  // ── Moderation (admin screens) ───────────────────────────────────────────
  const divya = await must<{ id: string; profileCode: string }>(page, 'GET', '/profiles/me');
  const admin = await adminPage(browser);
  await approveProfile(admin, divya.profileCode);
  await approvePhoto(admin, divya.profileCode);
  await page.goto('/customer/dashboard');
  await expect(page.getByText('Your profile is with our team for review')).toHaveCount(0);

  // ── A second member finds her and sends an interest ──────────────────────
  const arun = await newCustomer(browser, 'MALE', { complete: true });
  await approveProfile(admin, arun.profile!.profileCode);
  const b = arun.page;
  await b.goto('/customer/matches');
  await b.getByRole('tab', { name: 'Search' }).click();
  await b.getByLabel(/^Profile code or keyword/).fill(divya.profileCode);
  await b.getByRole('button', { name: 'Search', exact: true }).click();
  await b.getByRole('link', { name: 'Divya', exact: true }).click();
  await expect(b.getByText('How well you match')).toBeVisible();
  await expect(b.getByText('Against what you are looking for')).toBeVisible();
  // Her photo is shared with paid members or accepted interests only: a free member sees the placeholder.
  await expect(b.getByText('Photos visible after an accepted interest or with a paid plan')).toBeVisible();
  // Her exact date of birth is never shown; only her age.
  await expect(b.getByText('1997-03-12')).toHaveCount(0);

  await b.getByRole('button', { name: 'Send interest' }).click();
  await b.getByRole('dialog').getByLabel(/Short note/).fill('Hello, our families may get along well.');
  await b.getByRole('dialog').getByRole('button', { name: 'Send', exact: true }).click();
  await expect(b.getByText('Interest sent').first()).toBeVisible();

  // ── She accepts ──────────────────────────────────────────────────────────
  await page.goto('/customer/interests');
  await expect(page.getByText('our families may get along well')).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Interest accepted. You can now message each other.')).toBeVisible();

  // ── He messages her; she replies; both see it live ───────────────────────
  await b.reload();
  await expect(b.getByRole('img', { name: /Photo of Divya/ })).toBeVisible();
  await b.getByRole('button', { name: 'Message' }).click();
  await expect(b).toHaveURL(/\/customer\/messages\/.+/);
  await b.getByLabel('Message', { exact: true }).fill('Vanakkam Divya, glad you accepted.');
  await b.keyboard.press('Enter');
  await expect(b.locator('p', { hasText: 'Vanakkam Divya, glad you accepted.' })).toBeVisible();

  await page.goto('/customer/messages');
  await page.getByRole('link', { name: /Arun/ }).click();
  await expect(page.locator('p', { hasText: 'Vanakkam Divya, glad you accepted.' })).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill('Vanakkam! Happy to talk.');
  await page.keyboard.press('Enter');
  // Delivered to his open conversation over the socket, without a reload.
  await expect(b.locator('p', { hasText: 'Vanakkam! Happy to talk.' })).toBeVisible({ timeout: 15_000 });
  // ...and the read receipt reaches the sender.
  await expect(page.getByLabel('Read').last()).toBeVisible({ timeout: 15_000 });

  await admin.context().close();
  await b.context().close();
});
