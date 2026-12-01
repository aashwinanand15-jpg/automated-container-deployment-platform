#!/usr/bin/env bash
set -euo pipefail

APP_NAME="${1:-acdp-sample-app}"
REPO_URL="${2:-local-sample}"
HOST_PORT="${3:-4000}"
CONTROL_PLANE_URL="${CONTROL_PLANE_URL:-http://localhost:3000}"

echo "=== ACDP Bash / WSL Deployment Helper ==="
echo "Triggering deployment for ${APP_NAME} (${REPO_URL} -> localhost:${HOST_PORT})..."

curl -sS -X POST "${CONTROL_PLANE_URL}/api/deploy" \
  -H "Content-Type: application/json" \
  -d "{\"appName\":\"${APP_NAME}\",\"repoUrl\":\"${REPO_URL}\",\"branch\":\"main\",\"hostPort\":${HOST_PORT}}"

echo ""
echo "Dashboard available at ${CONTROL_PLANE_URL}"
