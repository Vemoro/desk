#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
commit="$(git rev-parse HEAD)"
project="desk-runtime-$(openssl rand -hex 8)"
image="${DESK_RUNTIME_IMAGE:-$project}"
port="${DESK_RUNTIME_TEST_PORT:-4180}"
db_password="$(openssl rand -hex 24)"
auth_secret="$(openssl rand -hex 32)"
DESK_RUNTIME_TEST_PASSWORD="$(openssl rand -hex 24)"
export DESK_RUNTIME_TEST_PASSWORD
export DESK_RUNTIME_TEST_COMMIT="$commit"
export DESK_E2E_URL="http://127.0.0.1:$port"
export DATABASE_URL="postgres://desk:$db_password@$project-db:5432/desk"

db_container=
db_volume=
desk_container=
network=
active_pid=
compose_config=
run_step() {
  local result=0
  "$@" <&0 &
  active_pid=$!
  # Bash can execute signal traps while waiting for an asynchronous child.
  wait "$active_pid" || result=$?
  active_pid=
  return "$result"
}
cleanup() {
  local status=$? cleanup_failed=0 temporary
  if [[ -n "$active_pid" ]]; then kill "$active_pid" 2>/dev/null || true; fi
  if [[ -n "$desk_container" ]]; then docker rm -fv "$desk_container" >/dev/null || cleanup_failed=1; fi
  if [[ -n "$network" ]]; then
    for temporary in "$project-migrate" "$project-admin"; do
      if docker container inspect "$temporary" >/dev/null 2>&1; then
        docker rm -fv "$temporary" >/dev/null || cleanup_failed=1
      fi
    done
  fi
  if [[ -n "$db_container" ]]; then docker rm -fv "$db_container" >/dev/null || cleanup_failed=1; fi
  if [[ -n "$db_volume" ]]; then docker volume rm "$db_volume" >/dev/null || cleanup_failed=1; fi
  if [[ -n "$compose_config" ]]; then rm -f "$compose_config" || cleanup_failed=1; fi
  if [[ -n "$network" ]]; then docker network rm "$network" >/dev/null || cleanup_failed=1; fi
  if [[ -z "${DESK_RUNTIME_IMAGE:-}" ]] && docker image inspect "$image" >/dev/null 2>&1; then
    docker image rm "$image" >/dev/null || cleanup_failed=1
  fi
  if ((cleanup_failed)); then
    echo "Runtime-Testressourcen für $project konnten nicht vollständig entfernt werden." >&2
    if ((status==0)); then status=1; fi
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

compose_config="$(mktemp)"
cat > "$compose_config" <<'ENV'
DESK_ORIGIN=http://localhost:3000
DESK_DB_PASSWORD=synthetisches-db-passwort
DESK_AUTH_SECRET=synthetisches-auth-secret
DESK_PROXY_NETWORK=desk-runtime-proxy-config
ZAMMAD_URL=https://zammad.example.test
ZAMMAD_TOKEN=synthetischer-testwert
ZAMMAD_GROUP=Muster-Service
ENV
(
  unset DESK_ORIGIN DESK_PORT DESK_DB_PASSWORD DESK_AUTH_SECRET DESK_PROXY_NETWORK ZAMMAD_URL ZAMMAD_TOKEN ZAMMAD_GROUP
  files=(-f compose.selfhost.yaml)
  for access in host proxy; do
    if [[ "$access" == proxy ]]; then files+=(-f compose.selfhost.proxy.yaml); fi
    docker compose --env-file "$compose_config" "${files[@]}" -p "$project" config --format json | bun -e '
      const env=(await Bun.stdin.json()).services.desk.environment;
      if (env.ZAMMAD_URL!=="https://zammad.example.test" || env.ZAMMAD_TOKEN!=="synthetischer-testwert" ||
          env.ZAMMAD_GROUP!=="Muster-Service") {
        console.error("Die Compose-Konfiguration muss die optionalen Zammad-Werte an Desk weitergeben.");
        process.exit(1);
      }
    '
  done
)

if [[ -z "${DESK_RUNTIME_IMAGE:-}" ]]; then
  source_path="code.example.test/desk/$commit.tar.gz"
  export DESK_RUNTIME_TEST_SOURCE_URL="https://$source_path"
  git archive --format=tar "$commit" | docker build --build-arg "DESK_BUILD_COMMIT=$commit" \
    --build-arg "DESK_SOURCE_URL=https:$source_path" --tag "$image" -
fi

echo "Desk-Lizenz im Runtime-Image"
license_hash() {
  sed $'s/\r$//' | openssl dgst -sha256
}
expected_license="$(git show "$commit:LICENSE" | license_hash)"
image_license="$(docker run --rm --entrypoint sh "$image" -c 'cat /desk/LICENSE' | license_hash)"
if [[ "$image_license" != "$expected_license" ]]; then
  echo "Die Lizenz im Laufzeit-Image stimmt nicht mit dem Git-Stand überein." >&2
  exit 1
fi

echo "Runtime-Prüfung $project"
network="$(docker network create "$project")"
db_volume="$(docker volume create "$project-db")"
db_container="$(MSYS2_ARG_CONV_EXCL='type=volume,' docker create --name "$project-db" --network "$network" \
  --mount "type=volume,source=$db_volume,target=/var/lib/postgresql/data" \
  -e POSTGRES_USER=desk -e POSTGRES_DB=desk -e "POSTGRES_PASSWORD=$db_password" postgres:17)"
docker start "$db_container" >/dev/null
for ((attempt=0; attempt<30; attempt++)); do
  if docker exec "$db_container" pg_isready -h 127.0.0.1 -U desk -d desk >/dev/null; then break; fi
  sleep 1
done
if ((attempt==30)); then
  echo "PostgreSQL wurde nicht innerhalb von 30 Versuchen bereit." >&2
  exit 1
fi

echo "Migration im Runtime-Image"
run_step docker run --rm --name "$project-migrate" --network "$network" -e DATABASE_URL "$image" bun scripts/migrate.ts
DESK_ADMIN_PASSWORD="$DESK_RUNTIME_TEST_PASSWORD" \
  run_step docker run --rm --name "$project-admin" --network "$network" -e DATABASE_URL -e DESK_ADMIN_PASSWORD \
  "$image" bun scripts/admin.ts runtime@example.test 'Muster Runtime'
desk_container="$(DESK_AUTH_SECRET="$auth_secret" docker create --name "$project-desk" --network "$network" \
  -p "127.0.0.1:$port:3000" -e DATABASE_URL -e DESK_AUTH_SECRET -e "DESK_ORIGIN=$DESK_E2E_URL" "$image")"
docker start "$desk_container" >/dev/null
for ((attempt=0; attempt<30; attempt++)); do
  if curl -fs --max-time 3 "$DESK_E2E_URL/api/v1/ready" >/dev/null; then break; fi
  sleep 1
done
if ((attempt==30)); then
  echo "Desk wurde im Runtime-Image nicht innerhalb von 30 Versuchen bereit." >&2
  exit 1
fi

echo "Drittanbieterhinweise vom Runtime-Image abrufen"
expected_notices="$(git show "$commit:public/third-party-notices.txt" | license_hash)"
served_notices="$(curl -fsS --max-time 5 "$DESK_E2E_URL/third-party-notices.txt" | license_hash)"
if [[ "$served_notices" != "$expected_notices" ]]; then
  echo "Die Drittanbieterhinweise stimmen nicht mit dem Git-Stand überein." >&2
  exit 1
fi

# The automatic failure snapshot can include the filled login password.
PLAYWRIGHT_NO_COPY_PROMPT=1 run_step bunx playwright test --project runtime-image
