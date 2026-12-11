// src/lib/prisma.ts
// Depuis Prisma 7, le client n'embarque plus de moteur natif : il passe par le
// driver `pg` via @prisma/adapter-pg (pool de connexions node-postgres).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { config } from '../config.js';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createClient(): PrismaClient {
  // `?schema=` est une convention Prisma que le driver `pg` ignore : on la
  // transmet explicitement à l'adaptateur (public par défaut).
  const schema = config.databaseUrl ? new URL(config.databaseUrl).searchParams.get('schema') ?? undefined : undefined;
  const adapter = new PrismaPg({ connectionString: config.databaseUrl }, { schema });
  return new PrismaClient({
    adapter,
    log: config.isDev ? ['query', 'error', 'warn'] : ['error'],
  });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (!config.isProd) globalForPrisma.prisma = prisma;
