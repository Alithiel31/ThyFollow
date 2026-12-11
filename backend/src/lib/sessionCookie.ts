// src/lib/sessionCookie.ts
// Transport du JWT de session dans un cookie httpOnly plutôt que dans le
// localStorage du navigateur : une faille XSS ne permet plus de lire (et donc
// d'exfiltrer) le jeton, qui donne accès à des données de santé.
//
// Protection CSRF, en deux couches :
// - SameSite=Strict : le navigateur n'envoie pas le cookie sur une requête
//   initiée depuis un autre site ;
// - jeton « double-submit » (voir `csrfProtection`) : un second cookie,
//   `thyro_csrf`, lisible par le JavaScript de la page, doit être recopié dans
//   l'en-tête `X-CSRF-Token` de toute requête qui modifie des données quand la
//   session vient du cookie. Un autre site ne peut ni lire ce cookie ni poser
//   l'en-tête sans preflight CORS (refusé) : cela couvre aussi les
//   sous-domaines « same-site » que SameSite ne filtre pas.
//
// L'en-tête `Authorization: Bearer` reste accepté pour les clients hors
// navigateur (curl, GraphQL) et pour migrer en douceur les sessions des
// navigateurs qui avaient encore le jeton en localStorage.
import type { Request, Response, NextFunction, CookieOptions } from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { signSessionToken } from './session.js';

export const SESSION_COOKIE = 'thyro_session';
export const CSRF_COOKIE = 'thyro_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function baseOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'strict',
    path: '/',
  };
}

// Émet un JWT de session et le dépose dans le cookie, avec la même durée de
// vie que le jeton lui-même (claim `exp`).
export function setSessionCookie(res: Response, user: { id: string; tokenVersion: number }): void {
  const token = signSessionToken(user);
  const { exp } = jwt.decode(token) as { exp: number };
  const maxAge = exp * 1000 - Date.now();
  res.cookie(SESSION_COOKIE, token, { ...baseOptions(), maxAge });
  setCsrfCookie(res, maxAge);
}

// Jeton CSRF : aléatoire, sans lien avec la session. Pas httpOnly : le
// frontend doit pouvoir le lire pour le recopier dans l'en-tête.
function setCsrfCookie(res: Response, maxAge?: number): void {
  res.cookie(CSRF_COOKIE, randomBytes(32).toString('hex'), {
    ...baseOptions(),
    httpOnly: false,
    ...(maxAge !== undefined && { maxAge }),
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, baseOptions());
  res.clearCookie(CSRF_COOKIE, { ...baseOptions(), httpOnly: false });
}

export interface ExtractedSessionToken {
  token: string;
  source: 'cookie' | 'bearer';
}

// Le cookie prime sur l'en-tête : c'est le transport normal du frontend.
export function extractSessionToken(req: Request): ExtractedSessionToken | null {
  const fromCookie: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof fromCookie === 'string' && fromCookie) return { token: fromCookie, source: 'cookie' };

  const [scheme, value] = req.headers.authorization?.split(' ') ?? [];
  if (scheme?.toLowerCase() === 'bearer' && value) return { token: value, source: 'bearer' };
  return null;
}

// Comparaison à temps constant de deux jetons (chaînes).
function csrfTokensEqual(cookieToken: unknown, headerToken: unknown): boolean {
  if (typeof cookieToken !== 'string' || typeof headerToken !== 'string' || !cookieToken) return false;
  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Middleware monté juste après cookie-parser, avant toutes les routes (REST et
// GraphQL). Ne concerne que les requêtes qui portent le cookie de session : un
// client qui s'authentifie par `Authorization: Bearer` n'envoie rien
// automatiquement, il n'y a pas de CSRF possible.
// - méthode sûre (GET...) : laisse passer, et pose le jeton CSRF s'il manque
//   (session ouverte avant son introduction, cookie effacé à la main) ;
// - sinon : `X-CSRF-Token` doit être égal au cookie `thyro_csrf`, 403 sinon.
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (!req.cookies?.[SESSION_COOKIE]) return next();
  if (SAFE_METHODS.has(req.method)) {
    if (!req.cookies.thyro_csrf) setCsrfCookie(res);
    return next();
  }
  if (!csrfTokensEqual(req.cookies.thyro_csrf, req.headers[CSRF_HEADER])) {
    res.status(403).json({ error: req.t('errors.csrfTokenInvalid') });
    return;
  }
  next();
}
