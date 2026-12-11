# Architecture

🇬🇧 [English version](./architecture.md)

[Retour au README](../README.fr.md)

Vue d'ensemble du système, du navigateur jusqu'à la base de données et aux services externes :

```mermaid
flowchart LR
    PWA[PWA React]

    subgraph K3S["Cluster k3s — namespace thyrotrack"]
        CFD[cloudflared<br/>connecteur du tunnel]
        TR[Traefik<br/>contrôleur d'ingress]
        subgraph FE["pod frontend"]
            NG[nginx<br/>statique + proxy /api/*]
        end
        subgraph BE["pod backend"]
            API[Express + TypeScript<br/>REST + GraphQL · :3001]
        end
    end

    CF[Cloudflare]
    DB[("PostgreSQL 17<br/>natif, sur le nœud")]
    G[Google<br/>OIDC · Health API]
    R[Resend<br/>courriel transactionnel]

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

Le navigateur ne parle jamais qu'à nginx. nginx sert le build React et proxifie `/api/*` (et
`/health`) vers le Service `backend` dans le cluster — en same-origin, donc sans CORS en production.
Le backend est le seul composant qui parle à PostgreSQL (via Prisma), à Resend et à Google. Aucun
port n'est publié sur le nœud : le connecteur du tunnel Cloudflare transmet au Traefik fourni avec
k3s, et l'`Ingress` de `k8s/ingress.yaml` route `thyrotrack.alithiel31.dev` vers le Service
`frontend`.

PostgreSQL n'est **pas** dans le cluster. C'est une instance native sur le nœud, jointe avec la
`DATABASE_URL` du Secret `thyrotrack-runtime` ; l'overlay local épingle le pod backend sur ce nœud
(voir [`k8s/README.md`](../k8s/README.md)). Le rôle applicatif et la base doivent exister avant le
premier démarrage, et `pg_hba.conf` doit accepter les connexions venant du réseau des pods.

### Mono-instance par construction

Le backend tourne en **un seul** processus (`replicas: 1` dans `k8s/backend.yaml`), et plusieurs
mécanismes le supposent. Faire tourner deux pods backend demanderait de déplacer chacun d'eux vers un
store partagé (Redis ou la base) :

| Mécanisme | Où il vit | Conséquence à deux instances |
| --- | --- | --- |
| Codes d'échange OIDC (`lib/oidcExchange.ts`) | `Map` en mémoire, TTL 60 s | le retour de Google et l'appel `/auth/oidc/exchange` peuvent tomber sur deux instances différentes : connexion refusée |
| Cache de discovery OIDC (`lib/oidc.ts`) | niveau module | sans effet (un appel de discovery de plus par instance) |
| Limitation de débit (`express-rate-limit`) | store en mémoire | quotas comptés par instance, donc doublés de fait |
| Boucle des rappels par email (`lib/reminders.ts`) | `setInterval` dans le processus | chaque rappel partirait deux fois ; mettre `REMINDERS_ENABLED=false` sur toutes les instances sauf une (la clé unique de `ReminderLog` reste le dernier filet) |
| Abonné projet Google Health (`lib/googleHealthSubscriber.ts`) | créé une fois au démarrage | idempotent : la seconde instance le trouve déjà en place |

---

## Authentification

```mermaid
sequenceDiagram
    participant B as Navigateur
    participant A as Backend
    participant R as Resend
    participant G as Google

    Note over B,R: Courriel + mot de passe
    B->>A: POST /api/auth/register
    A->>R: lien de confirmation (24 h)
    B->>A: POST /api/auth/verify-email {token}
    A-->>B: utilisateur + Set-Cookie thyro_session (JWT) + thyro_csrf
    B->>A: POST /api/auth/login
    A-->>B: utilisateur + Set-Cookie thyro_session (JWT, 30 j par défaut) + thyro_csrf

    Note over B,G: Se connecter avec Google (OIDC)
    B->>A: GET /api/auth/oidc/google
    A-->>B: 302 vers Google (state, nonce, PKCE dans un cookie httpOnly de 5 min)
    G-->>A: GET /api/auth/oidc/google/callback?code=…
    A-->>B: 302 /oauth/callback?code=<code opaque à usage unique>
    B->>A: POST /api/auth/oidc/exchange {code}
    A-->>B: Set-Cookie thyro_session (JWT) + thyro_csrf
```

- **JWT** — signé avec `JWT_SECRET` (en production, le serveur refuse de démarrer sous 32 caractères),
  transporté dans le cookie `thyro_session` : `HttpOnly`, `SameSite=Strict`, `Secure` en production
  (`backend/src/lib/sessionCookie.ts`). Le JavaScript du frontend ne le voit jamais ; une faille XSS ne
  peut donc pas l'exfiltrer. Contre le CSRF, une requête authentifiée par cookie qui modifie des données
  doit recopier dans l'en-tête `X-CSRF-Token` le jeton du cookie lisible `thyro_csrf` (posé avec la
  session, recopié par le client axios), sinon `403` — middleware `csrfProtection`, monté avant toutes
  les routes.
  `Authorization: Bearer <token>` reste accepté pour les clients hors navigateur. Un `401` reçu pendant
  une session ouverte redirige vers `/login` ; `POST /api/auth/logout` efface le cookie.
- **Mots de passe** — bcrypt (coût 12), 8 caractères minimum. Un compte créé via Google n'a pas de mot
  de passe local tant que l'utilisateur n'en définit pas un (`User.password` est nullable). Un compte
  ne peut pas se connecter avant d'avoir vérifié son courriel.
- **OIDC** — géré avec `openid-client` (code d'autorisation + PKCE). Le JWT n'apparaît jamais dans une
  URL : le callback redirige avec un code opaque de courte durée que la SPA échange. La liaison et la
  déliaison de Google sur un compte existant sont `POST`/`DELETE /api/auth/oidc/google/link`,
  protégées par le JWT.
- **Traçabilité** — connexions, liaisons, conflits et échecs sont écrits dans `auth_events`
  (`AuthEventType`, avec IP et user agent) et exposés à l'utilisateur par `GET /api/profile/security/events`.
- **Rôles** — `USER` ou `ADMIN`. `requireAdmin` relit le rôle en base à chaque requête au lieu de se
  fier au token : un rôle révoqué prend effet immédiatement. Les administrateurs gèrent le contenu
  éditorial (`/admin/articles`).

---

## Synchronisation Google Health

Fonctionnalité distincte de « Se connecter avec Google » : elle pré-remplit **poids, fréquence
cardiaque et heures de sommeil** dans le journal quotidien depuis un appareil connecté (par exemple
une Pixel Watch). Deux identifiants distincts interviennent :

```mermaid
sequenceDiagram
    participant U as Utilisateur
    participant A as Backend
    participant G as Google Health API

    U->>A: POST /api/integrations/google-health/link
    A-->>U: URL de consentement Google
    G-->>A: callback — jetons d'accès + de rafraîchissement
    A->>A: les chiffre (AES-256-GCM) et les stocke

    Note over A,G: Au démarrage, une fois par projet
    A->>G: crée l'abonné webhook du projet (compte de service)

    G->>A: POST /api/webhooks/google-health (Authorization: secret)
    A-->>G: 204 immédiat
    A->>G: récupère les valeurs du jour avec le jeton de l'utilisateur
    A->>A: fusionne dans DailyEntry
```

- **OAuth utilisateur** (`GOOGLE_HEALTH_CLIENT_ID`/`SECRET`) — chaque utilisateur consent une fois. Les
  jetons sont stockés **chiffrés** dans `google_health_connections` (`lib/crypto.ts`, AES-256-GCM avec
  `TOKEN_ENCRYPTION_KEY` ; une valeur altérée échoue au déchiffrement au lieu de renvoyer du bruit).
- **Compte de service** (`GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`) — gère **un seul abonné au niveau du
  projet**, créé au démarrage du backend s'il est absent. Google lui route ensuite les notifications
  de tous les utilisateurs consentants.
- **Webhook** — l'endpoint vérifie que l'en-tête `Authorization` vaut `GOOGLE_HEALTH_WEBHOOK_SECRET`,
  répond à la négociation de validation en deux requêtes que Google effectue à la création de
  l'abonné (200 avec le secret, 401 sans), répond `204` aussitôt et traite le contenu en tâche de fond.
  Il doit être joignable en **HTTPS public** ; impossible sur `localhost`.
- **Règle de fusion** — une valeur saisie par l'utilisateur n'est **jamais écrasée**. Chacun des trois
  champs a une colonne `*Source` (`MANUAL` ou `GOOGLE_HEALTH`) ; une synchro ne remplit un champ que
  s'il est vide ou déjà synchronisé. Modifier un champ à la main remet sa source à `MANUAL`.
- **Lacune connue** — la forme du JSON renvoyé par les endpoints `dataTypes/{type}/dataPoints` n'a pas
  pu être vérifiée sur des données réelles ; `fetchDailyMetrics` dans `lib/googleHealth.ts` est une
  hypothèse raisonnable (voir `[Unreleased] > À faire` du CHANGELOG).

---

## Import de bilans PDF

Les PDF de prises de sang déposés sur la page des analyses sont lus automatiquement et ajoutés au
carnet **après relecture des valeurs extraites par l'utilisateur**.

```mermaid
sequenceDiagram
    participant U as Utilisateur
    participant A as Backend
    participant Q as qpdf
    participant L as API Anthropic (optionnelle)

    U->>A: POST /api/lab-results/import (jusqu'à 10 PDF, mot de passe optionnel)
    A->>Q: déchiffrement (fichier de mot de passe, jamais en argument de ligne de commande)
    Note over A,Q: essais : aucun, fourni, mémorisés, date de naissance
    A->>A: extraction du texte (pdfjs) et analyse par règles
    opt règles insuffisantes ET consentement de l'utilisateur
        A->>L: texte anonymisé uniquement
        L-->>A: marqueurs en JSON contraint par schéma
    end
    A->>A: stocke le PDF déchiffré, rechiffré (AES-256-GCM)
    A-->>U: un brouillon par fichier (ready, password_required, duplicate…)
    U->>A: POST /api/lab-results/import/:docId/confirm (valeurs relues)
    A->>A: crée le LabResult et rattache le PDF (une transaction)
```

- **Brouillons** — un PDF importé est un `LabDocument` sans `labResultId` jusqu'à confirmation ; les
  brouillons non confirmés de plus de 24 h sont purgés à l'import suivant. Renvoyer le même PDF
  réutilise son brouillon ; s'il est déjà rattaché au carnet, il est signalé comme doublon (`sha256`
  par utilisateur).
- **Extraction** — les règles d'abord (`lib/labExtract/rules.ts` : synonymes des 17 marqueurs de
  `LabResult`, conversion des unités vers celles du modèle, valeurs `<`/`>` laissées à l'utilisateur).
  Le LLM (`lib/labExtract/llm.ts`) n'est qu'un **repli**, utilisé seulement si l'utilisateur y a
  consenti (`UserProfile.aiExtractionConsentAt`) ; il reçoit un texte anonymisé par
  `lib/labExtract/scrub.ts` (nom, date de naissance, coordonnées, n° de sécurité sociale, lignes de
  prescripteur et d'adresse supprimés) — jamais le PDF. L'anonymisation est faite au mieux, sans garantie.
  Avec le réglage du profil **« Lecture par IA à chaque import »** (`UserProfile.aiExtractionAlways`,
  désactivé par défaut, exige le consentement), l'IA lit chaque bilan et les deux lectures sont
  **comparées** : la valeur de l'IA est proposée, et tout désaccord (valeur différente, valeur lue par
  les règles seulement — typiquement une note de bas de page — ou date différente) est renvoyé dans
  `draft.conflicts` et affiché « à vérifier » dans l'écran de relecture. « Réessayer avec l'IA » sur un
  brouillon fait la même comparaison une fois. Retirer le consentement désactive aussi ce réglage.
- **Chiffrement au repos** — PDF et mots de passe mémorisés utilisent `PDF_ENCRYPTION_KEY` (distincte
  de `TOKEN_ENCRYPTION_KEY`), format `[version de clé][iv][tag][chiffré]`. Les mots de passe mémorisés
  (`pdf_passwords`) sont **déchiffrables par le serveur**, par construction (il doit ouvrir les PDF de
  l'utilisateur) : ce n'est pas du zero-knowledge. Ils se révoquent un par un ou tous d'un coup depuis
  le profil ; le PDF stocké est une copie déchiffrée, donc révoquer un mot de passe n'empêche pas
  l'utilisateur de consulter ses documents.
- **Non géré** — PDF scannés (pas de couche texte, pas d'OCR), images, marqueurs hors `LabResult`.
- **Accès Pro** — voir [Accès Pro et paiement](#accès-pro-et-paiement) : l'import est vérifié côté
  serveur *avant* la lecture des PDF (`402 PRO_REQUIRED` hors Pro sans essai restant, `429
  MONTHLY_QUOTA_REACHED` au plafond mensuel). `confirm`, `discard` et `download` restent ouverts : les
  documents déjà importés restent accessibles après la fin d'un accès. Un lot dépassant le solde est
  traité jusqu'au solde ; les fichiers suivants reçoivent le statut `quota_exceeded`. Le résultat créé à
  la confirmation porte `source: PDF_IMPORT` (`MANUAL` pour la saisie à la main).

---

## Accès Pro et paiement

La saisie manuelle et l'export sont gratuits ; l'**import de bilans PDF** est réservé aux comptes Pro.

- **Source unique du droit** — `User.proUntil` (+ `proSource` : `STRIPE`, `PROMO` ou `GRANT`).
  `lib/entitlements.ts#isPro` : Pro tant que `proUntil` est dans le futur, ou rôle `ADMIN`. Le reste du
  code ignore la provenance de l'accès. `/api/auth/me` n'expose que le résumé `entitlements`.
- **Solde d'imports** — hors Pro : essai de `FREE_IMPORT_LIMIT` (3) imports **à vie**
  (`User.freeImportsUsed`) ; Pro : `PRO_MONTHLY_IMPORT_LIMIT` (25) par mois UTC (`import_usages`,
  une ligne par utilisateur et par mois). Seule une extraction réellement effectuée consomme un
  import (pas un doublon, un mot de passe manquant ou un PDF invalide).
- **Stripe** — `POST /api/billing/checkout` crée une session Checkout (`client_reference_id` et
  `subscription_data.metadata.userId` = id du compte), `POST /api/billing/portal` ouvre le portail
  client. Le webhook `POST /api/webhooks/stripe` est monté **avant** `express.json()` (corps brut
  nécessaire à la vérification de la signature). À chaque évènement d'abonnement il **relit
  l'abonnement chez Stripe** (l'ordre de livraison n'est pas garanti, un évènement peut être rejoué) et
  écrit `proUntil` = fin de la période payée (statuts `active`, `trialing`, `past_due`) ou `now`
  (abonnement terminé). Le compte est retrouvé par `stripeCustomerId`, à défaut par `metadata.userId`.
  Un échec de traitement répond `500` : Stripe réessaie.
- **Codes promo** — `PromoCode` (durée, nombre max d'utilisations, date limite, actif) et
  `PromoRedemption` (un compte ne peut utiliser un code qu'une fois). `POST /api/billing/redeem`
  prolonge `proUntil` de la durée du code ; le compteur est incrémenté de façon conditionnelle (le
  dernier slot ne passe pas deux fois). Un code inconnu, désactivé, expiré ou épuisé renvoie la même
  erreur. Refusé si un abonnement Stripe est actif. Gestion : `/api/admin/promo-codes` (ADMIN).

---

## Couches du backend

Une requête traverse toujours la même pile, dans `src/index.ts` :

`pino-http` (journal d'accès, `X-Request-Id`) → `helmet` → détection de langue i18next
(`Accept-Language` ou `?lng=`) → CORS (liste blanche issue de `FRONTEND_URL`, credentials activés) →
limite de débit globale → limites propres à certaines routes → webhook Stripe (corps brut) →
`express.json` → `cookie-parser` → `csrfProtection` → routeur → `errorHandler` (un corps mal formé
répond `400`/`413`, jamais `500`). Les corps de
requête sont stockés tels que saisis : la protection XSS est côté affichage (React échappe chaque
nœud texte, `react-markdown` n'injecte jamais de HTML brut, les emails échappent le nom).

- **Routeurs** (`routers/*.router.ts`) déclarent les routes et enveloppent les contrôleurs dans
  `asyncHandler` ; presque tous sont derrière `authenticate`.
- **Contrôleurs** (`controllers/*.controller.ts`) portent la logique métier et valident l'entrée avec
  **Zod**, messages d'erreur traduits via i18next (`locales/{fr,en}/translation.json`).
- **Persistance** — Prisma 7 sur PostgreSQL (client généré dans `backend/src/generated/prisma`, driver `pg` via `@prisma/adapter-pg`, CLI configuré par `backend/prisma.config.ts`). Les changements de schéma passent par des migrations
  dans `prisma/migrations/`, rejouées par l'initContainer `migrate` avant le démarrage du backend
  (`prisma migrate deploy`), juste après le dump de la base par l'initContainer `backup`.
- **GraphQL** — `POST /graphql` (Apollo Server 5) est une démonstration technique assumée,
  **additive** à la REST API : aucune route REST n'a été retirée et le frontend n'utilise que REST. Il
  reproduit la vérification du JWT, utilise des DataLoaders pour éviter le piège du N+1, et est décrit
  dans [`backend/docs/graphql.md`](../backend/docs/graphql.md). Il n'est servi que par le processus
  backend (`:3001`) : nginx proxifie `/api/*` et `/health`, pas `/graphql`, l'endpoint n'est donc
  **pas joignable par l'URL publique** en production. À utiliser en développement, ou via
  `kubectl port-forward svc/backend 3001`.
- **Limitation de débit** — `express-rate-limit` : 100 requêtes / 15 min / IP au global, 20 / 15 min
  sur `/api/auth` (seules les tentatives échouées comptent — les requêtes réussies ne sont pas comptées),
  plus 20 / 15 min sur l'import de PDF, 3 / heure sur la resynchro Google Health, 10 / 15 min sur
  l'utilisation d'un code promo et 10 / 15 min sur l'export et la suppression du compte.
- **Health check** — `GET /health` → `200 {status: "ok", db: "ok", timestamp}` quand PostgreSQL répond
  à un `SELECT 1` sous 2 s, sinon `503 {status: "degraded", db: "unreachable"}`. Utilisé par les
  sondes readiness et liveness du pod backend (un pod qui ne joint pas la base sort du Service : un
  rollout ne bascule jamais vers lui) et exposé par nginx sur `/health`.
- **Journaux et arrêt** — `pino` écrit une ligne JSON par évènement en production ; `pino-http` ajoute
  une ligne de journal d'accès et un `X-Request-Id` à chaque requête (voir `LOG_LEVEL` dans
  [`environment.fr.md`](./environment.fr.md)). Sur `SIGTERM`/`SIGINT` (pod remplacé lors d'un
  rollout), le backend cesse d'accepter des connexions, laisse finir les requêtes en cours, arrête la
  boucle des rappels, puis ferme Apollo et Prisma ; au bout de 8 s il sort quand même, bien avant le
  délai de grâce de 30 s de Kubernetes.

---

## Frontend

React 19 + Vite, installable en PWA (`vite-plugin-pwa`, `registerType: 'autoUpdate'`). Le service
worker précache la coquille applicative, polices auto-hébergées comprises, et **ne sert jamais `/api`
depuis le cache** : les données de santé doivent toujours être fraîches.

- **État** — Zustand pour la session (`lib/store.ts`), TanStack Query pour les données serveur, React Router 7.
- **API** — `lib/api.ts` est l'unique client axios typé. Il envoie le cookie de session tout seul
  (même origine) et recopie le cookie `thyro_csrf` dans l'en-tête `X-CSRF-Token`. Au démarrage,
  `restoreSession()` lit `/api/auth/me` (et migre une fois un JWT resté en `localStorage` par une
  ancienne version).
- **Routes** — publiques : `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`,
  `/oauth/callback`. Derrière `RequireAuth`, dans `AppShell` : `/dashboard`, `/log[/:date]`,
  `/lab-results`, `/medications`, `/appointments`, `/learn`, `/admin/articles`, `/profile`.
  Le `/report` imprimable et le lecteur de fiches `/learn/:slug` (plein écran, écran de fin `/learn/fin`)
  sont authentifiés mais rendus hors de la coquille.
- **i18n** — i18next avec dictionnaires `fr`/`en` (`src/locales/`).
- **Style** — CSS Modules et variables CSS (`src/index.css`) : thème clair par défaut, sombre au choix
  (`lib/theme.ts`), accent bleu et teintes pastel par catégorie ; polices Manrope, Newsreader,
  Cormorant Garamond et Inter auto-hébergées (`@fontsource`) ; navigation basse sur mobile.
- **Contenu « Comprendre »** — les fiches vivent dans `src/content/comprendre/` (base française +
  traductions anglaises, voir son `README.md`) et sont livrées avec l'app ; les articles rédigés dans
  `/admin/articles` viennent de l'API.

---

## Modèle de données

```
User ─┬─ UserProfile            diagnostic, statut thyroïdien, plages cibles
      ├─ DailyEntry[]           journal quotidien : énergie/humeur/anxiété/brouillard, 11 symptômes, constantes
      │    └─ SymptomLog[]      symptômes personnalisés (issus de SymptomLibrary)
      ├─ LabResult[]            TSH, FT4, FT3, anticorps, carences
      │    └─ LabDocument[]     PDF chiffré du bilan (bytea), brouillon tant que non confirmé
      ├─ PdfPassword[]          mots de passe de PDF mémorisés (chiffrés, révocables)
      ├─ ImportUsage[]          imports PDF du mois (comptes Pro)
      ├─ PromoRedemption[]      codes promo utilisés
      ├─ Medication[]           traitements (dosage, fréquence, créneaux de prise)
      │    ├─ MedicationDoseChange[]  historique de posologie (une ligne par dose, depuis sa date d'effet)
      │    └─ MedicationIntake[]  prises enregistrées
      ├─ Appointment[]          rendez-vous médicaux (type, statut)
      ├─ OAuthAccount[]         identités fédérées (provider + sub)
      ├─ AuthEvent[]            traçabilité des connexions / liaisons
      ├─ GoogleHealthConnection jetons chiffrés, lastSyncedAt, healthUserId
      ├─ NotificationSetting    réglages des rappels par email
      └─ ReminderLog[]          rappels déjà envoyés (clé unique : jamais deux fois)

PromoCode                        code promo (durée, limite d'utilisations) — accès Pro offert
Article                          contenu éditorial : ARTICLE (« Comprendre ») ou TIP (encart du tableau de bord)
SymptomLibrary                   catalogue des symptômes personnalisés
```

`DailyEntry` est unique par `(userId, date)` ; `POST /api/entries` fait un upsert sur la date.
Supprimer un `User` supprime en cascade ses données.

---

## Structure

```
ThyFollow/
├── .nvmrc                      # Node 24
├── .github/                    # workflows CI, modèles d'issue/PR, CONTRIBUTING, SECURITY, SUPPORT, CODE_OF_CONDUCT
├── k8s/                        # manifestes k3s (namespace, ConfigMap, backend, frontend, Ingress) + deploy.sh
├── k8s-local.example/          # modèle de l'overlay local (nœud, dossier des dumps, contexte kubectl), copié en k8s-local/
├── backend/
│   ├── Dockerfile              # multi-étapes, node:24-alpine, non-root, dumb-init
│   ├── prisma.config.ts        # configuration de la CLI Prisma
│   ├── prisma/                 # schema.prisma, migrations/, seed.ts
│   ├── scripts/                # e2e-lab-import.sh
│   ├── docs/graphql.md
│   └── src/
│       ├── index.ts            # app Express et chaîne de middlewares
│       ├── config.ts           # variables d'environnement, garde-fous de production
│       ├── routers/            # déclaration des routes
│       ├── controllers/        # logique métier + validation Zod
│       ├── middleware/         # auth, admin, asyncHandler, errorHandler
│       ├── graphql/            # schéma Apollo, résolveurs, DataLoaders, contexte
│       ├── lib/                # prisma, sessionCookie (cookie + CSRF), crypto, oidc, googleHealth*, labExtract, reminders, resend, i18n, logger
│       ├── locales/            # messages de l'API fr / en
│       └── generated/prisma/   # client Prisma généré (ignoré par Git)
├── frontend/
│   ├── Dockerfile              # build Vite → nginx
│   ├── nginx.conf              # en-têtes de sécurité, proxy /api et /health, repli SPA
│   ├── vite.config.ts          # PWA, proxy de dev /api → :3001, Vitest
│   └── src/
│       ├── pages/              # un fichier par écran (+ tests)
│       ├── components/         # AppShell, LabImport, ReminderSettings, ProPanel, AccountData…
│       ├── content/comprendre/ # fiches « Comprendre » (JSON fr / en)
│       ├── lib/                # api, sessionState, store, entitlements, learn, i18n, theme, calendar, utils
│       ├── locales/            # textes de l'interface fr / en
│       └── types/index.ts
├── docs/                       # cette documentation
└── docker-compose*.yml, deploy.sh, .env.example, .infisical-identity.env.example
                                # ancien déploiement Docker Compose, plus utilisé (conservé pour référence)
```
