import { expect, test } from '@playwright/test';
import { adminPage, call, confirmDialog, emailCode, futureDay, mobile, must, newCustomer, newVendor, PASSWORD, PHOTO, toast, unique } from './helpers';

test('Journey C: a vendor is approved, quotes an enquiry, the customer accepts and the date cannot be double-booked', async ({ page: v, browser }) => {
  const businessName = `Kaveri Studio ${unique('')}`;
  const eventDay = futureDay(75);

  // ── The vendor registers through the form and verifies the email ─────────
  const email = `${unique('studio')}@example.test`;
  await v.goto('/auth/register/vendor');
  await v.getByLabel(/^Business name/).fill(businessName);
  await v.getByLabel(/^Owner name/).fill('Kaveri Raman');
  await v.getByLabel(/^Email address/).fill(email);
  await v.getByLabel(/^Mobile number/).fill(mobile());
  await v.getByLabel(/^City/).fill('Coimbatore');
  await v.getByLabel(/^Password/).fill(PASSWORD);
  await v.getByRole('checkbox', { name: 'Photography' }).check();
  await v.getByRole('checkbox', { name: /I agree to the Terms of use/ }).check();
  const since = Date.now() - 1000;
  await v.getByRole('button', { name: 'Create an account' }).click();
  await expect(v).toHaveURL(/\/auth\/verify-email/);
  await v.getByLabel(/6-digit code/).fill(await emailCode(email, since));
  await v.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(v).toHaveURL(/\/vendor\//);

  // ── Business profile, logo and a registration document, then submit ─────
  await v.goto('/vendor/business');
  await expect(v.getByText('Complete the checklist and submit your business for review.')).toBeVisible();
  await v.getByLabel(/^Description/).fill('Candid and traditional wedding photography across western Tamil Nadu, with a two-person team and same-week previews.');
  await v.getByRole('button', { name: 'Save profile' }).click();
  await expect(toast(v, 'Business profile saved')).toBeVisible();
  await v.getByLabel('Upload logo').setInputFiles(PHOTO);
  await expect(v.getByRole('img', { name: 'Business logo' })).toBeVisible();
  await v.getByLabel('Document type').selectOption('GST');
  await v.getByLabel('Upload document').setInputFiles(PHOTO);
  await expect(toast(v, 'Document uploaded for review')).toBeVisible();

  // ── A service and a package, added through the services screen ───────────
  await v.goto('/vendor/services');
  await v.getByRole('button', { name: 'Add service' }).click();
  let dialog = v.getByRole('dialog');
  await dialog.getByLabel(/^Category/).selectOption({ label: 'Photography' });
  await dialog.getByLabel(/^Title/).fill('Wedding photography');
  await dialog.getByLabel(/^Description/).fill('Muhurtham and reception coverage, candid and traditional.');
  await dialog.getByLabel(/^Price from/).fill('45000');
  await dialog.getByLabel(/^Price to/).fill('90000');
  await dialog.getByRole('button', { name: 'Add service' }).click();
  await expect(toast(v, 'Service added. It appears publicly once approved.')).toBeVisible();
  await v.getByRole('button', { name: 'Add package' }).click();
  dialog = v.getByRole('dialog');
  await dialog.getByLabel(/^Package name/).fill('Full day coverage');
  await dialog.getByLabel(/^Price \(₹\)/).fill('60000');
  await dialog.getByLabel(/^Included/).fill('Two photographers\nEdited album of 40 pages');
  await dialog.getByRole('button', { name: 'Add package' }).click();
  await expect(toast(v, 'Package added')).toBeVisible();

  await v.goto('/vendor/business');
  await v.getByRole('button', { name: 'Submit for review' }).click();
  await confirmDialog(v, 'Submit');
  await expect(v.getByText('Your business is with our review team.')).toBeVisible();
  const biz = await must<{ id: string; slug: string; status: string }>(v, 'GET', '/business/me');
  expect(biz.status).toBe('PENDING_REVIEW');

  // Not public until approved.
  expect((await call(v, 'GET', `/marketplace/businesses/${biz.slug}`)).status).toBe(404);

  // ── Admin: accept the document, approve the business and the listing ─────
  const admin = await adminPage(browser);
  await admin.goto(`/admin/vendors/${biz.id}`);
  await expect(admin.getByRole('heading', { name: businessName })).toBeVisible();
  const doc = admin.getByRole('listitem').filter({ hasText: 'GST certificate' });
  await doc.getByRole('button', { name: 'Accept' }).click();
  await confirmDialog(admin, 'Accept');
  await expect(toast(admin, 'Document accepted')).toBeVisible();
  await admin.getByRole('button', { name: 'Approve', exact: true }).click();
  await confirmDialog(admin, 'Approve');
  await expect(toast(admin, 'Approve: done')).toBeVisible();

  await admin.goto('/admin/marketplace?tab=listings&kind=service');
  const listing = admin.getByRole('listitem').filter({ hasText: businessName }).filter({ hasText: 'Wedding photography' });
  await expect(listing).toBeVisible();
  await expect(listing.getByText('Full day coverage')).toBeAttached();
  await listing.getByRole('button', { name: 'Approve' }).click();
  await confirmDialog(admin, 'Approve');
  await expect(toast(admin, 'Listing approved')).toBeVisible();

  // ── A member finds the vendor and sends an enquiry ───────────────────────
  const priya = await newCustomer(browser, 'FEMALE', { name: 'Priya Natarajan' });
  const c = priya.page;
  await c.goto(`/vendors/${biz.slug}`);
  await expect(c.getByRole('heading', { level: 1, name: businessName })).toBeVisible();
  const form = c.locator('form').filter({ hasText: 'Request a quotation' });
  await form.getByLabel('Package (optional)').selectOption({ label: 'Full day coverage (₹60,000)' });
  await form.getByLabel('Event date').fill(eventDay);
  await form.getByLabel('Guests').fill('350');
  await form.getByLabel(/^Your requirement/).fill('Muhurtham at 7 am and an evening reception, about 350 guests.');
  await form.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(c.getByText(/Enquiry ENQ\S* sent/)).toBeVisible();
  const enquiry = (await must<{ items: { id: string }[] }>(c, 'GET', '/enquiries')).items[0];

  // Contact details stay private until a quotation is accepted.
  const vendorView = await must<{ customer: Record<string, unknown> }>(v, 'GET', `/enquiries/${enquiry.id}`);
  expect(JSON.stringify(vendorView.customer)).not.toContain(priya.email);

  // ── The vendor builds and sends a quotation ──────────────────────────────
  await v.goto(`/vendor/enquiries/${enquiry.id}`);
  await v.getByRole('link', { name: 'Create quotation' }).click();
  await expect(v).toHaveURL(/\/vendor\/quotations\/new\?enquiry=/);
  await expect(v.getByLabel('Description').first()).toHaveValue('Full day coverage');
  await expect(v.getByLabel('Rate (₹)').first()).toHaveValue('60000');
  await expect(v.getByLabel(/^Event date/)).toHaveValue(eventDay);
  await v.getByLabel('Notes for the customer').fill('Includes travel within Coimbatore city.');
  await v.getByRole('button', { name: 'Save draft' }).click();
  await expect(v).toHaveURL(/\/vendor\/quotations\/(?!new)[^/?]+$/);
  const quotationId = v.url().split('/').pop()!;
  await v.getByRole('button', { name: 'Send to customer' }).click();
  await confirmDialog(v, 'Send');
  await expect(toast(v, 'Quotation sent')).toBeVisible();

  // ── The member accepts; the date is held for her ─────────────────────────
  await c.goto(`/customer/quotations/${quotationId}`);
  await expect(c.getByText('Includes travel within Coimbatore city.')).toBeVisible();
  await c.getByRole('button', { name: 'Accept quotation' }).click();
  await confirmDialog(c, 'Accept');
  await expect(c).toHaveURL(/\/customer\/bookings\/[^/]+$/);
  const bookingId = c.url().split('/').pop()!;
  await expect(c.getByRole('list', { name: 'Booking progress' })).toBeVisible();

  // ── The vendor records the advance received offline; the booking confirms ─
  await v.goto(`/vendor/bookings/${bookingId}`);
  await v.getByRole('button', { name: 'Confirm (advance received offline)' }).click();
  await confirmDialog(v, 'Confirm booking', 'Advance of Rs 15,000 received by bank transfer, ref 4471');
  await expect(toast(v, 'Booking confirmed')).toBeVisible();
  const booking = await must<{ status: string }>(c, 'GET', `/bookings/${bookingId}`);
  expect(booking.status).toBe('CONFIRMED');
  // Now that she has accepted, the vendor can reach her.
  const committedView = await must<{ customer: Record<string, unknown> }>(v, 'GET', `/enquiries/${enquiry.id}`);
  expect(committedView.customer.email).toBe(priya.email);

  // ── The same date cannot be booked again (capacity 1 per day) ────────────
  const second = await newCustomer(browser, 'FEMALE', { name: 'Anitha Suresh' });
  const s = second.page;
  await s.goto(`/vendors/${biz.slug}`);
  const form2 = s.locator('form').filter({ hasText: 'Request a quotation' });
  await form2.getByLabel('Event date').fill(eventDay);
  await expect(form2.getByText(/is already fully booked/)).toBeVisible();
  await expect(form2.getByRole('button', { name: 'Send enquiry' })).toBeDisabled();
  const refused = await call(s, 'POST', '/enquiries', { businessId: biz.id, eventDate: eventDay, message: 'Is this date available for us?' });
  expect(refused.status).toBe(409);
  expect(refused.body.code).toBe('DATE_UNAVAILABLE');

  // ── Another vendor cannot see this vendor's enquiry, quotation or booking ─
  const other = await newVendor(browser, 'Other Studio');
  for (const p of [`/enquiries/${enquiry.id}`, `/quotations/${quotationId}`, `/bookings/${bookingId}`]) {
    expect([p, (await call(other.page, 'GET', p)).status]).toEqual([p, 404]);
  }
  // ...nor can a different member.
  expect((await call(s, 'GET', `/bookings/${bookingId}`)).status).toBe(404);

  for (const p of [admin, c, s, other.page]) await p.context().close();
});
