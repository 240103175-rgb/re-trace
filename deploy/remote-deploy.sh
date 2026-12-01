#!/usr/bin/env bash
# Deploys one app service on the server over SSH. Used by the GitHub Actions workflows.
#   ./deploy/remote-deploy.sh app-dev|app-prod
# Env: DEPLOY_HOST, DEPLOY_USER, DEPLOY_SSH_KEY, DEPLOY_PATH, REGISTRY_TOKEN, GITHUB_ACTOR.
# Without DEPLOY_HOST the step is skipped (image is still pushed/promoted in GHCR).
set -euo pipefail
SERVICE="${1:?usage: remote-deploy.sh app-dev|app-prod}"
case "$SERVICE" in app-dev|app-prod) ;; *) echo "unknown service $SERVICE" >&2; exit 2 ;; esac

if [ -z "${DEPLOY_HOST:-}" ]; then
  echo "::notice::DEPLOY_HOST is not set for this environment: registry updated, server deploy skipped."
  exit 0
fi

KEY="$(mktemp)"
trap 'rm -f "$KEY"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$KEY"
chmod 600 "$KEY"

ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$DEPLOY_USER@$DEPLOY_HOST" bash -s -- \
  "${DEPLOY_PATH:-kaskelen-booking/deploy}" "$SERVICE" "${GITHUB_ACTOR:-github-actions}" "$REGISTRY_TOKEN" <<'REMOTE'
set -euo pipefail
cd "$1"
git pull --ff-only -q                                     # compose file, alert rules, dashboards, runbooks
echo "$4" | docker login ghcr.io -u "$3" --password-stdin >/dev/null
docker compose pull "$2"
docker compose up -d "$2"
docker compose up -d --build otel-collector prometheus alertmanager loki tempo grafana oncall-agent
docker compose kill -s SIGHUP prometheus alertmanager      # reload alert rules and routes
docker logout ghcr.io >/dev/null
docker compose ps "$2"
REMOTE
