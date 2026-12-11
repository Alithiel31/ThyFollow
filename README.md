# 🦋 ThyroTrack

🇫🇷 [Version française](./README.fr.md)

[![CI](https://github.com/Alithiel31/ThyFollow/actions/workflows/ci.yml/badge.svg)](https://github.com/Alithiel31/ThyFollow/actions/workflows/ci.yml)

![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![GraphQL](https://img.shields.io/badge/GraphQL-Apollo%20Server%205-E10098?logo=graphql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)

![Kubernetes](https://img.shields.io/badge/k3s-Kubernetes-FFC61C?logo=k3s&logoColor=black)
![Traefik](https://img.shields.io/badge/Traefik-ingress-24A1C1?logo=traefikproxy&logoColor=white)
![Cloudflare](https://img.shields.io/badge/cloudflared-tunnel-F38020?logo=cloudflare&logoColor=white)

A web app for tracking thyroid health, inspired by the Clue app.  
**Stack**: TypeScript · Express · GraphQL (additive) · Prisma · PostgreSQL · React · Recharts · Docker · k3s

## Table of contents

- [Features](#-features)
- [Architecture](#-architecture)
- [Quick start (local)](#-quick-start-local)
- [Deployment](#-deployment-k3s)
- [Project structure](#-project-structure)
- [Database schema](#-database-schema)
- [API Endpoints](#-api-endpoints)
- [Design System](#-design-system)
- [Tech stack](#-tech-stack)
- [Documentation](#-documentation)
- [Contributing](#-contributing)
- [Changelog](#-changelog)
- [License](#-license)

---

## ✨ Features

| Module | Detail |
|---|---|
| **Daily log** | Energy, mood, anxiety, brain fog, 11 thyroid symptoms, medication taken, physical measurements (weight/heart rate/sleep, syncable via Google Health, e.g. Pixel Watch) |
| **Lab results** | TSH, FT4, FT3, Anti-TPO, Anti-TG, deficiencies (Ferritin, Vit D, B12…) with trend charts; **PDF import, Pro accounts only** after 3 free trial imports (batch, password-protected PDFs supported, review before adding, encrypted storage, optional AI fallback) |
| **Medications** | Treatment management (Levothyroxine, etc.), dosage, frequency, adherence, dose history (each change dated from when it took effect) |
| **Appointments** | Medical calendar with reminders, statuses, specialized types |
| **Dashboard** | Medication streak, adherence, averages, next appointment, TSH history |
| **Profile** | Diagnosis, thyroid status, TSH/FT4/FT3 target ranges set by your doctor |
| **Email reminders** | Today's log, medication doses, next blood test, appointments — all off by default, in local time |
| **Learn** | Illustrated guides on the thyroid, treatments and follow-up (bundled with the app, readable offline) and articles published by admins |
| **Doctor report** | Printable summary of a chosen period (lab results, treatments and adherence, well-being scores, measurements), CSV export |
| **My data (GDPR)** | Full JSON export of one's data (lab PDFs included) and permanent account deletion (Stripe subscription cancelled) |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    UI["Browser"]
    CF["Cloudflare Tunnel<br/>(cloudflared, in the cluster)"]

    subgraph K3S["k3s cluster — namespace thyrotrack"]
        TR["Traefik<br/>ingress controller"]
        FE["frontend<br/>nginx + React/Vite build<br/>:80"]
        BE["backend<br/>Express + TypeScript<br/>:3001"]
        TR -- "Host: thyrotrack.alithiel31.dev" --> FE
        FE -- "proxy /api/*, /health" --> BE
    end

    DB[("PostgreSQL 17<br/>native, on the node")]
    EXT["Google OAuth · Resend · Stripe · Anthropic"]

    UI -- HTTPS --> CF
    CF --> TR
    BE -- Prisma --> DB
    BE -. "OIDC, email, payment, AI fallback" .-> EXT
```

The `frontend` pod only serves static files (nginx); all `/api/*` requests (and `/health`) are
proxied to the `backend` Service (see `frontend/nginx.conf`), which is the only component that
talks to PostgreSQL via Prisma. The browser therefore only ever sees a single origin, which avoids
any client-side CORS configuration in production — `FRONTEND_URL` remains a safety net in case the
backend is called directly.

Nothing is exposed on a node port: the Cloudflare tunnel forwards to the cluster's Traefik, whose
`Ingress` (`k8s/ingress.yaml`) routes the public domain to the `frontend` Service. PostgreSQL runs
natively on the node, outside the cluster; the backend reaches it with the `DATABASE_URL` stored in
a Kubernetes Secret. Deployment details: [`k8s/README.md`](./k8s/README.md).

---

## 🚀 Quick start (local)

### Prerequisites
- Node.js 24 (see `.nvmrc`)
- PostgreSQL 17 (or a recent version)
- `qpdf`, only to run the backend tests or the PDF import locally

### 1. Clone and install
```bash
git clone https://github.com/Alithiel31/ThyFollow.git
cd ThyFollow
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
```

### 2. Configure the backend environment
```bash
cp backend/.env.example backend/.env
# Edit backend/.env with your DATABASE_URL and JWT_SECRET
```

#### (Optional) Enable "Sign in with Google"

Without `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `GET /api/auth/oidc/google` simply responds
`501` and the Google button stays inert — the rest of the app works normally. To enable it:

1. On the [Google Cloud Console](https://console.cloud.google.com/), create (or select) a project.
2. **APIs & Services → OAuth consent screen**: type *External*, fill in the app name and a support email, add the `openid`, `email`, `profile` scopes.
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type *Web application*.
4. **Authorized JavaScript origins**: `http://localhost:5173` (the frontend URL).
5. **Authorized redirect URIs**: `http://localhost:3001/api/auth/oidc/google/callback` (must exactly match `GOOGLE_REDIRECT_URI` — this is the **backend**'s URL, not the frontend's).
6. Copy the generated *Client ID* and *Client Secret* into `backend/.env`:
   ```bash
   GOOGLE_CLIENT_ID="xxxxxxxx.apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="xxxxxxxx"
   ```
In production, update the origins/redirect URIs with the real domain and adjust
`GOOGLE_REDIRECT_URI` (+ `APP_URL`) accordingly.

#### (Optional) Sync Google Health (weight / heart rate / sleep)

A feature distinct from "Sign in with Google" above: it links a connected device (e.g. a
**Pixel Watch**) via the [Google Health API](https://developers.google.com/health) to
automatically pre-fill Weight, Heart rate and Sleep hours in the daily log (a <kbd>⌚</kbd>
badge marks a synced value). Without `GOOGLE_HEALTH_CLIENT_ID`, the "Google Health" card in the
Profile page responds `501` and stays inactive.

Two distinct authentication flows are involved:
- **User OAuth** (`GOOGLE_HEALTH_CLIENT_ID`/`SECRET`): each user authorizes ThyroTrack to read
  their health data — this is the "Link" button in the Profile page.
- **Google Cloud IAM service account** (`GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`): manages a
  **single project-wide webhook subscriber** (not per user), created once at backend startup.
  With an `AUTOMATIC` policy, Google then automatically routes notifications for every
  consenting user to this one subscriber — no individual subscription is needed.

> ⚠️ **`fetchDailyMetrics` (reading measurements) is still partly best-effort.** The host, the
> version (`health.googleapis.com/v4`), the OAuth scopes and the whole webhook subscription
> model were confirmed by reading the official documentation directly. The exact shape of the
> JSON body returned by the `dataTypes/{type}/dataPoints` endpoints (used to read values),
> however, could not be verified — the parsing in
> `backend/src/lib/googleHealth.ts#fetchDailyMetrics` is a best guess, to be adjusted if needed
> once real data has been observed.

**1. Project and API**

On the [Google Cloud Console](https://console.cloud.google.com/), enable the **Google Health
API** on the project (the same one as "Sign in with Google", or a dedicated one). Note the
project's **number** (visible on the project's home page — not its text ID, Google returns a
400/403 error otherwise) for `GOOGLE_HEALTH_PROJECT_NUMBER`.

**2. OAuth client (user login)**

1. **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type *Web
   application* — separate credentials from the login ones, since health scopes are sensitive.
2. **Authorized redirect URIs**: `http://localhost:3001/api/integrations/google-health/callback`
   (must match `GOOGLE_HEALTH_REDIRECT_URI`).
3. Copy the *Client ID*/*Client Secret* into `backend/.env` (`GOOGLE_HEALTH_CLIENT_ID`,
   `GOOGLE_HEALTH_CLIENT_SECRET`), and generate an encryption key for the stored tokens:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   to put in `TOKEN_ENCRYPTION_KEY` (required as soon as `GOOGLE_HEALTH_CLIENT_ID` is set, the
   server refuses to start in production otherwise).
4. Add your Google account as a **test user**: **Google Auth Platform → Audience → Test users →
   Add users** (necessary as long as the app isn't published/verified by Google — plenty for
   personal use).

**3. Service account (project-wide webhook subscriber)**

1. **IAM & Admin → Service Accounts → Create Service Account.**
2. Grant it the **"Google Health API Editor"** role (or Admin, depending on your needs).
3. Generate a JSON key for this service account (**Keys → Add Key → JSON** tab) and paste
   **the full content of the downloaded file** into `GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY` (not a
   file path — the env var holds the JSON itself).
4. Pick a secret and put it in `GOOGLE_HEALTH_WEBHOOK_SECRET`:
   ```bash
   node -e "console.log('Bearer ' + require('crypto').randomBytes(24).toString('hex'))"
   ```
   This secret is sent to Google when the subscriber is created and echoed back by Google in
   every notification — that's what lets the backend verify their authenticity.
5. Fill in `GOOGLE_HEALTH_PROJECT_NUMBER` (see step 1).

**4. Important: public HTTPS**

`POST /api/webhooks/google-health` must be reachable by Google over public HTTPS — this won't
work with `localhost`. A real, deployed domain is required for the subscriber to be created
successfully: Google performs a synchronous double-check of the endpoint at creation time (an
authenticated request that must respond 200/201, and an unauthenticated one that must respond
401/403), and **subscriber creation fails if either one fails.**

Once everything is filled in, restart the backend: it creates the subscriber automatically at
startup (check the logs to confirm `Google Health webhook subscriber "thyrotrack-webhook"
created.`).

In production, update `GOOGLE_HEALTH_REDIRECT_URI` with the real domain.

### 3. Initialize the database
```bash
cd backend
npx prisma migrate dev   # applies the existing migrations (prisma/migrations/)
npm run db:seed          # creates a demo account: demo@thyrotrack.com / demo1234
```

### 4. Run in development

In two separate terminals:
```bash
cd backend && npm run dev   # http://localhost:3001
```
```bash
cd frontend && npm run dev  # http://localhost:5173 (proxies /api to :3001)
```

More (tests, CI, migrations): [`docs/development.md`](./docs/development.md).

---

## ☸️ Deployment (k3s)

Production runs on a single-node **k3s** cluster. CI publishes the images
`ghcr.io/alithiel31/thyfollow-{backend,frontend}` (amd64 + arm64) with an immutable
`sha-<commit>` tag on every merge to `main`; the manifests in `k8s/` are applied by
`k8s/deploy.sh`, never with `kubectl apply -k k8s/` directly.

```bash
cp -r k8s-local.example k8s-local   # once: node name, dump folder, kubectl context (ignored by Git)
./k8s/deploy.sh                     # latest version of main
./k8s/deploy.sh --tag sha-ab12cd3   # a given version (rollback)
./k8s/deploy.sh --dry-run           # prints the manifests, applies nothing
```

Before every backend start, two initContainers run in order: `backup` (`pg_dump` of the database
to a folder on the node, 10 dumps kept) then `migrate` (`prisma migrate deploy`). If either fails,
the new pod does not start and the previous one stays online.

Prerequisites (PostgreSQL role and database, Secrets to create, dump folder, restore procedure):
[`k8s/README.md`](./k8s/README.md). Every environment variable: [`docs/environment.md`](./docs/environment.md).

> The root `docker-compose.yml` and `deploy.sh` are the **former** Docker Compose deployment, no
> longer used; they are kept for reference only.

> **Generate a JWT_SECRET:** `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

---

## 📁 Project structure

```
ThyFollow/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma        # Full data models
│   │   ├── migrations/          # SQL migrations (prisma migrate)
│   │   └── seed.ts              # Demo data
│   ├── prisma.config.ts         # Prisma CLI configuration (schema, migrations, seed)
│   ├── scripts/                 # e2e-lab-import.sh (PDF import acceptance test)
│   ├── src/
│   │   ├── index.ts             # Express entry point and middleware chain
│   │   ├── config.ts            # Environment variables, production guards
│   │   ├── lib/                 # Prisma, session cookie + CSRF, crypto, OIDC, Google Health, email, PDF import…
│   │   ├── middleware/          # auth, admin, asyncHandler, errorHandler
│   │   ├── routers/             # Express route declarations (*.router.ts)
│   │   ├── controllers/         # Business logic + Zod validation (*.controller.ts)
│   │   ├── graphql/             # POST /graphql endpoint, additive to the REST API — see backend/docs/graphql.md
│   │   ├── locales/             # fr / en API messages
│   │   └── generated/prisma/    # Prisma client (generated by npm install, ignored by Git)
│   ├── docs/graphql.md          # Why/how of the GraphQL layer (N+1, auth, out of scope)
│   ├── Dockerfile
│   └── package.json
│
├── frontend/
│   ├── src/
│   │   ├── pages/               # One file per screen (dashboard, log, lab results, medications,
│   │   │                        # appointments, learn, admin, profile, report, auth screens)
│   │   ├── components/          # AppShell, LabImport, ReminderSettings, ProPanel…
│   │   ├── content/comprendre/  # "Learn" guides bundled with the app (fr / en)
│   │   ├── lib/                 # api (axios), store (Zustand), i18n, theme, calendar, utils
│   │   ├── locales/             # fr / en UI strings
│   │   └── types/index.ts       # Shared types + constants
│   ├── nginx.conf               # Security headers, /api and /health proxy, SPA fallback
│   ├── Dockerfile
│   └── package.json
│
├── k8s/                          # k3s manifests + deploy.sh (production)
├── k8s-local.example/            # Template of the local overlay (cluster-specific settings)
├── docs/                         # Architecture, environment, development, handover, troubleshooting
├── docker-compose*.yml, deploy.sh # Former Docker Compose deployment (no longer used)
└── LICENSE
```

---

## 🗃️ Database schema

```
User ──┬── UserProfile             (diagnosis, target ranges, AI-reading consent)
       ├── DailyEntry[]            (daily log — weight/HR/sleep with source MANUAL|GOOGLE_HEALTH)
       │     └── SymptomLog[]      (custom symptoms)
       ├── LabResult[]             (TSH, FT4, FT3, antibodies, deficiencies)
       │     └── LabDocument[]     (encrypted PDF of the report, draft until confirmed)
       ├── PdfPassword[]           (remembered PDF passwords, encrypted)
       ├── Medication[]            (treatments)
       │     ├── MedicationDoseChange[] (dose history, one row per dose from its effective date)
       │     └── MedicationIntake[]     (recorded doses)
       ├── Appointment[]           (medical appointments)
       ├── OAuthAccount[] · AuthEvent[]  (Google identities, sign-in audit trail)
       ├── ImportUsage[] · PromoRedemption[]  (Pro: monthly imports, promo codes used)
       ├── GoogleHealthConnection  (encrypted tokens, Pixel Watch sync...)
       ├── NotificationSetting · ReminderLog[]  (email reminders)
PromoCode · Article · SymptomLibrary
```

Full description: [`docs/architecture.md`](./docs/architecture.md#data-model).

---

## 🔌 API Endpoints

```
POST   /api/auth/register
POST   /api/auth/verify-email · /resend-verification
POST   /api/auth/login                       (sets the thyro_session + thyro_csrf cookies)
POST   /api/auth/logout
POST   /api/auth/session                     (migrates a legacy Bearer token into the cookie)
POST   /api/auth/forgot-password · /reset-password
GET    /api/auth/me
GET    /api/auth/oidc/google                 (redirects to Google — OAuth2 + OpenID Connect)
GET    /api/auth/oidc/google/callback
POST   /api/auth/oidc/exchange               (one-time code → session cookie)
POST|DELETE /api/auth/oidc/google/link       (link / unlink Google on an existing account)

GET    /api/entries?from=&to=
GET    /api/entries/:date
POST   /api/entries              (upsert by date)
DELETE /api/entries/:date

GET    /api/lab-results
GET    /api/lab-results/:id
POST   /api/lab-results
PUT    /api/lab-results/:id
DELETE /api/lab-results/:id
POST   /api/lab-results/import                    (multipart PDFs → one draft per file)
POST   /api/lab-results/import/:docId/confirm     (reviewed values → creates the result)
DELETE /api/lab-results/import/:docId             (discard a draft)
GET    /api/lab-results/documents/:docId          (download the stored PDF, owner only)
GET    /api/pdf-passwords                         (labels only — never the secrets)
POST   /api/pdf-passwords
DELETE /api/pdf-passwords/:id
DELETE /api/pdf-passwords                         (revoke all)

POST   /api/billing/checkout                      (Pro plan: returns the Stripe payment page URL)
POST   /api/billing/portal                        (Stripe customer portal)
POST   /api/billing/redeem                        (activates Pro access with a promo code)
POST   /api/webhooks/stripe                       (Stripe webhook, signature verified)
GET|POST /api/admin/promo-codes · PATCH /api/admin/promo-codes/:id   (ADMIN: promo codes)

GET    /api/medications
GET    /api/medications/intakes
POST   /api/medications
PUT    /api/medications/:id
DELETE /api/medications/:id
POST|DELETE /api/medications/:id/intake               (record / cancel a dose)
DELETE /api/medications/:id/dose-changes/:changeId    (remove a dose-history row, never the oldest)

GET    /api/appointments
POST   /api/appointments
PUT    /api/appointments/:id
DELETE /api/appointments/:id

GET    /api/profile
PUT    /api/profile
PUT    /api/profile/ai-extraction-consent      (opt in / out of the AI reading; optional `always`)
GET    /api/profile/security/events            (sign-in audit trail)
GET    /api/profile/notifications              (email reminder settings)
PUT    /api/profile/notifications

GET    /api/account/export                     (GDPR export: all data as JSON)
DELETE /api/account                            (permanent deletion: { password } or { confirmEmail })

GET    /api/analytics/overview?days=90
GET    /api/analytics/symptoms?days=30
GET    /api/analytics/report                   (data of the printable report)

GET    /api/articles · /api/articles/:slug     ("Learn" articles and dashboard tips)
GET    /api/articles/admin/all · POST /api/articles/admin · PUT|DELETE /api/articles/admin/:id  (ADMIN)

POST   /api/integrations/google-health/link      (starts the Pixel Watch/Google Health connection)
GET    /api/integrations/google-health/callback
DELETE /api/integrations/google-health/link
POST   /api/integrations/google-health/resync    (re-reads the last N days, 30 by default, 90 max)
POST   /api/webhooks/google-health                (Google notifications + subscriber validation handshake)

GET    /health                                    (backend + database, proxied by nginx)
POST   /graphql                                   (additive to the REST API above, doesn't replace it — see backend/docs/graphql.md ;
                                                   backend only, not proxied by nginx: unreachable through the public URL in production)
```

Cookie-authenticated requests that change data must send the `X-CSRF-Token` header (copy of the
`thyro_csrf` cookie), otherwise `403` — see [`docs/architecture.md`](./docs/architecture.md#authentication).

---

## 🎨 Design System

- **Themes**: light by default, dark on demand (Profile), both driven by CSS variables (`frontend/src/index.css`)
- **Palette**: blue-grey background (`#f3f6fb`), blue accent (`#285ac5`), pastel tones per category
- **Typography**: Manrope (body), Newsreader (headings), Cormorant Garamond and Inter for the "Learn" guides — self-hosted (`@fontsource`)
- **UI**: CSS Modules, mobile-responsive with bottom navigation, installable PWA

---

## 📦 Tech stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 24 |
| API | Express 5 + TypeScript |
| GraphQL API | Apollo Server 5 + DataLoader (additive to REST, technical demo, development only: nginx does not proxy it — see [`backend/docs/graphql.md`](./backend/docs/graphql.md)) |
| ORM | Prisma 7 (driver `pg`) |
| Database | PostgreSQL 17 |
| Auth | JWT in an httpOnly cookie + double-submit CSRF token, bcryptjs, OAuth2 + OpenID Connect (Google, via `openid-client`) |
| Validation | Zod |
| Frontend | React 19 + Vite (PWA) |
| State | Zustand + TanStack Query |
| Charts | Recharts |
| Routing | React Router 7 |
| Tests | Vitest (+ Testing Library), coverage thresholds enforced in CI |
| Deployment | k3s (Kubernetes), images on GHCR, `k8s/deploy.sh` |
| Ingress | Traefik (bundled with k3s) |
| Public access | cloudflared (Cloudflare tunnel) |

---

## 📚 Documentation

| Guide | Content |
|---|---|
| [`docs/architecture.md`](./docs/architecture.md) | Request path, authentication, Google Health sync, backend layers, data model, repository structure |
| [`docs/environment.md`](./docs/environment.md) | Every environment variable, and where it is set in production (ConfigMap, Secrets) |
| [`docs/development.md`](./docs/development.md) | Run it locally, database migrations, full route list, tests, CI |
| [`backend/docs/graphql.md`](./backend/docs/graphql.md) | The additive GraphQL layer (in French) |
| [`docs/handover-guide.md`](./docs/handover-guide.md) | What runs where, which accesses are needed, how to rebuild from scratch, known risks |
| [`k8s/README.md`](./k8s/README.md) | k3s deployment: Secrets, local overlay, deploy, pre-migration dumps and restore (in French) |
| [`docs/troubleshooting.md`](./docs/troubleshooting.md) | Incidents already encountered, with the diagnostic process |
| [`CONTRIBUTING.md`](./.github/CONTRIBUTING.md) · [`SECURITY.md`](./.github/SECURITY.md) · [`SUPPORT.md`](./.github/SUPPORT.md) · [`CODE_OF_CONDUCT.md`](./.github/CODE_OF_CONDUCT.md) | Community files |

Each guide has a French version (`*.fr.md`).

---

## 💳 Pro access and promo codes

Manual entry of lab results and the export stay **free**. **PDF lab report import** is reserved for
Pro accounts: 3 free imports for life, then a Stripe subscription (cap of 25 imports per month). An
`ADMIN` account is always Pro. The server is the authority (`402`/`429`); the interface only guides.

Create a promo code (ADMIN account, JWT in `$TOKEN`, read from the `thyro_session` cookie set by login):

```bash
TOKEN=$(curl -si https://thyrotrack.alithiel31.dev/api/auth/login -H "Content-Type: application/json" \
  -d '{"email": "admin@example.com", "password": "..."}' | sed -n 's/^set-cookie: thyro_session=\([^;]*\).*/\1/ip')
curl -X POST https://thyrotrack.alithiel31.dev/api/admin/promo-codes \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"durationDays": 90, "maxRedemptions": 5, "note": "family"}'
# => { "code": "THYRO-XXXX-XXXX", ... } ; "code" can also be supplied (e.g. "MAMAN")
```

The person enters the code under **Profile → Pro subscription**. Deactivate a code with
`PATCH /api/admin/promo-codes/:id` and `{"active": false}`. Granting access directly in the database:
`UPDATE users SET "proUntil" = '2027-12-31', "proSource" = 'GRANT' WHERE email = '...';`

Stripe: create a recurring product (→ `STRIPE_PRICE_ID`) and a webhook endpoint
`https://<domain>/api/webhooks/stripe` subscribed to `checkout.session.completed` and
`customer.subscription.created|updated|deleted` (→ `STRIPE_WEBHOOK_SECRET`), enable the customer
portal in the Stripe dashboard, then add the three variables to the `thyrotrack-runtime` Secret
(see [`k8s/README.md`](./k8s/README.md)). Stripe only receives the
account's email, never any health data. Details: [`docs/environment.md`](./docs/environment.md#pro-access-stripe).

## 🤝 Contributing

See [`CONTRIBUTING.md`](./.github/CONTRIBUTING.md) for the development setup, how to reproduce CI
locally, and the PR format. If you hit an issue, [`docs/troubleshooting.md`](./docs/troubleshooting.md)
documents incidents already encountered on this project (and their diagnosis).

## 📝 Changelog

Notable changes are documented in [`CHANGELOG.md`](./CHANGELOG.md) (French only).

## 📄 License

Private project — see [`LICENSE`](./LICENSE).
