# Déploiement k3s (windstorm)

Manifestes du déploiement de ThyroTrack sur le cluster k3s du homelab.
`kubectl` tourne depuis le poste de travail, avec le contexte `windstorm`.

## Secrets (créés à la main, jamais dans Git)

En attendant la synchronisation Infisical (opérateur déjà installé dans le cluster) :

- `thyrotrack-env` : contenu de `backend/.env`, sans `DATABASE_URL`, `NODE_ENV`,
  `PORT` ni `FRONTEND_URL` (fournis par la ConfigMap et `thyrotrack-runtime`).
- `thyrotrack-runtime` : `DATABASE_URL` (rôle `thyrotrack_app` sur
  `10.10.0.1:5432`), `PDF_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, et si besoin
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`. Généré depuis
  Infisical par `./k8s/sync-runtime-secret.sh` (même identité que `deploy.sh`).

## Déployer

    kubectl apply -k k8s/
    kubectl rollout status deploy/backend -n thyrotrack

Les images `:main` sont retirées à chaque démarrage (`imagePullPolicy: Always`).
Après un merge sur main et la fin de la CI (job `publish`) :

    kubectl rollout restart deploy/backend deploy/frontend -n thyrotrack

## Prérequis côté windstorm

- Postgres écoute sur `10.10.0.1` et `pg_hba.conf` autorise
  `host thyrotrack thyrotrack_app 10.42.0.0/16 scram-sha-256`.
- ufw autorise déjà `10.42.0.0/16` (pods) vers l'hôte.
