// src/config.ts
// Centralise la lecture des variables d'environnement pour éviter les
// `process.env.X!` (assertion non-null) dispersés dans tout le code.
import dotenv from 'dotenv';
import { logger } from './lib/logger.js';

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  // Liste d'origines autorisées en CORS (séparées par des virgules) :
  // permet d'accepter à la fois un accès local et l'URL de déploiement.
  frontendUrls: (process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map((url) => url.trim()),
  // URL publique canonique du frontend, utilisée pour construire les liens
  // envoyés par email (vérification, etc.). Distincte de `frontendUrls`
  // (liste d'origines autorisées en CORS) : celle-ci peut contenir plusieurs
  // entrées (dev + prod) dans un ordre quelconque, alors qu'un lien d'email
  // doit toujours pointer vers UNE seule adresse, la bonne. Si APP_URL n'est
  // pas définie, on retombe sur la première entrée de FRONTEND_URL.
  appUrl: process.env.APP_URL || (process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim(),
  // Connexion PostgreSQL de l'application (le CLI Prisma la lit dans
  // prisma.config.ts). Format Prisma : postgresql://user:pass@host:5432/db?schema=public
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-key-min-32-characters-long',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  // OpenID Connect / OAuth2 — connexion via Google. Absents en dev tant que
  // l'utilisateur n'a pas créé de credentials dans Google Cloud Console :
  // la route /api/auth/oidc/google répond alors 501 plutôt que de planter.
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  // Doit correspondre exactement à une "Authorized redirect URI" déclarée
  // côté Google (l'URL publique du backend, pas du frontend).
  googleRedirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/auth/oidc/google/callback',
  // Google Health API — synchronisation santé (poids, rythme cardiaque,
  // sommeil) depuis un appareil connecté (Pixel Watch...). Distinct de
  // GOOGLE_CLIENT_ID/SECRET (identité) : ce sont des scopes sensibles, avec
  // leur propre projet/écran de consentement Google Cloud recommandé.
  // Absent => la fonctionnalité répond 501, comme pour le login Google.
  googleHealthClientId: process.env.GOOGLE_HEALTH_CLIENT_ID || '',
  googleHealthClientSecret: process.env.GOOGLE_HEALTH_CLIENT_SECRET || '',
  googleHealthRedirectUri:
    process.env.GOOGLE_HEALTH_REDIRECT_URI || 'http://localhost:3001/api/integrations/google-health/callback',
  // Clé de chiffrement (hex, 32 octets) des tokens Google Health stockés en
  // base — voir lib/crypto.ts. Générée comme JWT_SECRET :
  // node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY || '',
  // Import de bilans sanguins PDF (voir lib/pdfDecrypt.ts, lib/labExtract/).
  // Clé de chiffrement (hex, 32 octets) des PDF et des mots de passe de PDF
  // mémorisés, DISTINCTE de TOKEN_ENCRYPTION_KEY. Absente => l'import répond 501.
  pdfEncryptionKey: process.env.PDF_ENCRYPTION_KEY || '',
  // Version de la clé ci-dessus, stockée avec chaque document (prépare une
  // future rotation ; aucun outil de re-chiffrement pour l'instant).
  pdfEncryptionKeyVersion: parseInt(process.env.PDF_ENCRYPTION_KEY_VERSION || '1', 10),
  // Extraction LLM de repli (opt-in utilisateur). Absente => repli désactivé.
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
  // Limites de l'import par lot.
  pdfImportMaxFiles: parseInt(process.env.PDF_IMPORT_MAX_FILES || '10', 10),
  pdfImportMaxBytes: parseInt(process.env.PDF_IMPORT_MAX_BYTES || String(10 * 1024 * 1024), 10),
  // Accès Pro à l'import de bilans PDF (voir lib/entitlements.ts).
  // Imports offerts hors Pro (à vie) et plafond mensuel des comptes Pro :
  // chaque import peut déclencher un appel LLM payant.
  freeImportLimit: parseInt(process.env.FREE_IMPORT_LIMIT || '3', 10),
  proMonthlyImportLimit: parseInt(process.env.PRO_MONTHLY_IMPORT_LIMIT || '25', 10),
  // Stripe (abonnement Pro). Sans ces trois valeurs, le paiement répond 501 ;
  // les codes promo et octrois manuels fonctionnent quand même.
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  stripePriceId: process.env.STRIPE_PRICE_ID || '',
  // Gestion de l'abonné webhook au niveau du projet (voir
  // lib/googleHealthSubscriber.ts) : distincte du flux OAuth utilisateur,
  // authentifiée via un compte de service IAM Google Cloud (recommandation
  // officielle de la Google Health API pour gérer `projects.subscribers`).
  //
  // Numéro (pas ID) du projet Google Cloud — voir la doc officielle qui
  // signale explicitement cette confusion comme source d'erreur 400/403.
  googleHealthProjectNumber: process.env.GOOGLE_HEALTH_PROJECT_NUMBER || '',
  // Clé JSON du compte de service (contenu brut du fichier téléchargé
  // depuis Google Cloud Console, pas un chemin de fichier), avec le rôle
  // "Éditeur de l'API Google Health" a minima.
  googleHealthServiceAccountKey: process.env.GOOGLE_HEALTH_SERVICE_ACCOUNT_KEY || '',
  // Secret statique que nous choisissons, déclaré à Google lors de la
  // création de l'abonné (`endpointAuthorization.secret`) et renvoyé tel
  // quel par Google dans l'en-tête Authorization de chaque notification —
  // c'est ce qui permet de vérifier qu'une requête entrante vient bien de
  // Google avant de lui faire confiance. Format libre côté Google (ex:
  // "Bearer <valeur>"), on stocke la chaîne complète telle qu'à envoyer.
  googleHealthWebhookSecret: process.env.GOOGLE_HEALTH_WEBHOOK_SECRET || '',
  // Resend (email d'activation de compte) : sans clé, l'envoi est simplement
  // sauté (log en warn) pour ne pas bloquer le dev local sans compte Resend.
  resendApiKey: process.env.RESEND_API_KEY || '',
  resendFromEmail: process.env.RESEND_FROM_EMAIL || 'ThyroTrack <onboarding@resend.dev>',
  // Rappels par email (voir lib/reminders.ts) : actifs dès que Resend est
  // configuré, sauf REMINDERS_ENABLED=false (ex. une 2e instance de backend).
  remindersEnabled: process.env.REMINDERS_ENABLED !== 'false',
  // Rate limiting global : 100 requêtes / 15 min par IP par défaut
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || String(15 * 60 * 1000), 10),
  rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '100', 10),
  // Rate limiting dédié /api/auth (plus strict, contre le brute-force)
  authRateLimitWindowMs: parseInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS || String(15 * 60 * 1000), 10),
  authRateLimitMax: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '20', 10),
  isDev: process.env.NODE_ENV !== 'production',
  isProd: process.env.NODE_ENV === 'production',
};

// En production, on refuse de démarrer si JWT_SECRET est absent ou trop
// court : un secret par défaut/faible en prod permettrait à n'importe qui
// de forger des tokens valides (accès à n'importe quel compte).
if (config.isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  logger.error(
    'JWT_SECRET manquant ou trop court (< 32 caractères) en production. ' +
      "Définissez un secret fort via la variable d'environnement JWT_SECRET."
  );
  process.exit(1);
}

if (!config.isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  logger.warn('JWT_SECRET manquant ou trop court (< 32 caractères). Secret de développement utilisé.');
}

// La clé de chiffrement n'est requise que si Google Health est activé
// (GOOGLE_HEALTH_CLIENT_ID défini) : sans elle, les tokens d'accès aux
// données de santé ne pourraient pas être stockés de façon sûre.
if (config.googleHealthClientId && !/^[0-9a-f]{64}$/i.test(config.tokenEncryptionKey)) {
  const message =
    'TOKEN_ENCRYPTION_KEY manquante ou invalide (attendu : 64 caractères hexadécimaux / 32 octets) ' +
    'alors que GOOGLE_HEALTH_CLIENT_ID est configuré.';
  if (config.isProd) {
    logger.error(message);
    process.exit(1);
  } else {
    logger.warn(message);
  }
}

// Contrairement à TOKEN_ENCRYPTION_KEY, PDF_ENCRYPTION_KEY n'est pas requise
// au démarrage : sans elle, seules les routes d'import PDF répondent 501.
// Mais si elle est fournie, elle doit être valide.
if (config.pdfEncryptionKey && !/^[0-9a-f]{64}$/i.test(config.pdfEncryptionKey)) {
  const message = 'PDF_ENCRYPTION_KEY invalide (attendu : 64 caractères hexadécimaux / 32 octets).';
  if (config.isProd) {
    logger.error(message);
    process.exit(1);
  } else {
    logger.warn(message);
  }
}
