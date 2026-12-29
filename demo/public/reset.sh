#!/usr/bin/env bash
set -euo pipefail
umask 077

[[ $# -eq 1 && "$1" = /* && -f "$1" ]] || {
  echo 'Aufruf: bash demo/public/reset.sh /absoluter/pfad/zur/demo.env' >&2
  exit 2
}

directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
env_file="$(realpath -e -- "$1")"
repo="$(cd -- "$directory/../.." && pwd -P)"
if [[ "$env_file" = "$repo"/* ]]; then
  echo 'Die Demo-Konfiguration muss außerhalb des Quellcheckouts liegen.' >&2
  exit 2
fi

project="${DESK_DEMO_PROBE_PROJECT:-desk-public-demo}"
if [[ "$project" != desk-public-demo ]]; then
  if [[ "${DESK_DEMO_RUNNER:-}" != github-hosted || ! "$project" =~ ^desk-public-demo-check-[a-f0-9]{32}$ ]]; then
    echo 'Ein abweichender Demo-Projektname ist nur für die isolierte Kandidatenprobe vorgesehen.' >&2
    exit 2
  fi
fi
compose_file="$directory/compose.yaml"
compose=(docker compose --project-name "$project" --file "$compose_file" --env-file "$env_file")
exec 9>"$env_file.reset.lock"
flock -n 9 || { echo 'Ein Demo-Reset läuft bereits.' >&2; exit 1; }

"${compose[@]}" config --quiet
images=$("${compose[@]}" config --images)
while IFS= read -r image; do
  docker image inspect "$image" >/dev/null
done <<< "$images"

managed=$(docker ps -aq --filter "label=com.docker.compose.project=$project")
for container in $managed; do
  config=$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project.config_files" }}' "$container")
  if [[ "$config" != "$compose_file" ]]; then
    echo 'Der Demo-Projektname ist bereits durch eine andere Compose-Datei belegt.' >&2
    exit 1
  fi
done

"${compose[@]}" down
"${compose[@]}" up --detach --no-build --pull never --wait --wait-timeout 180
