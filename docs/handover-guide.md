# Handover guide

🇫🇷 [Version française](./handover-guide.fr.md)

[Back to the README](../README.md)

ThyroTrack (repository `ThyFollow`) has a single real maintainer (**Jacques Duchamplecheval**,
GitHub alias `Alithiel31`). This document exists so that someone else — or Jacques himself after a
long break — can take the project over without rebuilding from memory what is documented
elsewhere, scattered, or known only to the maintainer. It points to the existing documentation
rather than duplicating it, and lists what you need to *have access to* in order to act, not just
to *understand*. The application stores **personal health data**, which makes the access and
backup questions below more than formalities.

---

## 1. Understanding the project — suggested reading order

1. [README.md](../README.md) — overview, features, local setup, Google credentials setup
2. [architecture.md](./architecture.md) — request path, authentication, Google Health sync, data model
3. [environment.md](./environment.md) — every environment variable
4. [development.md](./development.md) — run it locally, routes, tests, CI
5. [`k8s/README.md`](../k8s/README.md) — production deployment on k3s, Secrets, dumps and restore (in French)
6. [`backend/docs/graphql.md`](../backend/docs/graphql.md) — why the GraphQL layer exists and how it works
7. [troubleshooting.md](./troubleshooting.md), [SECURITY.md](../.github/SECURITY.md), [CONTRIBUTING.md](../.github/CONTRIBUTING.md)
8. [CHANGELOG.md](../CHANGELOG.md) — detailed history of the decisions (in French)

---

## 2. What runs, and where

| Component         | Where                                                          | How to reach it                                                                                              |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Application       | `thyrotrack.alithiel31.dev`                                    | Public domain, HTTPS through a Cloudflare Tunnel (`cloudflared`, running in the cluster)                     |
| Hosting           | A self-hosted, single-node **k3s** cluster                     | `kubectl` from the workstation (context set in `k8s-local/deploy.env`); private network access to the node   |
| Workloads         | Namespace `thyrotrack`: Deployments and Services `backend` and `frontend`, Ingress, ConfigMap (`k8s/`) | `kubectl get pods -n thyrotrack`                                         |
| Ingress           | **Traefik** bundled with k3s                                   | `k8s/ingress.yaml` routes the public domain to `frontend`                                                    |
| Database          | **PostgreSQL 17**, a native instance on the node, **outside the cluster** | Database `thyrotrack` and an application role, reached with the `DATABASE_URL` of the `thyrotrack-runtime` Secret |
| Deployment        | **Triggered by hand**: `./k8s/deploy.sh` from the workstation  | CI publishes amd64 + arm64 images to GHCR after every merge; the `backup` then `migrate` initContainers run before the backend |
| Email             | **Resend**                                                     | Account holding the API key and the verified sending domain                                                  |
| Google            | A Google Cloud project                                         | OAuth client (login), OAuth client (Google Health), service account (webhook subscriber), consent screen     |
| Payment           | **Stripe** (optional)                                          | Account, recurring price, webhook endpoint, customer portal                                                  |

Cluster-specific values (node name, dump folder, kubectl context) are **not** in the repository: they
live in the local overlay `k8s-local/` (git-ignored, template `k8s-local.example/`).

**Deploying and rolling back.** Every merge to `main` makes CI build and publish the images
(`ghcr.io/alithiel31/thyfollow-{backend,frontend}:sha-<commit>`). `./k8s/deploy.sh`, run from the
workstation, deploys the latest `main`; `./k8s/deploy.sh --tag sha-<commit>` deploys any published
version, which is also the rollback (the script prints the version online before deploying). Each new
backend pod first dumps the database (`backup` initContainer, 10 dumps kept on the node), so a
rollback across a destructive migration also needs that dump restored. Details and restore
procedure: [`k8s/README.md`](../k8s/README.md).

**Protection of `main`.** A GitHub ruleset requires a pull request, blocks force pushes and
deletion, and requires the checks `Backend`, `Frontend`, `Docker build` (both images) and
`Migrations` to pass with a branch up to date. `Audit` and `Publish image` are deliberately not
required: a new dependency advisory must not block the very pull request that fixes it, and
`Publish` only runs on `main`.

---

## 3. Secrets and access needed to act

No real secret is stored in this repository (see `.gitignore`, [SECURITY.md](../.github/SECURITY.md)). To
take the project over in practice you need access to the following — **to be completed by the
current maintainer** (password manager in use, or any other secure way of handing them over):

- **Administrator access to the GitHub repository** [`Alithiel31/ThyFollow`](https://github.com/Alithiel31/ThyFollow)
- **The content of the `thyrotrack-env` and `thyrotrack-runtime` Secrets** — or the means to rebuild them from the templates ([environment.md](./environment.md)): `DATABASE_URL`, `JWT_SECRET`, `RESEND_API_KEY`, the Google credentials, the Stripe keys
- **`TOKEN_ENCRYPTION_KEY` and `PDF_ENCRYPTION_KEY`** — the values that cannot be regenerated painlessly: without the original `TOKEN_ENCRYPTION_KEY`, every stored Google Health token is lost and each user must link their device again; without the original `PDF_ENCRYPTION_KEY`, every stored PDF and remembered PDF password is unreadable
- **Superuser access to the PostgreSQL instance** (to create the role and database, restore a backup)
- **Google Cloud project**: OAuth consent screen, the two OAuth clients, the service account and its JSON key, the project number
- **Resend account** and the DNS of the sending domain
- **Cloudflare account** (tunnel and domain `alithiel31.dev`)
- **Access to the cluster** (`kubeconfig`) and **SSH or physical access to the node** (PostgreSQL, dump folder), plus the local overlay `k8s-local/`
- **Stripe account**, if card payments are enabled

> The first administrator cannot be created from the application: nothing in the API grants the
> `ADMIN` role. It is set directly in the database
> (`UPDATE users SET role = 'ADMIN' WHERE email = '…'`).

---

## 4. Bringing the service back from scratch

If the node is lost or replaced but the code and the secrets above are available:

1. Install k3s (it ships Traefik) and point `kubectl` at it from the workstation.
2. Install PostgreSQL 17 natively on the node, then create the role and database:
   `CREATE ROLE <role> LOGIN PASSWORD '…'; CREATE DATABASE thyrotrack OWNER <role>;`
   Make it listen on an address the pods can reach, and allow the pod network in `pg_hba.conf`
   (and in the firewall). Details: [`k8s/README.md`](../k8s/README.md).
3. **Restore the latest backup** into `thyrotrack` if one exists — see the section below. Otherwise
   the `migrate` initContainer creates an empty schema by replaying the migrations.
4. Create the dump folder on the node (owned by uid 1000) and the local overlay `k8s-local/` from
   `k8s-local.example/` (node name, dump folder, kubectl context).
5. Create the `thyrotrack` namespace and the `thyrotrack-env` / `thyrotrack-runtime` Secrets
   ([environment.md](./environment.md), [`k8s/README.md`](../k8s/README.md)).
6. Deploy `cloudflared` in the cluster and point the tunnel's public hostname
   `thyrotrack.alithiel31.dev` at the k3s Traefik Service.
7. `./k8s/deploy.sh`, then check `kubectl get pods -n thyrotrack` (both pods `Running` and ready) and
   the public `/health`.
8. If Google Health is used: check the backend log (`kubectl logs -n thyrotrack deploy/backend`) for
   `Google Health webhook subscriber "thyrotrack-webhook" created.` and that the Google redirect
   URIs still match the public domain.

---

## 5. Known risks to keep in mind

- **Single maintainer** — this document reduces the risk without removing it; consider eventually
  sharing read access to the list of secrets with a second trusted person.
- **Backups.** PostgreSQL runs outside the cluster, so its regular backups are handled on the host,
  outside this repository (nightly dumps copied off-site, with an alert on failure — to be described
  in "To be completed" below). On top of that, the `backup` initContainer dumps the database before
  every backend start (10 dumps kept on the node). A restore test is still to be dated; for health
  data, an untested backup is not a backup.
- **A test database dump is in the public git history.** `thyrotrack_backup_20260822.dump` was
  committed (commit `1911941`) and untracked afterwards (commit `4f63ba7`). It dates from
  2026-08-22 and holds only test data entered by the maintainer, before any personal data was
  loaded (real use started in mid-October 2026). Decision: the history is **not** rewritten. Only
  the password hash of the test account(s) is concerned; change that password anywhere it was reused.
  Any future dump that holds real data must never be committed: if one is, treat it as disclosed
  to everybody who can read the repository, rotate what needs rotating and purge the history
  (including the pull-request refs, through GitHub support).
- **Session tokens in an `HttpOnly` cookie** with a 30-day lifetime (`JWT_EXPIRES_IN`) — a cross-site
  scripting flaw cannot read them, but could still act on the user's behalf while the page is open;
  the CSP in `frontend/nginx.conf` (`script-src 'self'`) remains the mitigation.
  They can be revoked: incrementing `User.tokenVersion` (done automatically on password reset)
  invalidates every session of that user.
- **Client IP behind several proxies.** nginx replaces `X-Forwarded-For` with the IP read from
  `CF-Connecting-IP` (set by Cloudflare), and the backend trusts that single hop (`trust proxy` set to
  `1`). A request that did not go through Cloudflare (direct access from the local network) keeps
Traefik's IP. If the
  topology changes (no more Cloudflare, another proxy), revisit `set_real_ip_from` / `real_ip_header`
  in `frontend/nginx.conf`, then check from two different networks that the `RateLimit-Remaining`
  counters are independent.
- **Google Health parsing is best-effort** — `fetchDailyMetrics` was written without real payloads
  (see the CHANGELOG), so synced values may be missing or wrong until verified.
- **Google consent screen in testing mode** — while the application is not published, only listed test
  users can sign in or link Google Health, and Google may expire their authorisation periodically.
- **Single hardware point** — one self-hosted node running both the cluster and PostgreSQL; no
  redundancy or failover plan.

---

## To be completed by the maintainer

These fields are deliberately left empty — they concern personal information or credentials that do
not belong in a repository:

- [ ] Where the secrets listed in section 3 are stored (password manager, digital vault…) and who else can reach them
- [ ] Date of the last **restore test** of a PostgreSQL backup (restore a recent dump into a scratch database and check it)
- [x] Contents of `thyrotrack_backup_20260822.dump` and the decision taken about the git history (test data only, history kept — see section 5)
- [ ] Registrar of the domain `alithiel31.dev` and the account credentials
- [ ] Trusted person(s) to contact if the maintainer is unavailable for a long time
- [ ] How the nightly PostgreSQL backups are made and where they are copied
- [ ] Physical location of the node and how to access it in an emergency
- [ ] Status of the Google OAuth consent screens (testing or published) and the list of test users
