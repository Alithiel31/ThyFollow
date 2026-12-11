// src/index.ts
import express from 'express';
import cookieParser from 'cookie-parser';
import { csrfProtection } from './lib/sessionCookie.js';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { logger } from './lib/logger.js';
import i18next, { middleware as i18nextMiddleware } from './lib/i18n.js';
import authRouter from './routers/auth.router.js';
import entriesRouter from './routers/entries.router.js';
import labResultsRouter from './routers/labResults.router.js';
import medicationsRouter from './routers/medications.router.js';
import appointmentsRouter from './routers/appointments.router.js';
import profileRouter from './routers/profile.router.js';
import pdfPasswordsRouter from './routers/pdfPasswords.router.js';
import analyticsRouter from './routers/analytics.router.js';
import articlesRouter from './routers/articles.router.js';
import googleHealthRouter from './routers/googleHealth.router.js';
import googleHealthWebhookRouter from './routers/googleHealthWebhook.router.js';
import billingRouter from './routers/billing.router.js';
import adminPromoRouter from './routers/adminPromo.router.js';
import accountRouter from './routers/account.router.js';
import { stripeWebhookController } from './controllers/stripeWebhook.controller.js';
import { healthController } from './controllers/health.controller.js';
import { ensureProjectSubscriber } from './lib/googleHealthSubscriber.js';
import { startReminderScheduler, stopReminderScheduler } from './lib/reminders.js';
import { prisma } from './lib/prisma.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { mountGraphQL } from './graphql/index.js';

const app = express();

// ── Fait confiance au reverse-proxy nginx placé devant (X-Forwarded-For),
// nécessaire pour qu'express-rate-limit identifie correctement les IP clientes.
// Un seul saut suffit : nginx remplace X-Forwarded-For par l'IP réelle du
// visiteur, tirée de CF-Connecting-IP (voir frontend/nginx.conf).
app.set('trust proxy', 1);

// ── Journal d'accès + X-Request-Id, en tout premier : chaque requête, même
// refusée par helmet/CORS/rate-limit, a sa ligne et son identifiant.
app.use(requestLogger);

// ── Sécurité : en-têtes HTTP standards
app.use(helmet());

// ── Internationalisation : détecte la langue (Accept-Language / ?lng=) et
// expose req.t() / req.language pour tout le reste de la chaîne.
app.use(i18nextMiddleware.handle(i18next));

// ── CORS
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || config.frontendUrls.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('CORS origin not allowed'));
    }
  },
  credentials: true,
}));

// ── Rate limiting global (anti abus / DoS basique)
app.use(
  rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMax,
    message: (req: express.Request) => ({ error: req.t('errors.tooManyRequests') }),
  })
);

// ── Rate limiting strict sur l'authentification (anti brute-force)
const authLimiter = rateLimit({
  windowMs: config.authRateLimitWindowMs,
  max: config.authRateLimitMax,
  message: (req: express.Request) => ({ error: req.t('errors.tooManyLoginAttempts') }),
  skipSuccessfulRequests: true,
});

// ── Rate limiting dédié à l'import de bilans PDF (chaque envoi déclenche
// qpdf, pdfjs et, si l'utilisateur y a consenti, un appel LLM payant).
app.post(
  '/api/lab-results/import',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: (req: express.Request) => ({ error: req.t('errors.tooManyRequests') }),
  })
);

// ── Rattrapage Google Health : chaque appel lit jusqu'à 90 jours (3 appels
// à l'API Google par jour), à ne pas relancer en boucle.
app.post(
  '/api/integrations/google-health/resync',
  rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 3,
    message: (req: express.Request) => ({ error: req.t('errors.tooManyRequests') }),
  })
);

// ── Rate limiting des codes promo (anti-devinette de codes).
app.post(
  '/api/billing/redeem',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: (req: express.Request) => ({ error: req.t('errors.tooManyRequests') }),
  })
);

// ── Webhook Stripe : corps BRUT requis pour vérifier la signature, donc monté
// AVANT express.json() (qui le transformerait en objet).
app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), stripeWebhookController.handle);

app.use(express.json());

// ── Lit les cookies httpOnly : le JWT de session (lib/sessionCookie.ts) et
// le state/nonce/PKCE du flux OIDC (controllers/oidc.controller.ts).
app.use(cookieParser());
// Jeton CSRF « double-submit » pour toute requête authentifiée par le cookie
// de session (lib/sessionCookie.ts) : avant toutes les routes, GraphQL compris.
app.use(csrfProtection);

// Pas de « nettoyage XSS » global des corps de requête : il réécrivait en
// silence les champs libres (notes du journal, instructions de prise,
// markdown des articles) alors que la protection est côté affichage — React
// échappe tout texte, react-markdown n'injecte jamais de HTML brut, et les
// emails échappent le nom (lib/resend.ts). Les données sont stockées telles
// que saisies.

// ── Health check (backend + base de données, voir controllers/health.controller.ts)
app.get('/health', healthController.check);

// ── Routes
app.use('/api/auth', authLimiter, authRouter);
app.use('/api/entries', entriesRouter);
app.use('/api/lab-results', labResultsRouter);
app.use('/api/medications', medicationsRouter);
app.use('/api/appointments', appointmentsRouter);
app.use('/api/profile', profileRouter);
app.use('/api/account', accountRouter);
app.use('/api/pdf-passwords', pdfPasswordsRouter);
app.use('/api/billing', billingRouter);
app.use('/api/admin/promo-codes', adminPromoRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/articles', articlesRouter);
app.use('/api/integrations/google-health', googleHealthRouter);
app.use('/api/webhooks/google-health', googleHealthWebhookRouter);

// ── GraphQL (additif, en plus de la REST API ci-dessus — voir
// backend/docs/graphql.md). Monté après le parsing du body / avant le error
// handler REST : Apollo formate ses propres erreurs et n'appelle jamais
// next(err), donc errorHandler ne le concerne pas.
const apollo = await mountGraphQL(app);

// ── Error handler
app.use(errorHandler);

const server = app.listen(config.port, () => {
  logger.success(`🦋 ThyroTrack API running on port ${config.port}`);
  logger.info(`Environnement: ${config.nodeEnv}`);

  // Abonné webhook Google Health : au niveau du projet, pas par utilisateur
  // (voir lib/googleHealthSubscriber.ts) — créé une fois si absent, sans
  // bloquer le démarrage ni faire planter le serveur si Google Health n'est
  // pas configuré ou momentanément indisponible.
  if (config.googleHealthClientId && config.googleHealthServiceAccountKey && config.googleHealthProjectNumber) {
    ensureProjectSubscriber().catch((err) => {
      logger.error('Échec initialisation de l’abonné webhook Google Health', err);
    });
  }

  // Rappels par email (journal, médicaments, bilan, rendez-vous) : boucle
  // toutes les 5 minutes, sautée si Resend n'est pas configuré.
  startReminderScheduler();
});

// ── Arrêt propre. `docker stop` / un redéploiement envoient SIGTERM (relayé
// par dumb-init) : on cesse d'accepter des connexions, on laisse finir les
// requêtes en cours (un import PDF peut durer plusieurs secondes), puis on
// ferme Apollo et Prisma. Au-delà de SHUTDOWN_TIMEOUT_MS, sortie forcée :
// Docker tuerait de toute façon le processus à la fin de son délai de grâce
// (10 s par défaut), autant partir avec un journal explicite.
const SHUTDOWN_TIMEOUT_MS = 8_000;
let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Signal ${signal} reçu : arrêt en cours`);

  const forceExit = setTimeout(() => {
    logger.error(`Arrêt forcé après ${SHUTDOWN_TIMEOUT_MS} ms : des requêtes n'ont pas fini`);
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  stopReminderScheduler();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    // Les connexions keep-alive inactives n'empêchent plus `close` d'aboutir.
    server.closeIdleConnections();
  });
  logger.debug('Serveur HTTP fermé');
  await apollo.stop().catch((err) => logger.error('Arrêt d’Apollo en erreur', err));
  logger.debug('Apollo arrêté');
  await prisma.$disconnect().catch((err) => logger.error('Déconnexion de Prisma en erreur', err));
  logger.debug('Prisma déconnecté');
  logger.info('Arrêt terminé');
  process.exit(0);
}

// `on` et non `once` : tant qu'un écouteur est enregistré, un second signal
// (Ctrl+C répété, `docker stop` qui insiste) ne tue pas le processus avant la
// fin de l'arrêt en cours ; le garde `shuttingDown` le rend inerte. Apollo
// n'installe pas ses propres écouteurs (voir graphql/server.ts) : c'est ici
// que tout l'arrêt est orchestré.
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// Une promesse rejetée sans rattrapage ou une exception hors requête laisse
// le processus dans un état inconnu : on journalise et on sort, Docker
// (`restart: unless-stopped`) relance un processus sain.
process.on('unhandledRejection', (reason) => {
  logger.error('Promesse rejetée sans rattrapage', reason);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.error('Exception non rattrapée', err);
  process.exit(1);
});

export default app;
