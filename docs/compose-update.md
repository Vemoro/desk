# Eigenständiges Compose-Desk sichern und aktualisieren

Diese Anleitung gilt für [Weg C mit Docker Compose](installation.md#eigenständiger-start-mit-docker-compose). PostgreSQL bleibt im Compose-Netz. Die Sicherung und Wiederherstellung verwenden die PostgreSQL-Werkzeuge im Datenbankcontainer. Für die Beispiele brauchst du Bash auf dem Docker-Host oder unter WSL mit Zugriff auf denselben Docker-Daemon. Die Umleitungen `>` und `<` übertragen das binäre Archiv in dieser Shell unverändert. `docker compose exec -T` schaltet dafür das Pseudoterminal aus. [Compose exec](https://docs.docker.com/reference/cli/docker/compose/exec/) · [PostgreSQL 17 zu pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

Führe den [Compose-Vorabcheck](installation.md#compose-umgebung-vor-dem-start-prüfen) in derselben Bash aus, bevor du Compose-Befehle für Sicherung, Download oder Update ausführst. Nutze den absoluten Pfad zum gespeicherten Prüfskript, wenn du aus einem anderen Verzeichnis arbeitest.

## Zwischen freigegebenen Images wechseln

Verwende für Sicherung, Restore und Umschaltung die nachfolgend beschriebenen Schritte mit den Compose-Dateien aus den jeweiligen Releases. Wähle im Befehlsblock bei `old_install` und `new_install` für jeden Stand `image` oder `source`. Speichere für den Image-Weg den bisherigen Image-Verweis mit Digest in `live-alt.env`, `restore.env` und `wiederanlauf.env`. Trage den freigegebenen neuen Digest in `live-neu.env` und `restore-neu.env` ein. Die Variable dafür heißt `DESK_IMAGE`.

Lade die freigegebenen Desk-Images vor der Restore-Probe mit `live_old pull desk` und `live_new pull desk`, jeweils für einen Stand mit dem Installationsweg `image`. In den Ablaufblöcken entfällt für den Image-Weg jeweils die Zeile mit `build desk`. Bei `run` und `up` für den Desk-Dienst hält `--pull never` den Start beim zuvor geladenen Image. Migriere mit dem neuen Image. Verwende für den Wiederanlauf den bisherigen Image-Digest und den Vorab-Dump in einem neuen Volume. Bei einem gemischten Wechsel, etwa von einem Quellbuild auf ein Image, verwende für jedes Release dessen Compose-Dateien und dessen Art der Image-Bereitstellung.

## Release-Stände und Konfiguration vorbereiten

1. Besorge die Quellpakete des laufenden und des vorgesehenen Releases aus den [Desk-Releases](https://github.com/Vemoro/desk/releases). Lade pro Release das Archiv und `SHA256SUMS` in einen eigenen Downloadordner. Prüfe sie dort unter Bash mit `sha256sum -c SHA256SUMS` oder nutze den [PowerShell-Ablauf für heruntergeladene Quellpakete](release-abnahme.md#windows-powershell-heruntergeladenes-quellpaket-verifizieren). Entpacke jedes Archiv in einen eigenen Ordner. Gleiche die vollständige Commit-ID des bisherigen Pakets mit **Mein Konto → Desk-Version** ab. Halte die Commit-ID des Zielpakets aus dem Archivnamen fest. Beim Image-Weg genügen je Release der Image-Verweis mit Digest, die zugehörige Commit-ID, die Compose-Dateien und die Umgebungsvorlage. Prüfe, dass der bisherige Container den vorgesehenen Image-Stand ausführt.
2. Halte den laufenden Compose-Projektnamen und das Datenbankvolume fest. Der Ordnername des Archivs kann sich beim Update ändern. Mit demselben Projektnamen und derselben Volume-Definition greift Compose weiterhin auf das vorhandene Volume zu. Für Restore und Wiederanlauf verwendest du jeweils einen eigenen, bislang unbenutzten Projektnamen. [Compose-Projektnamen](https://docs.docker.com/compose/how-tos/project-name/)
3. Lege Sicherungen und Konfigurationsdateien in einem nur für den Betrieb zugänglichen Verzeichnis außerhalb der Quellordner ab. Bewahre die bisherige Konfiguration als geschützte Kopie `live-alt.env` auf. Lege daraus `live-neu.env` für das Update an. Übernimm Datenbankpasswort, Auth-Secret, öffentliche Origin und Proxy-Einstellungen. Prüfe neue Optionen anhand der Vorlage des Zielreleases.
4. Lege `restore.env` für die Probe und `wiederanlauf.env` für die Rückkehr aus der `.env.selfhost.example` des bisherigen Releases an. Setze pro Datei ein eigenes Datenbankpasswort, ein eigenes Auth-Secret und eine eigene Test-Origin mit freiem lokalem Port oder eindeutigem Proxy-Alias. Verwende das [Verfahren zur Erzeugung der Secrets](installation.md#eigenständiger-start-mit-docker-compose). Externe Integrationen und Organisationsanmeldung bleiben für beide Kopien deaktiviert, bis du gegebenenfalls den Wiederanlauf freigibst. Beschränke den Zugriff und leite keine produktiven API-Clients an die Kopien. Im Dump enthaltene Desk-API-Tokens behalten ihre Gültigkeit. Zur Anmeldung verwendest du ein vorhandenes lokales Desk-Konto. Erstelle `restore-neu.env` anschließend als geschützte Kopie von `restore.env`. Sie verwendet dasselbe Testvolume, Datenbankpasswort, Auth-Secret und dieselbe Testadresse. Für ein neues Image änderst du dort zusätzlich `DESK_IMAGE`.

Setze die Pfade in einer neuen Bash. Verwende absolute Pfade. Falls du `DESK_SOURCE_URL` setzt, übergib die Variable direkt beim jeweiligen Build-Befehl und verwende die Quelle für dessen Commit. Der Beispielname `desk-selfhost` muss dem Namen der laufenden Installation entsprechen.

```bash
old_src=/srv/desk/releases/bisher
new_src=/srv/desk/releases/ziel
settings=/srv/desk/geschuetzt
old_commit=VOLLSTAENDIGE_COMMIT_ID_DES_BISHERIGEN_ARCHIVS
new_commit=VOLLSTAENDIGE_COMMIT_ID_DES_ZIELARCHIVS
old_install=source
new_install=source
live_project=desk-selfhost
restore_project=desk-restoreprobe
rollback_project=desk-wiederanlauf

compose_at() {
  local project=$1 source=$2 config=$3 install=$4
  shift 4
  local files=(-f "$source/compose.selfhost.yaml")
  if [[ "$install" == image ]]; then
    files+=(-f "$source/compose.selfhost.image.yaml")
  fi
  docker compose --env-file "$config" "${files[@]}" -p "$project" "$@"
}

live_old() { compose_at "$live_project" "$old_src" "$settings/live-alt.env" "$old_install" "$@"; }
live_new() { compose_at "$live_project" "$new_src" "$settings/live-neu.env" "$new_install" "$@"; }
restore_old() { compose_at "$restore_project" "$old_src" "$settings/restore.env" "$old_install" "$@"; }
restore_new() { compose_at "$restore_project" "$new_src" "$settings/restore-neu.env" "$new_install" "$@"; }
rollback_old() { compose_at "$rollback_project" "$old_src" "$settings/wiederanlauf.env" "$old_install" "$@"; }
```

Bei einem [containerisierten Reverse Proxy](installation.md#vorhandenen-reverse-proxy-im-docker-netz-anschließen) ergänze in `compose_at` das Proxy-Override mit `files+=(-f "$source/compose.selfhost.proxy.yaml")` unmittelbar vor `docker compose`. Richte für jede getrennte Instanz eine eigene geschützte Testadresse mit passender Origin und eindeutigem Alias ein. Prüfe `live_old ps`, das eingehängte Datenbankvolume und die Betriebsadresse, bevor du den ersten Dump erstellst.

```bash
docker inspect --format '{{range .Mounts}}{{println .Name .Destination}}{{end}}' "$(live_old ps -q db)"
```

## Sicherung erstellen und prüfen

Für den ersten Probelauf kann die Quelle weiterlaufen. Der Dump bildet den konsistenten Datenstand beim Start der Sicherung ab. Verwende für jede Sicherung einen neuen geschützten Ordner. Der Block speichert das Custom-Archiv zunächst als `.part` und benennt es erst nach erfolgreicher Prüfung des Inhaltsverzeichnisses in `desk.dump` um.

```bash
umask 077
probe_dir=$(mktemp -d "$settings/probe-XXXXXXXX") &&
(
  set -e
  live_old exec -T db pg_dump -U desk -d desk --format=custom > "$probe_dir/desk.dump.part"
  live_old exec -T db pg_restore --list < "$probe_dir/desk.dump.part" > "$probe_dir/archivliste.txt"
  mv "$probe_dir/desk.dump.part" "$probe_dir/desk.dump"
)
```

Prüfe den Rückgabecode und die Archivliste. Der Nachweis, dass sich das Archiv einspielen lässt, folgt mit dem getrennten Restore. [Allgemeine PostgreSQL-Sicherung](sicherung.md#sicherung-erstellen)

## Restore und Upgrade in einer Kopie proben

`restore.env` gehört zur isolierten Probe. Für die Hostproxy-Variante kann sie etwa `DESK_ORIGIN=http://localhost:4195` und `DESK_PORT=4195` enthalten, wenn der Port frei ist. Öffne sie bei gleichem Hostnamen in einem separaten Browserprofil, weil Cookies über Portgrenzen hinweg gelten. Prüfe vor dem Start, dass für das neue Projekt weder Container noch Volumes vorhanden sind. Die Ausgabe beider Prüfungen soll leer sein.

```bash
restore_old ps -aq
docker volume ls -q --filter "label=com.docker.compose.project=$restore_project"
```

Führe die folgenden Befehle nach erfolgreicher Prüfung aus. Compose legt die leere Datenbank mit Rolle und Datenbankname `desk` an. Die Restore-Optionen übernehmen Schema und Daten in einer Transaktion und lassen Eigentümer und Berechtigungszuweisungen aus der Quelle aus. Spiele nur Archive aus vertrauenswürdigen Quellen ein.

```bash
restore_dump() {
  local dump=$1
  shift
  "$@" exec -T db pg_restore -U desk -d desk --single-transaction \
    --exit-on-error --no-owner --no-privileges < "$dump"
}

revoke_desk_sessions() {
  "$@" exec -T db psql -X -v ON_ERROR_STOP=1 -U desk -d desk \
    -c 'BEGIN; DELETE FROM public.auth_sessions; DELETE FROM public.sessions; COMMIT;'
}

(
  set -e
  restore_old up -d --wait db
  restore_dump "$probe_dir/desk.dump" restore_old
  revoke_desk_sessions restore_old
  DESK_BUILD_COMMIT="$old_commit" restore_old build desk
  restore_old up -d --wait --wait-timeout 60 --no-deps --no-build desk
)
```

Der Befehl leert die beiden [Desk-Sitzungstabellen](desk.md#update-auf-better-auth) ab Migration 002. Für einen älteren Restore mit ausschließlich `sessions` passt du das SQL gemäß der dortigen Regel an. Das Team meldet sich mit seinen bestehenden Konten neu an.

Melde dich in der Kopie an und prüfe ein vorhandenes Projekt, einen Wareneingang am zugehörigen Lagerort und die Bestandszahlen. Halte die Erwartungen fest. Beende danach den Desk-Dienst der Kopie und aktualisiere ihn mit deren bestehendem Datenbankvolume.

```bash
(
  set -e
  restore_old stop desk
  revoke_desk_sessions restore_old
  DESK_BUILD_COMMIT="$new_commit" restore_new build desk
  restore_new run -T --rm --no-deps desk bun scripts/migrate.ts
  restore_new up -d --wait --wait-timeout 60 --no-deps --no-build desk
)
```

Prüfe **Mein Konto → Desk-Version** und wiederhole Anmeldung, Projekt- und Lagerkontrolle. Erst nach erfolgreicher Probe beginnst du mit der Umschaltung. Die laufende Quelle bleibt bis dahin verfügbar.

## Bestehende Installation umschalten

Kündige ein Wartungsfenster an. Halte alle Schreibzugriffe an, einschließlich eigener Skripte oder Dienste, die direkt auf PostgreSQL zugreifen. Halte den öffentlichen Eingang beispielsweise über eine Wartungsseite geschlossen, bis die neue Installation geprüft ist. Der folgende Block stoppt den alten Desk-Dienst bei weiterlaufender Datenbank, prüft das endgültige Vorab-Archiv und migriert mit dem neuen Image. Bash bricht den Block bei einem Fehler ab. Das bisherige Datenbankvolume bleibt am selben Compose-Projekt eingehängt.

```bash
umask 077
before_dir=$(mktemp -d "$settings/vor-update-XXXXXXXX") &&
(
  set -e
  live_old stop desk
  running_desk=$(live_old ps --status running -q desk)
  test -z "$running_desk"
  live_old exec -T db pg_dump -U desk -d desk --format=custom > "$before_dir/desk.dump.part"
  live_old exec -T db pg_restore --list < "$before_dir/desk.dump.part" > "$before_dir/archivliste.txt"
  mv "$before_dir/desk.dump.part" "$before_dir/desk.dump"
  revoke_desk_sessions live_old
  DESK_BUILD_COMMIT="$new_commit" live_new build desk
  live_new run -T --rm --no-deps desk bun scripts/migrate.ts
  live_new up -d --wait --wait-timeout 60 --no-deps --no-build desk
)
```

Halte bisherige und neue Commit-ID, Compose-Projekt, Datenbankvolume, Sicherungszeit und Prüfergebnis fest. Prüfe mit `live_new` die Volume-Zuordnung und vergleiche sie mit der alten. Prüfe Bereitschaft, Version, Anmeldung mit dem bestehenden Konto, Projekt, Bewegung und Bestand über deinen Wartungszugang. Öffne anschließend den öffentlichen Eingang wieder.

Bei einem Fehler bleibt die Wartungssperre aktiv. Bricht der Block vor der Umbenennung in `desk.dump` ab, hat er noch keine Migration ausgeführt. Kläre zuerst den Sicherungsfehler. Falls der bisherige Container bereits gestoppt ist, kannst du ihn über `live_old start desk` mit dem vorhandenen Image wieder starten und prüfen. Liegt ein bestätigter Vorab-Dump vor und schlägt der Versionswechsel fehl, prüfe `live_new ps -a` und `live_new logs desk db`. Der Projekt-Image-Tag kann bereits auf das neue Image zeigen. Für den Wiederanlauf verwendest du im neuen Projekt das bisherige Image mit geprüftem Digest oder baust es aus dem bisherigen Quellpaket.

## Mit dem bisherigen Desk-Stand wieder anlaufen

Verwende das Vorab-Archiv aus der Schreibpause und die alte Commit-ID. Starte die wiederhergestellte Datenbank in einem neuen Compose-Projekt mit einem frischen Volume. Das bisherige, möglicherweise schon migrierte Volume bleibt für Analyse und Abgleich erhalten. Prüfe auch hier vor dem Start, dass beide Abfragen leer sind. Gib der Wiederherstellung zunächst eine getrennte Adresse oder einen neuen Alias. Beim späteren Umschalten des Proxys setzt du `DESK_ORIGIN` auf die tatsächlich verwendete öffentliche Adresse und startest den Desk-Dienst des Wiederanlaufprojekts mit der angepassten Konfiguration. Verwende dessen Datenbankpasswort weiter und übernimm bei Bedarf die Freigabeeinstellungen der bisherigen Installation.

```bash
rollback_old ps -aq
docker volume ls -q --filter "label=com.docker.compose.project=$rollback_project"
```

```bash
(
  set -e
  rollback_old up -d --wait db
  restore_dump "$before_dir/desk.dump" rollback_old
  revoke_desk_sessions rollback_old
  DESK_BUILD_COMMIT="$old_commit" rollback_old build desk
  rollback_old up -d --wait --wait-timeout 60 --no-deps --no-build desk
)
```

Prüfe erneut Bereitschaft, Version, Anmeldung, Projekt und Lagerdaten, bevor du den Zugang freigibst. War die Installation nach dem Vorab-Dump wieder geöffnet, sperre vor dem Datenabgleich erneut den öffentlichen Eingang und halte alle Schreibzugriffe auf den bisherigen Stand an. Gleiche die Vorgänge seit dem Vorab-Dump mit dem erhaltenen Stand ab. Halte die Schreibpause bis zur Umschaltung aufrecht.
