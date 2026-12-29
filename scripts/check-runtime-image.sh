#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
commit="$(git rev-parse HEAD)"
version="$(git show "$commit:package.json" | bun -e '
  const {deskVersion}=await Bun.stdin.json();
  if (typeof deskVersion!=="string" || !/^\d+(\.\d+){3}$/.test(deskVersion)) {
    throw new Error("Der geprüfte Commit hat keine vierteilige Desk-Version.");
  }
  console.log(deskVersion);
')"
project="desk-runtime-$(openssl rand -hex 8)"
image="${DESK_RUNTIME_IMAGE:-$project}"
port="${DESK_RUNTIME_TEST_PORT:-4180}"
DESK_DB_PASSWORD="$(openssl rand -hex 24)"
DESK_AUTH_SECRET="$(openssl rand -hex 32)"
DESK_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export DESK_DB_PASSWORD DESK_AUTH_SECRET DESK_ADMIN_PASSWORD
export DESK_RUNTIME_TEST_PASSWORD="$DESK_ADMIN_PASSWORD"
export DESK_RUNTIME_TEST_COMMIT="$commit"
export DESK_E2E_URL="http://127.0.0.1:$port"
export DESK_IMAGE="$image" DESK_ORIGIN="$DESK_E2E_URL" DESK_PORT="$port"
export DESK_OIDC_ISSUER= DESK_OIDC_CLIENT_ID= DESK_OIDC_CLIENT_SECRET=
export HABEN_URL= HABEN_TOKEN= HABEN_OFFER_TAX_ORIGIN= HABEN_OFFER_TAX_TREATMENT=
export ZAMMAD_URL= ZAMMAD_TOKEN= ZAMMAD_GROUP=

umask 077
scratch="$(mktemp -d)"
touch "$scratch/empty.env"
compose() {
  docker compose --env-file "$scratch/empty.env" -f compose.selfhost.yaml -f compose.selfhost.image.yaml -p "$project" "$@"
}

active_pid=
stack_started=false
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
  local status=$? cleanup_failed=0
  if [[ -n "$active_pid" ]]; then kill "$active_pid" 2>/dev/null || true; fi
  if [[ "$stack_started" == true ]]; then compose down --volumes --remove-orphans >/dev/null || cleanup_failed=1; fi
  if [[ -z "${DESK_RUNTIME_IMAGE:-}" ]] && docker image inspect "$image" >/dev/null 2>&1; then
    docker image rm "$image" >/dev/null || cleanup_failed=1
  fi
  rm -f "$scratch/empty.env" "$scratch/zammad.env" "$scratch/trivy.json"
  rmdir "$scratch" || cleanup_failed=1
  if ((cleanup_failed)); then
    echo "Runtime-Testressourcen für $project konnten nicht vollständig entfernt werden." >&2
    if ((status==0)); then status=1; fi
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

cat > "$scratch/zammad.env" <<'ENV'
ZAMMAD_URL=https://zammad.example.test
ZAMMAD_TOKEN=synthetischer-testwert
ZAMMAD_GROUP=Muster-Service
DESK_PROXY_NETWORK=desk-runtime-proxy-config
ENV
(
  unset ZAMMAD_URL ZAMMAD_TOKEN ZAMMAD_GROUP DESK_PROXY_NETWORK
  for installation in source image; do
    files=(-f compose.selfhost.yaml)
    if [[ "$installation" == image ]]; then files+=(-f compose.selfhost.image.yaml); fi
    for access in host proxy; do
      if [[ "$access" == proxy ]]; then files+=(-f compose.selfhost.proxy.yaml); fi
      docker compose --env-file "$scratch/zammad.env" "${files[@]}" -p "$project" config --format json | bun -e '
        const env=(await Bun.stdin.json()).services.desk.environment;
        if (env.ZAMMAD_URL!=="https://zammad.example.test" || env.ZAMMAD_TOKEN!=="synthetischer-testwert" ||
            env.ZAMMAD_GROUP!=="Muster-Service") {
          console.error("Die Compose-Konfiguration muss die optionalen Zammad-Werte an Desk weitergeben.");
          process.exit(1);
        }
      '
    done
  done
)

if [[ -z "${DESK_RUNTIME_IMAGE:-}" ]]; then
  export DESK_RUNTIME_TEST_SOURCE_URL="${DESK_RUNTIME_TEST_SOURCE_URL:-https://code.example.test/desk/$commit.tar.gz}"
  build_options=()
  if [[ "${DESK_RUNTIME_SCAN:-0}" == 1 ]]; then
    build_options+=(--no-cache-filter runtime)
  fi
  git archive --format=tar "$commit" | docker build "${build_options[@]}" --build-arg "DESK_BUILD_COMMIT=$commit" \
    --build-arg "DESK_SOURCE_URL=$DESK_RUNTIME_TEST_SOURCE_URL" --tag "$image" -
fi
image_id="$(docker image inspect --format '{{.Id}}' "$image")"
printf 'Runtime-Prüfung %s: %s (%s)\n' "$project" "$image_id" "$commit"
docker image inspect --format '{{json .Config.Labels}}' "$image_id" | bun -e '
  const labels=await Bun.stdin.json();
  const [revision,version]=process.argv.slice(1);
  const expected={
    title:"Vemoro Desk",
    description:"Self-hosted project and resource planning",
    url:"https://vemoro.de/desk/",
    source:"https://github.com/Vemoro/desk",
    revision,
    version,
    created:"",
  };
  for (const [field,value] of Object.entries(expected)) {
    const key=`org.opencontainers.image.${field}`;
    if (labels?.[key]!==value) throw new Error(`Unerwartetes OCI-Label: ${key}`);
  }
  console.log(`Desk-OCI-Kennung geprüft: ${version} (${revision})`);
' "$commit" "$version"
compose config --format json | bun -e '
  const desk=(await Bun.stdin.json()).services.desk;
  if (desk.build || desk.image!==process.env.DESK_IMAGE) {
    throw new Error("Der Image-Installationsweg muss ohne Quellbuild konfiguriert sein.");
  }
'

echo "Desk-Lizenz im Runtime-Image"
license_hash() {
  sed $'s/\r$//' | openssl dgst -sha256
}
expected_license="$(git show "$commit:LICENSE" | license_hash)"
image_license="$(docker run --rm --entrypoint sh "$image_id" -c 'cat /desk/LICENSE' | license_hash)"
if [[ "$image_license" != "$expected_license" ]]; then
  echo "Die Lizenz im Laufzeit-Image stimmt nicht mit dem Git-Stand überein." >&2
  exit 1
fi

if [[ "${DESK_RUNTIME_SCAN:-0}" == 1 ]]; then
  echo "Trivy prüft das geprüfte Image auf schwerwiegende Schwachstellen und Secrets."
  scan_status=0
  trivy image --no-progress --image-src docker --scanners vuln,secret --severity HIGH,CRITICAL \
    --exit-code 1 --format json --output "$scratch/trivy.json" "$image_id" || scan_status=$?
  if [[ -s "$scratch/trivy.json" ]]; then
    # Keep raw secret matches out of CI logs and artifacts.
    bun -e '
      const results=(await Bun.file(process.argv[1]).json()).Results ?? [];
      const vulnerabilities=results.flatMap(entry=>entry.Vulnerabilities ?? []);
      const secretCount=results.reduce((count,entry)=>count+(entry.Secrets?.length ?? 0),0);
      console.log(`Trivy: ${vulnerabilities.length} Schwachstellen, ${secretCount} Secret-Funde.`);
      for (const {VulnerabilityID,PkgName,InstalledVersion,FixedVersion} of vulnerabilities) {
        console.log(JSON.stringify({VulnerabilityID,PkgName,InstalledVersion,FixedVersion}));
      }
    ' "$scratch/trivy.json"
  fi
  if ((scan_status!=0)); then exit "$scan_status"; fi
  if [[ ! -s "$scratch/trivy.json" ]]; then
    echo "Trivy hat keinen Prüfbericht erzeugt." >&2
    exit 1
  fi
fi

echo "Migration und Adminanlage über den Compose-Image-Weg"
stack_started=true
run_step compose up -d --wait --wait-timeout 60 db
run_step compose run -T --rm --no-deps --pull never desk bun scripts/migrate.ts
run_step compose run -T --rm --no-deps --pull never -e DESK_ADMIN_PASSWORD \
  desk bun scripts/admin.ts runtime@example.test 'Muster Runtime'
unset DESK_ADMIN_PASSWORD
run_step compose up -d --wait --wait-timeout 60 --no-deps --no-build --pull never desk
desk_container="$(compose ps -q desk)"
if [[ "$(docker inspect --format '{{.Image}}' "$desk_container")" != "$image_id" ]]; then
  echo "Compose hat ein anderes als das geprüfte Desk-Image gestartet." >&2
  exit 1
fi
curl -fsS --max-time 5 "$DESK_E2E_URL/api/v1/ready" >/dev/null

echo "Drittanbieterhinweise vom Runtime-Image abrufen"
expected_notices="$(git show "$commit:public/third-party-notices.txt" | license_hash)"
served_notices="$(curl -fsS --max-time 5 "$DESK_E2E_URL/third-party-notices.txt" | license_hash)"
if [[ "$served_notices" != "$expected_notices" ]]; then
  echo "Die Drittanbieterhinweise stimmen nicht mit dem Git-Stand überein." >&2
  exit 1
fi

# The automatic failure snapshot can include the filled login password.
PLAYWRIGHT_NO_COPY_PROMPT=1 run_step bunx playwright test --project runtime-image

# The browser smoke expects an empty project list, so seed this fixture afterwards.
echo "Zammad-Vorschau mit der CLI im Laufzeit-Image prüfen"
project_id="$(compose exec -T db psql -X -Atq -v ON_ERROR_STOP=1 -U desk -d desk <<'SQL'
WITH contact AS (
  INSERT INTO contacts (name) VALUES ('Muster Runtime') RETURNING id
)
INSERT INTO projects (name, contact_id, zammad_ticket_id, zammad_ticket_revision)
SELECT 'Muster Ticketvorschau', id, 42, gen_random_uuid() FROM contact
RETURNING projects.id;
SQL
)"
compose exec -T desk bun scripts/zammad-confirm.ts preview https://zammad.example.test "$project_id" | bun -e '
  const preview=await Bun.stdin.json();
  if (preview.origin!=="https://zammad.example.test" || preview.projects.length!==1 ||
      preview.projects[0].projectId!==process.argv[1] || preview.projects[0].ticketId!==42) {
    throw new Error("Die gepackte Zammad-CLI liefert keine passende Ticketvorschau.");
  }
' "$project_id"

if [[ "${DESK_RUNTIME_CHECK_DEMO:-false}" == true ]]; then
  run_step compose down --volumes --remove-orphans
  stack_started=false
  run_step bash scripts/check-public-demo.sh "$image" "$image_id"
fi
