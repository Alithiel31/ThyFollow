# ── Build ────────────────────────────────────────────────────
FROM node:24-alpine AS builder
WORKDIR /app

RUN apk add --no-cache openssl

COPY package*.json tsconfig.json prisma.config.ts ./
COPY prisma ./prisma/
COPY src ./src/

# Le postinstall lance `prisma generate` (client dans src/generated/prisma),
# compilé ensuite avec le reste du code par `npm run build`.
RUN npm ci
RUN npm run build

# ── Runtime ──────────────────────────────────────────────────
FROM node:24-alpine
WORKDIR /app

# qpdf : déchiffrement des PDF de bilans protégés par mot de passe (lib/pdfDecrypt.ts)
RUN apk add --no-cache dumb-init openssl qpdf

# prisma.config.ts + prisma/ : nécessaires au postinstall et à `prisma migrate
# deploy` (initContainer k3s, service `migrate` de docker-compose.yml).
COPY package*.json prisma.config.ts ./
COPY prisma ./prisma/

RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist/

RUN chown -R node:node /app

USER node

EXPOSE 3001

ENTRYPOINT ["dumb-init", "--"]
# Les migrations ne tournent plus ici : le service `migrate` de
# docker-compose.yml les applique avant de (re)créer le backend.
CMD ["node", "dist/index.js"]
