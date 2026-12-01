#!/usr/bin/env bash
# Local equivalent of the "Promote to production" workflow, for a machine without GHCR:
# re-tags the image that development runs as production (no rebuild) and restarts app-prod.
set -euo pipefail
cd "$(dirname "$0")"
IMAGE="${IMAGE:-retrace}"
docker image inspect "$IMAGE:development" >/dev/null 2>&1 || { echo "No $IMAGE:development image. Run: docker compose build app-dev" >&2; exit 1; }
if docker image inspect "$IMAGE:production" >/dev/null 2>&1; then docker tag "$IMAGE:production" "$IMAGE:previous-production"; fi
docker tag "$IMAGE:development" "$IMAGE:production"
docker compose up -d app-prod
echo "Promoted $IMAGE:development -> $IMAGE:production (rollback: docker tag $IMAGE:previous-production $IMAGE:production && docker compose up -d app-prod)"
