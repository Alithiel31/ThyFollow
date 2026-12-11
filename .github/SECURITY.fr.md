# Sécurité

🇬🇧 [English version](./SECURITY.md)

ThyroTrack traite des **données de santé personnelles** (symptômes, analyses de sang, médicaments,
rendez-vous). Les signalements de sécurité sont pris au sérieux, même si le projet est maintenu par
une seule personne.

## Signaler une vulnérabilité

Merci de ne **pas** ouvrir d'issue publique pour signaler une faille de sécurité — une issue GitHub
classique l'expose à tout le monde avant qu'un correctif n'existe.

Deux façons de signaler, dans l'ordre de préférence :

1. **[Signaler une vulnérabilité](https://github.com/Alithiel31/ThyFollow/security/advisories/new)**
   via l'onglet Security du dépôt (GitHub Security Advisories) — le rapport reste privé entre vous et
   le mainteneur, et permet une divulgation coordonnée une fois le correctif publié.
2. Par courriel à [contact@alithiel31.dev](mailto:contact@alithiel31.dev), avec `SECURITY` dans
   l'objet, et si possible : le composant concerné (backend, frontend, Docker/nginx, CI), les étapes
   de reproduction, et l'impact envisagé.

**N'incluez jamais de vraies données de santé ni de vrais identifiants dans un signalement** — le compte
de démo créé par le script de seed suffit pour illustrer un problème.

### Ce qu'on peut promettre

- Accusé de réception sous **72 heures**.
- Un mainteneur, sur son temps libre : pas de SLA formel au-delà de l'accusé de réception, mais une faille
  confirmée à impact réel — surtout si elle expose les données d'un autre utilisateur — passe devant
  tout le reste.
- Crédit dans le [`CHANGELOG.md`](../CHANGELOG.md) une fois le correctif publié, sauf préférence contraire.
- Pas de programme de bug bounty — c'est un projet personnel, pas une entreprise.

## Périmètre

Dans le périmètre :

- Le backend Express (`backend/`) : API REST, endpoint GraphQL, authentification, intégrations Google
  OIDC et Google Health, et leurs dépendances directes.
- Le frontend React (`frontend/`) et ses dépendances directes.
- La configuration de déploiement (`k8s/`, `frontend/nginx.conf`, les Dockerfiles).
- Les workflows GitHub Actions (`.github/workflows/`).

Hors périmètre :

- Les services tiers (Google, Resend, Cloudflare) — à signaler directement à leurs équipes.
- Une faille nécessitant un accès physique à la machine qui héberge le service, ou un accès déjà
  privilégié à l'infrastructure (cluster, tunnel Cloudflare, instance PostgreSQL).
- Le volumétrique pur (déni de service par submersion) : la limitation de débit décrite dans
  [architecture.fr.md](../docs/architecture.fr.md) est une atténuation, pas une garantie d'absorber un
  trafic hostile — un endpoint qui y échappe, en revanche, est bien dans le périmètre.
- L'ingénierie sociale visant le mainteneur ou des tiers.

## Ce qui est déjà en place

Avant de signaler un problème déjà couvert, quelques mécanismes existants (détaillés dans
[architecture.fr.md](../docs/architecture.fr.md) et [environment.fr.md](../docs/environment.fr.md)) :

- **Authentification** — mots de passe hachés avec bcrypt (coût 12) ; JWT signés transportés dans un
  cookie `HttpOnly`, `SameSite=Strict` (jamais lisible par le JavaScript), et le serveur refuse de
  démarrer en production avec un `JWT_SECRET` de moins de 32 caractères ; jeton CSRF « double-submit »
  (cookie `thyro_csrf` recopié dans `X-CSRF-Token`) exigé sur toute requête par cookie qui modifie des
  données ; vérification du courriel avant
  la première connexion ; connexion Google via OpenID Connect avec state, nonce et PKCE, et un code à
  usage unique pour que le jeton de session ne transite jamais dans une URL ; limitation de débit plus
  stricte sur `/api/auth`.
- **Autorisation** — chaque requête de données est limitée à l'utilisateur authentifié, avec une
  vérification de propriété avant toute modification ou suppression ; le rôle `ADMIN` est relu en base à
  chaque requête.
- **Secrets au repos** — les jetons d'accès et de rafraîchissement Google Health sont chiffrés en
  AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) ; en production, le serveur refuse de démarrer sans clé valide
  quand la fonctionnalité est activée. L'endpoint webhook vérifie un secret partagé avant toute action.
- **PDF de bilans** — les PDF importés sont déchiffrés avec `qpdf` (le mot de passe transite par un
  fichier temporaire, jamais en argument de ligne de commande), puis stockés **chiffrés** (AES-256-GCM,
  `PDF_ENCRYPTION_KEY`, distincte de `TOKEN_ENCRYPTION_KEY`) et servis uniquement à leur propriétaire.
  Les mots de passe de PDF mémorisés sont chiffrés de la même façon et révocables depuis le profil,
  mais **le serveur peut les déchiffrer** (pas de zero-knowledge) : une fuite simultanée de la base et
  de la clé les exposerait. L'extraction optionnelle par IA envoie **uniquement du texte anonymisé**
  (jamais le PDF) à **Anthropic**, et seulement pour les utilisateurs qui y ont consenti ;
  l'anonymisation est faite au mieux, sans garantie. Un réglage optionnel du profil (« Lecture par IA à chaque import ») envoie le texte anonymisé de **chaque** bilan importé, et non plus seulement des échecs.
- **Paiement** — l'abonnement Pro passe par **Stripe Checkout** (page hébergée par Stripe) : les
  données de carte n'atteignent jamais le serveur, et Stripe ne reçoit que l'email du compte, jamais de
  données de santé. Le webhook vérifie la signature Stripe sur le corps brut avant tout traitement, et
  relit l'abonnement chez Stripe plutôt que de se fier au contenu reçu. Les droits d'accès sont
  toujours vérifiés côté serveur. Les codes promo sont aléatoires, limités en débit (10 essais /
  15 min) et renvoient une erreur identique qu'un code soit inconnu, désactivé, expiré ou épuisé.
- **Entrées** — les corps de requête sont validés avec Zod et stockés tels que saisis : la protection
  XSS est côté affichage (React échappe chaque nœud texte, `react-markdown` n'injecte jamais de HTML
  brut, les emails échappent le nom). L'analyseur JSON garde sa limite de taille par défaut ; un corps
  mal formé ou trop gros répond `400`/`413`.
- **En-têtes** — `helmet` côté API ; CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`,
  `Referrer-Policy` et `Permissions-Policy` posés par nginx sur la SPA (`frontend/nginx.conf`).
- **Conteneurs** — le backend tourne sous l'utilisateur non privilégié `node` (uid 1000) derrière
  `dumb-init` ; PostgreSQL est joint par un rôle applicatif dédié, pas un superutilisateur ; les
  secrets vivent dans des Secrets Kubernetes, jamais dans le dépôt.
- **Chaîne d'approvisionnement** — `npm audit --omit=dev --audit-level=high` bloque la CI sur les
  dépendances de production ; CodeQL analyse le code à chaque push, pull request et chaque semaine ;
  Dependabot ouvre des pull requests hebdomadaires (les versions majeures sont traitées à la main).
- **Hygiène des données de santé** — les réponses de l'API ne sont jamais mises en cache par le service worker.
- **Droits RGPD** — chaque utilisateur peut exporter toutes ses données (`GET /api/account/export`, JSON, PDF
  de bilans compris, sans aucun secret : ni mot de passe, ni jeton, ni mot de passe de PDF) et supprimer son
  compte (`DELETE /api/account`, mot de passe ou email recopié exigé). La suppression résilie d'abord
  l'abonnement Stripe (rien n'est supprimé si la résiliation échoue), puis efface le compte, toutes ses
  données en cascade et ses traces de connexion (IP, navigateur). Le client Stripe et ses factures sont
  conservés chez Stripe (obligation comptable). Ces deux routes sont limitées à 10 requêtes / 15 min.

## Versions supportées

Un seul déploiement, pas de branches de version : seul le code sur `main` — celui réellement en
production — reçoit des correctifs de sécurité.
