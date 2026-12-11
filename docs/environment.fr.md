# Variables d'environnement

🇬🇧 [English version](./environment.md)

[Retour au README](../README.fr.md)

Toutes les variables du backend sont lues par `backend/src/config.ts`, qui centralise tout accès à
`process.env`. Leur provenance dépend de l'endroit où tourne le backend :

| Où                        | Source                                                                    | Modèle / référence                        |
| ------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| Développement local       | `backend/.env` (chargé par `dotenv`)                                      | `backend/.env.example`                    |
| Production (k3s)          | ConfigMap `thyrotrack-config` + Secrets `thyrotrack-env` et `thyrotrack-runtime`, injectés par `envFrom` | `k8s/configmap.yaml`, [`k8s/README.md`](../k8s/README.md) |
| CI / tests                | `DATABASE_URL` de la base jetable dans `.github/workflows/ci.yml` ; les tests fixent leur propre `JWT_SECRET` (`vitest.config.ts`) | — |

Seuls les modèles sont versionnés — ne jamais commiter un vrai `.env` ni un manifeste de Secret.

## Production (k3s)

| Objet Kubernetes                   | Créé par            | Contient |
| ---------------------------------- | ------------------- | -------- |
| ConfigMap `thyrotrack-config`      | `k8s/configmap.yaml` (versionné) | `NODE_ENV=production`, `PORT=3001`, `FRONTEND_URL` (domaine public) |
| Secret `thyrotrack-env`            | à la main (`kubectl create secret`) | le contenu de `backend/.env` **sans** `DATABASE_URL`, `NODE_ENV`, `PORT` ni `FRONTEND_URL` : `JWT_SECRET`, `RESEND_*`, `GOOGLE_*`, `TOKEN_ENCRYPTION_KEY`, `APP_URL`… |
| Secret `thyrotrack-runtime`        | à la main (`kubectl create secret`) | `DATABASE_URL`, `PDF_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, et si besoin `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` |

Les initContainers `backup` et `migrate` ne lisent que `DATABASE_URL` dans `thyrotrack-runtime`. Un
Secret modifié n'est lu que par les nouveaux pods : lancez ensuite
`kubectl rollout restart deploy/backend -n thyrotrack` (l'initContainer `backup` refait un dump à ce
redémarrage aussi). Commandes de création des Secrets : [`k8s/README.md`](../k8s/README.md).

> Le `.env` / `.env.example` racine et `.infisical-identity.env.example` appartiennent à l'ancien
> déploiement Docker Compose (`docker-compose.yml`, `deploy.sh`), plus utilisé.

## Variables du backend

### Essentiel

| Variable         | Obligatoire        | Défaut                        | Description                                                                                                                                              |
| ---------------- | ------------------ | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`   | ✅                 | —                             | Chaîne de connexion PostgreSQL (utilisée par Prisma), par exemple `postgresql://<rôle>:<mot-de-passe>@<hôte>:5432/thyrotrack`. Un paramètre `?schema=` facultatif choisit le schéma PostgreSQL (`public` par défaut). |
| `JWT_SECRET`     | ✅ en production   | une valeur de dev uniquement  | Secret qui signe les jetons de session. **En production, le serveur refuse de démarrer s'il est absent ou fait moins de 32 caractères** ; ailleurs il avertit et utilise une valeur de développement. |
| `JWT_EXPIRES_IN` | ❌                 | `30d`                         | Durée de vie du jeton de session.                                                                                                                        |
| `PORT`           | ❌                 | `3001`                        | Port d'écoute de l'API.                                                                                                                                  |
| `NODE_ENV`       | ❌                 | `development`                 | `production` active les garde-fous de production (`JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`) et passe les journaux en une ligne JSON par évènement (sortie colorée sinon). |
| `LOG_LEVEL`      | ❌                 | `info` (`debug` en dev, `silent` sous Vitest) | Niveau minimum écrit dans les journaux : `fatal`, `error`, `warn`, `info`, `debug`, `trace` ou `silent`. Chaque requête a sa ligne de journal d'accès et un `X-Request-Id` (renvoyé dans la réponse, et dans le corps d'un `500`). `/health` n'est jamais journalisé. |
| `FRONTEND_URL`   | ❌                 | `http://localhost:5173`       | Liste blanche CORS, séparée par des virgules. En production (ConfigMap) : `https://thyrotrack.alithiel31.dev`. Simple garde-fou là-bas, où nginx rend tout same-origin. |
| `APP_URL`        | ❌                 | 1re entrée de `FRONTEND_URL`  | URL publique canonique du frontend, utilisée pour construire les liens envoyés par courriel (vérification, réinitialisation du mot de passe). Une seule adresse, contrairement à `FRONTEND_URL`. |

### Courriel (Resend)

| Variable            | Obligatoire | Défaut                                  | Description                                                                                              |
| ------------------- | ----------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `RESEND_API_KEY`    | ❌          | —                                       | Clé API Resend. Sans elle, l'envoi est sauté avec un avertissement — pratique en local, mais plus personne ne peut vérifier un compte par courriel. |
| `RESEND_FROM_EMAIL` | ❌          | `ThyroTrack <onboarding@resend.dev>`    | Adresse d'expédition ; utiliser un domaine vérifié en production.                                         |
| `REMINDERS_ENABLED` | ❌          | `true`                                  | Rappels par email (boucle toutes les 5 min dans le backend, active seulement si `RESEND_API_KEY` est définie). `false` pour les couper, par exemple sur une seconde instance. |

### Se connecter avec Google (OIDC)

| Variable               | Obligatoire | Défaut                                                | Description                                                                                       |
| ---------------------- | ----------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID`     | ❌          | —                                                     | Identifiant client OAuth. Vide = fonctionnalité désactivée, `GET /api/auth/oidc/google` répond `501`. |
| `GOOGLE_CLIENT_SECRET` | ❌          | —                                                     | Secret client OAuth.                                                                              |
| `GOOGLE_REDIRECT_URI`  | ❌          | `http://localhost:3001/api/auth/oidc/google/callback` | Doit correspondre **exactement** à une « URI de redirection autorisée » déclarée chez Google — l'URL du **backend**, pas du frontend. |

### Synchronisation Google Health

Tout vide = fonctionnalité désactivée, la carte du Profil répond `501`. La mise en place est décrite
dans le [README](../README.fr.md).

| Variable                             | Obligatoire                       | Défaut                                                           | Description                                                                                              |
| ------------------------------------ | --------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GOOGLE_HEALTH_CLIENT_ID`            | ❌                                | —                                                                | Identifiant client OAuth du flux de consentement utilisateur. Identifiants distincts de ceux du login (scopes sensibles). |
| `GOOGLE_HEALTH_CLIENT_SECRET`        | ❌                                | —                                                                | Secret correspondant.                                                                                    |
| `GOOGLE_HEALTH_REDIRECT_URI`         | ❌                                | `http://localhost:3001/api/integrations/google-health/callback`  | Doit correspondre à l'URI de redirection déclarée chez Google.                                           |
| `TOKEN_ENCRYPTION_KEY`               | ✅ si l'identifiant client est défini | —                            | 64 caractères hexadécimaux (32 octets) qui chiffrent les jetons stockés en AES-256-GCM. En production, le serveur refuse de démarrer sans clé valide. Génération : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GOOGLE_HEALTH_PROJECT_NUMBER`       | ❌ (requis pour l'abonné)         | —                                                                | **Numéro** du projet Google Cloud — pas son identifiant texte (Google répond sinon 400/403).             |
| `GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY`  | ❌ (requis pour l'abonné)         | —                                                                | **Contenu JSON complet** de la clé du compte de service (pas un chemin de fichier). Rôle minimum : Éditeur de l'API Google Health. |
| `GOOGLE_HEALTH_WEBHOOK_SECRET`       | ❌ (requis pour l'abonné)         | —                                                                | Secret de votre choix, envoyé à Google à la création de l'abonné et renvoyé dans l'en-tête `Authorization` de chaque notification. Exemple : `node -e "console.log('Bearer ' + require('crypto').randomBytes(24).toString('hex'))"` |

L'abonné webhook n'est créé au démarrage que si `GOOGLE_HEALTH_CLIENT_ID`,
`GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY` et `GOOGLE_HEALTH_PROJECT_NUMBER` sont tous renseignés.

> **Changer `TOKEN_ENCRYPTION_KEY`** rend indéchiffrables tous les jetons Google Health stockés : les
> utilisateurs devraient relier leur appareil. Changer `JWT_SECRET` déconnecte tout le monde.

### Import de bilans PDF

| Variable                    | Requis | Défaut                 | Description |
| --------------------------- | ------ | ---------------------- | ----------- |
| `PDF_ENCRYPTION_KEY`        | ❌ (l'import répond `501` sans elle) | — | 64 caractères hexadécimaux (32 octets) qui chiffrent en AES-256-GCM les PDF stockés et les mots de passe de PDF mémorisés. **Distincte de `TOKEN_ENCRYPTION_KEY`.** Si elle est définie, elle doit être valide (la production refuse de démarrer sinon). Génération : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `PDF_ENCRYPTION_KEY_VERSION`| ❌     | `1`                    | Version de la clé ci-dessus, stockée avec chaque document (prépare une future rotation). |
| `ANTHROPIC_API_KEY`         | ❌     | —                      | Active l'extraction de repli par IA (texte seul, anonymisé, et uniquement pour les utilisateurs qui y ont consenti). Sans elle, l'extraction par règles fonctionne toujours. |
| `ANTHROPIC_MODEL`           | ❌     | `claude-haiku-5-5`    | Modèle utilisé par l'extraction de repli (Haiku : suffisant pour du texte déjà extrait ; passer à un modèle plus grand si un labo est mal lu). |
| `PDF_IMPORT_MAX_FILES`      | ❌     | `10`                   | Fichiers par envoi. |
| `PDF_IMPORT_MAX_BYTES`      | ❌     | `10485760` (10 Mo)     | Taille maximale par fichier (un fichier entre la limite et le double est refusé seul ; au-delà, c'est tout l'envoi). |

L'import nécessite aussi le binaire `qpdf` (installé dans l'image Docker du backend ; en développement
local, installez-le avec votre gestionnaire de paquets — `apt install qpdf`, `brew install qpdf`).

> **Changer `PDF_ENCRYPTION_KEY`** rend indéchiffrables tous les PDF stockés et les mots de passe de PDF
> mémorisés : il n'existe pas encore d'outil de rechiffrement. Les PDF sont stockés dans la base
> (`lab_documents.dataEnc`, `bytea`) : ils en augmentent la taille, et celle des sauvegardes.

### Accès Pro (Stripe)

L'import de bilans PDF est réservé aux comptes Pro (voir [Accès Pro et paiement](./architecture.fr.md#accès-pro-et-paiement)).

| Variable                   | Obligatoire | Défaut | Description |
| -------------------------- | ----------- | ------ | ----------- |
| `FREE_IMPORT_LIMIT`        | ❌          | `3`    | Imports offerts **à vie** à un compte non Pro. |
| `PRO_MONTHLY_IMPORT_LIMIT` | ❌          | `25`   | Plafond d'imports par mois (UTC) d'un compte Pro : borne le coût de l'API Anthropic. |
| `STRIPE_SECRET_KEY`        | ❌ (le paiement répond `501` sans les trois) | — | Clé secrète Stripe. Préférer une **clé restreinte** (`rk_…`) limitée à l'écriture des sessions Checkout et du portail client, et à la lecture des abonnements. La clé publiable (`pk_…`) n'est **pas** utilisée : le paiement passe par Stripe Checkout (page hébergée). |
| `STRIPE_WEBHOOK_SECRET`    | ❌          | —      | Secret `whsec_…` de l'endpoint `https://<domaine>/api/webhooks/stripe`. Sans lui, le webhook répond `501`. |
| `STRIPE_PRICE_ID`          | ❌          | —      | `price_…` du produit récurrent (le mode test et le mode live ont des prix distincts). |

Mise en place côté Stripe :

1. Créer un produit avec un prix **récurrent** → `STRIPE_PRICE_ID`.
2. Ajouter l'endpoint webhook `https://<domaine>/api/webhooks/stripe` abonné à
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` et
   `customer.subscription.deleted` → `STRIPE_WEBHOOK_SECRET`. En local :
   `stripe listen --forward-to localhost:3001/api/webhooks/stripe` affiche le `whsec_…` à utiliser.
3. Activer le **portail client** (Réglages → Facturation → Portail client) : sans lui, « Gérer
   l'abonnement » échoue.
4. Commencer en **mode test** (carte `4242 4242 4242 4242`), puis refaire les étapes 1 à 3 en mode live.

Ordre conseillé en production : déployer avec `STRIPE_SECRET_KEY` et `STRIPE_PRICE_ID`, créer
l'endpoint webhook (l'URL doit être joignable en HTTPS), puis ajouter `STRIPE_WEBHOOK_SECRET` et
redémarrer le backend. Stripe ne reçoit que l'email du compte, jamais de données de santé. Les taxes (Stripe Tax)
ne sont pas activées.

### Limitation de débit

| Variable                     | Défaut             | Description                                                  |
| ---------------------------- | ------------------ | ------------------------------------------------------------ |
| `RATE_LIMIT_WINDOW_MS`       | `900000` (15 min)  | Fenêtre du limiteur global                                   |
| `RATE_LIMIT_MAX`             | `100`              | Requêtes par fenêtre et par IP, sur toute l'API              |
| `AUTH_RATE_LIMIT_WINDOW_MS`  | `900000` (15 min)  | Fenêtre du limiteur de `/api/auth`                           |
| `AUTH_RATE_LIMIT_MAX`        | `20`               | Tentatives échouées par fenêtre et par IP sur `/api/auth` (les requêtes réussies ne comptent pas) |

Trois limiteurs dédiés ont des valeurs fixes dans `backend/src/index.ts` : `POST /api/lab-results/import` (20 requêtes / 15 min, chaque envoi peut déclencher un appel LLM payant), `POST /api/integrations/google-health/resync` (3 requêtes / heure) et `POST /api/billing/redeem` (10 requêtes / 15 min, contre la devinette de codes promo) ; `backend/src/routers/account.router.ts` limite l'export et la suppression du compte à 10 requêtes / 15 min.

## Frontend

| Variable        | Description                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `VITE_APP_NAME` | Présente dans `frontend/.env.example` mais **lue nulle part dans le code** ; sans effet.             |

Le frontend n'a besoin d'aucune configuration : il appelle le chemin relatif `/api`, que le serveur
de développement Vite proxifie vers `http://localhost:3001` et que nginx proxifie vers le Service
`backend` (`http://backend:3001`) en production.

## GitHub Actions

`ci.yml` n'exige aucun secret de dépôt : le job de migrations démarre son propre conteneur
PostgreSQL jetable, et le job `publish` pousse sur GHCR avec le `GITHUB_TOKEN` intégré. Dependabot et
CodeQL fonctionnent avec les permissions par défaut.
