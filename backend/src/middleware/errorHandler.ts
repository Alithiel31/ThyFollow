// src/middleware/errorHandler.ts
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

// Note: on garde volontairement le format de réponse `{ error: string }`
// pour rester compatible avec le frontend actuel (lib/api.ts / interceptor
// axios lisent `err.response.data.error`).
export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  // Erreurs de validation Zod (schema.parse() qui a échoué)
  if (err instanceof z.ZodError) {
    const message = err.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(', ');
    res.status(400).json({ error: message });
    return;
  }

  // Erreurs Prisma connues
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ error: req.t('errors.resourceExists') });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: req.t('errors.resourceNotFound') });
      return;
    }
    logger.error(`Erreur Prisma ${err.code}`, err.message);
    res.status(400).json({ error: req.t('errors.invalidDbOperation') });
    return;
  }

  // Erreurs applicatives typées (NotFoundError, ConflictError, etc.)
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
    return;
  }

  // Erreurs HTTP 4xx levées par les middlewares (body-parser : JSON mal formé,
  // corps trop gros, encodage refusé...) : c'est la requête qui est en cause,
  // pas le serveur. Elles portent `status` et `expose: true`.
  const httpError = err as Error & { status?: unknown; expose?: unknown };
  if (typeof httpError.status === 'number' && httpError.status >= 400 && httpError.status < 500 && httpError.expose === true) {
    res.status(httpError.status).json({ error: req.t('errors.badRequest') });
    return;
  }

  // Tout le reste : erreur inattendue, on ne fuite pas le détail au client.
  // `req.log` (pino-http, voir middleware/requestLogger.ts) porte l'identifiant
  // de requête ; absent dans les tests qui montent le routeur sans lui.
  (req.log ?? logger).error({ err }, 'Erreur non gérée');
  // L'identifiant de requête est renvoyé pour qu'un utilisateur puisse le
  // citer : il retrouve la ligne de journal correspondante.
  const requestId = req.id;
  res.status(500).json({ error: req.t('errors.internalError'), ...(requestId ? { requestId } : {}) });
};
