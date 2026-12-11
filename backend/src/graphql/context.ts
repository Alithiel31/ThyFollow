// src/graphql/context.ts
// Pont d'authentification entre middleware/auth.ts (REST) et Apollo.
//
// Reproduit volontairement l'extraction du token de `authenticate` (même cookie de
// session ou header `Authorization: Bearer`, même `verifySessionToken`) plutôt que de le
// réutiliser tel quel : `authenticate` répond directement via `res` en cas
// d'échec (`res.status(401).json(...)`), un effet de bord Express qui n'a
// pas d'équivalent dans une fonction `context` d'Apollo — celle-ci ne peut
// que `throw`. Partager le code obligerait à faire transiter `res` jusqu'ici,
// ce qui irait à l'encontre du fonctionnement d'Apollo. La duplication est
// donc assumée et limitée à ces quelques lignes.
//
// Note : contrairement aux réponses REST (`req.t('errors.tokenInvalid')`),
// les messages d'erreur ici sont en anglais et non traduits via i18next —
// simplification de scope pour cette démo, voir docs/graphql.md.
import { GraphQLError } from 'graphql';
import type { Request } from 'express';
import { prisma } from '../lib/prisma.js';
import { verifySessionToken } from '../lib/session.js';
import { extractSessionToken } from '../lib/sessionCookie.js';
import { createLoaders, type Loaders } from './dataloaders.js';

export interface GraphQLContext {
  userId: string;
  loaders: Loaders;
}

function unauthenticated(message: string): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } },
  });
}

export async function buildContext({ req }: { req: Request }): Promise<GraphQLContext> {
  const extracted = extractSessionToken(req);
  if (!extracted) {
    throw unauthenticated('Missing authentication token');
  }

  const userId = await verifySessionToken(extracted.token);
  if (!userId) {
    throw unauthenticated('Invalid authentication token');
  }
  // Un loader par requête : son cache ne doit jamais survivre à la requête
  // HTTP courante (voir dataloaders.ts).
  return { userId, loaders: createLoaders(prisma) };
}
