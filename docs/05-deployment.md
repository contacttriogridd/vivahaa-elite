# Deployment

The application is two Node.js processes and one PostgreSQL database:

| Process | Build | Start | Default port |
|---|---|---|---|
| API (NestJS) | `npm run build -w apps/api` | `npm run start -w apps/api` (`node dist/main.js`) | `PORT`, 4000 |
| Web (Next.js) | `npm run build -w apps/web` | `npm run start -w apps/web` (`next start`) | 3000 |

`npm run build` at the root builds `packages/shared`, the API and the web app, in that order.

## 1. Requirements

- Node.js 20.11 or newer.
- PostgreSQL 16 or newer, installed natively or as a managed service. Development used PostgreSQL 17.
- An SMTP provider. Production refuses to start without one, because email codes are how people sign in and reset passwords.
- For production: HTTPS in front of both processes, and S3-compatible object storage or a persistent disk for uploads.

Docker is optional. `docker-compose.yml` only provides PostgreSQL, Mailpit and ClamAV for local development.

## 2. Database

```sql
CREATE ROLE vivahaa LOGIN PASSWORD '…';
CREATE DATABASE vivahaa OWNER vivahaa;
```

```bash
npm run prisma:deploy -w apps/api   # applies migrations in apps/api/prisma/migrations
npm run db:seed                     # reference data; safe to re-run, admin edits are kept
```

The seed creates categories, membership plans, CMS page skeletons, FAQs and settings. It creates no members, vendors, reviews or testimonials. Re-running it adds whatever is missing and leaves existing rows unchanged.

Back up the database daily and keep point-in-time recovery if your host offers it. The `Payment`, `Invoice`, `Refund`, `Transaction` and `AdminAuditLog` tables are the financial and legal record.

## 3. Configuration

Copy [.env.example](../.env.example): the API section goes to `apps/api/.env` (or the host's secret store), the web section to `apps/web/.env.local`. Never commit either file.

The API checks its configuration at boot. In production it refuses to start if any of these is true:

- `SMTP_HOST` is missing.
- `COOKIE_SECURE` is not `true`.
- A secret still has its template value.
- `STORAGE_DRIVER=s3` is set without `S3_BUCKET`.
- `DEV_MAIL_DIR` is set; it is refused in both staging and production.

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `WEB_ORIGIN` | The public site, e.g. `https://vivahaa.example` (comma-separate extra origins) |
| `API_ORIGIN` | The public API origin, e.g. `https://api.vivahaa.example`. Browsers connect here for Socket.IO and signed file links. |
| `DATABASE_URL` | The production database. Use `sslmode=require` for a managed service. |
| `JWT_ACCESS_SECRET`, `FILE_URL_SECRET`, `WS_TOKEN_SECRET` | Three different random values, 48+ bytes each |
| `COOKIE_SECURE` | `true` |
| `COOKIE_DOMAIN` | Leave empty unless the site and API share a parent domain that needs it |
| `SMTP_*`, `MAIL_FROM` | Your mail provider. `MAIL_FROM` must be a sender the provider has verified. |
| `STORAGE_DRIVER` | `s3` with `S3_*`, or `local` with `STORAGE_LOCAL_DIR` on a persistent, backed-up disk |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | From the Razorpay dashboard. Empty means online payment is switched off; nothing is ever simulated. |
| `GOOGLE_CLIENT_ID` (API) and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (web) | The same OAuth web client id. Empty hides "Continue with Google". |
| `MSG91_*` | Phone OTP and SMS. Empty hides phone sign-in. |
| `WHATSAPP_*` | WhatsApp notifications. Empty switches them off. |
| `CLAMAV_HOST`, `CLAMAV_PORT` | A clamd server for scanning uploaded documents. Without one, documents stay "scan pending" for a manual check. |
| `HOROSCOPE_SERVICE_URL` | Not bundled. Leave empty; matching uses stated nakshatra and rasi only. |

Web (`apps/web/.env.local`, read at build time for `NEXT_PUBLIC_*`):

| Variable | Value |
|---|---|
| `API_INTERNAL_URL` | How the web server reaches the API, e.g. `http://127.0.0.1:4000` on the same host |
| `NEXT_PUBLIC_API_ORIGIN` | Same as the API's `API_ORIGIN` |
| `NEXT_PUBLIC_SITE_URL` | Same as `WEB_ORIGIN`; used for canonical URLs, the sitemap and social cards |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Same as `RAZORPAY_KEY_ID` (the key id is public; the secret is not) |

## 4. Network layout

```
https://vivahaa.example      → Next.js :3000   (also forwards /api/v1/* to API_INTERNAL_URL)
https://api.vivahaa.example  → NestJS  :4000   (Socket.IO, signed file links, Razorpay webhook)
```

- Terminate TLS at a reverse proxy such as nginx, Caddy or a load balancer. Forward the `Upgrade` and `Connection` headers so Socket.IO can use WebSockets.
- The API trusts one proxy hop (`trust proxy = 1`) for client IPs, which rate limiting and the audit log use. If there are more hops, change this in `apps/api/src/app.setup.ts`.
- Set the request body limit on the proxy to at least 12 MB, because uploads may be up to 10 MB.

**Run one API instance.** Background jobs run inside the API process:

- notification delivery every 10 seconds;
- subscription expiry and renewal reminders every 15 minutes;
- booking holds and expiries every 30 minutes;
- account erasure every hour.

These jobs guard against overlapping runs within one process, but not across processes, and Socket.IO events are delivered within one process. To run more instances, set `DISABLE_BACKGROUND_JOBS=true` on all but one, and add a Socket.IO adapter such as Redis first. No adapter is included.

## 5. Razorpay

1. In the Razorpay dashboard, create API keys (test mode first). Put them in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`, and the key id in `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
2. Add a webhook to `https://api.vivahaa.example/api/v1/payments/webhooks/razorpay` with a secret, and put the secret in `RAZORPAY_WEBHOOK_SECRET`. Subscribe to `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`.
3. In **Admin → Settings**, set the legal name, GSTIN and address for invoices, and say whether listed prices include GST. Without a GSTIN, no GST is added or shown.
4. Make one small test-mode payment end to end. Check that the plan activates, an invoice is issued, and the webhook shows as processed under **Admin → Payments → Webhooks**.

## 6. First administrator

On the server, with the production environment loaded:

```bash
SUPER_ADMIN_PASSWORD='…' npm run admin:create -w apps/api -- --email owner@your-domain --name "Owner Name"
```

Unset the variable afterwards. Without it, the account is created with no password, and the owner sets one through "Forgot password" on the sign-in page. `--promote` upgrades an existing account. Further staff are added in **Admin → Staff and access**; see [the admin guide](06-admin-guide.md).

## 7. Health and monitoring

- `GET /api/v1/health/live` checks only that the process is up. Use it for the liveness probe.
- `GET /api/v1/health` also checks the database. Use it for readiness.
- Logs go to stdout. Errors carry the `requestId` that is also returned to the client, so a user's error report can be matched to a log line.
- Watch **Admin → Payments → Webhooks** for events that failed to process.
- Watch the `NotificationDelivery` table for rows with status `FAILED`, which means all retries were used up. There is no admin screen for this yet.

## 8. Updating

```bash
git pull && npm ci && npm run build
npm run prisma:deploy -w apps/api
# restart the API, then the web app
```

Read any new migration in `apps/api/prisma/migrations` before applying it to production.
