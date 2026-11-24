#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AWS_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${AWS_DIR}/.env.prod"
COMPOSE_FILE="${AWS_DIR}/docker-compose.yml"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Loi: Thieu ${ENV_FILE}. Copy tu infra/aws/.env.example, dien gia tri that va chmod 600." >&2
  exit 1
fi

PERM="$(stat -c '%a' "${ENV_FILE}" 2>/dev/null || stat -f '%Lp' "${ENV_FILE}")"
if [[ "${PERM}" != "600" ]]; then
  echo "Loi: ${ENV_FILE} phai co quyen 600 (hien tai: ${PERM}). Chay: chmod 600 ${ENV_FILE}" >&2
  exit 1
fi

IMAGE_TAG="${1:-$(git rev-parse --short HEAD)}"
export IMAGE_TAG

echo "=== [1/5] Build tagged images cho commit: ${IMAGE_TAG} ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" build api nginx

echo "=== [2/5] Khoi dong MySQL va cho den khi healthy ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --wait mysql

echo "=== [3/5] Chay DB migration 1 lan truoc khi bat app moi ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" run --rm --no-deps api npm run db:migrate

echo "=== [4/5] Trien khai api, worker, nginx ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --no-build --wait api worker nginx

echo "=== [5/5] Trang thai container sau deploy ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" ps
echo "Hoan tat deploy commit ${IMAGE_TAG}. Hay chay smoke-test.sh tu may ngoai va cap nhat infra/aws/ops-inventory.md."
