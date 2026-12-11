// src/lib/routeParam.ts
// Express 5 type chaque paramètre de route en `string | string[]` : un joker
// nommé (`/*path`) donne un tableau de segments. L'API n'utilise que des
// segments simples (`/:id`), toujours une chaîne ; ce helper le garantit au
// lieu de disperser des conversions de type dans les contrôleurs.
import type { Request } from 'express';
import { ValidationError } from './errors.js';

export function routeParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string') throw new ValidationError(`Paramètre de route invalide : ${name}`);
  return value;
}
