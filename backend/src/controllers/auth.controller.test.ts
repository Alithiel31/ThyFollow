// src/controllers/auth.controller.test.ts
// Tests d'intégration légers du flow email/mot de passe (register, login,
// vérification d'email, mot de passe oublié/réinitialisé, /me) : montent le
// vrai routeur/middlewares Express (auth.router.ts, errorHandler, i18n) sur
// une app de test, mais mockent Prisma et l'envoi d'email (lib/resend.js) —
// aucun appel réseau ni base de données réels.
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const prismaMock = {
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
};

vi.mock('../lib/prisma.js', () => ({ prisma: prismaMock }));

const sendVerificationEmailMock = vi.fn();
const sendResetPasswordEmailMock = vi.fn();

vi.mock('../lib/resend.js', () => ({
  sendVerificationEmail: (...args: unknown[]) => sendVerificationEmailMock(...args),
  sendResetPasswordEmail: (...args: unknown[]) => sendResetPasswordEmailMock(...args),
}));

const JWT_SECRET = 'test-secret-at-least-32-characters-long-ok';

// Reconstruit l'app (et réimporte tout le graphe de modules dépendant de
// config.js) après chaque changement de variables d'environnement : config.js
// lit `process.env` à l'import, donc un import statique classique verrait
// toujours la valeur figée au premier chargement du fichier de test.
async function buildApp() {
  vi.resetModules();
  const { default: i18next, middleware } = await import('../lib/i18n.js');
  const { default: authRouter } = await import('../routers/auth.router.js');
  const { errorHandler } = await import('../middleware/errorHandler.js');
  const { csrfProtection } = await import('../lib/sessionCookie.js');

  const app = express();
  app.use(express.json());
  app.use(middleware.handle(i18next));
  app.use(cookieParser());
  app.use(csrfProtection);
  app.use('/api/auth', authRouter);
  app.use(errorHandler);
  return app;
}

function signToken(userId: string, tv?: number): string {
  return jwt.sign({ userId, ...(tv !== undefined && { tv }) }, JWT_SECRET, { expiresIn: '1h' });
}

// Valeur du cookie de session posé par la réponse (voir lib/sessionCookie.ts),
// avec ses attributs, ou null s'il n'y en a pas.
function sessionCookie(res: request.Response): { value: string; attrs: string } | null {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('thyro_session='));
  if (!raw) return null;
  const [pair, ...attrs] = raw.split('; ');
  return { value: decodeURIComponent(pair.slice('thyro_session='.length)), attrs: attrs.join('; ') };
}

// Empreinte SHA-256 de 'good-token' (valeur de référence fixe : les tests ne
// hachent rien eux-mêmes, ils vérifient l'aller-retour avec le contrôleur).
const GOOD_TOKEN_SHA256 = '461caa80a52104436e34006189430d13aba103b2c4344d446ea3d9324b0de1c0';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.APP_URL = 'https://app.example.com';
});

describe('register', () => {
  it('creates an unverified account, hashes the password, and sends a verification email', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'user-1', email: 'new@example.com', name: 'New User' });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'new@example.com', password: 'password123', name: 'New User' });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeUndefined();
    const createArgs = prismaMock.user.create.mock.calls[0][0];
    expect(createArgs.data.password).not.toBe('password123');
    expect(await bcrypt.compare('password123', createArgs.data.password)).toBe(true);
    expect(sendVerificationEmailMock).toHaveBeenCalledOnce();
  });

  it('stores only the SHA-256 of the verification token, and emails the raw token', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'user-1', email: 'new@example.com', name: 'New User' });
    const app = await buildApp();

    await request(app)
      .post('/api/auth/register')
      .send({ email: 'new@example.com', password: 'password123', name: 'New User' });

    const emailedToken = sendVerificationEmailMock.mock.calls[0][2] as string;
    const stored = prismaMock.user.create.mock.calls[0][0].data.verificationToken;
    expect(stored).not.toBe(emailedToken);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);

    // Aller-retour : le jeton reçu par email retrouve exactement l'empreinte stockée.
    prismaMock.user.findUnique.mockResolvedValue(null);
    await request(app).post('/api/auth/verify-email').send({ token: emailedToken });
    expect(prismaMock.user.findUnique).toHaveBeenLastCalledWith({ where: { verificationToken: stored } });
  });

  it('rejects registration with a 409 when the email is already used', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'existing' });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'taken@example.com', password: 'password123', name: 'Someone' });

    expect(res.status).toBe(409);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('rejects a password shorter than 8 characters before touching the database', async () => {
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'short@example.com', password: 'short', name: 'Someone' });

    expect(res.status).toBe(400);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a password longer than 128 characters', async () => {
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'long@example.com', password: 'a'.repeat(129), name: 'Someone' });

    expect(res.status).toBe(400);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('stores the email trimmed and lower-cased, and checks uniqueness on that form', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'user-1', email: 'mixed@example.com', name: 'New User' });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: '  Mixed@Example.COM ', password: 'password123', name: 'New User' });

    expect(res.status).toBe(201);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'mixed@example.com' } });
    expect(prismaMock.user.create.mock.calls[0][0].data.email).toBe('mixed@example.com');
  });
});

describe('login', () => {
  it('rejects unknown emails with a generic 401 (no account enumeration)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'whatever1' });

    expect(res.status).toBe(401);
  });

  it('rejects login for a Google-only account (no local password) with the same generic 401', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', password: null, emailVerified: true });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'google@example.com', password: 'whatever1' });

    expect(res.status).toBe(401);
  });

  it('rejects an incorrect password', async () => {
    const hashed = await bcrypt.hash('correct-password', 12);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', password: hashed, emailVerified: true });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'wrong-password' });

    expect(res.status).toBe(401);
  });

  it('rejects login before the email is verified', async () => {
    const hashed = await bcrypt.hash('correct-password', 12);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', password: hashed, emailVerified: false });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'correct-password' });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('logs in and sets the JWT in an httpOnly, SameSite=Strict cookie (never in the body)', async () => {
    const hashed = await bcrypt.hash('correct-password', 12);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      name: 'User',
      role: 'USER',
      password: hashed,
      emailVerified: true,
      tokenVersion: 3,
    });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'correct-password' });

    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe('user-1');
    expect(res.body.token).toBeUndefined();
    const cookie = sessionCookie(res);
    expect(cookie).not.toBeNull();
    expect(cookie!.attrs).toMatch(/HttpOnly/);
    expect(cookie!.attrs).toMatch(/SameSite=Strict/);
    expect(cookie!.attrs).toMatch(/Path=\//);
    expect(cookie!.attrs).toMatch(/Max-Age=\d+/);
    const decoded = jwt.verify(cookie!.value, JWT_SECRET) as { userId: string; tv: number };
    expect(decoded).toMatchObject({ userId: 'user-1', tv: 3 });
    // Jeton CSRF posé avec la session, lisible par la page (pas HttpOnly).
    const csrf = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('thyro_csrf='));
    expect(csrf).toMatch(/^thyro_csrf=[0-9a-f]{64};/);
    expect(csrf).not.toMatch(/HttpOnly/);
    expect(csrf).toMatch(/Max-Age=\d+/);
  });

  it('looks the account up by the normalized email whatever the casing typed', async () => {
    const hashed = await bcrypt.hash('correct-password', 12);
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      name: 'User',
      role: 'USER',
      password: hashed,
      emailVerified: true,
      tokenVersion: 0,
    });
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'User@Example.com ', password: 'correct-password' });

    expect(res.status).toBe(200);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'user@example.com' } });
  });
});

describe('verifyEmail', () => {
  it('rejects an unknown token', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app).post('/api/auth/verify-email').send({ token: 'bad-token' });

    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('rejects a token past its expiry date', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      verificationTokenExpiresAt: new Date(Date.now() - 1000),
    });
    const app = await buildApp();

    const res = await request(app).post('/api/auth/verify-email').send({ token: 'expired-token' });

    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('activates the account and returns a session token', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      verificationTokenExpiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.update.mockResolvedValue({ id: 'user-1', email: 'user@example.com', name: 'User', role: 'USER', tokenVersion: 0 });
    const app = await buildApp();

    const res = await request(app).post('/api/auth/verify-email').send({ token: 'good-token' });

    expect(res.status).toBe(200);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { verificationToken: GOOD_TOKEN_SHA256 } });
    expect(res.body.token).toBeUndefined();
    expect(sessionCookie(res)).not.toBeNull();
    expect(res.body.user.tokenVersion).toBeUndefined();
    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ emailVerified: true, verificationToken: null }) })
    );
  });
});

describe('resendVerification', () => {
  it('returns the same generic message whether the account exists or not (no enumeration)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app).post('/api/auth/resend-verification').send({ email: 'nobody@example.com' });

    expect(res.status).toBe(200);
    expect(sendVerificationEmailMock).not.toHaveBeenCalled();
  });

  it('resends only when the account exists and is not yet verified', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      name: 'User',
      emailVerified: false,
    });
    prismaMock.user.update.mockResolvedValue({});
    const app = await buildApp();

    const res = await request(app).post('/api/auth/resend-verification').send({ email: 'user@example.com' });

    expect(res.status).toBe(200);
    expect(sendVerificationEmailMock).toHaveBeenCalledOnce();
  });

  it('does not resend when the account is already verified', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', emailVerified: true });
    const app = await buildApp();

    const res = await request(app).post('/api/auth/resend-verification').send({ email: 'user@example.com' });

    expect(res.status).toBe(200);
    expect(sendVerificationEmailMock).not.toHaveBeenCalled();
  });
});

describe('forgotPassword', () => {
  it('returns the same generic message whether the account exists or not (no enumeration)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.com' });

    expect(res.status).toBe(200);
    expect(sendResetPasswordEmailMock).not.toHaveBeenCalled();
  });

  it('sends a reset email when the account exists', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', name: 'User' });
    prismaMock.user.update.mockResolvedValue({});
    const app = await buildApp();

    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'user@example.com' });

    expect(res.status).toBe(200);
    expect(sendResetPasswordEmailMock).toHaveBeenCalledOnce();
    const emailedToken = sendResetPasswordEmailMock.mock.calls[0][2] as string;
    const stored = prismaMock.user.update.mock.calls[0][0].data.resetToken;
    expect(stored).not.toBe(emailedToken);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);

    // Aller-retour : le jeton reçu par email retrouve exactement l'empreinte stockée.
    prismaMock.user.findUnique.mockResolvedValue(null);
    await request(app).post('/api/auth/reset-password').send({ token: emailedToken, password: 'newpassword1' });
    expect(prismaMock.user.findUnique).toHaveBeenLastCalledWith({ where: { resetToken: stored } });
  });
});

describe('resetPassword', () => {
  it('rejects an unknown or expired reset token', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: 'bad-token', password: 'newpassword1' });

    expect(res.status).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('updates the password and clears the reset token on success', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      resetTokenExpiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.update.mockResolvedValue({});
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: 'good-token', password: 'newpassword1' });

    expect(res.status).toBe(200);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { resetToken: GOOD_TOKEN_SHA256 } });
    const updateArgs = prismaMock.user.update.mock.calls[0][0];
    expect(updateArgs.data.resetToken).toBeNull();
    expect(await bcrypt.compare('newpassword1', updateArgs.data.password)).toBe(true);
    // Toutes les sessions ouvertes avant la réinitialisation sont révoquées.
    expect(updateArgs.data.tokenVersion).toEqual({ increment: 1 });
  });
});

describe('me', () => {
  it('rejects requests without a token', async () => {
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me');

    expect(res.status).toBe(401);
  });

  it('rejects an invalid token', async () => {
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-real-token');

    expect(res.status).toBe(401);
  });

  it('returns the current user for a valid token', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', name: 'User', role: 'USER', tokenVersion: 2 });
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken('user-1', 2)}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('user-1');
  });

  it('says whether the account has a password without ever returning its hash', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', name: 'User', role: 'USER', tokenVersion: 0, password: '$2a$12$hash' });
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken('user-1')}`);

    expect(res.status).toBe(200);
    expect(res.body.hasPassword).toBe(true);
    expect(res.body).not.toHaveProperty('password');
  });

  it('accepts a token issued before tokenVersion existed while the version is still 0', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', tokenVersion: 0 });
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken('user-1')}`);

    expect(res.status).toBe(200);
  });

  it('rejects a token revoked by a later session version bump (e.g. password reset)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', tokenVersion: 1 });
    const app = await buildApp();

    const stale = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken('user-1', 0)}`);
    const legacy = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken('user-1')}`);

    expect(stale.status).toBe(401);
    expect(legacy.status).toBe(401);
  });

  it('rejects the token of a deleted account', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${signToken('deleted-user')}`);

    expect(res.status).toBe(401);
  });
});

describe('session cookie', () => {
  const user = { id: 'user-1', email: 'user@example.com', name: 'User', role: 'USER', password: null, profile: null,
    oauthAccounts: [], googleHealthConnection: null, proUntil: null, proSource: null, freeImportsUsed: 0, tokenVersion: 0 };

  it('authenticates /me with the session cookie', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Cookie', `thyro_session=${signToken('user-1', 0)}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('user-1');
  });

  it('a GET with the session cookie but no CSRF cookie issues one (readable by the page)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app).get('/api/auth/me').set('Cookie', `thyro_session=${signToken('user-1', 0)}`);

    const csrf = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('thyro_csrf='));
    expect(csrf).toMatch(/^thyro_csrf=[0-9a-f]{64};/);
    expect(csrf).not.toMatch(/HttpOnly/);
    expect(csrf).toMatch(/SameSite=Strict/);
  });

  it('refuses a state-changing request authenticated by cookie without the CSRF token', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/session')
      .set('Cookie', [`thyro_session=${signToken('user-1', 0)}`, 'thyro_csrf=abc123']);

    expect(res.status).toBe(403);
  });

  it('refuses a CSRF header that does not match the CSRF cookie', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/session')
      .set('Cookie', [`thyro_session=${signToken('user-1', 0)}`, 'thyro_csrf=abc123'])
      .set('X-CSRF-Token', 'abc124');

    expect(res.status).toBe(403);
  });

  it('refuses the request when the CSRF cookie is missing, even with a header', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/session')
      .set('Cookie', `thyro_session=${signToken('user-1', 0)}`)
      .set('X-CSRF-Token', 'abc123');

    expect(res.status).toBe(403);
  });

  it('accepts the request when X-CSRF-Token matches the CSRF cookie', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app)
      .post('/api/auth/session')
      .set('Cookie', [`thyro_session=${signToken('user-1', 0)}`, 'thyro_csrf=abc123'])
      .set('X-CSRF-Token', 'abc123');

    expect(res.status).toBe(204);
  });

  it('upgrades a legacy Bearer session into a cookie (no CSRF header needed for Bearer)', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const app = await buildApp();

    const res = await request(app).post('/api/auth/session').set('Authorization', `Bearer ${signToken('user-1', 0)}`);

    expect(res.status).toBe(204);
    const decoded = jwt.verify(sessionCookie(res)!.value, JWT_SECRET) as { userId: string };
    expect(decoded.userId).toBe('user-1');
  });

  it('logout clears the cookie, even without a valid session', async () => {
    const app = await buildApp();

    const res = await request(app).post('/api/auth/logout');

    expect(res.status).toBe(204);
    const cookie = sessionCookie(res);
    expect(cookie!.value).toBe('');
    expect(cookie!.attrs).toMatch(/Expires=Thu, 01 Jan 1970/);
    const csrf = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('thyro_csrf='));
    expect(csrf).toMatch(/^thyro_csrf=;.*Expires=Thu, 01 Jan 1970/);
  });
});
