// src/middleware/errorHandler.test.ts
import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import i18next, { middleware } from '../lib/i18n.js';
import { errorHandler } from './errorHandler.js';

function buildApp() {
  const app = express();
  app.use(middleware.handle(i18next));
  app.use(express.json({ limit: '10b' }));
  app.post('/echo', (req, res) => {
    res.json({ body: req.body ?? null });
  });
  app.get('/boom', () => {
    throw new Error('boom');
  });
  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('répond 400 (et non 500) à un JSON mal formé', async () => {
    const res = await request(buildApp()).post('/echo').set('Content-Type', 'application/json').send('{"a":');
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('répond 400 à un JSON `null` (refusé en mode strict)', async () => {
    const res = await request(buildApp()).post('/echo').set('Content-Type', 'application/json').send('null');
    expect(res.status).toBe(400);
  });

  it('garde le statut 413 d’un corps trop gros', async () => {
    const res = await request(buildApp()).post('/echo').send({ long: 'xxxxxxxxxxxxxxxx' });
    expect(res.status).toBe(413);
  });

  it('répond 500 à une erreur inattendue, y compris levée de façon synchrone', async () => {
    const res = await request(buildApp()).get('/boom');
    expect(res.status).toBe(500);
  });

  it('laisse req.body undefined sans corps (comportement Express 5)', async () => {
    const res = await request(buildApp()).post('/echo');
    expect(res.status).toBe(200);
    expect(res.body.body).toBeNull();
  });
});
