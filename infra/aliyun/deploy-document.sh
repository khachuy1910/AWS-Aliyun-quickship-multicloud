#!/usr/bin/env bash
# Run in the checked-out release on the QuickShip ECS host (standalone Docker).
set -Eeuo pipefail
root=$(git rev-parse --show-toplevel)
cd "$root"
public_url=${1:?Supply the public HTTPS origin of QuickShip}
[[ "$public_url" =~ ^https://[A-Za-z0-9.-]+$ ]] || exit 2
service=quickship-doc
release=$(git rev-parse --short=12 HEAD)
backup="$service-before-$release"
candidate="$service-candidate-$release"
image="quickship-doc:$release"
if docker inspect "$backup" >/dev/null 2>&1 || docker inspect "$candidate" >/dev/null 2>&1; then
  echo 'This release already has a candidate or backup; inspect the containers before repeating.' >&2
  exit 1
fi
test "$(docker port "$service" 4000/tcp)" = '127.0.0.1:4000'
test "$(docker inspect -f '{{.HostConfig.NetworkMode}} {{.HostConfig.RestartPolicy.Name}} {{len .Mounts}}' "$service")" = 'bridge unless-stopped 0'
docker build -t "$image" -f apps/document-service/Dockerfile .

# Pipe only the service settings into Docker. Keep credentials on ECS.
runtime_env() {
  docker exec "$service" node -e '
    for (const key of ["NODE_ENV","PORT","FILE_STORAGE","OSS_REGION","OSS_ENDPOINT","OSS_BUCKET","OSS_ACCESS_KEY_ID","OSS_ACCESS_KEY_SECRET","INTERNAL_SERVICE_TOKEN"]) {
      const value = process.env[key];
      if (!value && !["NODE_ENV","PORT"].includes(key)) process.exit(1);
      if (value && /[\r\n]/.test(value)) process.exit(1);
      if (value) process.stdout.write(key+"="+value+"\n");
    }'
}
ready() {
  local port=$1
  for _ in {1..12}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:$port/health/ready" >/dev/null; then return 0; fi
    sleep 1
  done
  return 1
}
runtime_env | docker run --rm -i --entrypoint node --env-file /dev/stdin -e PUBLIC_APP_URL="$public_url" "$image" \
  -e 'if(process.env.FILE_STORAGE!=="oss" || (process.env.PORT||"4000")!=="4000")process.exit(1)'
runtime_env | docker create --name "$candidate" --env-file /dev/stdin -e PUBLIC_APP_URL="$public_url" \
  --restart unless-stopped -p 127.0.0.1:4000:4000 "$image" >/dev/null
docker stop "$service" >/dev/null
if ! docker rename "$service" "$backup"; then docker start "$service"; exit 1; fi
if ! docker rename "$candidate" "$service"; then
  docker rename "$backup" "$service"; docker start "$service"; exit 1
fi
if ! docker start "$service" >/dev/null || ! ready 4000; then
  docker stop "$service" >/dev/null || true
  docker rename "$service" "$candidate"
  docker rename "$backup" "$service"; docker start "$service"; exit 1
fi
echo "QuickShip document service ready. Previous container: $backup"
