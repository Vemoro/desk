#!/usr/bin/env bash
set -euo pipefail

scratch=$1
old_src="$scratch/old"
new_src="$scratch/src"
old_commit=4346629ae39734bd92fb2bdc68805db318cab15c
new_commit=35eafc389fe97f5edbf0545a78d6ac0c9e71b558
live_project="desk-arm-upgrade-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
rollback_project="$live_project-rollback"

unset DOCKER_DEFAULT_PLATFORM PLATFORM
umask 077
read -r live_port rollback_port < <(python3 -c '
import socket
with socket.socket() as a, socket.socket() as b:
    a.bind(("127.0.0.1",0))
    b.bind(("127.0.0.1",0))
    print(a.getsockname()[1],b.getsockname()[1])
')
export DESK_ADMIN_PASSWORD="$(openssl rand -hex 24)"
live_password="$(openssl rand -hex 24)"
live_auth="$(openssl rand -hex 32)"
backup_password="$(openssl rand -hex 24)"
backup_auth="$(openssl rand -hex 32)"
for secret in "$DESK_ADMIN_PASSWORD" "$live_password" "$live_auth" "$backup_password" "$backup_auth"; do
  echo "::add-mask::$secret"
done

write_env() {
  local template=$1 destination=$2 port=$3 password=$4 auth=$5
  sed -e "s|^DESK_ORIGIN=.*|DESK_ORIGIN=http://127.0.0.1:$port|" \
      -e "s/^DESK_PORT=.*/DESK_PORT=$port/" \
      -e "s/^DESK_DB_PASSWORD=.*/DESK_DB_PASSWORD=$password/" \
      -e "s/^DESK_AUTH_SECRET=.*/DESK_AUTH_SECRET=$auth/" \
      "$template" > "$destination"
}
write_env "$old_src/.env.selfhost.example" "$scratch/live-old.env" "$live_port" "$live_password" "$live_auth"
write_env "$new_src/.env.selfhost.example" "$scratch/live-new.env" "$live_port" "$live_password" "$live_auth"
write_env "$old_src/.env.selfhost.example" "$scratch/rollback.env" "$rollback_port" "$backup_password" "$backup_auth"

compose_at() {
  local project=$1 source=$2 config=$3
  shift 3
  docker compose --env-file "$config" -f "$source/compose.selfhost.yaml" -p "$project" "$@"
}
live_old() { compose_at "$live_project" "$old_src" "$scratch/live-old.env" "$@"; }
live_new() { compose_at "$live_project" "$new_src" "$scratch/live-new.env" "$@"; }
rollback_old() { compose_at "$rollback_project" "$old_src" "$scratch/rollback.env" "$@"; }

teardown() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    live_new ps -a || true
    live_new logs --no-color --tail 16 desk db || true
    rollback_old ps -a || true
  fi
  rollback_old down -v --remove-orphans || status=1
  live_new down -v --remove-orphans || status=1
  for project in "$live_project" "$rollback_project"; do
    if [ -n "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")" ]; then status=1; fi
  done
  exit "$status"
}
trap teardown EXIT

for project in "$live_project" "$rollback_project"; do
  test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")"
  test -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")"
done

volume_of() {
  docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$("$1" ps -q db)"
}
migrations_of() {
  "$1" exec -T db psql -X -v ON_ERROR_STOP=1 -At -U desk -d desk -c 'SELECT count(*) FROM desk_migrations'
}
sessions_off() {
  "$1" exec -T db psql -X -v ON_ERROR_STOP=1 -U desk -d desk \
    -c 'BEGIN; DELETE FROM public.auth_sessions; DELETE FROM public.sessions; COMMIT;'
}
verify_desk_image() {
  local compose=$1 commit=$2 version=$3 container image
  container=$("$compose" ps -q desk)
  image=$(docker inspect --format '{{.Image}}' "$container")
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/arm64
  "$compose" exec -T desk bun -e '
    const [commit, version] = process.argv.slice(1);
    for await (const path of new Bun.Glob("*.js").scan({cwd:"/desk/.output/public/assets",absolute:true})) {
      const body = await Bun.file(path).text();
      if (body.includes(commit) && body.includes(version)) process.exit(0);
    }
    throw new Error("Desk commit and version not found");
  ' "$commit" "$version"
  printf '%s linux/arm64 %s (%s)\n' "$compose" "$version" "$image"
}

export DESK_PROBE_PROJECT_FILE="$scratch/project.json"
live_origin="http://127.0.0.1:$live_port"
echo 'Create synthetic dataset with the published Desk 0.4.0.0 source archive.'
DESK_BUILD_COMMIT="$old_commit" DESK_SOURCE_URL="https://github.com/Vemoro/desk/tree/$old_commit" live_old build desk
live_old up -d --wait db
live_old run -T --rm --no-deps desk bun scripts/migrate.ts
live_old run -T --rm --no-deps -e DESK_ADMIN_PASSWORD desk bun scripts/admin.ts admin@example.test 'Muster Auftragsservice'
live_old up -d --wait --wait-timeout 60 --no-deps --no-build desk
verify_desk_image live_old "$old_commit" 0.4.0.0
DESK_ORIGIN="$live_origin" node "$scratch/browser/check.mjs" create
live_volume=$(volume_of live_old)
test "$live_volume" = "${live_project}_postgres"
test "$(migrations_of live_old)" = 21

echo 'Take the documented offline backup and migrate the same volume.'
live_old stop desk
test -z "$(live_old ps --status running -q desk)"
live_old exec -T db pg_dump -U desk -d desk --format=custom > "$scratch/desk.dump.part"
live_old exec -T db pg_restore --list < "$scratch/desk.dump.part" > "$scratch/archive-list.txt"
grep -q desk_migrations "$scratch/archive-list.txt"
mv "$scratch/desk.dump.part" "$scratch/desk.dump"
sessions_off live_old
DESK_BUILD_COMMIT="$new_commit" DESK_SOURCE_URL="https://github.com/Vemoro/desk/tree/$new_commit" live_new build desk
live_new run -T --rm --no-deps desk bun scripts/migrate.ts
test "$(migrations_of live_new)" = 27
live_new run -T --rm --no-deps desk bun scripts/migrate.ts
test "$(migrations_of live_new)" = 27
live_new up -d --wait --wait-timeout 60 --no-deps --no-build desk
test "$(volume_of live_new)" = "$live_volume"
verify_desk_image live_new "$new_commit" 0.5.0.0
DESK_ORIGIN="$live_origin" node "$scratch/browser/check.mjs" upgrade

echo 'Restore the backup into a separate volume and restart Desk 0.4.0.0.'
rollback_old up -d --wait db
rollback_volume=$(volume_of rollback_old)
test "$rollback_volume" = "${rollback_project}_postgres"
test "$rollback_volume" != "$live_volume"
rollback_old exec -T db pg_restore -U desk -d desk --single-transaction --exit-on-error --no-owner --no-privileges < "$scratch/desk.dump"
sessions_off rollback_old
test "$(migrations_of rollback_old)" = 21
DESK_BUILD_COMMIT="$old_commit" DESK_SOURCE_URL="https://github.com/Vemoro/desk/tree/$old_commit" rollback_old build desk
rollback_old up -d --wait --wait-timeout 60 --no-deps --no-build desk
verify_desk_image rollback_old "$old_commit" 0.4.0.0
DESK_ORIGIN="http://127.0.0.1:$rollback_port" node "$scratch/browser/check.mjs" rollback
test "$(migrations_of live_new)" = 27
printf '%s\n' '{"nativeArm64":true,"migrationCounts":[21,27,21],"upgradeReusedVolume":true,"rollbackRestoredSeparateVolume":true,"projectAndStockPreserved":true}'
