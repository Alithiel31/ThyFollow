# Changelog

Tous les changements notables de ce projet sont documentés ici. Format inspiré de
[Keep a Changelog](https://keepachangelog.com/fr/1.0.0/). Les entrées ci-dessous restent datées
plutôt que rattachées à un numéro de version — seules les [releases GitHub](https://github.com/Alithiel31/ThyFollow/releases)
(à partir de `v1.0.0`) sont taguées ; `package.json` reste volontairement fixé à `1.0.0` et n'est
pas synchronisé avec ces tags.

## [Unreleased]

### À faire

- Confirmer en production la forme des points `dataTypes/{type}/dataPoints` : le code suit
  désormais la référence v4, et la structure du premier point reçu par type (noms de champs,
  sans valeurs) est journalisée au démarrage de la synchro. Retirer ce log une fois la forme
  confirmée, et vérifier que le filtre `sleep.interval.civil_end_time` est accepté (sinon un
  avertissement « relecture sans filtre » apparaît dans les logs).
- Documentation API structurée (OpenAPI/Swagger) — la liste d'endpoints du README est tenue à
  la main et devient difficile à maintenir à mesure que l'API grossit.
- Faire relire les fiches « Comprendre » par un médecin ou un pharmacien, vérifier leurs sources,
  puis renseigner `reviewedAt` et passer `medicalReviewRequired` à `false` (voir
  `frontend/src/content/comprendre/README.md`). Priorité aux 10 fiches Basedow (consignes
  d'urgence, antithyroïdiens) et aux liens à confirmer listés dans ce README, dont les sources NHS
  des 7 nouvelles fiches et les sujets grossesse, thyroïdectomie et iode radioactif. Les traductions
  anglaises (`content.en.json`) demandent leur propre relecture, notamment les numéros d'urgence
  et des sources anglophones à la place des sources françaises.
- Étendre la couverture de tests frontend aux pages encore sans test (AppointmentsPage, ReportPage,
  AdminArticlesPage, ForgotPasswordPage, ResetPasswordPage).
- Synchroniser automatiquement les Secrets Kubernetes (`thyrotrack-env`, `thyrotrack-runtime`)
  depuis un gestionnaire de secrets, au lieu de les créer à la main.
- Suivi d'erreurs en production (Sentry ou équivalent) — aujourd'hui, un crash en prod ne
  remonte que via le logger applicatif, aucune alerte externe.
- Évaluer la montée de version Prisma 5 → 6 et Express 4 → 5 (aucune faille connue identifiée,
  mais l'écart grandit).

### Changed

- **Documentation à jour avec le déploiement réel.** README, `docs/` (architecture, environnement,
  développement, passation, dépannage), `k8s/README.md`, `backend/docs/graphql.md` et les fichiers
  `.github/` décrivent désormais la production sur k3s (et non plus Docker Compose), le cookie de
  session avec jeton CSRF, Prisma 7, Express 5, React 19, Node 24, les seuils de couverture, la liste
  complète des routes et le thème actuel. `docker-compose.yml` et `deploy.sh` à la racine sont
  signalés comme l'ancien déploiement, conservé pour référence. Ajout d'un tableau de diagnostic
  rapide pour la production (`docs/troubleshooting.md`, section 4).
- **Infra anonymisée dans le dépôt public.** Les valeurs propres au cluster (nom du nœud, dossier des
  dumps, contexte kubectl) sortent des manifestes et de `k8s/deploy.sh` : elles vivent dans un overlay
  kustomize local `k8s-local/`, ignoré par Git (modèle : `k8s-local.example/`), que `k8s/deploy.sh`
  exige avant de déployer. La documentation ne cite plus les noms de machines, adresses privées,
  chemins ni identifiants de l'infra.

- Page « Comprendre » : `react-markdown` n'est plus chargé qu'à l'ouverture d'un article publié
  depuis l'admin (le morceau JS de la page passe de 258 à 143 Ko).
- Tests backend silencieux : logger muet sous vitest (`LOG_LEVEL=debug npm test` pour le
  réactiver) et `JWT_SECRET` de test défini dans `vitest.config.ts`.
- Mises à jour mineures des dépendances (fontsource, react-query, axios, lucide-react, recharts,
  vite...). `glob` forcé en 14.x sous `workbox-build` (`overrides`) : corrige 4 alertes
  « moderate » de l'outillage de build.

- **React 18 → 19** (`react`, `react-dom`, `@types/react` 19). Aucun changement de code requis :
  l'application n'utilise aucune API retirée (`defaultProps`, `propTypes`, `ReactDOM.render`...).

- **Express 4 → 5** (`@types/express` 5, intégration Apollo `@as-integrations/express5`). Les
  paramètres de route sont lus via `lib/routeParam.ts` (Express 5 les type `string | string[]`) ;
  la query string utilise désormais le parseur « simple » (plus d'objets imbriqués `a[b]=1`).

- **SDK Anthropic 0.137 → 1.20** (repli IA de l'import de bilans). Le SDK envoie désormais la
  version d'API `2026-10-21` et la clé en `Authorization: Bearer` (plus `X-Api-Key`). Aucun
  changement de code nécessaire : la requête n'utilisait ni `temperature`/`top_p`/`top_k`, ni
  documents, ni citations. Le SDK passe sous licence Apache 2.0 (MIT auparavant).

- **Seuils de couverture bloquants** (`vitest.config.ts`, backend et frontend), calés juste sous la
  couverture mesurée : la CI échoue si elle recule. Le client Prisma généré est exclu du calcul.

- **Prisma 5.22 → 7.10.** Client généré par le générateur `prisma-client` dans
  `backend/src/generated/prisma` (ignoré par Git, régénéré par le `postinstall`), requêtes via le
  driver `pg` (`@prisma/adapter-pg`), configuration du CLI dans `backend/prisma.config.ts` (l'URL
  n'est plus dans `schema.prisma`). La CI vérifie la dérive avec `migrate diff
  --from-config-datasource --to-schema`. `effect` (dépendance du CLI) forcé en `^3.22.6` par un
  `overrides` (GHSA-7589-6fvf-x4pw). `tsx` ajouté aux devDependencies (`npm run dev`,
  `npm run db:seed`).

- **Documentation : mono-instance et GraphQL.** `docs/architecture` (FR/EN) liste ce qui suppose un
  seul processus backend (codes d'échange OIDC en mémoire, limitation de débit, boucle des rappels,
  cache de discovery) et ce qu'il faudrait déplacer pour en faire tourner deux. Le README,
  `architecture` et `backend/docs/graphql.md` disent désormais clairement que `/graphql` n'est pas
  proxifié par nginx : joignable en développement ou depuis le réseau Docker, pas par l'URL publique.
- **Conteneur frontend surveillé.** Healthcheck Docker sur nginx (`wget --spider http://localhost/`) :
  un conteneur qui ne sert rien apparaît *unhealthy* au lieu de passer pour sain. L'image nginx est
  épinglée sur `1.31-alpine` au lieu du tag flottant `alpine` ; Dependabot suit les montées de version.
- **Écran de repli en cas d'erreur de rendu.** Une exception dans un composant affichait une page
  blanche. Un `ErrorBoundary` entoure l'application (écran entier) et le contenu de chaque page
  (la navigation reste utilisable), avec un message, « Recharger la page », « Tableau de bord » et
  le détail technique repliable ; changer de page suffit à repartir.
- **Bundle frontend découpé.** Les écrans d'inscription et de récupération de compte, le callback
  Google, les fiches « Comprendre » (et leurs ~150 Ko de contenu), l'administration et le rapport
  imprimable sont chargés à la demande ; React, Recharts et react-markdown ont leurs propres
  morceaux, mis en cache indépendamment des mises à jour de l'application. Le service worker
  précache toujours l'ensemble : rien ne manque hors ligne.
- **Retrait de `express-xss-sanitizer`.** Le « nettoyage » global des corps de requête réécrivait en
  silence les champs libres (notes du journal, instructions de prise, markdown des articles) alors
  que la protection est côté affichage : React échappe chaque nœud texte, `react-markdown`
  n'injecte jamais de HTML brut, les emails échappent le nom. Les données sont stockées telles que
  saisies. L'`overrides` sur `sanitize-html`, qui ne servait qu'à ce paquet, disparaît avec lui.
- **Tests du backend sans dépendance au binaire qpdf.** Les tests du contrôleur d'import de bilans
  remplacent `decryptPdf` par un faux en mémoire qui reproduit son contrat (mot de passe requis,
  mot de passe erroné, octets en clair) : pdfjs, règles d'extraction, chiffrement et quotas restent
  réels, mais la suite tourne sans `qpdf` (29 tests échouaient sur un poste sans lui). Seule
  `lib/pdfDecrypt.test.ts` pilote le vrai binaire ; elle est sautée avec un avertissement s'il
  manque, et tourne toujours en CI.
- **Couverture de tests mesurée.** `npm run test:coverage` (backend et frontend, `@vitest/coverage-v8`)
  affiche un résumé et produit `coverage/lcov.info` ; la CI l'exécute à la place de `npm test` et
  publie le rapport en artefact (`coverage-backend`, `coverage-frontend`, 14 jours). Pas de seuil
  bloquant pour l'instant.
- **Journaux structurés et identifiant de requête.** Le logger maison (console + couleurs ANSI) est
  remplacé par `pino` : une ligne JSON par évènement en production, sortie colorée en développement,
  niveau réglable par `LOG_LEVEL`. `pino-http` journalise chaque requête (méthode, URL, statut, durée,
  IP, jamais le corps) et pose un `X-Request-Id`, renvoyé dans la réponse et dans le corps d'un `500`,
  pour retrouver une requête signalée par un utilisateur. `/health` n'est pas journalisé (appelé
  toutes les 30 s par Docker). Les erreurs de démarrage de `config.ts` passent par le même logger.
- **`/health` vérifie la base.** Répond `503 {status: "degraded"}` si PostgreSQL ne répond pas à un
  `SELECT 1` sous 2 s : le conteneur passe *unhealthy* et `deploy.sh` ne conclut plus au succès d'un
  déploiement dont le backend tourne sans base.
- **Arrêt propre du backend.** Sur `SIGTERM`/`SIGINT` (`docker stop`, redéploiement), le serveur cesse
  d'accepter des connexions, laisse finir les requêtes en cours, arrête la boucle des rappels, ferme
  Apollo et Prisma, puis sort ; sortie forcée après 8 s. Apollo n'installe plus ses propres
  écouteurs de signaux (`stopOnTerminationSignals: false`) : ils relançaient le signal et coupaient
  l'arrêt à mi-chemin. Une promesse rejetée sans rattrapage ou une
  exception hors requête fait sortir le processus (code 1) au lieu de le laisser dans un état inconnu,
  Docker le relance.
- **Emails normalisés.** L'adresse est passée en minuscules et débarrassée de ses espaces avant
  toute validation ou recherche (inscription, connexion, renvoi de vérification, mot de passe
  oublié, connexion Google). Jusqu'ici `Foo@x.fr` et `foo@x.fr` étaient deux comptes distincts et
  un lien de réinitialisation pouvait ne pas retrouver le compte selon la casse saisie. La migration
  `normalize_user_emails` aligne l'existant ; elle échoue volontairement si deux comptes ne
  diffèrent que par la casse (à traiter à la main avant de redéployer).
- **Index sur les clés étrangères** (`lab_results`, `medications`, `appointments`,
  `symptom_library`, `symptom_logs`, `oauth_accounts`, `promo_redemptions`) : PostgreSQL n'en crée
  pas tout seul, chaque lecture « par utilisateur » parcourait la table entière.
- **Mot de passe plafonné à 128 caractères** à l'inscription et à la réinitialisation (bcrypt ne
  lit que les 72 premiers octets). Pas de plafond à la connexion : un mot de passe existant plus
  long reste accepté.
- **Compte de démo utilisable.** `npm run db:seed` le créait sans email vérifié, le login le
  refusait. Le commentaire « Railway » de `backend/.env.example` est remplacé par la configuration
  réelle.
- **Job `audit` frontend de nouveau vert** : `axios` passe en 1.21.1 (`follow-redirects`, sévérité
  haute, non exploitable ici mais bloquant pour `npm audit --audit-level=high`).
- **Rangement de la racine du dépôt.** `CODE_OF_CONDUCT`, `CONTRIBUTING`, `SECURITY` et `SUPPORT`
  (FR/EN) passent dans `.github/` (GitHub les détecte toujours), `TROUBLESHOOTING` devient
  `docs/troubleshooting.md` à côté du reste de la documentation. Les fichiers de conception
  (maquettes, concept art, pack « Comprendre » 04) et la sauvegarde de base vont dans `conception/`,
  ignoré par Git, comme `*.dump`. Liens mis à jour dans les README, `.github/` et `docs/`. Ajout
  d'un `.gitattributes` (fins de ligne normalisées en LF, `*.sh` toujours en LF).

### Security

- Session : le JWT ne vit plus dans le `localStorage` du navigateur mais dans un cookie
  `thyro_session` `HttpOnly`, `SameSite=Strict`, `Secure` en production — une faille XSS ne peut plus
  l'exfiltrer. Les requêtes authentifiées par cookie qui modifient des données exigent un jeton CSRF
  « double-submit » : cookie lisible `thyro_csrf` recopié dans l'en-tête `X-CSRF-Token`, sinon `403`. Nouvelles routes `POST /api/auth/logout` (efface le cookie) et
  `POST /api/auth/session` (migre une fois, sans reconnexion, un jeton resté en `localStorage`).
  `Authorization: Bearer` reste accepté pour les clients hors navigateur ; login, vérification d'email
  et échange OIDC ne renvoient plus le jeton dans le corps de la réponse.
- k3s : images épinglées sur le tag immuable `sha-<commit>` (plus jamais `:main` ni
  `imagePullPolicy: Always`), déployées par `k8s/deploy.sh` (`--tag` pour un retour arrière,
  `--dry-run`), qui vérifie leur présence sur GHCR avant d'appliquer.
- k3s : un initContainer `backup` fait un `pg_dump` de la base avant l'initContainer `migrate` ; si
  le dump échoue, aucune migration n'est appliquée (10 dumps gardés dans un dossier du nœud, à créer
  avant le premier déploiement — voir `k8s/README.md`).

- **Dépendances du backend : `npm audit` repasse à zéro faille.** `body-parser` et `multer`
  (déni de service, GHSA-27r3-jxmh-p828, GHSA-q7qp-rjg7-q26m) et `zod` (épuisement mémoire,
  GHSA-mrhx-c7xc-m3w5) sont mis à jour. `sanitize-html` est forcé en `^2.18.1` par un `overrides` :
  `express-xss-sanitizer@2.0.2`, la dernière version publiée, l'épingle en `~2.13` (contournements
  XSS corrigés depuis). À retirer dès que ce paquet relève sa dépendance.

### Fixed

- Un corps JSON mal formé (ou `null`) renvoyait `500` : les erreurs 4xx des middlewares
  (`body-parser`) gardent désormais leur statut (`400`, `413`...).

- **Déchiffrement des PDF protégés sous Ubuntu 26.04.** Le profil AppArmor de qpdf livré par
  Ubuntu 26.04 ne l'autorise à ouvrir que des `.pdf`, `.json`, `.qdf`, `.in` ou `.out` : le fichier
  de mot de passe `pw.txt` était refusé (`open pw.txt: Permission denied`). `decryptPdf` transmet
  désormais le mot de passe sur l'entrée standard de qpdf (`--password-file=-`), sans fichier ni
  argument de ligne de commande. La CI backend revient sur `ubuntu-latest`.
- **CI backend épinglée sur `ubuntu-24.04`.** Sur `ubuntu-latest` (passé à Ubuntu 26.04, qpdf
  12.3.2), les tests de déchiffrement des PDF protégés échouaient sans se reproduire en local.
  `decryptPdf` journalise désormais le message de qpdf quand le déchiffrement échoue de façon
  inattendue (jamais le mot de passe), pour en trouver la cause.
- **Polices auto-hébergées.** Le service worker relançait les requêtes Google Fonts, bloquées
  par la CSP (`connect-src 'self'`) : les polices ne se chargeaient plus. Elles sont désormais
  servies par l'application (`@fontsource`), disponibles hors ligne, sans appel à Google ; la CSP
  ne contient plus que `'self'`.
- **`<html lang>` suit la langue de l'interface.** Il restait à `fr` en anglais : les lecteurs
  d'écran lisaient l'interface anglaise avec une voix française.
- **Synchro Google Health : nuits mieux découpées.** Une nuit qui traversait minuit était comptée
  en entier sur les deux jours. Chaque nuit est maintenant rangée au jour du réveil, en heure
  locale, comme dans l'app Fitbit. Les siestes du jour s'y ajoutent, et les phases d'éveil sont
  retirées quand l'API les fournit. Les bornes de la journée (poids, rythme cardiaque, sommeil)
  suivent le fuseau du profil au lieu d'UTC.
- **Synchro Google Health : poids et rythme cardiaque enfin lus.** Le code cherchait un champ
  `value` qui n'existe pas dans l'API v4 : aucune de ces deux mesures n'était jamais remplie. Il lit
  maintenant `weight.weightGrams` (converti en kg) et `heartRate.beatsPerMinute`, en gardant la
  mesure la plus récente de la journée. Les heures de sommeil viennent du résumé de la nuit calculé
  par Google (`summary.minutesAsleep`), et chaque nuit est demandée par son heure civile de réveil.

### Added

- **Historique de posologie.** Jusqu'ici, modifier la dose d'un médicament écrasait l'ancienne :
  impossible de retrouver « 75 µg jusqu'au 3 mars, 88 µg depuis ». Nouvelle table
  `medication_dose_changes` (une ligne par dose, datée de son entrée en vigueur, motif facultatif) ;
  la migration crée une première ligne par médicament existant à sa dose courante depuis sa date de
  début. `Medication.dosage` reste la valeur courante, aucune rupture d'API. En édition, une dose
  différente fait apparaître la case « C'est un changement de dose (et non une correction) » avec
  date d'effet et motif : cochée, une ligne datée est ajoutée (deux changements le même jour se
  remplacent) ; non cochée, la ligne courante est corrigée en place. La carte affiche « 88 µg depuis
  le 3 mars » et un historique repliable dont chaque ligne se supprime, sauf la plus ancienne
  (`DELETE /api/medications/:id/dose-changes/:changeId`, la dose courante suit la ligne la plus
  récente restante). L'export RGPD inclut l'historique. Prépare la frise des doses sur la courbe TSH
  et le rappel de bilan après changement de dose.
- **Canal de livraison des rappels abstrait.** `lib/reminders.ts` sépare le calcul des rappels
  (`pendingReminders`, inchangé) de leur livraison : une interface `ReminderChannel` avec l'email
  comme seul canal pour l'instant. Préparation des notifications push. L'email garde ses clés
  `ReminderLog` telles quelles (un futur canal préfixera les siennes) : aucune migration des logs,
  aucun double envoi au déploiement.
- **« Comprendre » : cytoponction, cancer, choix du traitement de Basedow, équipe soignante**, en
  français et en anglais (brouillons pédagogiques). Elles réutilisent les illustrations existantes ;
  les schémas du pack, convertis en WebP, restent dans `docs/comprendre-pack-04/`. Toutes portent
  `medicalReviewRequired: true`.
- **« Comprendre » : médicaments et thyroïde, hypothyroïdie fruste**, en français et en anglais
  (brouillons pédagogiques). `basedow-yeux` gagne une section sur le tabac, et
  `levothyroxine-prise` une phrase sur le café, le thé et les repas, sans délai chiffré. Toutes
  portent `medicalReviewRequired: true`.
- **« Comprendre » : 5 fiches de plus, en français et en anglais** (brouillons pédagogiques) :
  TSH et âge, biotine et prise de sang, thyroïdite du post-partum, thyroïdite subaiguë, produit de
  contraste iodé. Elles réutilisent les illustrations existantes et sont placées à côté des fiches
  voisines. Toutes portent `medicalReviewRequired: true`.
- **« Comprendre » : 7 nouvelles fiches, en français et en anglais** (brouillons pédagogiques) :
  anticorps anti-TPO/anti-Tg, prise de sang thyroïdienne (avant et après, valeurs de référence
  comprises), grossesse, nodule, échographie, iode radioactif, suivi après thyroïdectomie. Chacune
  est placée à côté des fiches voisines dans l'ordre de lecture. `hashimoto-hypothyroidie` gagne
  une section sur la surveillance. La fiche « Hyperthyroïdie et cœur » du pack est écartée comme
  doublon. Les sources anglaises sont des pages NHS ; `learn.test.ts` n'exige plus les mêmes URL
  de sources dans les deux langues. Toutes portent `medicalReviewRequired: true`.
- **« Comprendre » en anglais.** Les 18 fiches sont traduites (`content.en.json`, textes seuls,
  par `id` ; la structure reste dans `content.fr.json`) et s'affichent selon la langue de
  l'interface. Une fiche non traduite retombe sur le français avec une note et `lang="fr"`.
  Libellés et descriptions des catégories et avertissement du lecteur passent dans les fichiers
  de traduction (`articles.categories.*`, `articles.disclaimerReader`) ; le champ `categoryLabel`
  disparaît des fiches. La note « disponible en français uniquement » de la liste est retirée.
  **Les traductions sont des brouillons non relus**, avec leur propre statut de relecture.
- **« Comprendre » couvre la maladie de Basedow.** 10 nouvelles fiches (brouillons pédagogiques
  du pack éditorial Basedow) : la maladie, différences avec Hashimoto, signes possibles, yeux,
  anticorps TRAb, bilan TSH/T4L/T3L, antithyroïdiens, rémission et rechute, préparer son
  rendez-vous, gêne respiratoire urgente. Les 8 fiches existantes sont conservées. Nouvelles
  catégories « Basedow » et « Sécurité » ; libellés alignés sur le pack (« Comprendre la
  thyroïde », « Analyses et examens », « Au quotidien ») avec une description affichée sous le
  filtre actif. Une carte « À la une » par maladie. La recherche couvre aussi les mots-clés
  (`tags`), l'introduction et le texte des sections. Teinte `--pastel-rose` (corail du pack,
  assombri pour un contraste AA). Une illustration manquante est retirée au lieu d'apparaître
  cassée. Chaque fiche porte `medicalReviewRequired: true` : l'app n'affiche « Relue par un
  professionnel de santé » qu'avec `reviewedAt` **et** ce drapeau levé.
- **Onglet « Comprendre » : bibliothèque de fiches pédagogiques.** L'état vide « Les premiers
  articles arrivent bientôt » est remplacé par 8 fiches locales (`frontend/src/content/comprendre`)
  avec illustrations, catégories, recherche sans accents, carte « À la une », durée de lecture,
  encart « À retenir », sources et « À lire aussi ». Filtres conservés dans l'URL (`?cat=&q=`) au
  retour d'une fiche. Les articles publiés depuis `/admin/articles` restent affichés (« Articles de
  l'équipe ») et lisibles sur `/learn/:slug`. Nouveaux tokens `--pastel-*`, `--paper` et
  `--illustration-filter` (clair/sombre). **Les fiches sont des brouillons non relus** : chacune
  affiche « en attente de relecture » tant que `reviewedAt` n'est pas renseigné.
  Les illustrations sont précachées par le service worker (fiches lisibles hors ligne).
- **« Comprendre » aligné sur la maquette** : carte « À la une » compacte, liste « Les dernières
  fiches » avec pictogramme de catégorie, chips sur plusieurs lignes, cartes claires même en thème
  sombre. Les fiches s'ouvrent dans un lecteur plein écran sur fond clair (`/learn/:slug`, hors
  AppShell) qui se parcourt comme un parcours : compteur « n / N », points de progression et
  boutons précédent/suivant dans l'ordre de la liste d'origine (filtres compris), puis un écran de
  fin « Mieux comprendre pour mieux vivre » (`/learn/fin`). « À retenir » devient une liste
  numérotée ; le champ optionnel `sectionStyle` (`cards` ou `checklist`) présente les sections en
  cartes à icône ou en check-list, sans changer le texte. La barre basse mobile revient à celle de
  la maquette (Rendez-vous dans la barre, Comprendre dans « Plus », qui s'allume sur ses pages).
- **Typographie éditoriale de « Comprendre »** : titres en Cormorant Garamond (600, italique
  ponctuel) et texte en Inter, limités à cet onglet via les tokens `--font-editorial` et
  `--font-reading` ; le reste de l'app garde Manrope et Newsreader. Polices de secours :
  Newsreader puis Georgia pour les titres, Manrope puis police système pour le texte.
- **Détail des nuits mesuré par la montre** : efficacité du sommeil, minutes de sommeil profond et
  paradoxal, en lecture seule dans le journal (à côté du ressenti « qualité du sommeil », qui reste
  saisi à la main) et en moyennes dans le rapport et le CSV. L'API Google Health n'expose pas le
  score de sommeil Fitbit : ce sont les éléments du résumé de nuit qu'elle fournit.
- **« Récupérer l'historique » (Profil → Comptes liés)** : relit les 30 derniers jours depuis Google
  Health (`POST /api/integrations/google-health/resync`, 90 jours au plus, un seul rattrapage à la
  fois par compte, 3 par heure). Remplit les jours antérieurs à la connexion et corrige les nuits
  comptées deux fois par l'ancien découpage.

### Security

- **`follow-redirects` 1.16.0 → 1.16.1 (frontend).** Dépendance transitive d'`axios` visée par deux
  avis de sécurité de sévérité haute (GHSA-q3jh-wrc6-jgq8, GHSA-8r9p-f939-6h3c : en-têtes
  d'identification transmis lors d'une redirection vers une autre origine). Mise à jour du seul
  lockfile, sans changement de `package.json` ; l'audit CI (`--audit-level=high`) repasse au vert.
  Reste une alerte de sévérité modérée sur `react-router` (6.x), dont le correctif impose la
  version majeure 7 : à traiter à la main, à part.
- **Quota d'imports PDF non contournable par requêtes simultanées.** Le solde lu en début de requête
  n'était décompté qu'après chaque fichier : plusieurs envois simultanés passaient tous le contrôle
  (au-delà des 3 imports offerts, ou du plafond mensuel Pro, avec autant d'appels IA payants). Chaque
  import est désormais réservé avant l'extraction par un incrément conditionnel en base
  (`reserveImport`), et rendu si l'extraction échoue (`releaseImport`) : un échec ne consomme
  toujours pas d'import.
- **Pré-création de compte neutralisée.** Quand « Se connecter avec Google » rattache un compte
  existant jamais vérifié (créé par un tiers avec l'email de la victime), son mot de passe et ses
  jetons sont effacés et l'email est marqué vérifié : le créateur ne peut plus s'y connecter.
- **Emails : nom échappé.** Le nom saisi à l'inscription n'est plus interprété comme du HTML dans
  les emails de vérification et de réinitialisation.
- **Webhook Google Health : secret comparé à temps constant** (`crypto.timingSafeEqual`).
- **Liaison Google et Google Health : cookies de flux signés.** Le cookie qui porte l'id du compte à
  lier était un JSON en clair, modifiable par l'utilisateur dans son navigateur : remplacer cet id
  permettait de rattacher son propre compte Google au compte de quelqu'un d'autre, puis de s'y
  connecter (ou d'injecter ses données Google Health dans son journal). Les cookies de flux sont
  désormais signés par HMAC (`lib/signedCookie.ts`) ; une valeur modifiée ou non signée est rejetée.
- **IP réelle du client derrière Cloudflare.** nginx lit `CF-Connecting-IP` (module realip, seulement
  depuis un pair du réseau Docker) et transmet cette IP au backend. Auparavant, le backend voyait
  l'IP du conteneur Traefik pour tous les visiteurs : un quota de limitation de débit commun à tout le
  monde (429 en usage normal) et 20 échecs de connexion, d'où qu'ils viennent, bloquaient les connexions
  de tous les utilisateurs pendant 15 minutes. Les IP des `AuthEvent` sont désormais justes.
- **Sessions révocables.** Chaque JWT porte la version de session de l'utilisateur
  (`User.tokenVersion`, migration `20261017120000_add_user_token_version`), relue en base à chaque
  requête (REST et GraphQL). La réinitialisation du mot de passe l'incrémente : toutes les sessions
  ouvertes auparavant sont refusées. Le token d'un compte supprimé est refusé (401). Les tokens
  existants restent valides jusqu'au premier incrément. L'algorithme du JWT est figé à HS256.
- **Jetons de vérification d'email et de réinitialisation stockés hachés** (SHA-256) : une fuite de la
  base ne permet plus de réinitialiser un mot de passe. Les liens envoyés avant ce déploiement ne
  fonctionnent plus (en redemander un).

### Added

- **Rappels par email** (section « Rappels par email » du profil, ancre `#reminders`) : journal du jour
  à l'heure choisie s'il n'est pas rempli, prises de médicament à chaque horaire défini (un email par
  créneau, sans les prises déjà validées, cadence quotidienne / un jour sur deux / hebdomadaire
  respectée), prochain bilan sanguin quand le dernier date de plus de N semaines, et rendez-vous dans
  les N jours qui précèdent (réglage `reminderDays` existant). Les réglages `NotificationSetting`
  existaient sans être lus ni affichés ; ils sont désormais **désactivés par défaut** (opt-in) et
  exposés par `GET`/`PUT /api/profile/notifications`, qui enregistre aussi le fuseau du navigateur
  (`UserProfile.timezone`) et la langue des emails. Une boucle dans le backend (`lib/reminders.ts`,
  toutes les 5 min, seulement si Resend est configuré, `REMINDERS_ENABLED=false` pour la couper)
  envoie chaque rappel une seule fois grâce à la table `reminder_logs` (clé unique par utilisateur,
  réservée avant l'envoi et rendue si l'envoi échoue). Un rappel à heure fixe part dans l'heure qui
  suit, jamais en retard ; bilan et rendez-vous partent en journée (9 h – 21 h). Migration
  `20261018100000_add_reminders`.
- **Mes données (RGPD)** (section du profil) : export de toutes ses données en JSON, PDF de bilans
  compris (`GET /api/account/export`), et suppression définitive du compte (`DELETE /api/account`,
  mot de passe exigé, ou email recopié pour un compte Google sans mot de passe). L'abonnement Stripe
  est résilié avant la suppression, qui est annulée si la résiliation échoue. `GET /api/auth/me`
  renvoie `hasPassword` (jamais le hash).

- `deploy.sh` supprime, après un déploiement réussi, les anciennes images `thyfollow` en gardant la
  version en ligne et la précédente (retour arrière sans téléchargement) ; `--no-prune` pour tout
  garder. Un échec du nettoyage ne fait jamais échouer le déploiement.
- Déploiement continu (déclenché à la main) : `docker-compose.yml` tire les images publiées sur
  GHCR (`IMAGE_TAG`, `sha-<commit>` ou `main`) au lieu de les construire sur l'hôte ;
  `docker-compose.build.yml` garde la construction depuis les sources. `deploy.sh` déploie le
  dernier `main` (ou `--tag` pour revenir en arrière) : vérification des images, `pg_dump` de la
  base sur l'hôte par ssh, pull, migrations, attente du healthcheck et test du `/health` public.
- Service Compose `migrate` : `prisma migrate deploy` tourne dans un conteneur à part avant le
  backend, qui n'est recréé que si les migrations réussissent (l'ancienne version reste en ligne
  sinon). Le `CMD` de l'image backend ne lance plus les migrations.
- CI : après chaque merge sur `main`, les images backend et frontend sont construites pour
  `linux/arm64` (runner ARM natif) et publiées sur GHCR (`ghcr.io/alithiel31/thyfollow-backend`,
  `…-frontend`), taguées `sha-<commit>` et `main`. Le build Docker des PR tourne lui aussi sur
  ARM, pour valider l'image qui tournera sur l'hôte. Les runs de `main` ne sont plus annulés par
  un merge suivant.
- Accès Pro à l'import de bilans PDF : la saisie manuelle et l'export restent gratuits ; l'import
  automatique (lecture du PDF + repli IA) est réservé aux comptes Pro, avec 3 imports offerts à vie
  et un plafond de 25 imports par mois en Pro (`FREE_IMPORT_LIMIT`, `PRO_MONTHLY_IMPORT_LIMIT`).
  Le droit est `User.proUntil` (source unique, `lib/entitlements.ts`), vérifié côté serveur
  (402 `PRO_REQUIRED`, 429 `MONTHLY_QUOTA_REACHED`) ; un ADMIN est toujours Pro. Les PDF déjà
  importés restent consultables et téléchargeables après la fin d'un accès.
- Paiement par abonnement Stripe (Checkout + portail client) : `POST /api/billing/checkout`,
  `/portal`, webhook `POST /api/webhooks/stripe` (corps brut, signature vérifiée). Variables
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` (facultatives : sans elles, 501).
- Codes promo : `POST /api/billing/redeem` (le code prolonge l'accès de sa durée) et gestion
  réservée aux ADMIN via `/api/admin/promo-codes` (création, liste, désactivation).
- `LabResult.source` (`MANUAL` / `PDF_IMPORT`) : l'origine d'un résultat est affichée dans le carnet.
- Documentation : README (FR/EN), `docs/` (architecture, développement, environnement, FR/EN) et `SECURITY` décrivent l'accès Pro, le paiement Stripe et les codes promo.
- Carnet : les cartes affichent désormais **tous les marqueurs renseignés** (ferritine, vitamines, T4/T3,
  thyroglobuline, magnésium, sélénium, cholestérol, glycémie, hémoglobine, en plus de TSH/FT4/FT3/anti-TPO),
  avec « Aucune valeur saisie » quand il n'y en a aucun ; la modale d'édition gagne une section « Autres
  marqueurs » pour les voir et les corriger. Import de PDF : une phrase de pied de page (« Laboratoire
  accrédité n°8-3165. Liste des sites… ») n'est plus prise pour le nom du laboratoire.
- Import de bilans PDF : une réponse **429** (trop de requêtes) affiche désormais « Trop de requêtes »
  avec le délai d'attente annoncé par le serveur (`Retry-After`) et la précision que ce n'est ni un bug
  ni une erreur de lecture, avec un bouton « Réessayer » ; une panne d'envoi (réseau, erreur serveur)
  affiche « Envoi échoué » au lieu de « Lecture impossible ».
- Import de bilans PDF : lecture plus robuste et réglage **« Lecture par IA à chaque import »**
  (profil, désactivé par défaut, exige le consentement IA). L'IA lit chaque bilan, les deux lectures
  (règles et IA) sont comparées et les désaccords sont signalés « à vérifier » dans l'écran de
  relecture (valeur différente, valeur lue par les règles seules, date différente) ; « Réessayer avec
  l'IA » fait la même comparaison. Nouvelle colonne `user_profiles.aiExtractionAlways` (migration
  `20261017100000_add_ai_extraction_always`) ; `PUT /api/profile/ai-extraction-consent` accepte
  `always`. Côté règles : libellés abrégés avec points (`T.S.H.`), lignes de commentaire ignorées (une
  note citant « TSH # 8 mUI/L » n'est plus prise pour un résultat), précision des valeurs conservée
  (`1,776` n'est plus arrondi à `1,78`) et dates écrites avec des tirets typographiques (`09−12−2025`).
- Déploiement de production avec secrets injectés par Infisical : `deploy.sh` (connexion Machine
  Identity, puis `docker compose up -d --build` dans `infisical run`), qui renomme
  `PG_THYROTRACK_PASSWORD` en `DB_PASSWORD` et refuse de déployer si `PDF_ENCRYPTION_KEY` est absente
  ou n'est pas une clé de 64 caractères hexadécimaux. `docker-compose.yml` transmet désormais
  `PDF_ENCRYPTION_KEY` et `ANTHROPIC_API_KEY` au backend (facultatives hors `deploy.sh` : sans elles,
  l'import de bilans PDF répond 501). Nouveau modèle `.infisical-identity.env.example`
  (`.infisical-identity.env` est ignoré par git : il contient un secret et l'adresse de l'instance Infisical).
- Import de bilans sanguins PDF dans le carnet (`LabResultsPage` → « Importer un bilan PDF ») :
  dépôt par lot (10 fichiers, 10 Mo), PDF protégés par mot de passe pris en charge (mot de passe
  fourni, mémorisé ou date de naissance du profil ; déchiffrement via `qpdf`), extraction par règles
  des 17 marqueurs de `LabResult` avec conversion d'unités, **repli IA optionnel** (API Anthropic,
  texte anonymisé uniquement, opt-in révocable dans le profil), écran de relecture obligatoire avant
  ajout, détection des doublons, et conservation des PDF **chiffrés** (AES-256-GCM,
  `PDF_ENCRYPTION_KEY`, colonne `bytea`) téléchargeables depuis le carnet. Mots de passe mémorisés
  révocables (un par un ou tous) dans la nouvelle section « Documents et IA » du profil. Nouvelles
  variables : `PDF_ENCRYPTION_KEY`, `PDF_ENCRYPTION_KEY_VERSION`, `ANTHROPIC_API_KEY`,
  `ANTHROPIC_MODEL` (Haiku 5.5 par défaut), `PDF_IMPORT_MAX_FILES`, `PDF_IMPORT_MAX_BYTES` ; l'image Docker du backend
  embarque désormais `qpdf`. Limites : PDF scannés (pas d'OCR) et images non gérés ; le serveur peut
  déchiffrer les mots de passe mémorisés (voir `SECURITY.md`).
- Page 404 dédiée (`NotFoundPage`, FR/EN) : une URL inconnue n'est plus redirigée silencieusement
  vers `/dashboard`. Le lien de retour mène au tableau de bord, ou à `/login` si la session est fermée
- Endpoint `POST /graphql` (Apollo Server 5), additif à la REST API existante — aucune route
  REST retirée ou modifiée, le frontend continue d'utiliser exclusivement `/api/*`. Démo
  technique de design de schéma, resolvers imbriqués, auth JWT bridgée depuis
  `middleware/auth.ts`, et surtout du piège N+1 (résolu via `DataLoader` sur
  `Medication.intakes`/`DailyEntry.symptomLogs`, testé par assertion `toHaveBeenCalledTimes(1)`).
  Voir [`backend/docs/graphql.md`](./backend/docs/graphql.md) pour le détail (avant/après,
  auth, ce qui est volontairement hors scope).
- `.github/dependabot.yml` : mises à jour hebdomadaires groupées pour les deux `package.json`
  (npm), les `Dockerfile` (docker) et les actions utilisées par `ci.yml` (github-actions) —
  chaque PR ouverte passe par la CI existante avant merge.
- Synchronisation Google Health (poids, rythme cardiaque, heures de sommeil) depuis un appareil
  connecté (ex: Pixel Watch) : connexion/déconnexion dédiée dans le Profil (distincte de "Se
  connecter avec Google"), tokens chiffrés au repos (AES-256-GCM), synchro en arrière-plan par
  webhook, avec une règle stricte de non-écrasement des saisies manuelles dans `LogPage`
  (badge ⌚ affiché quand une valeur vient de la synchro). Voir le README pour la configuration
  et les points restant à vérifier face à la doc officielle Google.
- Pipeline CI (GitHub Actions, `.github/workflows/ci.yml`) : lint + typecheck/build + tests pour
  backend et frontend, sur chaque push/PR vers `main`. Jusqu'ici aucune vérification automatique
  n'existait avant qu'un changement n'atteigne la prod.
- Tests backend (Vitest + Supertest) pour l'ensemble du flow email/mot de passe
  (`auth.controller.ts` : register, login, verify-email, resend-verification,
  forgot/reset-password, `/me`) — seul le flow Google OIDC était couvert jusque-là.
- Vitest + React Testing Library côté frontend (aucun framework de test n'y existait), avec des
  tests sur les pages de login/register et le formulaire d'ajout de médicament.
- `LICENSE` (propriétaire, tous droits réservés), `.nvmrc` + `engines` (Node 20) dans les deux
  `package.json`, `.editorconfig`.
- `CONTRIBUTING.md`, `TROUBLESHOOTING.md`, ce `CHANGELOG.md`.

### Changed

- Identité visuelle unifiée : le logo « papillon » (pétales bleus et orange) est désormais le seul
  logo de l'application — icône de l'onglet, icônes de l'app installée (PWA, iPhone), pages de
  connexion/inscription/mot de passe/vérification, page 404 et en-tête du rapport imprimable. Il
  remplace l'ancien carré vert à ligne de pouls. Les icônes de l'app passent sur fond bleu nuit.
- Documents non applicatifs de la racine (`ConceptArt/`, `thyro-track-conceptArt.pdf`, la
  maquette HTML standalone) regroupés sous un unique dossier `Docs/`, ignoré en une seule ligne
  de `.gitignore` au lieu de trois. `thyrotrack_backup_20260822.dump` (un dump PostgreSQL commité
  par erreur dans l'infra ci-dessous) a été retiré du suivi git et déplacé dans `Docs/` — il
  reste disponible en local, simplement plus versionné.
- Section déploiement du `README.md` réécrite autour de Docker Compose (le déploiement réel,
  `docker-compose.yml` + Dockerfiles) — elle décrivait encore Railway et des fichiers
  (`railway.toml`, `nixpacks.toml`) qui n'existent plus dans le repo depuis l'abandon de cette
  piste.
- Tous les `<label>` de formulaire liés à leur `<input>`/`<select>`/`<textarea>` via
  `htmlFor`/`id` (auth, médicaments, analyses, rendez-vous, profil, admin articles, journal) —
  ils n'étaient que visuellement adjacents, sans association programmatique, donc invisibles
  pour un lecteur d'écran.
- Landmarks `<nav>` de l'AppShell (barre latérale desktop / barre basse mobile) distingués par
  un `aria-label` propre.
- `backend/src/config.ts` : la valeur de repli de `FRONTEND_URL`/`APP_URL` en l'absence de
  variable d'environnement passe d'une adresse interne (nom d'hôte de déploiement personnel)
  à `http://localhost:5173`, cohérent avec `.env.example`.
- `ts-node-dev` (déclaré mais jamais utilisé — le script `dev` tourne sur `tsx watch`) remplacé
  par une dépendance explicite `ts-node`, dont dépendait déjà silencieusement le script
  `db:seed` via `ts-node-dev`.

### Fixed

- `frontend/package-lock.json` désynchronisé de `package.json` : `npm ci` échouait
  immédiatement. Voir [`TROUBLESHOOTING.md#1`](./docs/troubleshooting.fr.md#1-npm-ci-échoue-sur-le-frontend-lockfile-désynchronisé).
- Chaque test backend s'exécutait deux fois en CI (`dist/**/*.test.js` compilé scanné en plus de
  `src/**/*.test.ts`). Voir
  [`TROUBLESHOOTING.md#2`](./docs/troubleshooting.fr.md#2-chaque-test-backend-sexécute-deux-fois-en-ci).
- `jsdom@30`/`@testing-library/jest-dom@7` (installés depuis un poste en Node 22) faisaient
  planter Vitest en CI (Node 20). Voir
  [`TROUBLESHOOTING.md#3`](./docs/troubleshooting.fr.md#3-vitest-run-plante-en-ci-après-lajout-des-tests-frontend-node-20-vs-node-22).

### Removed

- `_to_delete/tf-changes.tar.gz` : archive de 26 Ko, explicitement nommée "à supprimer",
  toujours committée depuis son ajout accidentel.

## 2026-08-22 — Bascule infra : PostgreSQL partagé + Traefik

Consolidation du déploiement sur l'hôte self-hosted, sur deux axes indépendants.

- **Base de données** : le service `postgres` dédié (conteneur `thyrotrack-postgres`,
  PostgreSQL 16) est retiré de `docker-compose.yml`. Le backend se connecte désormais à une
  instance PostgreSQL 17 partagée avec d'autres projets sur le même hôte, via un rôle applicatif
  dédié à privilèges limités (accès à la seule base `thyrotrack`, pas de droits d'administration)
  et `host.docker.internal` (`extra_hosts`) pour joindre l'hôte depuis le conteneur. Migration des
  données existantes vérifiée par comptage exact (`COUNT(*)`) table par table avant bascule et
  suppression de l'ancien conteneur. Variable d'environnement renommée `POSTGRES_PASSWORD` →
  `DB_PASSWORD` dans `.env`/`.env.example`/`docker-compose.yml`. Le réseau Docker du projet
  (`thyrotrack-network`) a un sous-réseau désormais fixé explicitement (`172.22.0.0/24`) plutôt
  qu'attribué dynamiquement, pour que les règles d'accès réseau côté PostgreSQL restent valables
  dans la durée.
- **Reverse proxy** : le port `8082` n'est plus publié sur l'hôte. `frontend` rejoint le réseau
  `traefik-net` (partagé, géré par une instance Traefik déjà existante sur l'hôte) et porte des
  labels `traefik.*` routant `thyrotrack.alithiel31.dev` vers son port interne `80`. Le trafic
  public passe désormais par `cloudflared → Traefik → frontend` plutôt que directement sur un
  port exposé. `~/.cloudflared/config.yml` (hors dépôt, sur l'hôte) mis à jour en conséquence.

Voir le diagramme d'architecture et la section Déploiement du README pour le détail de la
nouvelle configuration, ainsi que les limites de portabilité de `docker-compose.yml` désormais
lié à cet hôte précis (instance PostgreSQL et Traefik externes au projet).

## 2026-08-16 — Vitamines et dosages flexibles

Les médicaments supposaient jusque-là une hormone thyroïdienne dosée en microgrammes avec une
seule prise quotidienne. Ajout d'une unité de dosage sélectionnable (µg/mg/UI/comprimé/goutte/
ml/autre), d'un sélecteur "prises par jour" (1 à 4×) générant un créneau horaire par prise, et
d'une checklist par prise sur chaque carte médicament (prise/non prise, persistée côté serveur).

## 2026-08-15 — Connexion Google (OAuth2 + OpenID Connect)

- Ajout du flow Authorization Code + PKCE vers Google en complément de l'auth JWT existante :
  `GET /api/auth/oidc/google` démarre la redirection, le callback vérifie l'`id_token`
  (signature JWKS, `iss`, `aud`, `nonce`) via `openid-client`, lie ou crée le compte
  (modèle `OAuthAccount`, liaison par email vérifié uniquement), puis émet le même JWT de
  session que le login classique.
- Sécurisation du flow : le JWT ne transite plus dans l'URL de redirection (code d'échange
  opaque à usage unique, 60s, consommé via `POST /api/auth/oidc/exchange`, pour éviter toute
  exposition via l'historique navigateur ou les logs de proxy) ; le callback rattrape désormais
  ses erreurs (state/nonce invalide, flow expiré) au lieu d'afficher du JSON brut ; ajout d'un
  modèle `AuthEvent` pour tracer les connexions/liaisons Google.
- Liaison de Google à un compte déjà existant (créé par email/mot de passe), depuis la page
  Profil.

## 2026-07-06 → 2026-07-07 — Refonte design frontend, fix CORS prod

Refonte visuelle V1 du frontend, puis correctif de casse sur `FRONTEND_URL` qui cassait le CORS
en production.

## Genèse

Le projet démarre en novembre 2025 comme un simple README, puis prend sa forme actuelle
(monorepo `backend`/`frontend`, Prisma/PostgreSQL, React/Vite) au printemps 2026. Une première
piste de déploiement via Railway (`nixpacks.toml`) est explorée puis abandonnée début mai 2026
au profit d'un déploiement Docker Compose self-hosted, toujours en place aujourd'hui.
