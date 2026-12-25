# API

Base URL: `{API_ORIGIN}/api/v1`. The web app reaches the API through the same origin: Next.js forwards `/api/v1/*` to `API_INTERNAL_URL`, so the auth cookies stay first-party. Outside production, interactive OpenAPI docs with request schemas are served at `{API_ORIGIN}/api/docs`.

## Conventions

**Authentication.** Signing in sets two cookies:

- `ve_at`: an `HttpOnly` access token that lasts 15 minutes.
- `ve_rt`: a rotating refresh token. The client calls `POST /auth/refresh` when it receives a 401.

Routes marked *Public* need no session. Every other route needs one.

**CSRF.** Every request that changes data (POST, PUT, PATCH, DELETE) must send an `x-csrf-token` header equal to the `ve_csrf` cookie, which `GET /auth/csrf` sets. Signed webhooks are the only exception.

**Who can call a route.** Each route below lists the roles allowed. Two rules hold throughout:

- "Staff with `X`" means a STAFF account holding permission `X`. A SUPER_ADMIN passes every permission check.
- Access to a record is also checked in the service. A member, vendor or dealer can read only their own records. Someone else's record usually returns 404 rather than 403, so its existence is not revealed.

**Validation.** Request bodies and query strings are validated with the zod schemas in `packages/shared`, which the web forms also use.

**Errors.** Every error has the same shape:

```json
{ "statusCode": 400, "error": "Bad Request", "message": "Please correct the highlighted fields",
  "code": "OPTIONAL_MACHINE_CODE", "fieldErrors": { "email": "Enter a valid email" }, "requestId": "…" }
```

Codes the client can rely on:

| Code | Meaning |
|---|---|
| `UNAUTHENTICATED` | Not signed in |
| `FORBIDDEN_ROLE`, `FORBIDDEN_PERMISSION` | Wrong role, or a staff permission is missing |
| `EMAIL_NOT_VERIFIED` | The email address must be verified first |
| `PAYMENTS_NOT_CONFIGURED` (503) | Razorpay keys are not set; nothing was charged or recorded |
| `PAYMENT_SIGNATURE_INVALID`, `PAYMENT_MISMATCH`, `PAYMENT_FAILED` | Checkout verification refused |
| `DATE_UNAVAILABLE` (409) | The vendor is fully booked or unavailable on that date |
| `BUSINESS_INCOMPLETE` | A business submitted for review before its checklist was complete |

**Pagination.** List routes take `page` (from 1), `pageSize` (1–100, default 20), and usually `q` and `status`. They return:

```json
{ "items": [], "total": 0, "page": 1, "pageSize": 20, "totalPages": 1 }
```

**Money and dates.** Amounts are whole rupees. Calendar dates are `YYYY-MM-DD`, and timestamps are ISO 8601 in UTC.

**Rate limits.** Each IP is limited to `RATE_LIMIT_PER_MINUTE` requests a minute (default 120). Sign-in, registration and OTP routes have tighter limits. Limits are off only when `NODE_ENV=test`.

**Files.** Uploads are `multipart/form-data` with a `file` field and a 10 MB limit.

- The file type is checked from its contents, not its name. Images are re-encoded, which removes EXIF data.
- Private files are returned as signed links to `GET /files/:id` that expire.
- `GET /files/public/:id` serves only files marked public, such as business logos and approved CMS images.

## Real-time events

The client fetches `GET /auth/ws-token` (valid for 60 seconds) and connects to Socket.IO at `API_ORIGIN` with `{ auth: { token } }`. Each socket joins its own user room. The server emits:

| Event | When |
|---|---|
| `message:new` | A message arrives in one of the user's conversations |
| `message:read` | The other person has read up to a message |
| `message:deleted` | A message was withdrawn |
| `typing` | The other person is typing (the client emits `typing` too) |
| `notification` | A new in-app notification |

## Payments

1. The client calls `POST /memberships/checkout`, `POST /bookings/:id/pay` or `POST /orders/:id/pay`. The server creates a Razorpay order for the amount it calculates and returns the order id and key id.
2. After Razorpay Checkout, the client sends the three `razorpay_*` fields to `POST /payments/verify`. The server checks the HMAC signature, fetches the payment from Razorpay, compares the order, amount and currency, captures it if needed, and only then activates the plan or advances the booking.
3. `POST /payments/webhooks/razorpay` does the same from signed webhooks (`payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`). Each event is stored by its id, so a repeat has no effect. Point the Razorpay dashboard webhook at this URL, using `RAZORPAY_WEBHOOK_SECRET`.

A browser message that says a payment succeeded is never enough to activate anything.

## Routes

### Authentication and sessions

| Method | Path | Who can call it |
|---|---|---|
| GET | `/auth/csrf` | Public |
| POST | `/auth/google` | Public |
| POST | `/auth/login` | Public |
| POST | `/auth/logout` | Public |
| GET | `/auth/me` | Any signed-in user |
| GET | `/auth/options` | Public |
| POST | `/auth/otp/request` | Public |
| POST | `/auth/otp/verify` | Public |
| POST | `/auth/password/change` | Any signed-in user |
| POST | `/auth/password/forgot` | Public |
| POST | `/auth/password/reset` | Public |
| POST | `/auth/phone/otp/request` | Public |
| POST | `/auth/phone/otp/verify` | Public |
| POST | `/auth/refresh` | Public |
| POST | `/auth/register/customer` | Public |
| POST | `/auth/register/dealer` | Public |
| POST | `/auth/register/vendor` | Public |
| GET | `/auth/sessions` | Any signed-in user |
| DELETE | `/auth/sessions/:id` | Any signed-in user |
| GET | `/auth/ws-token` | Any signed-in user |

### Public content and health

| Method | Path | Who can call it |
|---|---|---|
| POST | `/cms/contact` | Public |
| GET | `/cms/faqs` | Public |
| GET | `/cms/pages/:slug` | Public |
| GET | `/cms/site` | Public |
| GET | `/cms/testimonials` | Public |
| GET | `/files/:id` | Public |
| GET | `/files/public/:id` | Public |
| GET | `/health` | Public |
| GET | `/health/live` | Public |
| GET | `/marketplace/businesses` | Public |
| GET | `/marketplace/businesses/:slug` | Public |
| GET | `/marketplace/businesses/:slug/availability` | Public |
| GET | `/marketplace/categories` | Public |
| GET | `/marketplace/categories/:slug` | Public |
| GET | `/memberships/plans` | Public |

### Member: profile, matching and privacy

| Method | Path | Who can call it |
|---|---|---|
| GET | `/account/consents` | Member, Vendor, Dealer |
| PUT | `/account/consents/marketing` | Member, Vendor, Dealer |
| GET | `/account/data-export` | Member, Vendor, Dealer |
| POST | `/account/deactivate` | Member, Vendor, Dealer |
| POST | `/account/deletion` | Member, Vendor, Dealer |
| POST | `/account/deletion/cancel` | Member, Vendor, Dealer |
| GET | `/blocks` | Member |
| POST | `/blocks/:profileId` | Member |
| DELETE | `/blocks/:profileId` | Member |
| POST | `/interests` | Member |
| POST | `/interests/:id/accept` | Member |
| POST | `/interests/:id/decline` | Member |
| POST | `/interests/:id/withdraw` | Member |
| GET | `/interests/counts` | Member |
| GET | `/interests/received` | Member |
| GET | `/interests/sent` | Member |
| GET | `/matches/:id/compatibility` | Member |
| GET | `/matches/:id/porutham` | Member |
| GET | `/matches/active` | Member |
| GET | `/matches/latest` | Member |
| GET | `/matches/nearby` | Member |
| POST | `/matches/recommendations/:id/dismiss` | Member |
| GET | `/matches/recommended` | Member |
| GET | `/matches/saved-searches` | Member |
| POST | `/matches/saved-searches` | Member |
| DELETE | `/matches/saved-searches/:id` | Member |
| GET | `/matches/search` | Member |
| GET | `/matches/verified` | Member |
| GET | `/profiles/:id` | Member |
| GET | `/profiles/:id/biodata.pdf` | Member |
| POST | `/profiles/:id/contact` | Member |
| POST | `/profiles/:id/report` | Member |
| GET | `/profiles/me` | Member |
| GET | `/profiles/me/biodata.pdf` | Member |
| POST | `/profiles/me/horoscope-document` | Member |
| POST | `/profiles/me/photos` | Member |
| DELETE | `/profiles/me/photos/:id` | Member |
| PATCH | `/profiles/me/photos/:id/primary` | Member |
| GET | `/profiles/me/privacy` | Member |
| PUT | `/profiles/me/privacy` | Member |
| PUT | `/profiles/me/sections/:section` | Member |
| POST | `/profiles/me/submit` | Member |
| POST | `/profiles/me/verifications` | Member |
| GET | `/profiles/me/viewers` | Member |
| POST | `/profiles/me/visibility` | Member |
| GET | `/shortlist` | Member |
| POST | `/shortlist/:profileId` | Member |
| DELETE | `/shortlist/:profileId` | Member |

### Member: messaging, membership and planner

| Method | Path | Who can call it |
|---|---|---|
| GET | `/conversations` | Member |
| POST | `/conversations` | Member |
| GET | `/conversations/:id/messages` | Member |
| POST | `/conversations/:id/messages` | Member |
| POST | `/conversations/:id/read` | Member |
| DELETE | `/conversations/messages/:messageId` | Member |
| POST | `/memberships/checkout` | Member |
| GET | `/memberships/me` | Member |
| GET | `/planner` | Member |
| PUT | `/planner` | Member |
| PUT | `/planner/categories` | Member |
| POST | `/planner/checklist` | Member |
| PATCH | `/planner/checklist/:id` | Member |
| DELETE | `/planner/checklist/:id` | Member |
| POST | `/planner/checklist/suggested` | Member |
| POST | `/planner/vendors` | Member |
| DELETE | `/planner/vendors/:businessId` | Member |

### Marketplace workflow (enquiries, quotations, bookings, orders, reviews)

| Method | Path | Who can call it |
|---|---|---|
| GET | `/bookings` | Member, Vendor, Dealer |
| GET | `/bookings/:id` | Member, Vendor, Dealer |
| POST | `/bookings/:id/cancel` | Member, Vendor |
| POST | `/bookings/:id/complete` | Vendor |
| POST | `/bookings/:id/confirm-offline` | Vendor |
| POST | `/bookings/:id/pay` | Member |
| POST | `/bookings/:id/start` | Vendor |
| GET | `/enquiries` | Member, Vendor, Dealer |
| POST | `/enquiries` | Member |
| GET | `/enquiries/:id` | Member, Vendor, Dealer |
| POST | `/enquiries/:id/close` | Member |
| POST | `/enquiries/:id/decline` | Vendor, Dealer |
| POST | `/enquiries/:id/messages` | Member, Vendor, Dealer |
| GET | `/orders` | Member, Dealer |
| GET | `/orders/:id` | Member, Dealer |
| POST | `/orders/:id/pay` | Member |
| PATCH | `/orders/:id/status` | Member, Dealer |
| POST | `/quotations` | Vendor, Dealer |
| GET | `/quotations/:id` | Member, Vendor, Dealer |
| PUT | `/quotations/:id` | Vendor, Dealer |
| DELETE | `/quotations/:id` | Vendor, Dealer |
| POST | `/quotations/:id/accept` | Member |
| GET | `/quotations/:id/pdf` | Member, Vendor, Dealer |
| POST | `/quotations/:id/reject` | Member |
| POST | `/quotations/:id/request-revision` | Member |
| POST | `/quotations/:id/send` | Vendor, Dealer |
| POST | `/reviews` | Member |

### Business portal (vendors and service partners)

| Method | Path | Who can call it |
|---|---|---|
| GET | `/business/me` | Vendor, Dealer |
| PUT | `/business/me` | Vendor, Dealer |
| GET | `/business/me/analytics` | Vendor, Dealer |
| GET | `/business/me/availability` | Vendor, Dealer |
| PUT | `/business/me/availability` | Vendor, Dealer |
| POST | `/business/me/cover` | Vendor, Dealer |
| GET | `/business/me/images` | Vendor, Dealer |
| POST | `/business/me/images` | Vendor, Dealer |
| DELETE | `/business/me/images/:id` | Vendor, Dealer |
| POST | `/business/me/logo` | Vendor, Dealer |
| POST | `/business/me/packages` | Vendor, Dealer |
| PATCH | `/business/me/packages/:id` | Vendor, Dealer |
| DELETE | `/business/me/packages/:id` | Vendor, Dealer |
| GET | `/business/me/products` | Vendor, Dealer |
| POST | `/business/me/products` | Vendor, Dealer |
| PATCH | `/business/me/products/:id` | Vendor, Dealer |
| DELETE | `/business/me/products/:id` | Vendor, Dealer |
| POST | `/business/me/products/:id/image` | Vendor, Dealer |
| POST | `/business/me/products/:id/stock` | Vendor, Dealer |
| GET | `/business/me/reviews` | Vendor, Dealer |
| POST | `/business/me/reviews/:id/reply` | Vendor, Dealer |
| GET | `/business/me/services` | Vendor, Dealer |
| POST | `/business/me/services` | Vendor, Dealer |
| PATCH | `/business/me/services/:id` | Vendor, Dealer |
| DELETE | `/business/me/services/:id` | Vendor, Dealer |
| POST | `/business/me/submit` | Vendor, Dealer |
| POST | `/business/me/verifications` | Vendor, Dealer |
| GET | `/dealer/commissions` | Dealer |
| GET | `/dealer/members` | Dealer |
| GET | `/dealer/members/:userId` | Dealer |
| GET | `/dealer/members/:userId/candidates` | Dealer |
| POST | `/dealer/members/:userId/reminders` | Dealer |
| POST | `/dealer/members/:userId/suggestions` | Dealer |
| GET | `/dealer/overview` | Dealer |

### Payments, notifications and support

| Method | Path | Who can call it |
|---|---|---|
| GET | `/notifications` | Any signed-in user |
| PATCH | `/notifications/:id/read` | Any signed-in user |
| GET | `/notifications/preferences` | Any signed-in user |
| PUT | `/notifications/preferences` | Any signed-in user |
| POST | `/notifications/read-all` | Any signed-in user |
| GET | `/payments/:id/invoice.pdf` | Any signed-in user |
| GET | `/payments/me` | Any signed-in user |
| POST | `/payments/verify` | Any signed-in user |
| POST | `/payments/webhooks/razorpay` | Public |
| GET | `/support/tickets` | Member, Vendor, Dealer |
| POST | `/support/tickets` | Member, Vendor, Dealer |
| GET | `/support/tickets/:id` | Member, Vendor, Dealer |
| POST | `/support/tickets/:id/close` | Member, Vendor, Dealer |
| POST | `/support/tickets/:id/messages` | Member, Vendor, Dealer |

### Administration

| Method | Path | Who can call it |
|---|---|---|
| GET | `/admin/audit` | Staff with `AUDIT` |
| GET | `/admin/bookings` | Staff with `BOOKINGS` |
| GET | `/admin/bookings/:id` | Staff with `BOOKINGS` |
| POST | `/admin/bookings/:id/cancel` | Staff with `BOOKINGS` |
| POST | `/admin/bookings/:id/close-refund` | Staff with `BOOKINGS` |
| GET | `/admin/cms/faqs` | Staff with `CONTENT` |
| POST | `/admin/cms/faqs` | Staff with `CONTENT` |
| PATCH | `/admin/cms/faqs/:id` | Staff with `CONTENT` |
| DELETE | `/admin/cms/faqs/:id` | Staff with `CONTENT` |
| POST | `/admin/cms/images` | Staff with `CONTENT` |
| GET | `/admin/cms/pages` | Staff with `CONTENT` |
| POST | `/admin/cms/pages` | Staff with `CONTENT` |
| GET | `/admin/cms/pages/:id` | Staff with `CONTENT` |
| PATCH | `/admin/cms/pages/:id` | Staff with `CONTENT` |
| DELETE | `/admin/cms/pages/:id` | Staff with `CONTENT` |
| PUT | `/admin/cms/pages/:id/sections/:key` | Staff with `CONTENT` |
| DELETE | `/admin/cms/pages/:id/sections/:key` | Staff with `CONTENT` |
| GET | `/admin/cms/testimonials` | Staff with `CONTENT` |
| POST | `/admin/cms/testimonials` | Staff with `CONTENT` |
| PATCH | `/admin/cms/testimonials/:id` | Staff with `CONTENT` |
| DELETE | `/admin/cms/testimonials/:id` | Staff with `CONTENT` |
| POST | `/admin/cms/testimonials/:id/photo` | Staff with `CONTENT` |
| GET | `/admin/customers` | Staff with `CUSTOMERS` |
| GET | `/admin/customers/:id` | Staff with `CUSTOMERS` |
| POST | `/admin/customers/:id/activate` | Staff with `CUSTOMERS` |
| POST | `/admin/customers/:id/suspend` | Staff with `CUSTOMERS` |
| GET | `/admin/dealers` | Staff with `DEALERS` |
| GET | `/admin/dealers/:id` | Staff with `DEALERS` |
| POST | `/admin/dealers/:id/decision` | Staff with `DEALERS` |
| PATCH | `/admin/dealers/:id/settings` | Staff with `DEALERS` |
| POST | `/admin/dealers/verifications/:id/decision` | Staff with `DEALERS` |
| GET | `/admin/gifts` | Staff with `GIFTS` |
| POST | `/admin/gifts` | Staff with `GIFTS` |
| PATCH | `/admin/gifts/:id` | Staff with `GIFTS` |
| GET | `/admin/gifts/dispatches` | Staff with `GIFTS` |
| POST | `/admin/gifts/dispatches` | Staff with `GIFTS` |
| PATCH | `/admin/gifts/dispatches/:id` | Staff with `GIFTS` |
| GET | `/admin/marketplace/categories` | Staff with `MARKETPLACE` |
| POST | `/admin/marketplace/categories` | Staff with `MARKETPLACE` |
| PATCH | `/admin/marketplace/categories/:id` | Staff with `MARKETPLACE` |
| DELETE | `/admin/marketplace/categories/:id` | Staff with `MARKETPLACE` |
| GET | `/admin/marketplace/listings` | Staff with `MARKETPLACE` |
| POST | `/admin/marketplace/listings/:kind/:id/decision` | Staff with `MARKETPLACE` |
| GET | `/admin/marketplace/reviews` | Staff with `MARKETPLACE` |
| PATCH | `/admin/marketplace/reviews/:id` | Staff with `MARKETPLACE` |
| GET | `/admin/memberships/plans` | Staff with `MEMBERSHIPS` |
| POST | `/admin/memberships/plans` | Staff with `MEMBERSHIPS` |
| PATCH | `/admin/memberships/plans/:id` | Staff with `MEMBERSHIPS` |
| GET | `/admin/memberships/subscriptions` | Staff with `MEMBERSHIPS` |
| POST | `/admin/memberships/subscriptions/:id/cancel` | Staff with `MEMBERSHIPS` |
| POST | `/admin/memberships/subscriptions/grant` | Staff with `MEMBERSHIPS` |
| GET | `/admin/moderation/photos` | Staff with `PROFILE_MODERATION` |
| POST | `/admin/moderation/photos/:id/decision` | Staff with `PROFILE_MODERATION` |
| GET | `/admin/moderation/profiles` | Staff with `PROFILE_MODERATION` |
| GET | `/admin/moderation/profiles/:id` | Staff with `PROFILE_MODERATION` |
| POST | `/admin/moderation/profiles/:id/decision` | Staff with `PROFILE_MODERATION` |
| GET | `/admin/moderation/queue` | Staff with `PROFILE_MODERATION` |
| GET | `/admin/moderation/reports` | Staff with `PROFILE_MODERATION` |
| POST | `/admin/moderation/reports/:id/decision` | Staff with `PROFILE_MODERATION` |
| GET | `/admin/moderation/verifications` | Staff with `PROFILE_MODERATION` |
| POST | `/admin/moderation/verifications/:id/decision` | Staff with `PROFILE_MODERATION` |
| GET | `/admin/overview` | Staff |
| GET | `/admin/payments` | Staff with `PAYMENTS` |
| POST | `/admin/payments/:id/refunds` | Staff with `PAYMENTS` |
| GET | `/admin/payments/commissions` | Staff with `PAYMENTS` |
| PATCH | `/admin/payments/commissions/:id` | Staff with `PAYMENTS` |
| GET | `/admin/payments/webhooks` | Staff with `PAYMENTS` |
| GET | `/admin/reports` | Staff with `REPORTS` |
| GET | `/admin/reports/:type` | Staff with `REPORTS` |
| GET | `/admin/settings` | Staff with `SETTINGS` |
| PUT | `/admin/settings/:key` | Staff with `SETTINGS` |
| GET | `/admin/staff` | Super admin only |
| POST | `/admin/staff` | Super admin only |
| POST | `/admin/staff/:id/activate` | Super admin only |
| POST | `/admin/staff/:id/deactivate` | Super admin only |
| PUT | `/admin/staff/:id/permissions` | Super admin only |
| GET | `/admin/support/contact-messages` | Staff with `SUPPORT` |
| PATCH | `/admin/support/contact-messages/:id` | Staff with `SUPPORT` |
| GET | `/admin/support/tickets` | Staff with `SUPPORT` |
| GET | `/admin/support/tickets/:id` | Staff with `SUPPORT` |
| PATCH | `/admin/support/tickets/:id` | Staff with `SUPPORT` |
| POST | `/admin/support/tickets/:id/messages` | Staff with `SUPPORT` |
| GET | `/admin/vendors` | Staff with `VENDORS` |
| GET | `/admin/vendors/:id` | Staff with `VENDORS` |
| POST | `/admin/vendors/:id/decision` | Staff with `VENDORS` |
| PATCH | `/admin/vendors/:id/settings` | Staff with `VENDORS` |
| POST | `/admin/vendors/verifications/:id/decision` | Staff with `VENDORS` |
