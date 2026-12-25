# Known limitations

What is not finished, what depends on outside accounts, and what has not been verified. Read this before a launch.

## Needs outside accounts (built, not proven against the real service)

Each of these is implemented and switches itself off cleanly when its keys are absent. None has been exercised against the real provider in this repository's tests.

| Integration | What has been tested | What is still needed |
|---|---|---|
| Razorpay | The API suite runs the full payment flow against a fake client that signs requests exactly as Razorpay does: checkout verification, provider lookup, signed webhooks, replay protection, invoice and refund. The browser suite checks that nothing activates without the server. | A test-mode payment against real Razorpay, then live keys ([Deployment § 5](05-deployment.md#5-razorpay)) |
| SMTP email | In tests, emails are written to a folder and the codes are read back from it | A production SMTP provider and a verified sender |
| Google sign-in | Server-side ID-token verification is implemented; the button hides when no client id is set | A Google OAuth client and a real sign-in |
| Phone OTP and SMS (MSG91) | Implemented; hidden when no key is set | An MSG91 account with approved DLT templates |
| WhatsApp notifications | Implemented; off when not configured | A WhatsApp Business account and an approved template |
| S3 storage | Implemented behind `STORAGE_DRIVER=s3`; tests use local storage | A bucket and credentials |
| ClamAV document scanning | Implemented; without it, documents stay "scan pending" and staff check them manually | A clamd server |

## Not built

- **Horoscope charts.** There is no chart or ephemeris service in the repository. Porutham matching uses only the nakshatra and rasi members state themselves, and nothing is estimated. `HOROSCOPE_SERVICE_URL` is a placeholder.
- **Automatic refund policy.** When a paid booking is cancelled, it moves to refund pending. Staff then decide the amount and refund it, or close it without a refund. No refund schedule is calculated automatically.
- **Staff directory for support.** Tickets can be assigned only to oneself, because there is no staff list for staff who are not super admins.
- **Notification delivery screen.** Failed email and SMS deliveries are visible only in the `NotificationDelivery` table.
- **Compatibility cache.** The `CompatibilityResult` table exists but is not used; scores are computed on request.

## Language coverage

English and Tamil are both supported. Tamil covers:

- the public pages, header and footer;
- sign-in and registration;
- the portal menus;
- website content entered in Tamil through the CMS.

Most screens inside the member, vendor, service-partner and admin portals, and the public vendor profile page, are in English only. Translating them means moving their text into `apps/web/src/lib/i18n/en.ts` and `ta.ts`, and the Tamil should be reviewed by a native speaker.

## Scale and operations

- **One API instance.** Background jobs and Socket.IO events are coordinated within one process. Running several API instances needs a Socket.IO adapter (for example Redis), and background jobs must run on only one instance (see [Deployment § 4](05-deployment.md#4-network-layout)).
- **No load or performance testing** has been done.
- **No formal accessibility audit** has been done. The UI uses semantic HTML, labelled form fields, dialogs and live regions, and respects reduced motion, but it has not been tested with screen readers.

## Content that needs a person

- **Seeded content flagged "Check before launch".** This includes legal pages, contact details, FAQ answers and the plan limits the reference site did not state. Website sections and FAQ answers stay hidden until reviewed. Plans are visible from the start, so review them first.
- **Testimonials.** There are no testimonials or reviews. They appear only when real couples consent, or after real completed bookings.
- **Legal text.** The terms, privacy policy (including the DPDP Act consent and rights wording) and refund policy should be reviewed by a lawyer before launch.
