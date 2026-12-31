# Install Desk with Docker Compose (standalone)

[Deutsche Installationsanleitung](installation.md)

Install Desk and its own PostgreSQL database with Docker Compose. Choose the [prebuilt image](#prebuilt-image-for-linuxamd64) on Linux/amd64 or [build from the published source archive](#prerequisites). The [full German guide](installation.md#eigenständiger-start-mit-docker-compose) covers reverse-proxy variants and integrations.

## Check the Compose environment before starting

Exported shell variables take precedence even with `--env-file`. Run the check in the same Bash session you use to start Desk. It prints an `unset` command with the affected variable names only. Remove unintended exports and repeat the check. This also applies to exported empty values. [Docker Compose interpolation](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/#ways-to-set-variables-with-interpolation)

```bash
bash scripts/check-selfhost-env.sh
```

The [check script](../scripts/check-selfhost-env.sh) is available in the repository. If it is missing from an older source archive, save the linked file as `scripts/check-selfhost-env.sh` inside the extracted folder. If you only use the installer ZIP, save the script separately and run it in the same Bash session using its saved path. Pass intentional build metadata directly to the build command after the check. Enter the administrator password when the account creation step prompts for it.

## Prebuilt image for Linux/amd64

The published installer for **Desk 0.5.0.0** uses Docker Engine 28 or newer, Compose 2.24.4 or newer, Bash and OpenSSL. Set up a TLS reverse proxy for public access. Download the [Compose installer ZIP](https://github.com/Vemoro/desk/releases/download/v0.5.0.0/desk-0.5.0.0-oci-compose-install-linux-amd64-c034be6.zip) and the [OCI SHA-256 checksum list](https://github.com/Vemoro/desk/releases/download/v0.5.0.0/desk-0.5.0.0-oci-c034be6-SHA256SUMS) into the same directory.

Use `awk` and `sha256sum` to check the ZIP before extracting it. The command selects its entry so you can verify it without downloading the other release files.

```bash
installer='desk-0.5.0.0-oci-compose-install-linux-amd64-c034be6.zip'
checksum=$(awk -v file="$installer" '
  $2 == file { line = $0; matches++ }
  END { if (matches != 1) exit 1; print line }
' desk-0.5.0.0-oci-c034be6-SHA256SUMS) &&
  printf '%s\n' "$checksum" | sha256sum -c
```

Extract the ZIP only after the checksum reports `OK`. [Check the Compose environment](#check-the-compose-environment-before-starting) before following the configuration and startup steps in the extracted `README.en.md`. The bundle contains the Compose files and `DESK_IMAGE_REFERENCE`, which pins the verified public image by digest. [Release, source and license notices](https://github.com/Vemoro/desk/releases/tag/v0.5.0.0) · [Updates, backup and recovery](compose-update.md)

## Prerequisites

- Docker Engine 28 or newer with the Compose plugin 2.20 or newer
- A shell with OpenSSL
- For public access: a reverse proxy on the Compose host or in the Docker
  network that terminates TLS and forwards the public address to Desk
  (not needed for the loopback smoke test in step 2)

Both services run in the Compose network. PostgreSQL 17 publishes no host
port; Desk is reachable on `127.0.0.1:3000` (or the port you set as
`DESK_PORT`) for your proxy to forward to.

## 1. Download and verify the source archive

Download the source archive and `SHA256SUMS` from the
[latest stable release](https://github.com/Vemoro/desk/releases/latest)
into the same folder, then verify the archive before extracting anything:

```sh
sha256sum -c SHA256SUMS
```

The command must report `OK` for the archive. If it reports `FAILED`, a
missing file, or any other error, stop here — do not extract or run the
archive; delete the download and fetch it again from the release page. Only
after the checksum passes, extract the archive and run the remaining
commands in Bash inside the extracted folder, next to
[`compose.selfhost.yaml`](../compose.selfhost.yaml).

## 2. Configure

Copy the [template](../.env.selfhost.example) to `.env.selfhost` on first
install. `umask 077` restricts access to the new file. Generate two
independent values with `openssl rand -hex 32` and enter them as
`DESK_DB_PASSWORD` and `DESK_AUTH_SECRET`. The hex format can be used
directly in the database URL. Keep the auth secret for restarts and updates.

```sh
umask 077
cp -i .env.selfhost.example .env.selfhost
openssl rand -hex 32
openssl rand -hex 32
```

Set `DESK_ORIGIN` to the public HTTPS address without a path, credentials,
query or fragment; a trailing slash is allowed. For local tests, HTTP with
`localhost`, `127.0.0.1` or `[::1]` works. The proxy terminates TLS and
forwards the public host and the original HTTPS protocol, and the address in
the browser must match `DESK_ORIGIN`.

For an existing Zammad instance, use a Desk version whose `.env.selfhost.example`
lists the Zammad settings. In `.env.selfhost`, set `ZAMMAD_URL` to the HTTPS base
address and `ZAMMAD_TOKEN` to the agent account's API token. The optional
`ZAMMAD_GROUP` selects the group for new tickets and defaults to `Users`.
These settings work for source builds and prebuilt images. Keep
`.env.selfhost` private. [Zammad setup](installation.md#b--bestehende-zammad-instanz-anbinden)

Administrators can run the read-only connection check under **Einstellungen → Integrationen** (Settings → Integrations). If the check reports HTTP 401, check the API token, whether token access is enabled, and any sign-in required by a proxy. If it reports HTTP 403, check the token permissions and the agent account’s access to the ticket group. A proxy can also deny access.

### Loopback smoke test (no TLS proxy)

To try Desk locally first, skip the reverse proxy and set matching loopback
values in `.env.selfhost`:

```ini
DESK_ORIGIN=http://127.0.0.1:3000
DESK_PORT=3000
```

The port in `DESK_ORIGIN` must match `DESK_PORT`; if you change one, change
the other. Continue with step 3 exactly as written, then open
<http://127.0.0.1:3000> in your browser and sign in with the administrator
account from step 3 — no TLS proxy is involved. For public access later,
switch `DESK_ORIGIN` to the public HTTPS address and put the TLS-terminating
proxy in front as described above.

## 3. Build, migrate and create the administrator

Define the Compose helper for a proxy running on the host:

```bash
desk_compose() {
  docker compose --env-file .env.selfhost -f compose.selfhost.yaml -p desk-selfhost "$@"
}
```

Then run the first installation in the same Bash session. Set
`DESK_BUILD_COMMIT` in the marked line to the full commit ID from the archive
name; Desk shows this commit under **Mein Konto → Desk-Version** (My account
→ Desk version). After the database starts, the first one-off Desk container
applies the migration and the second creates the first administrator account.
Replace the example address and use your own strong password; it is not
echoed while you type. The block stops before starting the service if any
step fails.

```bash
(
  set -e
  bash scripts/check-selfhost-env.sh
  # Remove the comment marker and insert the commit ID from the archive name.
  # DESK_BUILD_COMMIT=FULL_COMMIT_ID_FROM_THE_ARCHIVE_NAME
  build_commit="${DESK_BUILD_COMMIT:-$(git rev-parse --verify HEAD)}"
  DESK_BUILD_COMMIT="$build_commit" desk_compose build desk
  desk_compose up -d --wait db
  desk_compose run --rm desk bun scripts/migrate.ts
  read -rsp 'Password for the Desk administrator account: ' DESK_ADMIN_PASSWORD
  printf '\n'
  export DESK_ADMIN_PASSWORD
  desk_compose run --rm -e DESK_ADMIN_PASSWORD desk bun scripts/admin.ts admin@example.test 'Desk Administration'
  unset DESK_ADMIN_PASSWORD
  desk_compose up -d --wait --wait-timeout 60 desk
)
```

After the containers start, Compose waits up to 60 seconds for Desk to
become ready (plus PostgreSQL start time on first run). If startup fails,
`desk_compose ps -a` also shows exited containers and
`desk_compose logs desk db` shows the service logs. In a new Bash session,
define the `desk_compose` function again first.

## 4. First login

Sign in at the HTTPS address with the administrator account you created.
Optional integrations are under **Einstellungen → Integrationen** (Settings
→ Integrations). To start the same version again later, run the [Compose environment check](#check-the-compose-environment-before-starting) first, then repeat the last start
command. Keep the same Compose project name, configuration and
database volume — the volume holds accounts and projects.

For a version change, follow the
[backup, upgrade and restart guide](compose-update.md) (German). The
[full installation guide](installation.md) also covers running Desk with
Zammad, a proxy inside the Docker network, and using a released container
image instead of building from source.
