# Architecture

## 1. System overview

```
             ┌──────────────────────────── Browser ─────────────────────────────┐
             │ Next.js 15 (App Router, React 19, Tailwind)                      │
             │  public site · 3D auth · customer · vendor · dealer · admin apps │
             └───────────────┬──────────────────────────────┬───────────────────┘
                 same-origin /api/v1/* (rewrite)       Socket.IO (wss, short-lived token)
                             │                              │
             ┌───────────────▼──────────────────────────────▼───────────────────┐
             │ NestJS 11 API  (/api/v1, Swagger at /api/docs)                    │
             │  guards: JWT cookie → CSRF double-submit → Roles → Permissions    │
             │  modules: auth, profiles, matchmaking, interests, messaging,      │
             │  membership, payments, marketplace (vendors, enquiries,           │
             │  quotations, bookings, orders, reviews), dealer, planner,         │
             │  notifications, files, privacy, cms, support, admin, reports,     │
             │  audit, health                                                    │
             │  jobs: notification outbox, subscription expiry, booking holds,   │
             │  account erasure                                                  │
             └──────┬──────────────┬──────────────┬──────────────┬──────────────┘
                    │              │              │              │
              PostgreSQL 16+  File storage    SMTP / SMS     Razorpay API
              (Prisma 6)      local | S3      (.eml folder   + signed webhooks
                                               in dev)
                              + ClamAV scan
```

## 2. Monorepo layout (npm workspaces)

```
apps/api        NestJS service, Prisma schema + migrations + seed, Jest unit + e2e tests
apps/web        Next.js app, Playwright end-to-end tests
packages/shared Enums, option lists, taxonomy (religion → caste → subcaste, Kongu kulams),
                city coordinates, zod schemas shared by API DTOs and web forms
docs/           Content inventory, architecture, ERD, API, deployment, admin setup
```

## 3. Key decisions

| Concern | Decision | Why |
|---|---|---|
| API transport | REST, `/api/v1` prefix, OpenAPI via `@nestjs/swagger` | Versioned, documented, easy to test |
| Web → API | Next.js rewrite of `/api/v1/*` to the API origin | Auth cookies stay first-party; no CORS credentials juggling |
| Sessions | 15-min JWT access token + rotating opaque refresh token (hashed in `Session`), both `HttpOnly; Secure; SameSite=Lax` | Revocable sessions, refresh-token reuse detection |
| CSRF | Double-submit token (`ve_csrf` cookie + `x-csrf-token` header) on every state-changing request | Cookie auth needs it |
| Passwords | Argon2id (`argon2`, m=19 MiB, t=2, p=1) | OWASP recommendation |
| Google sign-in | Google Identity Services ID token, verified server-side with `google-auth-library` against `GOOGLE_CLIENT_ID` | No client-side trust |
| OTP | 6-digit codes, Argon2-hashed, 10-min expiry, 5 attempts, resend throttle | Brute-force resistance |
| RBAC | `User.role` ∈ CUSTOMER, VENDOR, DEALER, STAFF, SUPER_ADMIN; staff get granular `StaffPermission` rows | Matches the reference's admin roles as presets |
| Admin provisioning | Only via the `create-super-admin` CLI script or an existing super admin; registration endpoints hard-code the role | Nobody can self-select admin |
| Ownership | Every vendor/dealer/customer query is scoped by the caller's id in the service layer (not just the guard) | Cross-role data isolation |
| Payments | Razorpay Orders API; activation only after HMAC-verified checkout signature **or** verified webhook; idempotent on provider payment id | Never trust the frontend |
| Booking integrity | Confirmation runs in a transaction that locks the business row (`SELECT … FOR UPDATE`) and checks date capacity | No double bookings |
| State machines | Booking, quotation, interest and subscription transitions in pure functions with unit tests | Business logic outside controllers and UI |
| Notifications | Transactional outbox: `Notification` (in-app) + `NotificationDelivery` (email/SMS/WhatsApp) processed by a scheduler with exponential backoff | Retries and delivery status without a second datastore |
| Real-time | Socket.IO gateway; clients authenticate with a 60-second WS token from `/auth/ws-token` | Works across origins without exposing the refresh cookie |
| Files | Magic-byte validation, size limits, EXIF stripped and re-encoded with `sharp`; private bucket; HMAC-signed expiring URLs; optional ClamAV `INSTREAM` scan for documents | Private photos and documents are never public |
| Horoscope | Ten-porutham check from **stated** nakshatra and rasi only; no planetary estimation | Reference rule: "never estimated" |
| Compatibility | Two-way weighted preference alignment with a per-criterion explanation; photos and complexion never used; community criteria only when the member set them | Transparency and fairness |
| 3D | React Three Fiber scene, dynamically imported client-side only, WebGL detection, `prefers-reduced-motion`, mobile particle budget, SVG fallback | Never blocks sign-in |
| i18n | English + Tamil UI strings | Reference supports both |

## 4. Roles and what each can reach

| Role | Area | Can see |
|---|---|---|
| CUSTOMER | `/customer/*` | Own profile, other members' profiles filtered by their privacy settings and plan gates, own interests, own conversations, own enquiries, quotations, bookings, payments |
| VENDOR | `/vendor/*` | Own business, services, packages, portfolio, enquiries addressed to it, its quotations and bookings, its reviews and payouts |
| DEALER | `/dealer/*` | Own business, listings, inventory, enquiries and orders addressed to it; members registered with its dealer code (name, plan, fee status, city only), its commissions |
| STAFF | `/admin/*` | Modules granted by permission; every read of sensitive data is audit-logged |
| SUPER_ADMIN | `/admin/*` | Everything; only role that can grant staff permissions |

## 5. Workflow state machines

**Interest:** `PENDING → ACCEPTED | DECLINED | WITHDRAWN` (withdraw only from PENDING; one live
interest per ordered pair; daily send limit per plan).

**Quotation:** `DRAFT → SENT → VIEWED → ACCEPTED | REJECTED | EXPIRED`; `SENT/VIEWED → REVISION_REQUESTED → (new revision) SENT`.

**Booking:** `ENQUIRY_RECEIVED → RESPONSE_PENDING → QUOTATION_SENT ⇄ NEGOTIATION → AWAITING_PAYMENT → CONFIRMED → IN_PROGRESS → COMPLETED`.

- `CANCELLED` is reachable from any state before `IN_PROGRESS`.
- A cancellation after money was paid goes to `REFUND_PENDING`. That ends in `REFUNDED` after a refund, or in `CANCELLED` if staff close it without one.
- `AWAITING_PAYMENT`, `CONFIRMED` and `IN_PROGRESS` each hold one unit of the vendor's daily capacity.
- Every transition writes `BookingStatusHistory`.
- The full table is `BOOKING_TRANSITIONS` in `apps/api/src/modules/marketplace/workflow.ts`.

**Subscription:** `PENDING_PAYMENT → ACTIVE → EXPIRED`, `ACTIVE → CANCELLED`, `ACTIVE → REFUNDED`.

- Buying the same plan again queues a new period after the current one.
- Buying a different plan charges that plan's full price. It replaces the current plan from the payment date, and nothing is pro-rated.
- Every change is recorded in `SubscriptionHistory`.

## 6. Environments

- `development`: a local PostgreSQL, with emails written to a folder (`DEV_MAIL_DIR`). `docker-compose.yml` can optionally provide PostgreSQL, Mailpit and ClamAV.
- `test`: the `_test` database, which the suites empty first.
- `staging` and `production`: managed PostgreSQL, S3 or a persistent disk, an SMTP provider, and Razorpay keys.

Configuration is validated at boot. Production refuses to start without SMTP, without secure cookies, with template secrets, or with S3 selected but no bucket. See [05-deployment.md](05-deployment.md).
