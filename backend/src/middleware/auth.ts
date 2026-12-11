// src/middleware/auth.ts
import { Request, Response, NextFunction } from 'express';
import { verifySessionToken } from '../lib/session.js';
import { extractSessionToken } from '../lib/sessionCookie.js';

export interface AuthRequest extends Request {
  userId?: string;
}

// Async : la version de session est relue en base à chaque requête (voir
// lib/session.ts), pour qu'un token révoqué soit refusé immédiatement.
export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  // Cookie httpOnly (navigateur) ou `Authorization: Bearer` (autres clients),
  // voir lib/sessionCookie.ts. Le jeton CSRF des requêtes par cookie est déjà
  // vérifié en amont (csrfProtection, monté dans index.ts).
  const extracted = extractSessionToken(req);

  if (!extracted) {
    res.status(401).json({ error: req.t('errors.tokenMissing') });
    return;
  }

  let userId: string | null;
  try {
    userId = await verifySessionToken(extracted.token);
  } catch (err) {
    next(err);
    return;
  }
  if (!userId) {
    res.status(401).json({ error: req.t('errors.tokenInvalid') });
    return;
  }
  req.userId = userId;
  next();
};
