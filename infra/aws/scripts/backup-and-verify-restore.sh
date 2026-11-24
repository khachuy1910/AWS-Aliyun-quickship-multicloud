#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AWS_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${AWS_DIR}/.env.prod"
COMPOSE_FILE="${AWS_DIR}/docker-compose.yml"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/quickship}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Loi: Thieu ${ENV_FILE}." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/quickship_${TS}.sql.gz"
VERIFY_DB="quickship_restore_verify_${TS}"

DB_NAME="$(grep -E '^DB_NAME=' "${ENV_FILE}" | head -n1 | cut -d= -f2-)"
DB_NAME="${DB_NAME:-quickship}"

cleanup() {
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T mysql \
    sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -e \"DROP DATABASE IF EXISTS \\\`${VERIFY_DB}\\\`;\"" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "=== [1/3] Backup database '${DB_NAME}' -> ${BACKUP_FILE} ==="
START_BACKUP="$(date +%s)"
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T mysql \
  sh -c "mysqldump -uroot -p\"\$MYSQL_ROOT_PASSWORD\" --single-transaction --routines --triggers \"${DB_NAME}\"" \
  | gzip -9 > "${BACKUP_FILE}"
chmod 600 "${BACKUP_FILE}"
END_BACKUP="$(date +%s)"
echo "Backup xong trong $((END_BACKUP - START_BACKUP))s | Kich thuoc: $(du -h "${BACKUP_FILE}" | cut -f1)"

echo "=== [2/3] Restore kiem chung vao database tam '${VERIFY_DB}' ==="
START_RESTORE="$(date +%s)"
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T mysql \
  sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -e \"CREATE DATABASE \\\`${VERIFY_DB}\\\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\""
gunzip -c "${BACKUP_FILE}" | docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T mysql \
  sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" \"${VERIFY_DB}\""
END_RESTORE="$(date +%s)"
echo "Restore kiem chung xong trong $((END_RESTORE - START_RESTORE))s"

echo "=== [3/3] Bang va so dong trong database restore ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T mysql \
  sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -e \"SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema='${VERIFY_DB}' ORDER BY table_name;\""
