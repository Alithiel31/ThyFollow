#!/usr/bin/env bash
# Déploie ThyroTrack sur k3s avec une version IMMUABLE des images (tag
# sha-<commit> publié par le job `publish` de la CI), jamais `:main`.
#
#   k8s/deploy.sh                     # dernière version de main
#   k8s/deploy.sh --tag sha-ab12cd3   # version précise (retour arrière)
#   k8s/deploy.sh --dry-run           # affiche les manifestes, n'applique rien
#
# Étapes : vérifie que les deux images existent sur GHCR, applique l'overlay
# local k8s-local/ (réglages du cluster, ignoré par Git, voir k8s/README.md)
# avec ce tag (overlay kustomize temporaire), attend la fin des rollouts. Le
# dump de la base avant migration est fait par l'initContainer `backup`.
#
# Prérequis : `kubectl`, `git`, `curl`, et k8s-local/ (copie de
# k8s-local.example/). k8s-local/deploy.env, s'il existe, est chargé.
# Variables facultatives : DEPLOY_KUBE_CONTEXT (défaut : contexte courant),
# DEPLOY_OVERLAY (défaut : k8s-local ; chemin relatif à la racine du dépôt,
# kustomize refuse les chemins absolus).
set -euo pipefail
# Racine du dépôt : l'overlay ne peut pas vivre DANS k8s/ (cycle kustomize).
cd "$(dirname "$0")/.."

REPO_OWNER="alithiel31"
SERVICES=(backend frontend)
NAMESPACE="thyrotrack"
LOCAL_OVERLAY="${DEPLOY_OVERLAY:-k8s-local}"

IMAGE_TAG=""
DRY_RUN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --tag) IMAGE_TAG="${2:?--tag attend une valeur, ex. sha-ab12cd3}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) sed -n '2,18p' k8s/deploy.sh; exit 0 ;;
    *) echo "❌ Option inconnue : $1 (voir k8s/deploy.sh --help)" >&2; exit 1 ;;
  esac
done

for cmd in kubectl git curl; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "❌ '$cmd' introuvable dans le PATH." >&2; exit 1; }
done

# ── Réglages du cluster (hors dépôt) ───────────────────────────
case "$LOCAL_OVERLAY" in
  /*) echo "❌ DEPLOY_OVERLAY doit être relatif à la racine du dépôt (kustomize refuse les chemins absolus)." >&2; exit 1 ;;
esac
if [ ! -f "$LOCAL_OVERLAY/kustomization.yaml" ]; then
  echo "❌ $LOCAL_OVERLAY/kustomization.yaml introuvable : copiez k8s-local.example/ en k8s-local/ et renseignez-le (voir k8s/README.md)." >&2
  exit 1
fi
if grep -q '<[a-z-]*>' "$LOCAL_OVERLAY/kustomization.yaml"; then
  echo "❌ $LOCAL_OVERLAY/kustomization.yaml contient encore des valeurs <…> à remplacer." >&2
  exit 1
fi
# shellcheck disable=SC1091
[ -f "$LOCAL_OVERLAY/deploy.env" ] && . "$LOCAL_OVERLAY/deploy.env"
KUBECTL=(kubectl)
[ -n "${DEPLOY_KUBE_CONTEXT:-}" ] && KUBECTL+=(--context "$DEPLOY_KUBE_CONTEXT")

if [ -z "$IMAGE_TAG" ]; then
  MAIN_SHA="$(git ls-remote origin refs/heads/main | cut -c1-7)"
  [ -n "$MAIN_SHA" ] || { echo "❌ Impossible de lire main sur origin." >&2; exit 1; }
  IMAGE_TAG="sha-$MAIN_SHA"
fi
[[ "$IMAGE_TAG" =~ ^sha-[0-9a-f]{7}$ ]] || { echo "❌ Tag attendu au format sha-<7 caractères hexa>, reçu : $IMAGE_TAG" >&2; exit 1; }

# ── Les images existent-elles ? (API du registre, sans Docker) ─
echo "🔎 Vérification des images $IMAGE_TAG sur GHCR…"
for svc in "${SERVICES[@]}"; do
  repo="$REPO_OWNER/thyfollow-$svc"
  token="$(curl -fsS "https://ghcr.io/token?scope=repository:$repo:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
  if ! curl -fsS -o /dev/null -I \
      -H "Authorization: Bearer $token" \
      -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json" \
      "https://ghcr.io/v2/$repo/manifests/$IMAGE_TAG"; then
    echo "❌ ghcr.io/$repo:$IMAGE_TAG introuvable. La CI de ce commit a-t-elle fini (job publish) ?" >&2
    exit 1
  fi
done

if [ "$DRY_RUN" -eq 0 ]; then
  CURRENT="$("${KUBECTL[@]}" -n "$NAMESPACE" get deploy backend \
    -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
  echo "📦 En ligne : ${CURRENT:-aucune} → cible : $IMAGE_TAG"
fi

# ── Overlay temporaire qui fixe le tag ─────────────────────────
OVERLAY="$(mktemp -d ./.k8s-deploy.XXXXXX)"
trap 'rm -rf "$OVERLAY"' EXIT
{
  echo "apiVersion: kustomize.config.k8s.io/v1beta1"
  echo "kind: Kustomization"
  echo "resources:"
  echo "  - ../$LOCAL_OVERLAY"
  echo "images:"
  for svc in "${SERVICES[@]}"; do
    echo "  - name: ghcr.io/$REPO_OWNER/thyfollow-$svc"
    echo "    newTag: $IMAGE_TAG"
  done
} > "$OVERLAY/kustomization.yaml"

if [ "$DRY_RUN" -eq 1 ]; then
  kubectl kustomize "$OVERLAY"
  exit 0
fi

echo "🚀 Déploiement de $IMAGE_TAG…"
"${KUBECTL[@]}" apply -k "$OVERLAY"
for svc in "${SERVICES[@]}"; do
  "${KUBECTL[@]}" -n "$NAMESPACE" rollout status "deploy/$svc" --timeout=10m
done
echo "✅ $IMAGE_TAG en ligne. Retour arrière : k8s/deploy.sh --tag <tag précédent>"
