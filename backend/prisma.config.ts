// prisma.config.ts — configuration du CLI Prisma (v7+) : schéma, migrations,
// seed et URL de la base. Prisma ne lit plus le .env lui-même : dotenv s'en
// charge ici (sans effet si la variable vient déjà de l'environnement,
// comme dans les conteneurs).
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // process.env plutôt que env() : `prisma generate` (CI, build Docker,
  // postinstall) n'a pas besoin de base et doit marcher sans DATABASE_URL.
  // Les commandes qui s'y connectent (migrate...) échouent alors clairement.
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
