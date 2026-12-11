# Développement local

🇬🇧 [English version](./development.md)

[Retour au README](../README.fr.md)

Prérequis : Node.js 24 (`.nvmrc` — `nvm use`) et une base PostgreSQL.

## Base de données

N'importe quel PostgreSQL convient. Une base jetable avec Docker :

```bash
docker run -d --name thyrotrack-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=thyrotrack postgres:17
```

puis `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/thyrotrack"` dans `backend/.env`.

## Backend (port 3001)

```bash
cd backend
npm install
cp .env.example .env            # renseigner DATABASE_URL et un JWT_SECRET (32 caractères ou plus)
npx prisma migrate deploy       # rejoue prisma/migrations sur une base vide
                                # (npm install a déjà généré le client Prisma dans src/generated/prisma)
npm run db:seed                 # compte de démo : demo@thyrotrack.com / demo1234
npm run dev                     # tsx watch — rechargement à chaque modification
```

La connexion est refusée tant que le courriel d'un compte n'est pas vérifié. Sans `RESEND_API_KEY`,
aucun courriel n'est envoyé : vérifier à la main les comptes que vous créez, en ouvrant
`npm run db:studio` pour passer `emailVerified` à `true` sur l'utilisateur (ou en lisant
`verificationToken` puis en appelant `POST /api/auth/verify-email`). Le compte de démo du seed est
créé déjà vérifié. La connexion Google et Google Health restent désactivées (`501`) tant que leurs
variables ne sont pas définies — voir [environment.fr.md](./environment.fr.md).

L'import de PDF (et ses tests) a besoin du binaire `qpdf` : `apt install qpdf`, `brew install qpdf`.
`scripts/e2e-lab-import.sh` est une recette de bout en bout de l'import : il démarre son propre
backend (port 3055) sur une base **jetable** donnée dans `E2E_DATABASE_URL` (voir l'en-tête du
script ; non lancé en CI).

### Changements de base de données

```bash
npx prisma migrate dev --name <ce-qui-change>   # modifier schema.prisma d'abord ; crée et applique une migration
npm run db:studio                                # parcourir les données
```

Toujours commiter la migration générée avec la modification de `schema.prisma` : la CI rejoue chaque
migration sur une base vide, puis lance `prisma migrate diff` et **échoue si `schema.prisma` contient
des changements sans migration**. En production, l'initContainer `migrate` les applique
(`prisma migrate deploy`) avant chaque démarrage du backend, juste après le dump de la base par
l'initContainer `backup`. La CLI Prisma est configurée par `prisma.config.ts` (schéma, dossier des
migrations, commande de seed).

### Routes

Tout est sous `/api` sauf `/health` et `/graphql`. Toutes les routes exigent une session (cookie
`thyro_session`, ou `Authorization: Bearer <jwt>` hors navigateur) sauf mention « public ». Avec le
cookie, toute requête qui modifie des données doit aussi envoyer `X-CSRF-Token` avec la valeur du
cookie `thyro_csrf` (le client axios s'en charge) ; un jeton Bearer n'a pas besoin d'en-tête CSRF.

| Domaine            | Routes                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Santé (public)     | `GET /health`                                                                                                                                                       |
| Auth (public)      | `POST /api/auth/register` · `login` · `logout` · `verify-email` · `resend-verification` · `forgot-password` · `reset-password` — `GET /api/auth/oidc/google` et `…/callback` — `POST /api/auth/oidc/exchange` |
| Auth (session)     | `GET /api/auth/me` · `POST /api/auth/session` (transforme un jeton Bearer en cookie) · `POST`/`DELETE /api/auth/oidc/google/link` |
| Journal quotidien  | `GET /api/entries?from=&to=` · `GET /api/entries/:date` · `POST /api/entries` (upsert par date) · `DELETE /api/entries/:date`                                       |
| Analyses de sang   | `GET`/`POST /api/lab-results` · `GET`/`PUT`/`DELETE /api/lab-results/:id` · `POST /api/lab-results/import` (Pro) · `POST /api/lab-results/import/:docId/confirm` · `DELETE /api/lab-results/import/:docId` · `GET /api/lab-results/documents/:docId` — mots de passe de PDF : `GET`/`POST`/`DELETE /api/pdf-passwords` · `DELETE /api/pdf-passwords/:id` |
| Médicaments        | `GET`/`POST /api/medications` · `PUT`/`DELETE /api/medications/:id` · `GET /api/medications/intakes` · `POST`/`DELETE /api/medications/:id/intake` · `DELETE /api/medications/:id/dose-changes/:changeId` |
| Rendez-vous        | `GET`/`POST /api/appointments` · `PUT`/`DELETE /api/appointments/:id`                                                                                               |
| Profil             | `GET`/`PUT /api/profile` · `PUT /api/profile/ai-extraction-consent` · `GET /api/profile/security/events` · `GET`/`PUT /api/profile/notifications` (rappels) |
| Compte (RGPD)      | `GET /api/account/export` · `DELETE /api/account`                                                                                                                   |
| Accès Pro          | `POST /api/billing/checkout` · `POST /api/billing/portal` · `POST /api/billing/redeem` (code promo) · `POST /api/webhooks/stripe` (public, signature Stripe) — administrateur : `GET`/`POST /api/admin/promo-codes` · `PATCH /api/admin/promo-codes/:id` |
| Analyses           | `GET /api/analytics/overview?days=` · `symptoms?days=` · `report`                                                                                                   |
| Articles           | `GET /api/articles` · `GET /api/articles/:slug` — administrateur : `GET /api/articles/admin/all` · `POST /api/articles/admin` · `PUT`/`DELETE /api/articles/admin/:id` |
| Google Health      | `POST`/`DELETE /api/integrations/google-health/link` · `POST /api/integrations/google-health/resync` · `GET /api/integrations/google-health/callback` (public, appelé par Google) · `POST /api/webhooks/google-health` (public, authentifié par son secret) |
| GraphQL            | `POST /graphql` — voir [`backend/docs/graphql.md`](../backend/docs/graphql.md)                                                                                      |

Les erreurs ont toutes la forme `{ "error": "…" }`, traduites selon `Accept-Language` (ou `?lng=fr|en`).
Les erreurs de validation viennent de Zod ; `400`/`413` un corps mal formé ou trop gros, `401` un
jeton absent ou invalide, `403` une route réservée aux administrateurs ou un jeton CSRF absent ou
faux, `429` le limiteur de débit, `501` une fonctionnalité dont les identifiants
ne sont pas configurés. La liste REST du README est tenue à la main ; les routeurs
(`backend/src/routers/`) font foi.

### Tests (backend)

```bash
npm test                # vitest run
npm run test:coverage   # idem, plus un résumé de couverture et coverage/lcov.info
npm run lint            # eslint
npm run build           # tsc — vérification des types et compilation vers dist/
```

La suite couvre les contrôleurs d'authentification (cookie de session, CSRF) et OIDC, l'import de
bilans PDF, la facturation, l'export et la suppression du compte, les rappels, le webhook, la synchro
et l'abonné Google Health, le chiffrement des jetons, le gestionnaire d'erreurs, `/health`, ainsi que
les resolvers et DataLoaders GraphQL. Elle utilise des simulacres et n'a besoin ni d'une base de données ni du réseau. Une
exception : `lib/pdfDecrypt.test.ts` pilote le vrai binaire `qpdf` et est sautée avec un avertissement
s'il n'est pas installé (`apt-get install qpdf`, `brew install qpdf`) ; les tests du contrôleur
d'import remplacent `decryptPdf` par un faux en mémoire et tournent donc partout. `vitest.config.ts`
exclut `dist/` : sans cela, la copie compilée produite par `npm run build` ferait tourner chaque test
une seconde fois. Le logger est muet sous Vitest (`LOG_LEVEL=debug npm test` pour voir les journaux)
et les tests fixent leur propre `JWT_SECRET`.

**Seuils de couverture** : fixés dans le `vitest.config.ts` de chaque paquet, juste sous la couverture
mesurée ; `npm run test:coverage` (lancé par la CI) échoue si la couverture recule. Les remonter
quand elle progresse, ne jamais les baisser pour faire passer un changement. La CI publie aussi le
`lcov.info` de chaque paquet en artefact du run.

## Frontend (port 5173)

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Le serveur de développement Vite proxifie `/api` vers `http://localhost:3001` (`vite.config.ts`) : le
navigateur reste sur une seule origine, exactement comme en production.

| Commande          | Effet                                                    |
| ----------------- | -------------------------------------------------------- |
| `npm run dev`     | Serveur de développement                                 |
| `npm run build`   | `tsc && vite build` → `dist/` (types + bundle)           |
| `npm run preview` | Sert le build                                            |
| `npm run lint`    | eslint                                                   |
| `npm test`        | vitest (jsdom + Testing Library)                         |
| `npm run test:coverage` | idem, plus un résumé de couverture et `coverage/lcov.info` |
| `npm run format`  | prettier                                                 |

Les tests couvrent le client API (session, en-tête CSRF), les écrans d'authentification, le journal
quotidien, le tableau de bord, les analyses et l'import de PDF, les médicaments, les pages
« Comprendre », le profil, le callback OAuth, la coquille de l'app et l'error boundary.

## Intégration continue

`.github/workflows/ci.yml` tourne à chaque push et pull request vers `main` :

| Job          | Ce qu'il vérifie                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `backend`    | `npm ci`, lint, `npm run build` (types), `npm run test:coverage` (après installation de `qpdf`) ; `lcov.info` publié en artefact `coverage-backend` |
| `frontend`   | `npm ci`, lint, `npm run build`, `npm run test:coverage` ; `lcov.info` publié en artefact `coverage-frontend`             |
| `docker`     | Construit les deux images (`linux/arm64`, runner ARM natif, sans push), avec un cache de couches GitHub Actions          |
| `migrations` | Démarre PostgreSQL 17, lance `prisma migrate deploy`, puis échoue si `schema.prisma` et les migrations ont divergé        |
| `audit`      | `npm audit --omit=dev --audit-level=high` sur les deux paquets                                                            |
| `publish`    | Après un merge sur `main` uniquement, une fois `backend`, `frontend`, `docker` et `migrations` verts : construit `linux/amd64` + `linux/arm64` et pousse les images sur GHCR (`ghcr.io/alithiel31/thyfollow-{backend,frontend}`), taguées `sha-<commit>` (celle qu'on déploie) et `main` |

`codeql.yml` lance une analyse CodeQL à chaque push, pull request et chaque semaine ; ses alertes sur
une pull request apparaissent dans le check `CodeQL`. Dependabot
(hebdomadaire) regroupe les dépendances de développement et ignore les montées de version **majeures** —
faites à la main, une par une — ; la version majeure de Node se change aussi à la main (Dockerfiles et
`.nvmrc`).

Reproduire avant de pousser :

```bash
(cd backend  && npm run lint && npm run build && npm run test:coverage)
(cd frontend && npm run lint && npm run build && npm run test:coverage)
```

## Images Docker

```bash
docker build -t thyfollow-backend:local backend
docker build -t thyfollow-frontend:local frontend
```

La production ne construit rien : elle fait tourner sur k3s les images publiées par la CI, déployées
par `k8s/deploy.sh` (voir [`k8s/README.md`](../k8s/README.md)). Les initContainers `backup` et
`migrate` passent avant le backend ; le seed n'est jamais lancé en production (lancer
`npm run db:seed` depuis une copie de développement pointée vers la base visée si des données de démo
sont vraiment nécessaires).

`docker-compose.yml` / `docker-compose.build.yml` à la racine appartiennent à l'ancien déploiement
Docker Compose, plus utilisé. En cas de problème, commencer par
[troubleshooting.fr.md](./troubleshooting.fr.md).
