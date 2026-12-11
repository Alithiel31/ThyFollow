# 🦋 ThyroTrack

🇬🇧 [English version](./README.md)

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

Application web de suivi thyroïdien, inspirée de l'app Clue.  
**Stack** : TypeScript · Express · GraphQL (additif) · Prisma · PostgreSQL · React · Recharts · Docker · k3s

## Table des matières

- [Fonctionnalités](#-fonctionnalités)
- [Architecture](#-architecture)
- [Démarrage rapide (local)](#-démarrage-rapide-local)
- [Déploiement](#-déploiement-k3s)
- [Structure du projet](#-structure-du-projet)
- [Schéma de la base de données](#-schéma-de-la-base-de-données)
- [API Endpoints](#-api-endpoints)
- [Design System](#-design-system)
- [Stack technique](#-stack-technique)
- [Documentation](#-documentation)
- [Contribuer](#-contribuer)
- [Changelog](#-changelog)
- [Licence](#-licence)

---

## ✨ Fonctionnalités

| Module | Détail |
|---|---|
| **Journal quotidien** | Énergie, humeur, anxiété, brouillard mental, 11 symptômes thyroïdiens, médicament pris, mesures physiques (poids/FC/sommeil synchronisables via Google Health, ex: Pixel Watch) |
| **Analyses sanguines** | TSH, FT4, FT3, Anti-TPO, Anti-TG, carences (Ferritine, Vit D, B12…) avec graphiques d'évolution ; **import de PDF, réservé aux comptes Pro** après 3 imports d'essai (par lot, PDF protégés par mot de passe pris en charge, relecture avant ajout, stockage chiffré, repli IA optionnel) |
| **Médicaments** | Gestion du traitement (Levothyrox, etc.), dosage, fréquence, observance, historique de posologie (chaque changement daté de son entrée en vigueur) |
| **Rendez-vous** | Agenda médical avec rappels, statuts, types spécialisés |
| **Tableau de bord** | Streak médicament, observance, moyennes, prochain RDV, historique TSH |
| **Profil** | Diagnostic, état thyroïde, plages TSH/FT4/FT3 personnalisées par votre médecin |
| **Rappels par email** | Journal du jour, prises de médicament, prochain bilan sanguin, rendez-vous — tous désactivés par défaut, à l'heure locale |
| **Comprendre** | Guides illustrés sur la thyroïde, les traitements et le suivi (livrés avec l'app, lisibles hors ligne) et articles publiés par les admins |
| **Rapport médecin** | Synthèse imprimable d'une période choisie (analyses, traitements et observance, scores de bien-être, mesures), export CSV |
| **Mes données (RGPD)** | Export complet de ses données en JSON (PDF de bilans compris) et suppression définitive du compte (abonnement Stripe résilié) |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    UI["Navigateur"]
    CF["Tunnel Cloudflare<br/>(cloudflared, dans le cluster)"]

    subgraph K3S["Cluster k3s — namespace thyrotrack"]
        TR["Traefik<br/>contrôleur d'ingress"]
        FE["frontend<br/>nginx + build React/Vite<br/>:80"]
        BE["backend<br/>Express + TypeScript<br/>:3001"]
        TR -- "Host: thyrotrack.alithiel31.dev" --> FE
        FE -- "proxy /api/*, /health" --> BE
    end

    DB[("PostgreSQL 17<br/>natif, sur le nœud")]
    EXT["Google OAuth · Resend · Stripe · Anthropic"]

    UI -- HTTPS --> CF
    CF --> TR
    BE -- Prisma --> DB
    BE -. "OIDC, email, paiement, repli IA" .-> EXT
```

Le pod `frontend` ne sert que des fichiers statiques (nginx) ; toutes les requêtes `/api/*` (et
`/health`) sont proxifiées vers le Service `backend` (voir `frontend/nginx.conf`), seul composant à
parler à PostgreSQL via Prisma. Le navigateur ne voit donc qu'une seule origine, ce qui évite toute
configuration CORS côté client en production — `FRONTEND_URL` reste un garde-fou si le backend est
appelé directement.

Aucun port n'est exposé sur le nœud : le tunnel Cloudflare transmet au Traefik du cluster, dont
l'`Ingress` (`k8s/ingress.yaml`) route le domaine public vers le Service `frontend`. PostgreSQL tourne
nativement sur le nœud, hors du cluster ; le backend le joint avec la `DATABASE_URL` stockée dans un
Secret Kubernetes. Détails du déploiement : [`k8s/README.md`](./k8s/README.md).

---

## 🚀 Démarrage rapide (local)

### Prérequis
- Node.js 24 (voir `.nvmrc`)
- PostgreSQL 17 (ou une version récente)
- `qpdf`, seulement pour lancer les tests backend ou l'import de PDF en local

### 1. Cloner et installer
```bash
git clone https://github.com/Alithiel31/ThyFollow.git
cd ThyFollow
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
```

### 2. Configurer l'environnement backend
```bash
cp backend/.env.example backend/.env
# Éditer backend/.env avec votre DATABASE_URL et JWT_SECRET
```

#### (Optionnel) Activer "Se connecter avec Google"

Sans `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `GET /api/auth/oidc/google` répond simplement `501` et le bouton Google reste inutile — le reste de l'app fonctionne normalement. Pour l'activer :

1. Sur [Google Cloud Console](https://console.cloud.google.com/), créez (ou sélectionnez) un projet.
2. **APIs & Services → OAuth consent screen** : type *External*, renseignez le nom de l'app et un email de support, ajoutez les scopes `openid`, `email`, `profile`.
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type *Web application*.
4. **Authorized JavaScript origins** : `http://localhost:5173` (URL du frontend).
5. **Authorized redirect URIs** : `http://localhost:3001/api/auth/oidc/google/callback` (doit correspondre exactement à `GOOGLE_REDIRECT_URI`, c'est l'URL du **backend**, pas du frontend).
6. Copiez le *Client ID* et le *Client Secret* générés dans `backend/.env` :
   ```bash
   GOOGLE_CLIENT_ID="xxxxxxxx.apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="xxxxxxxx"
   ```
En production, mettez à jour les origines/redirect URIs avec le domaine réel et ajustez `GOOGLE_REDIRECT_URI` (+ `APP_URL`) en conséquence.

#### (Optionnel) Synchroniser Google Health (poids / rythme cardiaque / sommeil)

Fonctionnalité distincte de "Se connecter avec Google" ci-dessus : elle relie un appareil
connecté (ex: **Pixel Watch**) via la [Google Health API](https://developers.google.com/health)
pour pré-remplir automatiquement Poids, Rythme cardiaque et Heures de sommeil dans le Journal
(un badge <kbd>⌚</kbd> indique une valeur synchronisée). Sans `GOOGLE_HEALTH_CLIENT_ID`, la carte
"Google Health" du Profil répond `501` et reste inactive.

Deux flux d'authentification distincts sont en jeu :
- **OAuth utilisateur** (`GOOGLE_HEALTH_CLIENT_ID`/`SECRET`) : chaque utilisateur autorise
  ThyroTrack à lire ses données santé — c'est le bouton "Lier" du Profil.
- **Compte de service IAM Google Cloud** (`GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`) : gère un
  **unique abonné webhook au niveau du projet** (pas par utilisateur), créé une fois au démarrage
  du backend. Avec une politique `AUTOMATIC`, Google route ensuite automatiquement les
  notifications de tout utilisateur consentant vers cet abonné — aucun abonnement individuel
  n'est nécessaire.

> ⚠️ **`fetchDailyMetrics` (lecture des mesures) reste partiellement une best-effort.** Le host,
> la version (`health.googleapis.com/v4`), les scopes OAuth et tout le modèle d'abonnement webhook
> ont été confirmés par lecture directe de la documentation officielle. En revanche, la forme
> exacte du corps JSON renvoyé par les endpoints `dataTypes/{type}/dataPoints` (utilisés pour
> lire les valeurs) n'a pas pu être vérifiée — le parsing dans
> `backend/src/lib/googleHealth.ts#fetchDailyMetrics` est une meilleure hypothèse, à ajuster si
> besoin une fois des données réelles observées.

**1. Projet et API**

Sur [Google Cloud Console](https://console.cloud.google.com/), activez la **Google Health API**
sur le projet (le même que "Se connecter avec Google" ou un projet dédié). Notez le **numéro**
du projet (visible sur la page d'accueil du projet — pas son ID textuel, Google renvoie une
erreur 400/403 sinon) pour `GOOGLE_HEALTH_PROJECT_NUMBER`.

**2. Client OAuth (connexion utilisateur)**

1. **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type *Web
   application* — des credentials séparées de celles du login, car les scopes santé sont
   sensibles.
2. **Authorized redirect URIs** : `http://localhost:3001/api/integrations/google-health/callback`
   (doit correspondre à `GOOGLE_HEALTH_REDIRECT_URI`).
3. Copiez le *Client ID*/*Client Secret* dans `backend/.env` (`GOOGLE_HEALTH_CLIENT_ID`,
   `GOOGLE_HEALTH_CLIENT_SECRET`), et générez une clé de chiffrement pour les tokens stockés :
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   à mettre dans `TOKEN_ENCRYPTION_KEY` (requise dès que `GOOGLE_HEALTH_CLIENT_ID` est renseigné,
   le serveur refuse de démarrer en production sinon).
4. Ajoutez votre compte Google comme **testeur** : **Google Auth Platform → Audience → Utilisateurs
   tests → Add users** (nécessaire tant que l'app n'est pas publiée/vérifiée par Google — largement
   suffisant pour un usage personnel).

**3. Compte de service (abonné webhook au niveau du projet)**

1. **IAM et administration → Comptes de service → Créer un compte de service.**
2. Attribuez-lui le rôle **"Éditeur de l'API Google Health"** (ou Administrateur, selon vos
   besoins).
3. Générez une clé JSON pour ce compte de service (onglet **Clés → Ajouter une clé → JSON**) et
   collez **le contenu complet du fichier téléchargé** dans `GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`
   (pas un chemin de fichier — la variable d'env porte le JSON lui-même).
4. Choisissez un secret et mettez-le dans `GOOGLE_HEALTH_WEBHOOK_SECRET` :
   ```bash
   node -e "console.log('Bearer ' + require('crypto').randomBytes(24).toString('hex'))"
   ```
   Ce secret est envoyé à Google à la création de l'abonné et renvoyé tel quel par Google dans
   chaque notification — c'est ce qui permet au backend de vérifier leur authenticité.
5. Renseignez `GOOGLE_HEALTH_PROJECT_NUMBER` (voir étape 1).

**4. Important : HTTPS public**

`POST /api/webhooks/google-health` doit être joignable par Google en HTTPS public — ça ne
fonctionnera pas avec `localhost`. Un vrai domaine déployé est nécessaire pour que l'abonné
se crée avec succès : Google effectue une double vérification synchrone de l'endpoint (une
requête authentifiée qui doit répondre 200/201, une non authentifiée qui doit répondre
401/403) au moment de la création, et **la création de l'abonné échoue si l'une des deux rate.**

Une fois tout renseigné, redémarrez le backend : il crée l'abonné automatiquement au démarrage
(voir les logs pour confirmer `Abonné webhook Google Health "thyrotrack-webhook" créé.`).

En production, mettez à jour `GOOGLE_HEALTH_REDIRECT_URI` avec le domaine réel.

### 3. Initialiser la base de données
```bash
cd backend
npx prisma migrate dev   # applique les migrations existantes (prisma/migrations/)
npm run db:seed          # crée un compte démo : demo@thyrotrack.com / demo1234
```

### 4. Lancer en développement

Dans deux terminaux séparés :
```bash
cd backend && npm run dev   # http://localhost:3001
```
```bash
cd frontend && npm run dev  # http://localhost:5173 (proxifie /api vers :3001)
```

Plus de détails (tests, CI, migrations) : [`docs/development.fr.md`](./docs/development.fr.md).

---

## ☸️ Déploiement (k3s)

La production tourne sur un cluster **k3s** à un nœud. La CI publie les images
`ghcr.io/alithiel31/thyfollow-{backend,frontend}` (amd64 + arm64) avec un tag immuable
`sha-<commit>` à chaque merge sur `main` ; les manifestes de `k8s/` sont appliqués par
`k8s/deploy.sh`, jamais par un `kubectl apply -k k8s/` direct.

```bash
cp -r k8s-local.example k8s-local   # une fois : nœud, dossier des dumps, contexte kubectl (ignoré par Git)
./k8s/deploy.sh                     # dernière version de main
./k8s/deploy.sh --tag sha-ab12cd3   # version précise (retour arrière)
./k8s/deploy.sh --dry-run           # affiche les manifestes, n'applique rien
```

Avant chaque démarrage du backend, deux initContainers s'exécutent dans l'ordre : `backup`
(`pg_dump` de la base dans un dossier du nœud, 10 dumps conservés) puis `migrate`
(`prisma migrate deploy`). Si l'un échoue, le nouveau pod ne démarre pas et l'ancien reste en ligne.

Prérequis (rôle et base PostgreSQL, Secrets à créer, dossier des dumps, restauration) :
[`k8s/README.md`](./k8s/README.md). Toutes les variables d'environnement :
[`docs/environment.fr.md`](./docs/environment.fr.md).

> `docker-compose.yml` et `deploy.sh` à la racine sont l'**ancien** déploiement Docker Compose, plus
> utilisé ; ils ne sont conservés que pour référence.

> **Générer un JWT_SECRET :** `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

---

## 📁 Structure du projet

```
ThyFollow/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma        # Modèles de données complets
│   │   ├── migrations/          # Migrations SQL (prisma migrate)
│   │   └── seed.ts              # Données de démonstration
│   ├── prisma.config.ts         # Configuration de la CLI Prisma (schéma, migrations, seed)
│   ├── scripts/                 # e2e-lab-import.sh (recette de l'import PDF)
│   ├── src/
│   │   ├── index.ts             # Entrée Express et chaîne de middlewares
│   │   ├── config.ts            # Variables d'environnement, garde-fous de production
│   │   ├── lib/                 # Prisma, cookie de session + CSRF, chiffrement, OIDC, Google Health, email, import PDF…
│   │   ├── middleware/          # auth, admin, asyncHandler, errorHandler
│   │   ├── routers/             # Déclaration des routes Express (*.router.ts)
│   │   ├── controllers/         # Logique métier + validation Zod (*.controller.ts)
│   │   ├── graphql/             # Endpoint POST /graphql, additif à la REST — voir backend/docs/graphql.md
│   │   ├── locales/             # Messages de l'API fr / en
│   │   └── generated/prisma/    # Client Prisma (généré par npm install, ignoré par Git)
│   ├── docs/graphql.md          # Pourquoi/comment de la couche GraphQL (N+1, auth, hors scope)
│   ├── Dockerfile
│   └── package.json
│
├── frontend/
│   ├── src/
│   │   ├── pages/               # Un fichier par écran (tableau de bord, journal, analyses, médicaments,
│   │   │                        # rendez-vous, comprendre, admin, profil, rapport, authentification)
│   │   ├── components/          # AppShell, LabImport, ReminderSettings, ProPanel…
│   │   ├── content/comprendre/  # Guides « Comprendre » livrés avec l'app (fr / en)
│   │   ├── lib/                 # api (axios), store (Zustand), i18n, thème, calendrier, utils
│   │   ├── locales/             # Textes de l'interface fr / en
│   │   └── types/index.ts       # Types partagés + constantes
│   ├── nginx.conf               # En-têtes de sécurité, proxy /api et /health, repli SPA
│   ├── Dockerfile
│   └── package.json
│
├── k8s/                          # Manifestes k3s + deploy.sh (production)
├── k8s-local.example/            # Modèle de l'overlay local (réglages propres au cluster)
├── docs/                         # Architecture, environnement, développement, passation, dépannage
├── docker-compose*.yml, deploy.sh # Ancien déploiement Docker Compose (plus utilisé)
└── LICENSE
```

---

## 🗃️ Schéma de la base de données

```
User ──┬── UserProfile             (diagnostic, plages cibles, consentement à la lecture IA)
       ├── DailyEntry[]            (journal quotidien — poids/FC/sommeil avec provenance MANUAL|GOOGLE_HEALTH)
       │     └── SymptomLog[]      (symptômes personnalisés)
       ├── LabResult[]             (TSH, FT4, FT3, anticorps, carences)
       │     └── LabDocument[]     (PDF chiffré du bilan, brouillon jusqu'à confirmation)
       ├── PdfPassword[]           (mots de passe de PDF mémorisés, chiffrés)
       ├── Medication[]            (traitements)
       │     ├── MedicationDoseChange[] (historique de posologie, une ligne par dose depuis sa date d'effet)
       │     └── MedicationIntake[]     (prises enregistrées)
       ├── Appointment[]           (rendez-vous médicaux)
       ├── OAuthAccount[] · AuthEvent[]  (identités Google, journal des connexions)
       ├── ImportUsage[] · PromoRedemption[]  (Pro : imports du mois, codes promo utilisés)
       ├── GoogleHealthConnection  (tokens chiffrés, synchro Pixel Watch...)
       ├── NotificationSetting · ReminderLog[]  (rappels par email)
PromoCode · Article · SymptomLibrary
```

Description complète : [`docs/architecture.fr.md`](./docs/architecture.fr.md#modèle-de-données).

---

## 🔌 API Endpoints

```
POST   /api/auth/register
POST   /api/auth/verify-email · /resend-verification
POST   /api/auth/login                       (pose les cookies thyro_session + thyro_csrf)
POST   /api/auth/logout
POST   /api/auth/session                     (migre un ancien jeton Bearer vers le cookie)
POST   /api/auth/forgot-password · /reset-password
GET    /api/auth/me
GET    /api/auth/oidc/google                 (redirige vers Google — OAuth2 + OpenID Connect)
GET    /api/auth/oidc/google/callback
POST   /api/auth/oidc/exchange               (code à usage unique → cookie de session)
POST|DELETE /api/auth/oidc/google/link       (lier / délier Google sur un compte existant)

GET    /api/entries?from=&to=
GET    /api/entries/:date
POST   /api/entries              (upsert par date)
DELETE /api/entries/:date

GET    /api/lab-results
GET    /api/lab-results/:id
POST   /api/lab-results
PUT    /api/lab-results/:id
DELETE /api/lab-results/:id
POST   /api/lab-results/import                    (PDF en multipart → un brouillon par fichier)
POST   /api/lab-results/import/:docId/confirm     (valeurs relues → crée le résultat)
DELETE /api/lab-results/import/:docId             (abandonne un brouillon)
GET    /api/lab-results/documents/:docId          (télécharge le PDF stocké, propriétaire seulement)
GET    /api/pdf-passwords                         (libellés seulement — jamais les secrets)
POST   /api/pdf-passwords
DELETE /api/pdf-passwords/:id
DELETE /api/pdf-passwords                         (tout révoquer)

POST   /api/billing/checkout                      (plan Pro : renvoie l'URL de paiement Stripe)
POST   /api/billing/portal                        (portail client Stripe)
POST   /api/billing/redeem                        (active l'accès Pro avec un code promo)
POST   /api/webhooks/stripe                       (webhook Stripe, signature vérifiée)
GET|POST /api/admin/promo-codes · PATCH /api/admin/promo-codes/:id   (ADMIN : codes promo)

GET    /api/medications
GET    /api/medications/intakes
POST   /api/medications
PUT    /api/medications/:id
DELETE /api/medications/:id
POST|DELETE /api/medications/:id/intake               (enregistrer / annuler une prise)
DELETE /api/medications/:id/dose-changes/:changeId    (retire une ligne d'historique, jamais la plus ancienne)

GET    /api/appointments
POST   /api/appointments
PUT    /api/appointments/:id
DELETE /api/appointments/:id

GET    /api/profile
PUT    /api/profile
PUT    /api/profile/ai-extraction-consent      (consentement à la lecture IA ; `always` facultatif)
GET    /api/profile/security/events            (journal des connexions)
GET    /api/profile/notifications              (réglages des rappels par email)
PUT    /api/profile/notifications

GET    /api/account/export                     (export RGPD : toutes les données en JSON)
DELETE /api/account                            (suppression définitive : { password } ou { confirmEmail })

GET    /api/analytics/overview?days=90
GET    /api/analytics/symptoms?days=30
GET    /api/analytics/report                   (données du rapport imprimable)

GET    /api/articles · /api/articles/:slug     (articles « Comprendre » et astuces du tableau de bord)
GET    /api/articles/admin/all · POST /api/articles/admin · PUT|DELETE /api/articles/admin/:id  (ADMIN)

POST   /api/integrations/google-health/link      (démarre la liaison Pixel Watch/Google Health)
GET    /api/integrations/google-health/callback
DELETE /api/integrations/google-health/link
POST   /api/integrations/google-health/resync    (relit les N derniers jours, 30 par défaut, 90 max)
POST   /api/webhooks/google-health                (notifications Google + poignée de main de validation de l'abonné)

GET    /health                                    (backend + base de données, proxifié par nginx)
POST   /graphql                                   (additif à la REST ci-dessus, ne la remplace pas — voir backend/docs/graphql.md ;
                                                   backend seul, non proxifié par nginx : injoignable par l'URL publique en production)
```

Les requêtes authentifiées par cookie qui modifient des données doivent envoyer l'en-tête
`X-CSRF-Token` (copie du cookie `thyro_csrf`), sinon `403` — voir
[`docs/architecture.fr.md`](./docs/architecture.fr.md#authentification).

---

## 🎨 Design System

- **Thèmes** : clair par défaut, sombre au choix (Profil), pilotés par des variables CSS (`frontend/src/index.css`)
- **Palette** : fond bleu-gris (`#f3f6fb`), accent bleu (`#285ac5`), teintes pastel par catégorie
- **Typographie** : Manrope (texte), Newsreader (titres), Cormorant Garamond et Inter pour les guides « Comprendre » — auto-hébergées (`@fontsource`)
- **UI** : CSS Modules, responsive mobile avec navigation en bas de page, PWA installable

---

## 📦 Stack technique

| Couche | Technologie |
|---|---|
| Runtime | Node.js 24 |
| API | Express 5 + TypeScript |
| API GraphQL | Apollo Server 5 + DataLoader (additif à REST, démo technique, développement seulement : nginx ne le proxifie pas — voir [`backend/docs/graphql.md`](./backend/docs/graphql.md)) |
| ORM | Prisma 7 (driver `pg`) |
| BDD | PostgreSQL 17 |
| Auth | JWT dans un cookie httpOnly + jeton CSRF double-submit, bcryptjs, OAuth2 + OpenID Connect (Google, via `openid-client`) |
| Validation | Zod |
| Frontend | React 19 + Vite (PWA) |
| État | Zustand + TanStack Query |
| Graphiques | Recharts |
| Routing | React Router 7 |
| Tests | Vitest (+ Testing Library), seuils de couverture imposés en CI |
| Déploiement | k3s (Kubernetes), images sur GHCR, `k8s/deploy.sh` |
| Ingress | Traefik (fourni avec k3s) |
| Accès public | cloudflared (tunnel Cloudflare) |

---

## 📚 Documentation

| Guide | Contenu |
|---|---|
| [`docs/architecture.fr.md`](./docs/architecture.fr.md) | Chemin d'une requête, authentification, synchro Google Health, couches du backend, modèle de données, structure du dépôt |
| [`docs/environment.fr.md`](./docs/environment.fr.md) | Toutes les variables d'environnement, et où elles sont fixées en production (ConfigMap, Secrets) |
| [`docs/development.fr.md`](./docs/development.fr.md) | Lancer le projet en local, migrations de base, liste complète des routes, tests, CI |
| [`backend/docs/graphql.md`](./backend/docs/graphql.md) | La couche GraphQL additive |
| [`docs/handover-guide.fr.md`](./docs/handover-guide.fr.md) | Ce qui tourne où, accès nécessaires, remise en service à partir de zéro, risques connus |
| [`k8s/README.md`](./k8s/README.md) | Déploiement k3s : Secrets, overlay local, déploiement, dumps avant migration et restauration |
| [`docs/troubleshooting.fr.md`](./docs/troubleshooting.fr.md) | Incidents déjà rencontrés, avec la démarche de diagnostic |
| [`CONTRIBUTING.fr.md`](./.github/CONTRIBUTING.fr.md) · [`SECURITY.fr.md`](./.github/SECURITY.fr.md) · [`SUPPORT.fr.md`](./.github/SUPPORT.fr.md) · [`CODE_OF_CONDUCT.fr.md`](./.github/CODE_OF_CONDUCT.fr.md) | Fichiers communautaires |

Chaque guide existe aussi en anglais (sans suffixe).

---

## 💳 Accès Pro et codes promo

La saisie manuelle des analyses et l'export restent **gratuits**. L'**import de bilans PDF** est
réservé aux comptes Pro : 3 imports offerts à vie, puis un abonnement Stripe (plafond de 25
imports par mois). Un compte `ADMIN` est toujours Pro. Le serveur fait foi (402/429) ; l'interface
ne fait qu'orienter.

Créer un code promo (compte ADMIN, jeton JWT dans `$TOKEN`, lu dans le cookie `thyro_session` posé par la connexion) :

```bash
TOKEN=$(curl -si https://thyrotrack.alithiel31.dev/api/auth/login -H "Content-Type: application/json" \
  -d '{"email": "admin@example.com", "password": "..."}' | sed -n 's/^set-cookie: thyro_session=\([^;]*\).*/\1/ip')
curl -X POST https://thyrotrack.alithiel31.dev/api/admin/promo-codes \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"durationDays": 90, "maxRedemptions": 5, "note": "famille"}'
# => { "code": "THYRO-XXXX-XXXX", ... } ; "code" peut aussi être fourni (ex. "MAMAN")
```

La personne saisit le code dans **Profil → Abonnement Pro**. Désactiver un code :
`PATCH /api/admin/promo-codes/:id` avec `{"active": false}`. Octroi manuel direct en base :
`UPDATE users SET "proUntil" = '2027-12-31', "proSource" = 'GRANT' WHERE email = '...';`

Stripe : créer un produit récurrent (→ `STRIPE_PRICE_ID`), un endpoint webhook
`https://<domaine>/api/webhooks/stripe` abonné à `checkout.session.completed` et
`customer.subscription.created|updated|deleted` (→ `STRIPE_WEBHOOK_SECRET`), puis renseigner les
trois variables dans le Secret `thyrotrack-runtime` (voir [`k8s/README.md`](./k8s/README.md)) et
activer le portail client dans le dashboard Stripe. Stripe ne reçoit que l'email du compte, jamais de données de santé. Détails : [`docs/environment.fr.md`](./docs/environment.fr.md#accès-pro-stripe).

## 🤝 Contribuer

Voir [`CONTRIBUTING.fr.md`](./.github/CONTRIBUTING.fr.md) pour l'environnement de développement, comment
reproduire la CI en local, et le format des PR. En cas de problème, [`docs/troubleshooting.fr.md`](./docs/troubleshooting.fr.md)
documente les incidents déjà rencontrés (et leur diagnostic) sur ce projet.

## 📝 Changelog

Les changements notables sont documentés dans [`CHANGELOG.md`](./CHANGELOG.md) (disponible en français uniquement).

## 📄 Licence

Projet privé — voir [`LICENSE`](./LICENSE).
