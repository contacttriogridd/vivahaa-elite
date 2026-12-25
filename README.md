# Vivahaa Elite

A matrimony and wedding-services platform for Tamil families, in English and Tamil. One codebase serves five kinds of user:

| Role | Portal | What they do |
|---|---|---|
| Member (customer) | `/customer` | Build a profile, get explained matches, send interests, chat, buy a membership, find vendors, get quotations, book and plan the wedding |
| Vendor | `/vendor` | Business profile, services and packages, portfolio, availability, enquiries, quotations (PDF), bookings, reviews |
| Service partner (dealer) | `/dealer` | Business profile, products and stock, orders, members referred with their partner code, commissions |
| Staff | `/admin` | Only the sections a super admin has granted them |
| Super admin | `/admin` | Everything, including staff access, settings and the audit log |

Nobody can choose an admin role when registering. The first super admin is created on the server with a script, and only a super admin can add staff.

## Stack

- **Web:** Next.js 15 (App Router), React 19 and Tailwind CSS 4. The sign-in page has a scroll-driven 3D mandap built with React Three Fiber, with an illustrated fallback.
- **API:** NestJS 11 with REST under `/api/v1`, Socket.IO for live messages and notifications, and OpenAPI docs at `/api/docs` outside production.
- **Database:** PostgreSQL 16 or newer (developed on 17), accessed through Prisma 6.
- **Shared:** `packages/shared` holds the zod schemas, option lists and taxonomy that both the API and the web forms use.
- **Payments:** Razorpay Orders, checkout signature and signed webhooks. A plan or booking is activated only after the server has verified the payment.

## Run it locally (without Docker)

You need Node 20.11 or newer and a local PostgreSQL server.

```bash
npm install

# 1. Databases: one for development, and one for the automated tests (its name must end in _test).
psql -U postgres -c "CREATE ROLE vivahaa LOGIN PASSWORD 'choose-a-password';"
psql -U postgres -c "CREATE DATABASE vivahaa OWNER vivahaa;"
psql -U postgres -c "CREATE DATABASE vivahaa_test OWNER vivahaa;"

# 2. Configuration: copy the template and fill it in (see the comments in it).
cp .env.example apps/api/.env          # keep the API section
cp .env.example apps/web/.env.local    # keep the Web section
```

In `apps/api/.env`, set at least:

- `DATABASE_URL`, for example `postgresql://vivahaa:choose-a-password@localhost:5432/vivahaa?schema=public`.
- `TEST_DATABASE_URL`, the same URL with the database name `vivahaa_test`.
- `JWT_ACCESS_SECRET`, `FILE_URL_SECRET` and `WS_TOKEN_SECRET`: three different random strings. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
Email needs no setup for development. The template leaves `SMTP_HOST` empty and sets `DEV_MAIL_DIR=./dev-mail`, so every email, including sign-in codes, is written to `apps/api/dev-mail` as an `.eml` file instead of being sent.

```bash
# 3. Schema and reference data (categories, plans, page skeletons). No sample members or vendors are created.
npm run build:shared
npm run db:migrate
npm run db:seed

# 4. The first super admin. Pass the password through the environment, never as an argument.
SUPER_ADMIN_PASSWORD='a-strong-password' npm run admin:create -w apps/api -- --email you@example.com --name "Your Name"

# 5. Start the API (http://localhost:4000) and the web app (http://localhost:3000) in two terminals.
npm run dev:api
npm run dev:web
```

Sign in at <http://localhost:3000/auth/login> with the super admin account. You are taken to `/admin/dashboard`.

If you do use Docker, `npm run infra:up` starts PostgreSQL on port 5433 and Mailpit (an email viewer at <http://localhost:8025>). This is optional; everything above works without it.

### Before going live

The seed marks values that came from the reference site or that nobody has confirmed with **Check before launch** (`needsAdminReview`). These include membership plan limits, legal and contact text in the website content, and FAQ answers. Review each one in the admin screens. Website sections and FAQ answers waiting for review are hidden from the public. Plans stay visible, so confirm their limits before launch. Then fill in **Admin → Settings**:

- the legal name, GSTIN and address that appear on invoices;
- whether listed prices include GST;
- the support contact details shown on the site. [docs/06-admin-guide.md](docs/06-admin-guide.md) has the full checklist.

## Tests

| Command | What it runs |
|---|---|
| `npm test -w packages/shared` | Shared schema and helper tests |
| `npm test -w apps/api` | Unit tests: booking and quotation state machines, compatibility scoring, porutham, contact-detail filtering, configuration rules |
| `npm run test:e2e -w apps/api` | API integration journeys A–D against `TEST_DATABASE_URL`, with a fake Razorpay that signs like the real one |
| `npm run test:e2e -w apps/web` | Browser journeys A–D in Chromium (Playwright). Starts its own API on port 4100 and web server on port 3100 against the test database, so it does not touch your development servers. Run `npm run build -w apps/api` first. |
| `npm run typecheck` | TypeScript across all three packages (this is also `npm run lint`) |

The four journeys are:

- **A: matrimony.** Register, verify the email, complete the profile wizard, upload a photo, admin approval, search, explained compatibility, interest, acceptance, and live chat with read receipts.
- **B: membership.**
  - API suite: a plan activates only after a verified capture or a signed webhook, and invoices and refunds work.
  - Browser suite: with payment keys absent, nothing the browser sends can activate a plan, and staff grants are audited.
- **C: marketplace.** Vendor sign-up and review, service listing approval, enquiry, the quotation builder, acceptance, offline advance confirmation, refusal of a second booking for the same date, and isolation between vendors.
- **D: access control.** Roles sent at registration are ignored, members are kept out of admin and business areas, staff see only the sections they were granted, permission changes apply immediately, and every change is audited.

The integration and browser suites empty the test database before they run, and they refuse to run against a database whose name does not end in `_test`.

## Repository layout

```
apps/api         NestJS API, Prisma schema, migrations and seed, scripts, Jest tests
apps/web         Next.js app (public site, auth, customer, vendor, dealer and admin portals), Playwright tests
packages/shared  Zod schemas, option lists, Tamil Nadu taxonomy and city data shared by API and web
docs/            Architecture, data model, API, deployment, admin guide, known limitations
```

## Documentation

1. [Reference content inventory](docs/01-reference-content-inventory.md): what was taken from the reference site and what was left out.
2. [Architecture](docs/02-architecture.md): components, security decisions and state machines.
3. [Data model](docs/03-data-model.md): an entity-relationship overview of the 81 tables.
4. [API](docs/04-api.md): conventions, errors and every route with who may call it.
5. [Deployment](docs/05-deployment.md): environment, database, storage, email, payments and operations.
6. [Admin guide](docs/06-admin-guide.md): first super admin, staff permissions, moderation and the launch checklist.
7. [Known limitations](docs/07-limitations.md): what is not finished or needs outside accounts.

## Security

- Never commit `.env` files; `.gitignore` excludes them. Production refuses to start in these cases:
  - SMTP is not configured.
  - Cookies are not marked `Secure`.
  - A secret still has its template value.
- Report a vulnerability privately to the maintainers rather than in a public issue.
