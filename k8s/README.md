# Déploiement k3s (windstorm)

Manifestes du déploiement de ThyroTrack sur le cluster k3s du homelab.
`kubectl` tourne depuis le poste de travail, avec le contexte `windstorm`.

## Secrets (créés à la main, jamais dans Git)

En attendant la synchronisation Infisical (opérateur déjà installé dans le cluster) :

- `thyrotrack-env` : contenu de `backend/.env`, sans `DATABASE_URL`, `NODE_ENV`,
  `PORT` ni `FRONTEND_URL` (fournis par la ConfigMap et `thyrotrack-runtime`).
- `thyrotrack-runtime` : `DATABASE_URL` (rôle `thyrotrack_app` sur
  `10.10.0.1:5432`), `PDF_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, et si besoin
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`.

## Déployer

Toujours via le script, jamais `kubectl apply -k k8s/` directement :

    k8s/deploy.sh                     # dernière version de main
    k8s/deploy.sh --tag sha-ab12cd3   # version précise / retour arrière
    k8s/deploy.sh --dry-run           # affiche les manifestes, n'applique rien

Les images sont épinglées sur le tag immuable `sha-<commit>` publié par le job
`publish` de la CI (jamais `:main`, qui change à chaque merge) : chaque
déploiement est reproductible et un retour arrière revient exactement à
l'image précédente. Le script vérifie que les deux images existent sur GHCR,
puis applique `k8s/` avec ce tag (overlay kustomize temporaire) et attend la
fin des rollouts. Version en ligne :

    kubectl get deploy -n thyrotrack -o jsonpath='{..image}'

Un `kubectl apply -k k8s/` direct garde le tag factice `use-k8s-deploy-sh`
(`kustomization.yaml`) : le nouveau pod ne trouve pas son image et l'ancien
reste en ligne.

## Sauvegarde avant migration

L'initContainer `backup` (`k8s/backend.yaml`) fait un `pg_dump -Fc` de la base
à chaque création d'un pod backend, **avant** l'initContainer `migrate`. Si le
dump échoue, la migration n'est pas lancée et l'ancien pod reste en ligne.

- Dumps : `/mnt/storage/backups/thyrotrack-pre-migrate/` sur windstorm,
  nommés `thyrotrack_<date>_<pod>.dump` ; les 10 plus récents sont gardés
  (variable `KEEP`).
- Vérifier le dernier : `kubectl logs -n thyrotrack deploy/backend -c backup`.
- Restaurer (application arrêtée) :

      kubectl scale deploy/backend -n thyrotrack --replicas=0
      pg_restore --clean --if-exists -d thyrotrack /mnt/storage/backups/thyrotrack-pre-migrate/<fichier>.dump
      kubectl scale deploy/backend -n thyrotrack --replicas=1

  Attention : au redémarrage, `migrate` réappliquera la migration fautive ;
  redéployer d'abord une image qui ne la contient pas.

## Prérequis côté windstorm

- Dossier des dumps, accessible en écriture à l'utilisateur des pods (uid 1000) :

      sudo install -d -o 1000 -g 1000 -m 700 /mnt/storage/backups/thyrotrack-pre-migrate

  Sans lui, le pod backend reste bloqué en `Init` (volume introuvable).

- Postgres écoute sur `10.10.0.1` et `pg_hba.conf` autorise
  `host thyrotrack thyrotrack_app 10.42.0.0/16 scram-sha-256`.
- ufw autorise déjà `10.42.0.0/16` (pods) vers l'hôte.
