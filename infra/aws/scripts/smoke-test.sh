#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-}"
if [[ -z "${BASE_URL}" ]]; then
  echo "Cach dung: $0 https://quickship.example.com" >&2
  exit 1
fi
BASE_URL="${BASE_URL%/}"

echo "=== Smoke test AWS deployment (${BASE_URL}) @ $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
for path in "/health/live" "/health/ready"; do
  echo "--- GET ${BASE_URL}${path} ---"
  curl -fsS -D - "${BASE_URL}${path}" | tr -d '\r'
  echo ""
done

echo "--- Kiem tra trang chu Web SPA ---"
HTTP_CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${BASE_URL}/")"
echo "GET ${BASE_URL}/ -> HTTP ${HTTP_CODE}"
[[ "${HTTP_CODE}" == "200" ]]
echo "PASS: Smoke test co ban thanh cong."
