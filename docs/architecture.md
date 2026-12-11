# Architecture

🇫🇷 [Version française](./architecture.fr.md)

[Back to the README](../README.md)

Overview of the system, from the browser to the database and the external services:

```mermaid
flowchart LR
    PWA[PWA React]

    subgraph K3S["k3s cluster — namespace thyrotrack"]
        CFD[cloudflared<br/>tunnel connector]
        TR[Traefik<br/>ingress controller]
        subgraph FE["frontend pod"]
            NG[nginx<br/>static files + /api/* proxy]
        end
        subgraph BE["backend pod"]
            API[Express + TypeScript<br/>REST + GraphQL · :3001]
        end
    end

    CF[Cloudflare]
    DB[("PostgreSQL 17<br/>native, on the node")]
    G[Google<br/>OIDC · Health API]
    R[Resend<br/>transactional email]

    PWA -- HTTPS --> CF
    CF --> CFD
    CFD --> TR
    TR -- "Host: thyrotrack.alithiel31.dev" --> NG
    NG -- "/api/*, /health" --> API
    API -- "Prisma · DATABASE_URL" --> DB
    API --> R
    API <--> G
    G -- "webhook POST /api/webhooks/google-health" --> CF
```

The browser only ever talks to nginx. nginx serves the React build and proxies `/api/*` (and
`/health`) to the `backend` Service inside the cluster — same-origin, so no CORS in production. The
backend is the only component that talks to PostgreSQL (through Prisma), to Resend and to Google.
Nothing is published on a node port: the Cloudflare tunnel connector forwards to the Traefik bundled
with k3s, and the `Ingress` in `k8s/ingress.yaml` routes `thyrotrack.alithiel31.dev` to the
`frontend` Service.

PostgreSQL is **not** in the cluster. It is a native instance on the node, reached through the
`DATABASE_URL` stored in the `thyrotrack-runtime` Secret; the backend pod is pinned to that node by
the local overlay (see [`k8s/README.md`](../k8s/README.md)). The application role and the database
must exist before the first start, and `pg_hba.conf` must accept connections from the pod network.

### Single instance by design

The backend runs as **one** process (`replicas: 1` in `k8s/backend.yaml`), and several pieces assume
it. Running two backend pods would need each of them moved to a shared store (Redis or the database):

| Piece | Where it lives | Consequence with two instances |
| --- | --- | --- |
| OIDC exchange codes (`lib/oidcExchange.ts`) | in-memory `Map`, 60 s TTL | the Google callback and the `/auth/oidc/exchange` call could land on different instances: login fails |
| OIDC discovery cache (`lib/oidc.ts`) | module-level | harmless (one extra discovery call per instance) |
| Rate limiting (`express-rate-limit`) | in-memory store | quotas counted per instance, so effectively doubled |
| Email reminder loop (`lib/reminders.ts`) | `setInterval` in the process | every reminder sent twice; set `REMINDERS_ENABLED=false` on all but one instance (the `ReminderLog` unique key is the last safety net) |
| Google Health project subscriber (`lib/googleHealthSubscriber.ts`) | created once at startup | idempotent: the second instance finds it already there |

---

## Authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Backend
    participant R as Resend
    participant G as Google

    Note over B,R: Email + password
    B->>A: POST /api/auth/register
    A->>R: confirmation link (24 h)
    B->>A: POST /api/auth/verify-email {token}
    A-->>B: user + Set-Cookie thyro_session (JWT) + thyro_csrf
    B->>A: POST /api/auth/login
    A-->>B: user + Set-Cookie thyro_session (JWT, 30 d by default) + thyro_csrf

    Note over B,G: Sign in with Google (OIDC)
    B->>A: GET /api/auth/oidc/google
    A-->>B: 302 to Google (state, nonce, PKCE in a 5-min httpOnly cookie)
    G-->>A: GET /api/auth/oidc/google/callback?code=…
    A-->>B: 302 /oauth/callback?code=<one-time opaque code>
    B->>A: POST /api/auth/oidc/exchange {code}
    A-->>B: Set-Cookie thyro_session (JWT) + thyro_csrf
```

- **JWT** — signed with `JWT_SECRET` (the server refuses to start in production with fewer than 32
  characters), carried in the `thyro_session` cookie: `HttpOnly`, `SameSite=Strict`, `Secure` in
  production (`backend/src/lib/sessionCookie.ts`). The frontend's JavaScript never sees it, so a
  cross-site scripting flaw cannot exfiltrate it. Against CSRF, a cookie-authenticated request that
  changes data must copy the token of the readable `thyro_csrf` cookie (set with the session, copied by
  the axios client) into the `X-CSRF-Token` header, otherwise `403` — `csrfProtection` middleware,
  mounted before every route.
  `Authorization: Bearer <token>` is still accepted for non-browser clients. A `401` received while a
  session is open redirects to `/login`; `POST /api/auth/logout` clears the cookie.
- **Passwords** — bcrypt (cost 12), 8 characters minimum. An account created through Google has no
  local password until the user sets one (`User.password` is nullable). An account cannot log in
  before its email is verified.
- **OIDC** — handled with `openid-client` (authorization code + PKCE). The JWT never appears in a
  URL: the callback redirects with a short-lived opaque code that the SPA exchanges. Linking and
  unlinking Google from an existing account are `POST`/`DELETE /api/auth/oidc/google/link`,
  protected by the JWT.
- **Audit trail** — logins, links, conflicts and failures are written to `auth_events`
  (`AuthEventType`, with IP and user agent) and exposed to the user by `GET /api/profile/security/events`.
- **Roles** — `USER` or `ADMIN`. `requireAdmin` re-reads the role from the database on every
  request instead of trusting the token, so a revoked role takes effect immediately. Admins manage
  the editorial content (`/admin/articles`).

---

## Google Health synchronisation

A distinct feature from "Sign in with Google": it pre-fills **weight, heart rate and sleep hours**
in the daily log from a connected device (for example a Pixel Watch). It involves two separate
credentials:

```mermaid
sequenceDiagram
    participant U as User
    participant A as Backend
    participant G as Google Health API

    U->>A: POST /api/integrations/google-health/link
    A-->>U: Google consent URL
    G-->>A: callback — access + refresh tokens
    A->>A: encrypts both (AES-256-GCM) and stores them

    Note over A,G: At startup, once per project
    A->>G: create the project-wide webhook subscriber (service account)

    G->>A: POST /api/webhooks/google-health (Authorization: secret)
    A-->>G: 204 immediately
    A->>G: fetch the day's values with the user's token
    A->>A: merge into DailyEntry
```

- **User OAuth** (`GOOGLE_HEALTH_CLIENT_ID`/`SECRET`) — each user consents once. The tokens are
  stored **encrypted** in `google_health_connections` (`lib/crypto.ts`, AES-256-GCM with
  `TOKEN_ENCRYPTION_KEY`; a tampered value fails to decrypt rather than returning garbage).
- **Service account** (`GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`) — manages a **single project-wide
  subscriber**, created at backend startup if absent. Google then routes every consenting user's
  notifications to it.
- **Webhook** — the endpoint checks that the `Authorization` header equals
  `GOOGLE_HEALTH_WEBHOOK_SECRET`, answers the two-request validation handshake Google performs when
  creating the subscriber (200 with the secret, 401 without), answers `204` at once and processes
  the payload in the background. It must be reachable over **public HTTPS**; it cannot work on `localhost`.
- **Merge rule** — a value typed by the user is **never overwritten**. Each of the three fields has
  a `*Source` column (`MANUAL` or `GOOGLE_HEALTH`); a sync fills a field only if it is empty or was
  itself synced. Editing a field by hand sets its source back to `MANUAL`.
- **Known gap** — the shape of the JSON returned by the `dataTypes/{type}/dataPoints` endpoints could
  not be verified against real data; `fetchDailyMetrics` in `lib/googleHealth.ts` is a best guess
  (see the `[Unreleased] > To do` of the CHANGELOG).

---

## PDF lab report import

Blood-test PDFs dropped on the lab results page are read automatically and added to the log **after
the user reviews the extracted values**.

```mermaid
sequenceDiagram
    participant U as User
    participant A as Backend
    participant Q as qpdf
    participant L as Anthropic API (optional)

    U->>A: POST /api/lab-results/import (up to 10 PDFs, optional password)
    A->>Q: decrypt (password file, never a command-line argument)
    Note over A,Q: tries: none, provided, remembered, date of birth
    A->>A: extract text (pdfjs) and parse by rules
    opt rules insufficient AND user opted in
        A->>L: anonymised text only
        L-->>A: markers as schema-constrained JSON
    end
    A->>A: store the decrypted PDF, re-encrypted (AES-256-GCM)
    A-->>U: one draft per file (ready, password_required, duplicate…)
    U->>A: POST /api/lab-results/import/:docId/confirm (reviewed values)
    A->>A: create the LabResult and attach the PDF (one transaction)
```

- **Drafts** — an imported PDF is a `LabDocument` with no `labResultId` until confirmed; unconfirmed
  drafts older than 24 h are purged at the next import. Re-uploading the same PDF reuses its draft;
  one already attached to the log is reported as a duplicate (`sha256` per user).
- **Extraction** — rules first (`lib/labExtract/rules.ts`: synonyms for the 17 markers of `LabResult`,
  unit conversion to the model's units, `<`/`>` values left for the user). The LLM
  (`lib/labExtract/llm.ts`) is a **fallback** used only when the user opted in
  (`UserProfile.aiExtractionConsentAt`); it receives text anonymised by `lib/labExtract/scrub.ts`
  (name, date of birth, contact details, social-security number, prescriber and address lines
  removed) — never the PDF. The anonymisation is best-effort, not a guarantee.
  With the profile setting **« AI reading on every import »** (`UserProfile.aiExtractionAlways`,
  off by default, requires the consent), the AI reads every report and the two readings are
  **compared**: the AI's value is proposed, and any disagreement (different value, value read by the
  rules only — typically a footnote — or different date) is returned in `draft.conflicts` and shown
  as « to check » in the review screen. « Retry with AI » on a draft does the same comparison once.
  Withdrawing the consent also switches this setting off.
- **Encryption at rest** — PDFs and remembered passwords use `PDF_ENCRYPTION_KEY` (distinct from
  `TOKEN_ENCRYPTION_KEY`), format `[key version][iv][tag][ciphertext]`. Remembered passwords
  (`pdf_passwords`) are **decryptable by the server**, by design (it must open the user's PDFs): this
  is not zero-knowledge. They can be revoked one by one or all at once from the profile; the stored
  PDF is a decrypted copy, so revoking a password does not lock the user out of their documents.
- **Not handled** — scanned PDFs (no text layer, no OCR), images, markers outside `LabResult`.
- **Pro access** — see [Pro access and payment](#pro-access-and-payment): the import is checked on the
  server *before* the PDFs are read (`402 PRO_REQUIRED` for a non-Pro account with no trial left,
  `429 MONTHLY_QUOTA_REACHED` at the monthly cap). `confirm`, `discard` and `download` stay open:
  documents already imported remain accessible after an access ends. A batch exceeding the balance is
  processed up to the balance; the remaining files get the `quota_exceeded` status. The result created
  on confirmation carries `source: PDF_IMPORT` (`MANUAL` for hand-typed entries).

---

## Pro access and payment

Manual entry and the export are free; **PDF lab report import** is reserved for Pro accounts.

- **Single source of the entitlement** — `User.proUntil` (+ `proSource`: `STRIPE`, `PROMO` or
  `GRANT`). `lib/entitlements.ts#isPro`: Pro while `proUntil` is in the future, or role `ADMIN`. The
  rest of the code does not care where the access came from. `/api/auth/me` only exposes the
  `entitlements` summary.
- **Import balance** — outside Pro: a trial of `FREE_IMPORT_LIMIT` (3) imports **for life**
  (`User.freeImportsUsed`); Pro: `PRO_MONTHLY_IMPORT_LIMIT` (25) per UTC month (`import_usages`, one
  row per user and month). Only an extraction actually performed consumes an import (not a duplicate,
  a missing password or an invalid PDF).
- **Stripe** — `POST /api/billing/checkout` creates a Checkout session (`client_reference_id` and
  `subscription_data.metadata.userId` = the account id), `POST /api/billing/portal` opens the customer
  portal. The webhook `POST /api/webhooks/stripe` is mounted **before** `express.json()` (the raw body
  is needed to verify the signature). On every subscription event it **re-reads the subscription from
  Stripe** (delivery order is not guaranteed and an event can be replayed) and writes `proUntil` = end
  of the paid period (statuses `active`, `trialing`, `past_due`) or `now` (subscription ended). The
  account is found by `stripeCustomerId`, otherwise by `metadata.userId`. A processing failure answers
  `500`: Stripe retries.
- **Promo codes** — `PromoCode` (duration, max redemptions, expiry, active) and `PromoRedemption` (an
  account can use a code only once). `POST /api/billing/redeem` extends `proUntil` by the code's
  duration; the counter is incremented conditionally (the last slot cannot be taken twice). An unknown,
  deactivated, expired or exhausted code returns the same error. Refused while a Stripe subscription is
  active. Management: `/api/admin/promo-codes` (ADMIN).

---

## Backend layers

A request goes through the same stack in `src/index.ts`:

`pino-http` (access log, `X-Request-Id`) → `helmet` → i18next language detection (`Accept-Language`
or `?lng=`) → CORS (allow-list from `FRONTEND_URL`, credentials on) → global rate limit → route
specific limits → Stripe webhook (raw body) → `express.json` → `cookie-parser` → `csrfProtection`
→ router → `errorHandler` (a malformed body answers `400`/`413`, never `500`). Request bodies are stored as typed:
XSS protection lives on the rendering side (React escapes every text node, `react-markdown` never
injects raw HTML, emails escape the name).

- **Routers** (`routers/*.router.ts`) declare routes and wrap controllers in `asyncHandler`; nearly
  all of them sit behind `authenticate`.
- **Controllers** (`controllers/*.controller.ts`) hold the business logic and validate input with
  **Zod**, with error messages translated through i18next (`locales/{fr,en}/translation.json`).
- **Persistence** — Prisma 7 on PostgreSQL (client generated in `backend/src/generated/prisma`, `pg` driver through `@prisma/adapter-pg`, CLI configured by `backend/prisma.config.ts`). Schema changes go through migrations in
  `prisma/migrations/`, replayed by the `migrate` initContainer before the backend starts
  (`prisma migrate deploy`), right after the `backup` initContainer has dumped the database.
- **GraphQL** — `POST /graphql` (Apollo Server 5) is a deliberate technical demo, **additive** to the
  REST API: no REST route was removed and the frontend uses REST only. It reproduces the JWT check,
  uses DataLoaders to avoid the N+1 trap, and is described in [`backend/docs/graphql.md`](../backend/docs/graphql.md).
  It is served by the backend process only (`:3001`): nginx proxies `/api/*` and `/health`, not
  `/graphql`, so the endpoint is **not reachable through the public URL** in production. Use it in
  development, or through `kubectl port-forward svc/backend 3001`.
- **Rate limiting** — `express-rate-limit`: 100 requests / 15 min / IP overall, 20 / 15 min on
  `/api/auth` (failed attempts only — successful requests are not counted), plus 20 / 15 min on the
  PDF import, 3 / hour on the Google Health resync, 10 / 15 min on promo code redemption and 10 / 15 min
  on the account export and deletion.
- **Health check** — `GET /health` → `200 {status: "ok", db: "ok", timestamp}` when PostgreSQL answers
  a `SELECT 1` within 2 s, otherwise `503 {status: "degraded", db: "unreachable"}`. Used by the
  readiness and liveness probes of the backend pod (a pod that cannot reach the database leaves the
  Service, so a rollout never switches to it) and exposed by nginx at `/health`.
- **Logs and shutdown** — `pino` writes one JSON line per event in production; `pino-http` adds an
  access-log line and an `X-Request-Id` to every request (see `LOG_LEVEL` in
  [`environment.md`](./environment.md)). On `SIGTERM`/`SIGINT` (a pod being replaced by a rollout),
  the backend stops accepting connections, lets in-flight requests finish, stops the reminder loop,
  then closes Apollo and Prisma; after 8 s it exits anyway, well within Kubernetes' 30 s grace period.

---

## Frontend

React 19 + Vite, installable as a PWA (`vite-plugin-pwa`, `registerType: 'autoUpdate'`). The service
worker precaches the app shell, including the self-hosted fonts, and **never serves `/api` from
cache**: health data must always be fresh.

- **State** — Zustand for the session (`lib/store.ts`), TanStack Query for server data, React Router 7.
- **API** — `lib/api.ts` is the single typed axios client. It sends the session cookie automatically
  (same origin) and copies the `thyro_csrf` cookie into the `X-CSRF-Token` header. At startup,
  `restoreSession()` reads `/api/auth/me` (and migrates, once, a JWT left in `localStorage` by an older
  version).
- **Routes** — public: `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`,
  `/oauth/callback`. Behind `RequireAuth`, inside `AppShell`: `/dashboard`, `/log[/:date]`,
  `/lab-results`, `/medications`, `/appointments`, `/learn`, `/admin/articles`, `/profile`.
  The printable `/report` and the full-screen guide reader `/learn/:slug` (end screen `/learn/fin`)
  are authenticated but rendered outside the shell.
- **i18n** — i18next with `fr`/`en` dictionaries (`src/locales/`).
- **Style** — CSS Modules and CSS variables (`src/index.css`): light theme by default, dark theme on
  demand (`lib/theme.ts`), blue accent and pastel tones per category; self-hosted Manrope,
  Newsreader, Cormorant Garamond and Inter fonts (`@fontsource`); bottom navigation on mobile.
- **"Learn" content** — the guides live in `src/content/comprendre/` (French base + English
  translations, see its `README.md`) and are bundled with the app; articles written in
  `/admin/articles` come from the API.

---

## Data model

```
User ─┬─ UserProfile            diagnosis, thyroid status, target ranges
      ├─ DailyEntry[]           daily log: energy/mood/anxiety/brain fog, 11 symptoms, sleep, vitals,
      │    └─ SymptomLog[]      custom symptoms (from SymptomLibrary)
      ├─ LabResult[]            TSH, FT4, FT3, antibodies, deficiencies
      │    └─ LabDocument[]     encrypted PDF of the report (bytea), draft until confirmed
      ├─ PdfPassword[]          remembered PDF passwords (encrypted, revocable)
      ├─ ImportUsage[]          PDF imports of the month (Pro accounts)
      ├─ PromoRedemption[]      promo codes used
      ├─ Medication[]           treatments (dosage, frequency, intake slots)
      │    ├─ MedicationDoseChange[]  dose history (one row per dose, from its effective date)
      │    └─ MedicationIntake[]  recorded doses
      ├─ Appointment[]          medical appointments (type, status)
      ├─ OAuthAccount[]         federated identities (provider + sub)
      ├─ AuthEvent[]            sign-in / link audit trail
      ├─ GoogleHealthConnection encrypted tokens, lastSyncedAt, healthUserId
      ├─ NotificationSetting    email reminder settings
      └─ ReminderLog[]          reminders already sent (unique key: never sent twice)

PromoCode                        promo code (duration, redemption limit) — free Pro access
Article                          editorial content: ARTICLE ("Learn") or TIP (dashboard card)
SymptomLibrary                   catalogue of custom symptoms
```

`DailyEntry` is unique per `(userId, date)`; `POST /api/entries` is an upsert on the date.
Deleting a `User` cascades to their data.

---

## Structure

```
ThyFollow/
├── .nvmrc                      # Node 24
├── .github/                    # CI workflows, issue/PR templates, CONTRIBUTING, SECURITY, SUPPORT, CODE_OF_CONDUCT
├── k8s/                        # k3s manifests (namespace, ConfigMap, backend, frontend, Ingress) + deploy.sh
├── k8s-local.example/          # template of the local overlay (node, dump folder, kubectl context), copied to k8s-local/
├── backend/
│   ├── Dockerfile              # multi-stage, node:24-alpine, non-root, dumb-init
│   ├── prisma.config.ts        # Prisma CLI configuration
│   ├── prisma/                 # schema.prisma, migrations/, seed.ts
│   ├── scripts/                # e2e-lab-import.sh
│   ├── docs/graphql.md
│   └── src/
│       ├── index.ts            # Express app and middleware chain
│       ├── config.ts           # environment variables, production guards
│       ├── routers/            # route declarations
│       ├── controllers/        # business logic + Zod validation
│       ├── middleware/         # auth, admin, asyncHandler, errorHandler
│       ├── graphql/            # Apollo schema, resolvers, DataLoaders, context
│       ├── lib/                # prisma, sessionCookie (cookie + CSRF), crypto, oidc, googleHealth*, labExtract, reminders, resend, i18n, logger
│       ├── locales/            # fr / en API messages
│       └── generated/prisma/   # generated Prisma client (git-ignored)
├── frontend/
│   ├── Dockerfile              # Vite build → nginx
│   ├── nginx.conf              # security headers, /api and /health proxy, SPA fallback
│   ├── vite.config.ts          # PWA, dev proxy /api → :3001, Vitest
│   └── src/
│       ├── pages/              # one file per screen (+ tests)
│       ├── components/         # AppShell, LabImport, ReminderSettings, ProPanel, AccountData…
│       ├── content/comprendre/ # "Learn" guides (fr / en JSON)
│       ├── lib/                # api, sessionState, store, entitlements, learn, i18n, theme, calendar, utils
│       ├── locales/            # fr / en UI strings
│       └── types/index.ts
├── docs/                       # this documentation
└── docker-compose*.yml, deploy.sh, .env.example, .infisical-identity.env.example
                                # former Docker Compose deployment, no longer used (kept for reference)
```
