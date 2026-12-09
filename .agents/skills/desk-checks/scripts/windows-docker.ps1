#requires -Version 7.4
[CmdletBinding()]
param(
    [ValidatePattern('^refs/')]
    [string]$BaseRef = 'refs/remotes/origin/main',
    [string[]]$BrowserSpecs = @('e2e/core.spec.ts', 'e2e/passkeys.spec.ts'),
    [string]$EvidenceDirectory,
    [switch]$VerifyCleanup
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

function Get-PhysicalDirectoryPath([IO.DirectoryInfo]$directory) {
    if (!$directory.Parent) { return $directory.FullName }
    if ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        $target = $directory.ResolveLinkTarget($true)
        if ($target) { return (Get-PhysicalDirectoryPath $target) }
    }
    Join-Path (Get-PhysicalDirectoryPath $directory.Parent) $directory.Name
}

$source = git rev-parse --show-toplevel
$head = git rev-parse --verify 'HEAD^{commit}'
$base = git rev-parse --verify "$BaseRef^{commit}"
$package = git show 'HEAD:package.json' | ConvertFrom-Json
$lock = (git show 'HEAD:bun.lock') -join "`n"
$bunVersion = [regex]::Match($package.packageManager, '^bun@(\d+\.\d+\.\d+)$').Groups[1].Value
$browserVersion = [regex]::Match($lock, '"@playwright/test": \["@playwright/test@(\d+\.\d+\.\d+)"').Groups[1].Value
if (!$bunVersion -or !$browserVersion) {
    throw 'Festgelegte Bun- oder Playwright-Version fehlt im Commit.'
}
$evidence = $null
if ($EvidenceDirectory) {
    $evidenceItem = Get-Item -LiteralPath $EvidenceDirectory
    if (!$evidenceItem.PSIsContainer) {
        throw 'Wähle einen vorhandenen Nachweisordner.'
    }
    $evidence = Get-PhysicalDirectoryPath $evidenceItem
    $sourcePrefix = (Get-PhysicalDirectoryPath (Get-Item -LiteralPath $source)).TrimEnd('\') + '\'
    if (($evidence.TrimEnd('\') + '\').StartsWith($sourcePrefix,[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Wähle einen Nachweisordner außerhalb der Prüf-Arbeitskopie.'
    }
}

$runName = 'desk-checks-' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$database = "$runName-db"
$runner = "$runName-run"
$image = "desk-checks:$runName"
$bundle = Join-Path ([IO.Path]::GetTempPath()) "$runName.bundle"
$password = [Guid]::NewGuid().ToString('N')
$authSecret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
$demoPassword = [Guid]::NewGuid().ToString('N')

$commands = @'
set -euo pipefail
git clone --quiet --no-checkout /source.bundle /tmp/desk
cd /tmp/desk
git checkout --quiet --detach "$DESK_TEST_COMMIT"
git cat-file -e "${DESK_CHECK_BASE}^{commit}"
if [[ "$DESK_VERIFY_CLEANUP" == 1 ]]; then
  echo 'Absichtlicher Abbruch vor der Installation.' >&2
  exit 42
fi
bun install --frozen-lockfile
bun run build
bun run check
database_url="$DATABASE_URL"
bun run migrate
bun run test
export DATABASE_URL="${database_url%/*}/desk_checks_demo"
bun run migrate
bun run demo
NITRO_HOST=127.0.0.1 NITRO_PORT=4280 bun .output/server/index.mjs >/tmp/desk.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
for ((attempt=0; attempt<30; attempt++)); do
  if curl -fs --max-time 2 "$DESK_E2E_URL/api/v1/ready" >/dev/null; then break; fi
  if ! kill -0 "$server_pid" 2>/dev/null; then cat /tmp/desk.log >&2; exit 1; fi
  sleep 1
done
curl -fsS --max-time 2 "$DESK_E2E_URL/api/v1/ready"
bun node_modules/playwright/cli.js test --project=core "$@"
'@

Write-Host "Prüfung $runName, Basis $base, Head $head"
Write-Host "Container: $runner, $database"
Write-Host "Prüfimage: $image"
Write-Host "Git-Bundle: $bundle"
try {
    git bundle create $bundle HEAD $BaseRef
    @"
FROM oven/bun:$bunVersion AS bun
FROM mcr.microsoft.com/playwright:v$browserVersion-noble
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
"@ | docker build --quiet --tag $image -

    docker run --detach --name $database --health-cmd 'pg_isready -h 127.0.0.1 -U desk -d desk_checks_test' `
        --health-interval 1s --health-timeout 2s --health-retries 30 --env POSTGRES_USER=desk `
        --env "POSTGRES_PASSWORD=$password" --env POSTGRES_DB=desk_checks_test postgres:17 | Out-Null
    for ($attempt=0; $attempt -lt 30; $attempt++) {
        $health = docker inspect --format '{{.State.Health.Status}}' $database
        if ($health -eq 'healthy') { break }
        Start-Sleep -Seconds 1
    }
    if ($health -ne 'healthy') { throw "PostgreSQL ist nicht bereit: $database" }
    docker exec $database createdb -U desk desk_checks_demo

    docker run --name $runner --init --shm-size 1g --network "container:$database" `
        --mount "type=bind,source=$bundle,target=/source.bundle,readonly" `
        --env "DESK_TEST_COMMIT=$head" --env "DESK_CHECK_BASE=$base" `
        --env "DESK_VERIFY_CLEANUP=$([int]$VerifyCleanup.IsPresent)" `
        --env "DATABASE_URL=postgres://desk:${password}@127.0.0.1:5432/desk_checks_test" `
        --env DESK_ORIGIN=http://localhost:4280 --env DESK_E2E_URL=http://localhost:4280 `
        --env "DESK_AUTH_SECRET=$authSecret" --env "DESK_DEMO_PASSWORD=$demoPassword" `
        --env HABEN_URL= --env HABEN_TOKEN= --env ZAMMAD_URL= --env ZAMMAD_TOKEN= `
        --entrypoint bash $image -lc ($commands.Replace("`r`n","`n")) desk-checks @BrowserSpecs
}
finally {
    $PSNativeCommandUseErrorActionPreference = $false
    $cleanupErrors = @()
    $exportFailed = $false
    try {
        if ($evidence -and (docker container inspect $runner 2>$null)) {
            $destination = Join-Path $evidence $runName
            docker cp "${runner}:/tmp/desk/test-results" $destination
            $exportFailed = $LASTEXITCODE -ne 0
        }
    }
    catch {
        $exportFailed = $true
    }
    foreach ($container in @($runner,$database)) {
        $matchingContainer = docker container ls --all --filter "name=^/$container$" --format '{{.Names}}'
        if ($LASTEXITCODE) {
            $cleanupErrors += $container
            continue
        }
        if ($matchingContainer -eq $container) {
            docker rm --force --volumes $container | Out-Null
            if ($LASTEXITCODE) { $cleanupErrors += $container }
        }
    }
    $imageId = docker image ls --quiet --filter "reference=$image"
    if ($LASTEXITCODE) { $cleanupErrors += $image }
    elseif ($imageId) {
        docker image rm $image | Out-Null
        if ($LASTEXITCODE) { $cleanupErrors += $image }
    }
    if (Test-Path -LiteralPath $bundle) {
        try { Remove-Item -LiteralPath $bundle }
        catch { $cleanupErrors += $bundle }
    }
    if ($cleanupErrors.Count) { throw "Prüfressourcen konnten nicht entfernt werden: $($cleanupErrors -join ', ')" }
    Write-Host "Prüfressourcen für $runName entfernt."
    if ($exportFailed) { Write-Warning "Keine Browserergebnisse aus $runner exportiert." -WarningAction Continue }
}
