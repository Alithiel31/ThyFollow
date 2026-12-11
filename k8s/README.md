# Déploiement k3s

Manifestes du déploiement de production de ThyroTrack sur un cluster k3s auto-hébergé, à un seul
nœud. `kubectl` tourne depuis le poste de travail. Vue d'ensemble de l'architecture :
[`docs/architecture.fr.md`](../docs/architecture.fr.md).

| Fichier              | Contenu |
| -------------------- | ------- |
| `namespace.yaml`     | Namespace `thyrotrack` |
| `configmap.yaml`     | Variables non secrètes du backend (`NODE_ENV`, `PORT`, `FRONTEND_URL`) |
| `backend.yaml`       | Deployment `backend` (initContainers `backup` puis `migrate`) et son Service |
| `frontend.yaml`      | Deployment `frontend` (nginx : build Vite + proxy `/api` et `/health`) et son Service |
| `ingress.yaml`       | Ingress Traefik : domaine public → Service `frontend` |
| `kustomization.yaml` | Assemble le tout ; tag d'image factice, remplacé par `deploy.sh` |
| `deploy.sh`          | Le seul moyen de déployer (voir plus bas) |

Chaîne réseau : Cloudflare → tunnel (`cloudflared`, déployé dans le cluster, hors de ce dépôt) →
Traefik de k3s → Service `frontend` → nginx → Service `backend`. PostgreSQL tourne nativement sur le
nœud, hors du cluster.

## Overlay local (réglages propres au cluster)

Le dépôt est public : les valeurs propres à votre cluster n'y figurent pas. Elles vivent dans
`k8s-local/`, à la racine du dépôt, ignoré par Git :

    cp -r k8s-local.example k8s-local

puis remplacer les valeurs `<…>` :

- `k8s-local/kustomization.yaml` : nom du nœud (`nodeSelector` du backend, qui doit tourner à côté de
  PostgreSQL et du dossier des dumps, et du frontend) et chemin du dossier des dumps sur le nœud ;
- `k8s-local/deploy.env` : contexte `kubectl` du cluster (`DEPLOY_KUBE_CONTEXT` ; vide = contexte
  courant).

`deploy.sh` refuse de déployer sans cet overlay, ou s'il contient encore des `<…>`. Il doit rester à
la racine du dépôt : un overlay placé dans `k8s/` crée un cycle kustomize.

## Prérequis sur le nœud

- **PostgreSQL** : une base `thyrotrack` et un rôle applicatif propriétaire ; le serveur écoute sur
  une adresse joignable par les pods, et `pg_hba.conf` (comme le pare-feu) autorise le réseau des pods
  de k3s (`10.42.0.0/16` par défaut) :

      host thyrotrack <rôle> 10.42.0.0/16 scram-sha-256

- **Dossier des dumps**, accessible en écriture à l'utilisateur des pods (uid 1000), au chemin fixé
  dans l'overlay local :

      sudo install -d -o 1000 -g 1000 -m 700 <dossier-des-dumps>

  Sans lui, le pod backend reste bloqué en `Init` (volume introuvable) et l'ancien pod reste en ligne.

## Secrets (créés à la main, jamais dans Git)

- `thyrotrack-env` : contenu de `backend/.env`, **sans** `DATABASE_URL`, `NODE_ENV`, `PORT` ni
  `FRONTEND_URL` (fournis par la ConfigMap et `thyrotrack-runtime`).
- `thyrotrack-runtime` : `DATABASE_URL`, `PDF_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, et si besoin
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`.

Création (le namespace doit exister : `kubectl apply -f k8s/namespace.yaml`) :

    kubectl -n thyrotrack create secret generic thyrotrack-env --from-env-file=prod.env
    kubectl -n thyrotrack create secret generic thyrotrack-runtime \
      --from-literal=DATABASE_URL='postgresql://<rôle>:<mot-de-passe>@<hôte-postgres>:5432/thyrotrack' \
      --from-literal=PDF_ENCRYPTION_KEY='<64 caractères hexadécimaux>' \
      --from-literal=ANTHROPIC_API_KEY='…'

(`prod.env` : fichier temporaire hors du dépôt, à supprimer ensuite.) Les pods ne lisent les Secrets
qu'au démarrage : après une modification, `kubectl rollout restart deploy/backend -n thyrotrack`.
Toutes les variables : [`docs/environment.fr.md`](../docs/environment.fr.md).

## Déployer

Toujours via le script, jamais `kubectl apply -k k8s/` directement :

    k8s/deploy.sh                     # dernière version de main
    k8s/deploy.sh --tag sha-ab12cd3   # version précise / retour arrière
    k8s/deploy.sh --dry-run           # affiche les manifestes, n'applique rien

Les images sont épinglées sur le tag immuable `sha-<commit>` publié par le job `publish` de la CI
(jamais `:main`, qui change à chaque merge) : chaque déploiement est reproductible et un retour
arrière revient exactement à l'image précédente. Le script vérifie que les deux images existent sur
GHCR, applique l'overlay local avec ce tag (overlay kustomize temporaire) et attend la fin des
rollouts. Version en ligne :

    kubectl get deploy -n thyrotrack -o jsonpath='{..image}'

Un `kubectl apply -k k8s/` direct garde le tag factice `use-k8s-deploy-sh` (`kustomization.yaml`) :
le nouveau pod ne trouve pas son image et l'ancien reste en ligne.

## Sauvegarde avant migration

L'initContainer `backup` (`k8s/backend.yaml`) fait un `pg_dump -Fc` de la base à chaque création
d'un pod backend, **avant** l'initContainer `migrate`. Si le dump échoue, la migration n'est pas
lancée et l'ancien pod reste en ligne.

- Dumps : dans le dossier des dumps du nœud, nommés `thyrotrack_<date>_<pod>.dump` ; les 10 plus
  récents sont gardés (variable `KEEP`).
- Vérifier le dernier : `kubectl logs -n thyrotrack deploy/backend -c backup`.
- Restaurer (application arrêtée), sur le nœud :

      kubectl scale deploy/backend -n thyrotrack --replicas=0
      pg_restore --clean --if-exists -d thyrotrack <dossier-des-dumps>/<fichier>.dump
      kubectl scale deploy/backend -n thyrotrack --replicas=1

  Attention : au redémarrage, `migrate` réappliquera la migration fautive ; redéployer d'abord une
  image qui ne la contient pas (`k8s/deploy.sh --tag <version précédente>`).

Ces dumps ne remplacent pas les sauvegardes régulières de PostgreSQL, gérées sur l'hôte (voir
[`docs/handover-guide.fr.md`](../docs/handover-guide.fr.md)).

En cas de problème : [`docs/troubleshooting.fr.md`](../docs/troubleshooting.fr.md#4-production-k3s--diagnostic-rapide).
