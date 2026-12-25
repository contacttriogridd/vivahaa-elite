# Admin guide

The admin portal is at `/admin`. Staff sign in on the normal sign-in page and are taken to the dashboard. Each staff member sees only the sections they have been given; a super admin sees all of them.

## Accounts and access

**The first super admin** is created on the server (see [Deployment § 6](05-deployment.md#6-first-administrator)). Nobody can become an administrator by registering: the registration forms create only members, vendors and service partners, and any role sent with them is ignored.

**Adding staff (super admin only).**

1. Open **Staff and access** and choose **Add staff member**.
2. Enter the name, work email and an employee code.
3. Tick the sections they need, or start from a role preset and adjust it.
4. The new staff member receives an email. They open the sign-in page, choose **Forgot password**, and set their own password with the code sent to that address. No password is ever sent to them.

**Changing access.** Use **Access** on the staff row. A reason is required, and it is recorded in the audit log together with the before and after lists. The change applies to the staff member's next request; they do not need to sign out.

**Deactivating.** Use **Deactivate** on the staff row. It signs them out everywhere. Nobody can change their own access, and super admin accounts are managed only from the server.

| Permission | Section |
|---|---|
| Customer management | Members: details, suspension, membership grants (granting also needs Memberships) |
| Profile moderation & verification | Profile, photo and document queues; reports |
| Vendor management | Vendor review, documents, tier, commission, featuring, capacity |
| Dealer management | Service-partner review and settings |
| Marketplace & categories | Service and product listings, categories, reviews |
| Enquiries, quotations & bookings | Booking oversight, staff cancellation |
| Payments, refunds & invoices | Payment list, refunds, commissions, webhook log, other people's invoices |
| Membership plans & subscriptions | Plan editor, subscriptions, grants and cancellations |
| Content management (CMS) | Website pages in English and Tamil, FAQs, success stories |
| Reports & exports | Reports with CSV, Excel and PDF downloads |
| Support tickets | Tickets and contact-form messages |
| System configuration | Settings |
| Audit logs | The audit log |
| Wedding-completion gifts | Gift catalogue and dispatches |

Presets:

- **HR / Full Admin**: every permission. Managing staff still needs a super admin.
- **User Management**: Customer management, Profile moderation & verification, Support tickets.
- **Vendor Management**: Vendor management, Marketplace & categories, Enquiries, quotations & bookings.
- **Dealer Management**: Dealer management, Marketplace & categories.
- **Moderator**: Profile moderation & verification, Customer management.

## Daily work

**Moderation.** Submitted profiles wait in **Moderation → Profiles** until someone approves them, requests changes or rejects them. Requesting changes or rejecting needs a note, which the member sees.

- Approve a photo if it is a genuine, appropriate photo of the member. Never judge appearance, complexion or any personal characteristic.
- Accepting an identity document gives the profile its "Verified" badge, which means only that staff checked the document. Education and income documents are recorded as checked but do not add the badge.
- Reports from members go to **Moderation → Reports**. Start a review, then record the action taken (with an option to suspend) or dismiss the report with a reason.

**Vendors and service partners.** A business can be submitted only after its checklist is complete: a description of at least 40 characters, a category, a logo and one document. Review it in **Vendors** or **Service partners**:

- Accept or reject each document. An accepted document gives the business its "Verified" badge.
- Approve the business, request changes, reject it, suspend it, or reinstate it. Requesting changes, rejecting and suspending need a reason, which the owner sees.
- **Settings** on the same page holds the tier, the commission percentage, featuring, and (for vendors) how many events they take per day. A reason is required.

A listing is shown to members only when both the listing and its business are approved. Approve services and products in **Marketplace → Listings**.

**Bookings.** **Bookings** shows every booking with its full history.

- Staff can cancel a booking with a reason. A paid booking moves to refund pending.
- Staff with the payments permission then refund from the booking or from **Payments**. A full refund closes the booking as refunded.
- **Close without refund** is for refunds handled outside the platform; the reason is recorded.

**Memberships.** Edit plans in **Memberships → Plans**. A price change affects only new purchases. A change to a plan's limits or features applies at once to everyone on that plan. To activate a plan paid for outside the website, open the member in **Customers** and use **Grant membership**. A reason is required, such as the receipt number, and it goes to the audit log.

**Payments.**

- Payment records are created and updated only from Razorpay; the browser cannot mark anything paid.
- Refunds go back to Razorpay and are limited to what is left of the payment.
- Commissions move from pending to approved to paid, with an optional payout reference. They can be cancelled.

**Content.** Edit website pages in **Website content** in English and Tamil. A Tamil field left empty shows the English text. Saving a section clears its "Check before launch" flag and publishes it if the page is published. A success story can be published only after the couple's consent is recorded, and its photo can be added only then.

**Support.** Reply to tickets, or add internal notes the member does not see. Set the status and priority, and assign tickets to yourself. Contact-form messages are listed separately.

**Reports.** Choose a report (registrations, subscriptions, payments, bookings, businesses or commissions), a date range and a status. Preview it, or download it as CSV, Excel or PDF. Every download is recorded in the audit log.

**Audit log.** Staff decisions, setting changes, reads of private member records, grants, refunds and exports are all recorded, with who, when, the reason and the IP address. Nobody can edit or delete an entry from the app.

## Launch checklist

- [ ] **Settings → Billing and tax:** set the legal name, GSTIN and address shown on invoices, the GST rate, and whether listed prices include GST.
- [ ] **Settings → Contact details shown on the website:** set the support email, phone, WhatsApp and address shown on the site, and the service cities.
- [ ] **Memberships → Plans:** check every plan flagged "Check before launch". The prices and listed features came from the reference site. The limits the reference did not state are starting values only: interests per day, contact views, and the Free plan's quotas.
- [ ] **Website content:** review every section flagged for review, especially the terms, privacy policy, refund policy and contact page. Flagged sections stay hidden until saved.
- [ ] **Website content → FAQs:** check the answers; flagged answers are hidden.
- [ ] **Marketplace → Categories:** check names, Tamil names and descriptions.
- [ ] **Payments:** make a test-mode Razorpay payment end to end before switching to live keys (see [Deployment § 5](05-deployment.md#5-razorpay)).
- [ ] **Staff:** create staff accounts with the least access each person needs.
