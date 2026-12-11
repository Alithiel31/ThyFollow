# Environment variables

🇫🇷 [Version française](./environment.fr.md)

[Back to the README](../README.md)

Every backend variable is read by `backend/src/config.ts`, which centralises every access to
`process.env`. Where the values come from depends on where the backend runs:

| Where                     | Source                                                                    | Template / reference                      |
| ------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| Local development         | `backend/.env` (loaded by `dotenv`)                                       | `backend/.env.example`                    |
| Production (k3s)          | ConfigMap `thyrotrack-config` + Secrets `thyrotrack-env` and `thyrotrack-runtime`, injected with `envFrom` | `k8s/configmap.yaml`, [`k8s/README.md`](../k8s/README.md) |
| CI / tests                | `DATABASE_URL` of the throwaway database in `.github/workflows/ci.yml`; tests set their own `JWT_SECRET` (`vitest.config.ts`) | —           |

Only templates are versioned — never commit a real `.env` or a Secret manifest.

## Production (k3s)

| Kubernetes object                  | Created by          | Contains |
| ---------------------------------- | ------------------- | -------- |
| ConfigMap `thyrotrack-config`      | `k8s/configmap.yaml` (versioned) | `NODE_ENV=production`, `PORT=3001`, `FRONTEND_URL` (public domain) |
| Secret `thyrotrack-env`            | by hand (`kubectl create secret`) | the content of `backend/.env` **without** `DATABASE_URL`, `NODE_ENV`, `PORT` and `FRONTEND_URL`: `JWT_SECRET`, `RESEND_*`, `GOOGLE_*`, `TOKEN_ENCRYPTION_KEY`, `APP_URL`… |
| Secret `thyrotrack-runtime`        | by hand (`kubectl create secret`) | `DATABASE_URL`, `PDF_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, and if needed `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` |

The `backup` and `migrate` initContainers only read `DATABASE_URL` from `thyrotrack-runtime`. A
changed Secret is only read by new pods: run `kubectl rollout restart deploy/backend -n thyrotrack`
afterwards (the `backup` initContainer takes a dump on that restart too). Commands to create the
Secrets: [`k8s/README.md`](../k8s/README.md).

> The root `.env` / `.env.example` and `.infisical-identity.env.example` belong to the former Docker
> Compose deployment (`docker-compose.yml`, `deploy.sh`), no longer used.

## Backend variables

### Core

| Variable        | Required        | Default                  | Description                                                                                                                                       |
| --------------- | --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`  | ✅              | —                        | PostgreSQL connection string (used by Prisma), for example `postgresql://<role>:<password>@<host>:5432/thyrotrack`. An optional `?schema=` parameter selects the PostgreSQL schema (`public` by default). |
| `JWT_SECRET`    | ✅ in production | a dev-only value        | Secret that signs session tokens. **In production the server refuses to start if it is missing or shorter than 32 characters**; elsewhere it warns and uses a development value. |
| `JWT_EXPIRES_IN`| ❌              | `30d`                    | Session token lifetime.                                                                                                                           |
| `PORT`          | ❌              | `3001`                   | Port the API listens on.                                                                                                                          |
| `NODE_ENV`      | ❌              | `development`            | `production` enables the production guards (`JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`) and switches the logs to one JSON line per event (pretty-printed otherwise). |
| `LOG_LEVEL`     | ❌              | `info` (`debug` in dev, `silent` under Vitest) | Minimum level written to the logs: `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Every request gets an access-log line and an `X-Request-Id` (echoed in the response, and in the body of a `500`). `/health` is never logged. |
| `FRONTEND_URL`  | ❌              | `http://localhost:5173`  | CORS allow-list, comma-separated. In production (ConfigMap): `https://thyrotrack.alithiel31.dev`. Only a safety net there, where nginx makes everything same-origin. |
| `APP_URL`       | ❌              | first entry of `FRONTEND_URL` | Canonical public URL of the frontend, used to build the links sent by email (verification, password reset). A single address, unlike `FRONTEND_URL`. |

### Email (Resend)

| Variable            | Required | Default                                 | Description                                                                                          |
| ------------------- | -------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `RESEND_API_KEY`    | ❌       | —                                       | Resend API key. Without it, sending is skipped with a warning — handy locally, but nobody can then verify an account by email. |
| `RESEND_FROM_EMAIL` | ❌       | `ThyroTrack <onboarding@resend.dev>`    | Sender address; use a verified domain in production.                                                 |
| `REMINDERS_ENABLED` | ❌       | `true`                                  | Email reminders (a loop every 5 min inside the backend, active only when `RESEND_API_KEY` is set). `false` turns them off, e.g. on a second instance. |

### Sign in with Google (OIDC)

| Variable               | Required | Default                                                  | Description                                                                                   |
| ---------------------- | -------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID`     | ❌       | —                                                        | OAuth client id. Empty = the feature is disabled and `GET /api/auth/oidc/google` answers `501`. |
| `GOOGLE_CLIENT_SECRET` | ❌       | —                                                        | OAuth client secret.                                                                          |
| `GOOGLE_REDIRECT_URI`  | ❌       | `http://localhost:3001/api/auth/oidc/google/callback`    | Must match **exactly** an "Authorized redirect URI" declared at Google — the **backend** URL, not the frontend's. |

### Google Health synchronisation

All empty = the feature is disabled and the Profile card answers `501`. Setup is described in the
[README](../README.md#optional-sync-google-health-weight--heart-rate--sleep).

| Variable                             | Required                       | Default                                                          | Description                                                                                              |
| ------------------------------------ | ------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GOOGLE_HEALTH_CLIENT_ID`            | ❌                             | —                                                                | OAuth client id for the user consent flow. Separate credentials from the login ones (sensitive scopes).   |
| `GOOGLE_HEALTH_CLIENT_SECRET`        | ❌                             | —                                                                | Matching secret.                                                                                         |
| `GOOGLE_HEALTH_REDIRECT_URI`         | ❌                             | `http://localhost:3001/api/integrations/google-health/callback`  | Must match the redirect URI declared at Google.                                                          |
| `TOKEN_ENCRYPTION_KEY`               | ✅ if the client id is set     | —                                                                | 64 hexadecimal characters (32 bytes) encrypting the stored tokens with AES-256-GCM. In production the server refuses to start without a valid one. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GOOGLE_HEALTH_PROJECT_NUMBER`       | ❌ (needed for the subscriber) | —                                                                | Google Cloud project **number** — not its text id (Google answers 400/403 otherwise).                     |
| `GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`  | ❌ (needed for the subscriber) | —                                                                | The **full JSON content** of the service account key (not a file path). Minimum role: Google Health API Editor. |
| `GOOGLE_HEALTH_WEBHOOK_SECRET`       | ❌ (needed for the subscriber) | —                                                                | Secret you choose, sent to Google at subscriber creation and echoed back in the `Authorization` header of every notification. Example: `node -e "console.log('Bearer ' + require('crypto').randomBytes(24).toString('hex'))"` |

The webhook subscriber is created at startup only when `GOOGLE_HEALTH_CLIENT_ID`,
`GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY` and `GOOGLE_HEALTH_PROJECT_NUMBER` are all set.

> **Rotating `TOKEN_ENCRYPTION_KEY`** makes every stored Google Health token undecryptable: users
> would have to link their device again. Rotating `JWT_SECRET` logs everybody out.

### PDF lab report import

| Variable                    | Required | Default                | Description |
| --------------------------- | -------- | ---------------------- | ----------- |
| `PDF_ENCRYPTION_KEY`        | ❌ (the import answers `501` without it) | — | 64 hexadecimal characters (32 bytes) encrypting the stored PDFs and remembered PDF passwords with AES-256-GCM. **Distinct from `TOKEN_ENCRYPTION_KEY`.** If set, it must be valid (production refuses to start otherwise). Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `PDF_ENCRYPTION_KEY_VERSION`| ❌       | `1`                    | Version of the key above, stored with every document (prepares a future rotation). |
| `ANTHROPIC_API_KEY`         | ❌       | —                      | Enables the AI fallback extraction (text only, anonymised, and only for users who opted in). Without it the rules-based extraction still works. |
| `ANTHROPIC_MODEL`           | ❌       | `claude-haiku-5-5`    | Model used by the fallback extraction (Haiku is enough for already-extracted text; switch to a larger model if a lab is misread). |
| `PDF_IMPORT_MAX_FILES`      | ❌       | `10`                   | Files per upload. |
| `PDF_IMPORT_MAX_BYTES`      | ❌       | `10485760` (10 MB)     | Size limit per file (a file between the limit and twice the limit is refused on its own; beyond, the whole upload is). |

The import also needs the `qpdf` binary (installed in the backend Docker image; for local
development install it with your package manager — `apt install qpdf`, `brew install qpdf`).

> **Rotating `PDF_ENCRYPTION_KEY`** makes every stored PDF and remembered PDF password undecryptable:
> there is no re-encryption tool yet. Stored PDFs live in the database (`lab_documents.dataEnc`,
> `bytea`), so they grow the database and its backups.

### Pro access (Stripe)

PDF lab report import is reserved for Pro accounts (see [Pro access and payment](./architecture.md#pro-access-and-payment)).

| Variable                   | Required | Default | Description |
| -------------------------- | -------- | ------- | ----------- |
| `FREE_IMPORT_LIMIT`        | ❌       | `3`     | Imports given **for life** to a non-Pro account. |
| `PRO_MONTHLY_IMPORT_LIMIT` | ❌       | `25`    | Imports per (UTC) month for a Pro account: bounds the Anthropic API cost. |
| `STRIPE_SECRET_KEY`        | ❌ (payments answer `501` without all three) | — | Stripe secret key. Prefer a **restricted key** (`rk_…`) limited to writing Checkout sessions and the customer portal, and reading subscriptions. The publishable key (`pk_…`) is **not** used: payment goes through Stripe Checkout (a hosted page). |
| `STRIPE_WEBHOOK_SECRET`    | ❌       | —       | `whsec_…` secret of the `https://<domain>/api/webhooks/stripe` endpoint. Without it the webhook answers `501`. |
| `STRIPE_PRICE_ID`          | ❌       | —       | `price_…` of the recurring product (test mode and live mode have separate prices). |

Setting up Stripe:

1. Create a product with a **recurring** price → `STRIPE_PRICE_ID`.
2. Add the webhook endpoint `https://<domain>/api/webhooks/stripe` subscribed to
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`
   and `customer.subscription.deleted` → `STRIPE_WEBHOOK_SECRET`. Locally,
   `stripe listen --forward-to localhost:3001/api/webhooks/stripe` prints the `whsec_…` to use.
3. Enable the **customer portal** (Settings → Billing → Customer portal): without it, "Manage
   subscription" fails.
4. Start in **test mode** (card `4242 4242 4242 4242`), then repeat steps 1 to 3 in live mode.

Recommended order in production: deploy with `STRIPE_SECRET_KEY` and `STRIPE_PRICE_ID`, create the
webhook endpoint (the URL must be reachable over HTTPS), then add `STRIPE_WEBHOOK_SECRET` and
restart the backend. Stripe only receives the account's email, never any health data. Taxes (Stripe Tax) are
not enabled.

### Rate limiting

| Variable                     | Default            | Description                                              |
| ---------------------------- | ------------------ | -------------------------------------------------------- |
| `RATE_LIMIT_WINDOW_MS`       | `900000` (15 min)  | Window of the global limiter                             |
| `RATE_LIMIT_MAX`             | `100`              | Requests per window per IP, whole API                    |
| `AUTH_RATE_LIMIT_WINDOW_MS`  | `900000` (15 min)  | Window of the `/api/auth` limiter                        |
| `AUTH_RATE_LIMIT_MAX`        | `20`               | Failed attempts per window per IP on `/api/auth` (successful requests are not counted) |

Three dedicated limiters have fixed values in `backend/src/index.ts`: `POST /api/lab-results/import` (20 requests / 15 min, each upload can trigger a paid LLM call), `POST /api/integrations/google-health/resync` (3 requests / hour) and `POST /api/billing/redeem` (10 requests / 15 min, against promo-code guessing); `backend/src/routers/account.router.ts` limits the account export and deletion to 10 requests / 15 min.

## Frontend

| Variable        | Description                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------- |
| `VITE_APP_NAME` | Present in `frontend/.env.example` but **read nowhere in the code**; it has no effect.         |

The frontend needs no configuration: it calls the relative path `/api`, which the Vite dev server
proxies to `http://localhost:3001` in development and nginx proxies to the `backend` Service
(`http://backend:3001`) in production.

## GitHub Actions

`ci.yml` needs no repository secret: the migration job starts its own throwaway PostgreSQL service
container, and the `publish` job pushes to GHCR with the built-in `GITHUB_TOKEN`. Dependabot and
CodeQL work with the default permissions.
