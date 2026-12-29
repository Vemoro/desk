#!/usr/bin/env bash
set -euo pipefail

[[ $# -eq 2 && "${DESK_DEMO_RUNNER:-}" == github-hosted ]] || {
  echo 'Die Demo-Kandidatenprobe benötigt ein geprüftes Image und einen getrennten GitHub-gehosteten Runner.' >&2
  exit 2
}

cd "$(git rev-parse --show-toplevel)"
root="$(pwd -P)"
project="desk-public-demo-check-$(openssl rand -hex 16)"
export DESK_DEMO_PROBE_PROJECT="$project"
compose_file="$root/demo/public/compose.yaml"
label="com.docker.compose.project=$project"

project_is_empty() {
  local containers networks volumes
  containers="$(docker ps -aq --filter "label=$label")" || return 1
  networks="$(docker network ls -q --filter "label=$label")" || return 1
  volumes="$(docker volume ls -q --filter "label=$label")" || return 1
  [[ -z "$containers$networks$volumes" ]]
}

if ! project_is_empty; then
  echo 'Die Demo-Kandidatenprobe startet nur mit einem freien Compose-Projektnamen.' >&2
  exit 1
fi

export DESK_DEMO_IMAGE="$1" DESK_DEMO_POSTGRES_IMAGE=postgres:17
expected_image="$2"
if [[ "$expected_image" != "$(docker image inspect --format '{{.Id}}' "$DESK_DEMO_IMAGE")" ]]; then
  echo 'Die Demo hat ein anderes als das geprüfte Laufzeitimage erhalten.' >&2
  exit 1
fi
export DESK_DEMO_MODE=preview DESK_DEMO_ORIGIN=http://localhost:4321 DESK_DEMO_PORT=4321
DESK_DEMO_DB_PASSWORD="$(openssl rand -hex 24)"
DESK_DEMO_AUTH_SECRET="$(openssl rand -hex 32)"
DESK_DEMO_ADMIN_PASSWORD="$(openssl rand -hex 24)"
DESK_DEMO_GUEST_PASSWORD="$(openssl rand -hex 24)"
export DESK_DEMO_DB_PASSWORD DESK_DEMO_AUTH_SECRET DESK_DEMO_ADMIN_PASSWORD DESK_DEMO_GUEST_PASSWORD
for variable in DESK_DEMO_DB_PASSWORD DESK_DEMO_AUTH_SECRET DESK_DEMO_ADMIN_PASSWORD DESK_DEMO_GUEST_PASSWORD; do
  printf '::add-mask::%s\n' "${!variable}"
done

umask 077
scratch="$(mktemp -d)"
config="$(cd -- "$scratch" && pwd -P)/demo.env"
touch "$config"
compose() {
  docker compose --env-file "$config" --project-name "$project" -f "$compose_file" "$@"
}

own_containers() {
  local containers
  containers="$(docker ps -aq --filter "label=$label")" || return 1
  local container config_path
  for container in $containers; do
    config_path="$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project.config_files" }}' "$container")" || return 1
    [[ "$config_path" == "$compose_file" ]] || return 1
  done
}

started=false
cleanup() {
  local status=$?
  if [[ "$started" == true ]]; then
    if ! own_containers || ! compose down >/dev/null || ! project_is_empty; then
      echo 'Die Demo-Prüfressourcen konnten nicht sicher entfernt werden.' >&2
      status=1
    fi
  fi
  rm -f -- "$config" "$config.reset.lock" || status=1
  rmdir -- "$scratch" || status=1
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

check_running_stack() {
  if ! own_containers; then
    echo 'Der Demo-Stack enthält Container mit abweichender Compose-Datei.' >&2
    return 1
  fi
  local component id image mounts expected_mounts
  for component in prepare seed desk gateway; do
    id="$(compose ps --all -q "$component")"
    image="$(docker inspect --format '{{.Image}}' "$id")"
    if [[ "$image" != "$expected_image" ]]; then
      echo "Der Demo-Dienst $component nutzt ein anderes Image." >&2
      return 1
    fi
    if [[ "$component" == seed || "$component" == gateway ]]; then
      mounts="$(docker inspect --format '{{range .Mounts}}{{println .Type .Source .Destination .RW}}{{end}}' "$id" | awk 'NF' | sort)"
      expected_mounts="$(printf 'bind %s %s false\n' \
        "$root/demo/public/$component.ts" "/demo/$component.ts" \
        "$root/demo/public/settings.ts" /demo/settings.ts | sort)"
      if [[ "$mounts" != "$expected_mounts" ]]; then
        echo "Die Demo-Dateien für $component sind nicht passend und schreibgeschützt eingebunden." >&2
        return 1
      fi
    fi
  done

  local private="${project}_private" ingress="${project}_ingress"
  local network_names='{{range $name, $network := .NetworkSettings.Networks}}{{println $name}}{{end}}'
  local port_bindings='{{range $port, $entries := .NetworkSettings.Ports}}{{range $entries}}{{println $port .HostIp .HostPort}}{{end}}{{end}}'
  local service networks ports
  [[ "$(docker network inspect --format '{{.Internal}}' "$private")" == true ]] || {
    echo 'Das private Demo-Netz ist nicht intern.' >&2
    return 1
  }
  for service in db desk; do
    id="$(compose ps -q "$service")"
    networks="$(docker inspect --format "$network_names" "$id")"
    ports="$(docker inspect --format "$port_bindings" "$id")"
    if [[ "$networks" != "$private" || -n "$ports" ]]; then
      echo "Der Demo-Dienst $service ist nicht auf das interne Netz beschränkt." >&2
      return 1
    fi
  done
  id="$(compose ps -q gateway)"
  networks="$(docker inspect --format "$network_names" "$id" | awk 'NF' | sort)"
  ports="$(docker inspect --format "$port_bindings" "$id")"
  if [[ "$networks" != "$ingress"$'\n'"$private" || "$ports" != '8080/tcp 127.0.0.1 4321' ]]; then
    echo 'Das Demo-Gateway hat eine unerwartete Netz- oder Portbindung.' >&2
    return 1
  fi
}

printf 'Demo-Prüfung %s: %s\n' "$(git rev-parse HEAD)" "$expected_image"
started=true
compose up --detach --no-build --pull never --wait --wait-timeout 180
check_running_stack
bun --no-env-file demo/public/verify.ts
bun --no-env-file demo/public/browser-check.ts
bun --no-env-file demo/public/visitor-proof.ts

# The next probe restarts the database and invokes reset.sh with the same configuration.
if ! own_containers; then
  echo 'Der Demo-Stack hat vor dem Reset fremde Container.' >&2
  exit 1
fi
bun --no-env-file scripts/check-public-demo-reset.ts "$config"
check_running_stack
bun --no-env-file demo/public/verify.ts
