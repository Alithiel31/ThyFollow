# Local development

🇫🇷 [Version française](./development.fr.md)

[Back to the README](../README.md)

Prerequisites: Node.js 24 (`.nvmrc` — `nvm use`) and a PostgreSQL database.

## Database

Any PostgreSQL works. A throwaway one with Docker:

```bash
docker run -d --name thyrotrack-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=thyrotrack postgres:17
```

then `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/thyrotrack"` in `backend/.env`.

## Backend (port 3001)

```bash
cd backend
npm install
cp .env.example .env            # set DATABASE_URL and a JWT_SECRET (32+ characters)
npx prisma migrate deploy       # replays prisma/migrations on an empty database
                                # (npm install already generated the Prisma client in src/generated/prisma)
npm run db:seed                 # demo account: demo@thyrotrack.com / demo1234
npm run dev                     # tsx watch — reloads on change
```

Login is refused until an account's email is verified. Without `RESEND_API_KEY`, no email is sent,
so verify accounts you create by hand: open `npm run db:studio` and set `emailVerified` to `true` on
the user (or read `verificationToken` and call `POST /api/auth/verify-email`). The seeded demo account
is created already verified. Google sign-in and Google Health stay disabled (`501`) until their
variables are set — see [environment.md](./environment.md).

The PDF import (and its tests) needs the `qpdf` binary: `apt install qpdf`, `brew install qpdf`.
`scripts/e2e-lab-import.sh` is an end-to-end acceptance test of the import: it starts its own
backend (port 3055) on a **throwaway** database given in `E2E_DATABASE_URL` (see the header of the
script; not run in CI).

### Database changes

```bash
npx prisma migrate dev --name <what-changed>   # edit schema.prisma first; creates and applies a migration
npm run db:studio                               # browse the data
```

Always commit the generated migration with the `schema.prisma` change: the CI replays every
migration on an empty database, then runs `prisma migrate diff` and **fails if `schema.prisma`
contains changes that have no migration**. In production, the `migrate` initContainer applies them
(`prisma migrate deploy`) before every backend start, right after the `backup` initContainer has
dumped the database. The Prisma CLI is configured by `prisma.config.ts` (schema, migrations folder,
seed command).

### Routes

Everything is under `/api` except `/health` and `/graphql`. All routes need a session (the `thyro_session`
cookie, or `Authorization: Bearer <jwt>` outside a browser) unless marked public. With the cookie,
every request that changes data must also send `X-CSRF-Token` with the value of the `thyro_csrf`
cookie (the axios client does it); a Bearer token needs no CSRF header.

| Area               | Routes                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health (public)    | `GET /health`                                                                                                                                                       |
| Auth (public)      | `POST /api/auth/register` · `login` · `logout` · `verify-email` · `resend-verification` · `forgot-password` · `reset-password` — `GET /api/auth/oidc/google` and `…/callback` — `POST /api/auth/oidc/exchange` |
| Auth (session)     | `GET /api/auth/me` · `POST /api/auth/session` (turns a Bearer token into the cookie) · `POST`/`DELETE /api/auth/oidc/google/link`                                    |
| Daily log          | `GET /api/entries?from=&to=` · `GET /api/entries/:date` · `POST /api/entries` (upsert by date) · `DELETE /api/entries/:date`                                        |
| Lab results        | `GET`/`POST /api/lab-results` · `GET`/`PUT`/`DELETE /api/lab-results/:id` · `POST /api/lab-results/import` (Pro) · `POST /api/lab-results/import/:docId/confirm` · `DELETE /api/lab-results/import/:docId` · `GET /api/lab-results/documents/:docId` — PDF passwords: `GET`/`POST`/`DELETE /api/pdf-passwords` · `DELETE /api/pdf-passwords/:id` |
| Medications        | `GET`/`POST /api/medications` · `PUT`/`DELETE /api/medications/:id` · `GET /api/medications/intakes` · `POST`/`DELETE /api/medications/:id/intake` · `DELETE /api/medications/:id/dose-changes/:changeId` |
| Appointments       | `GET`/`POST /api/appointments` · `PUT`/`DELETE /api/appointments/:id`                                                                                               |
| Profile            | `GET`/`PUT /api/profile` · `PUT /api/profile/ai-extraction-consent` · `GET /api/profile/security/events` · `GET`/`PUT /api/profile/notifications` (reminders) |
| Account (GDPR)     | `GET /api/account/export` · `DELETE /api/account`                                                                                                                   |
| Pro access         | `POST /api/billing/checkout` · `POST /api/billing/portal` · `POST /api/billing/redeem` (promo code) · `POST /api/webhooks/stripe` (public, Stripe signature) — admin only: `GET`/`POST /api/admin/promo-codes` · `PATCH /api/admin/promo-codes/:id` |
| Analytics          | `GET /api/analytics/overview?days=` · `symptoms?days=` · `report`                                                                                                   |
| Articles           | `GET /api/articles` · `GET /api/articles/:slug` — admin only: `GET /api/articles/admin/all` · `POST /api/articles/admin` · `PUT`/`DELETE /api/articles/admin/:id`    |
| Google Health      | `POST`/`DELETE /api/integrations/google-health/link` · `POST /api/integrations/google-health/resync` · `GET /api/integrations/google-health/callback` (public, called by Google) · `POST /api/webhooks/google-health` (public, authenticated by its secret) |
| GraphQL            | `POST /graphql` — see [`backend/docs/graphql.md`](../backend/docs/graphql.md)                                                                                       |

Errors share the shape `{ "error": "…" }`, translated through `Accept-Language` (or `?lng=fr|en`).
Validation errors come from Zod; `400`/`413` a malformed or too large body, `401` a missing or
invalid token, `403` an admin-only route or a missing/wrong CSRF token, `429` the rate limiter, `501`
a feature whose credentials are not configured. The REST list in the
README is maintained by hand; the routers (`backend/src/routers/`) are the source of truth.

### Tests (backend)

```bash
npm test                # vitest run
npm run test:coverage   # same, plus a coverage summary and coverage/lcov.info
npm run lint            # eslint
npm run build           # tsc — type-check and compile to dist/
```

The suite covers the auth (session cookie, CSRF) and OIDC controllers, the PDF lab report import,
billing, the account export and deletion, reminders, the Google Health webhook, sync and subscriber,
token encryption, the error handler, `/health`, and the GraphQL resolvers and DataLoaders. It uses
mocks and needs neither a database nor the network. One exception: `lib/pdfDecrypt.test.ts`
drives the real `qpdf` binary and is skipped with a warning when it is not installed (`apt-get
install qpdf`, `brew install qpdf`); the import controller tests replace `decryptPdf` with an
in-memory fake so they run everywhere. `vitest.config.ts` excludes `dist/`: without it, the
compiled copy produced by `npm run build` would run every test a second time. The logger is silent
under Vitest (`LOG_LEVEL=debug npm test` to see the logs) and the tests set their own `JWT_SECRET`.

**Coverage thresholds** are set in `vitest.config.ts` of each package, just below the measured
coverage: `npm run test:coverage` (run by CI) fails if coverage drops. Raise them when coverage
improves, never lower them to get a change through. CI also publishes each package's `lcov.info`
as a run artifact.

## Frontend (port 5173)

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

The Vite dev server proxies `/api` to `http://localhost:3001` (`vite.config.ts`), so the browser
stays on one origin exactly as in production.

| Command           | What it does                                          |
| ----------------- | ----------------------------------------------------- |
| `npm run dev`     | Dev server                                            |
| `npm run build`   | `tsc && vite build` → `dist/` (type-check + bundle)   |
| `npm run preview` | Serves the build                                      |
| `npm run lint`    | eslint                                                |
| `npm test`        | vitest (jsdom + Testing Library)                      |
| `npm run test:coverage` | same, plus a coverage summary and `coverage/lcov.info` |
| `npm run format`  | prettier                                              |

The tests cover the API client (session, CSRF header), the authentication screens, the daily log,
the dashboard, lab results and the PDF import, medications, the "Learn" pages, the profile, the OAuth
callback, the app shell and the error boundary.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

| Job          | What it checks                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `backend`    | `npm ci`, lint, `npm run build` (type-check), `npm run test:coverage` (installs `qpdf` first); `lcov.info` uploaded as the `coverage-backend` artifact |
| `frontend`   | `npm ci`, lint, `npm run build`, `npm run test:coverage`; `lcov.info` uploaded as the `coverage-frontend` artifact        |
| `docker`     | Builds both images (`linux/arm64`, native ARM runner, no push), with a GitHub Actions layer cache                       |
| `migrations` | Starts PostgreSQL 17, runs `prisma migrate deploy`, then fails if `schema.prisma` and the migrations have drifted apart  |
| `audit`      | `npm audit --omit=dev --audit-level=high` on both packages                                                               |
| `publish`    | Only after a merge to `main`, once `backend`, `frontend`, `docker` and `migrations` are green: builds `linux/amd64` + `linux/arm64` and pushes the images to GHCR (`ghcr.io/alithiel31/thyfollow-{backend,frontend}`), tagged `sha-<commit>` (the one deployed) and `main` |

`codeql.yml` runs a CodeQL analysis on push, pull request and weekly; its alerts on a pull request
show up as the `CodeQL` check. Dependabot (weekly) groups
dev dependencies and ignores **major** version bumps — those are done by hand, one at a time — and
Node's major version is changed manually too (Dockerfiles and `.nvmrc`).

Reproduce before pushing:

```bash
(cd backend  && npm run lint && npm run build && npm run test:coverage)
(cd frontend && npm run lint && npm run build && npm run test:coverage)
```

## Docker images

```bash
docker build -t thyfollow-backend:local backend
docker build -t thyfollow-frontend:local frontend
```

Production does not build anything: it runs the images published by CI on k3s, deployed with
`k8s/deploy.sh` (see [`k8s/README.md`](../k8s/README.md)). The `migrate` and `backup` initContainers
run before the backend; the seed is never run in production (run `npm run db:seed` from a development
checkout pointed at the target database if you really need demo data).

The root `docker-compose.yml` / `docker-compose.build.yml` belong to the former Docker Compose
deployment, no longer used. When something fails, start with [troubleshooting.md](./troubleshooting.md).
