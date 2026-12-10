#!/usr/bin/env bash
# Crée ou met à jour le Secret k8s `thyrotrack-runtime` à partir d'Infisical,
# avec la même identité que deploy.sh (.infisical-identity.env). Les valeurs ne
# passent ni par le disque, ni par les arguments de commande, ni par l'écran.
#
#   ./k8s/sync-runtime-secret.sh            # environnement Infisical "prod"
#   INFISICAL_ENV=dev ./k8s/sync-runtime-secret.sh
#
# Secrets lus (projet Shared Keys) : PG_THYROTRACK_PASSWORD, PDF_ENCRYPTION_KEY,
# ANTHROPIC_API_KEY (facultatif), STRIPE_* (facultatifs).
# Provisoire : remplacé plus tard par une ressource InfisicalSecret (opérateur).
set -euo pipefail
cd "$(dirname "$0")/.."

NAMESPACE="thyrotrack"
DB_HOST="10.10.0.1"

[ -f .infisical-identity.env ] || { echo "❌ .infisical-identity.env introuvable." >&2; exit 1; }
set -a; . ./.infisical-identity.env; set +a
: "${INFISICAL_API_URL:?}" "${INFISICAL_UNIVERSAL_AUTH_CLIENT_ID:?}" "${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:?}" "${INFISICAL_PROJECT_ID:?}"
export INFISICAL_ENV="${INFISICAL_ENV:-prod}" NAMESPACE DB_HOST

for cmd in infisical kubectl python3; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "❌ '$cmd' introuvable dans le PATH." >&2; exit 1; }
done

echo "🔐 Connexion à Infisical ($INFISICAL_API_URL)…"
INFISICAL_TOKEN="$(infisical login --method=universal-auth \
  --client-id="$INFISICAL_UNIVERSAL_AUTH_CLIENT_ID" \
  --client-secret="$INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET" \
  --domain="$INFISICAL_API_URL" --silent --plain)"

echo "📦 Secret $NAMESPACE/thyrotrack-runtime (env Infisical : $INFISICAL_ENV, contexte kubectl : $(kubectl config current-context))…"
infisical run --token="$INFISICAL_TOKEN" --domain="$INFISICAL_API_URL" \
  --projectId="$INFISICAL_PROJECT_ID" --env="$INFISICAL_ENV" --silent -- bash -c '
  set -euo pipefail
  : "${PG_THYROTRACK_PASSWORD:?PG_THYROTRACK_PASSWORD absent d Infisical}"
  printf %s "${PDF_ENCRYPTION_KEY:-}" | grep -Eq "^[0-9a-fA-F]{64}$" \
    || { echo "❌ PDF_ENCRYPTION_KEY absente ou invalide dans Infisical (64 caractères hexadécimaux)." >&2; exit 1; }
  ENC="$(printf %s "$PG_THYROTRACK_PASSWORD" | python3 -c "import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read(), safe=chr(0)[:0]))")"

  env_file() {
    printf "DATABASE_URL=postgresql://thyrotrack_app:%s@%s:5432/thyrotrack\n" "$ENC" "$DB_HOST"
    printf "PDF_ENCRYPTION_KEY=%s\n" "$PDF_ENCRYPTION_KEY"
    for k in ANTHROPIC_API_KEY STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET STRIPE_PRICE_ID; do
      v="${!k:-}"
      if [ -n "$v" ]; then printf "%s=%s\n" "$k" "$v"; else echo "ℹ️  $k absent : fonctionnalité désactivée." >&2; fi
    done
  }

  # create --dry-run | apply : crée le Secret ou le met à jour.
  kubectl create secret generic thyrotrack-runtime -n "$NAMESPACE" \
    --from-env-file=<(env_file) --dry-run=client -o yaml | kubectl apply -f -
'
echo "✅ Fait. Pour que le backend relise le Secret : kubectl rollout restart deploy/backend -n $NAMESPACE"
