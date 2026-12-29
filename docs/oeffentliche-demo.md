# Öffentliche Desk-Demo vorbereiten

Die Demo zeigt zwei Aufträge von **Muster Auftragsservice**. Die Veranstaltungsbetreuung ist mit Kanban, Personalbuchung, Materialverbrauch, Geräteausgabe und Rückgabe, Kalkulation, Ist-Kosten und Rechnungsreferenz abgeschlossen. Die Büroinstallation beginnt als offene Anfrage. Beide Aufträge werden beim Start mit der Desk-API angelegt. [Demo-Dateien](../demo/public/)

## Getrennter Start

Verwende einen Linux-Host mit Docker Compose v2, Bash, GNU Coreutils (realpath) und util-linux (flock). Nutze einen eigenen Demo-Checkout am freigegebenen Quellstand. Lege die Konfiguration außerhalb des Checkouts in einem für andere Benutzer gesperrten Verzeichnis ab. Für einen ersten lokalen Lauf reichen die Loopback-Adresse und das geprüfte Laufzeitimage. Verwende für einen späteren öffentlichen Betrieb unveränderliche Image-Referenzen mit Digest für Desk und PostgreSQL. Die Demo baut beim Start keine Images. [Docker-Netzwerke](https://docs.docker.com/reference/compose-file/networks/)

```bash
umask 077
mkdir -p "$HOME/.config/desk-public-demo"
demo_config="$HOME/.config/desk-public-demo/demo.env"
cp -n demo/public/demo.env.example "$demo_config"
openssl rand -hex 24
openssl rand -hex 24
openssl rand -hex 24
openssl rand -hex 24
```

Trage die vier Zufallswerte getrennt als Demo-Datenbankpasswort, Sitzungssecret, Adminpasswort und Gastpasswort ein. Setze `DESK_DEMO_IMAGE` auf das geprüfte Desk-Image. Für Loopback bleiben `DESK_DEMO_ORIGIN=http://localhost:4321` und `DESK_DEMO_PORT=4321` passend. Die temporäre Administration erzeugt die Beispieldaten und das Gastkonto `besuch@example.test` mit der Rolle **Mitarbeit**. Teile ausschließlich die Gastanmeldung und nur über die für den jeweiligen Test vorgesehene Seite.

```bash
docker compose --project-name desk-public-demo --env-file "$demo_config" -f demo/public/compose.yaml pull
docker compose --project-name desk-public-demo --env-file "$demo_config" -f demo/public/compose.yaml up --detach --no-build --pull never --wait --wait-timeout 180
```

Öffne lokal **http://localhost:4321** und melde dich mit dem Gastkonto an. Wähle **Projekte** und öffne die **Veranstaltungsbetreuung im Kulturhaus**. Im Kanban siehst du die erledigte Aufgabe. Unter **Ressourcen & Kalkulation** findest du die Planung und Preispositionen, im **Projektlager** die Bewegungen und unter **Controlling** 80,00 € geplante und 62,90 € tatsächliche Einkaufskosten. Im Projektüberblick steht **DEMO-RE-101**.

`DESK_DEMO_MODE=preview` ist der Standard. Das Gateway erlaubt An- und Abmeldung sowie ausgewählte Lesezugriffe. Schreibaktionen werden abgewiesen, auch wenn Desk eine Schaltfläche dafür anzeigt. Für einen betreuten, vom Internet getrennten Pilot kann eine **eigene** Instanz mit `DESK_DEMO_MODE=pilot` Kontakt, Anfrage, Aufgaben, Kalkulation, Planung, Lager und manuelle Ist-Kosten bearbeiten. Beschränke den Schreibtest auf je einen isolierten Teilnehmer oder eine geschlossene Testgruppe und setze die Instanz danach zurück. Eine gemeinsam beschreibbare Instanz ist für die frei zugängliche Vorschau ungeeignet.

## Isolation und Betrieb

Desk und PostgreSQL laufen in einem eigenen internen Compose-Netz ohne veröffentlichte Ports. Nur das Gateway veröffentlicht einen Port am Loopback. Der Demo-Stack enthält die Rollen **Mitarbeit** und **Administration**. Das Gateway nimmt Anmeldungen ausschließlich für das Gastkonto an und sperrt Passwortwechsel, Passkeys, Teamverwaltung, API-Tokens, Zammad, Haben und Anhänge. Das interne Netz und vertragsgebundene Beispielwerte erlauben die Abnahme ohne echte E-Mail, Zahlung, Upload oder Produktivdaten. Der Gateway-Prozess begrenzt Anfragerate und Größe, akzeptiert Schreibzugriffe nur von der konfigurierten Origin und leitet ausschließlich zu Desk weiter. [Docker-Netzwerke](https://docs.docker.com/reference/compose-file/networks/) · [Bun-Serverlimits](https://bun.com/docs/runtime/http/server)

Die Demo-Datenbank liegt auf einem auf 256 MiB beschränkten `tmpfs`. Die Daten entfallen beim Stoppen des Datenbankcontainers. Plane auch Host-Swap in die Datenisolation ein. Der Reset stoppt und startet ausschließlich den Compose-Stack `desk-public-demo` aus dieser Datei mit den bereits vorhandenen Images. Er legt Beispielaufträge und Gastkonto neu an und beendet bisherige Demo-Sitzungen. Der Reset überschreibt keine Produktivdatenbank und braucht keine Sicherung aus dem Produktivbetrieb. [Docker-tmpfs](https://docs.docker.com/engine/storage/tmpfs/)

```bash
bash demo/public/reset.sh "$demo_config"
```

### Wiederanlauf nach einem Neustart

Nach einem alleinigen Neustart des Datenbankcontainers startet PostgreSQL leer. Wenn das Gateway weiterläuft, meldet Desk fehlende Migrationen über `/api/v1/ready` mit HTTP 503. Nach einem Neustart des Linux-Hosts kann der Endpunkt bis zum Stackstart unerreichbar sein. Führe in beiden Fällen den vollständigen Demo-Reset aus. Er bereitet die Datenbank vor und spielt die Musteraufträge ein.

Überwache `http://127.0.0.1:4321/api/v1/ready` auf dem Host mit dem konfigurierten Loopback-Port. Nach einem Datenbankneustart oder bei wiederholtem Healthcheck-Fehler führe den obigen Reset aus. Bei Erfolg liefert der Endpunkt HTTP 200. Prüfe danach Gastanmeldung und beide Musteraufträge mit `verify.ts`. Zur Abnahme in einer isolierten Vorschau kannst du den Ausfall mit `docker compose --project-name desk-public-demo --env-file "$demo_config" -f demo/public/compose.yaml restart db` nachstellen und den Reset anschließend durchführen.

Auf einem dedizierten Linux-Host mit systemd kann dieselbe geprüfte Reset-Operation beim Booten und im täglichen Wartungsfenster laufen. Lege folgenden Dienst als `desk-public-demo-reset.service` und den Timer als `desk-public-demo-reset.timer` an. Passe beide absoluten Pfade und den Namen des Demo-Betriebskontos an. Gib diesem Konto Zugriff auf Docker nur auf dem dedizierten Demo-Host. Es muss die Konfiguration lesen und die Sperrdatei im Konfigurationsverzeichnis schreiben können. [systemd-Dienst](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) · [systemd-Timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)

```ini
[Unit]
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
User=desk-demo
ExecStart=/bin/bash /srv/desk-demo/demo/public/reset.sh /etc/desk-demo/demo.env
```

```ini
[Timer]
OnBootSec=45s
OnCalendar=*-*-* 04:00:00

[Install]
WantedBy=timers.target
```

Prüfe beide Dateien auf dem Demo-Host mit `systemd-analyze verify`. Aktiviere den Timer mit `systemctl enable --now desk-public-demo-reset.timer`. Für die sofortige Wiederherstellung nach einem Datenbankneustart dient `systemctl start desk-public-demo-reset.service`. Bei einem geplanten Stopp deaktiviere zuerst den Timer mit `systemctl disable --now desk-public-demo-reset.timer`. Die Konfiguration begrenzt den Container-RAM auf zusammen rund 1,9 GiB beim Start. Plane 3 GiB und zwei vCPUs für den Stack ein. Miss die Startzeit und die Zahl gleichzeitiger Besucher auf dem Demo-Host.

Wenn der Start fehlschlägt, nimm das Gateway am vorgeschalteten Proxy aus dem Routing. Prüfe `docker compose ... ps` und die anonymisierten Dienstlogs, stelle den zuvor geprüften Image-Digest und die passende Demo-Konfiguration wieder her und starte mit leerer Demo-Datenbank neu. Die Vorschaudaten haben dadurch einen definierten Ausgangszustand. Eine laufende Desk-Installation bleibt auf ihrem eigenen Host oder Stack.

## Demo mit einem Containerkandidaten prüfen

Starte in GitHub **Desk-Containerkandidat prüfen** für den gewünschten Branch oder Tag. Gib die vollständige Commit-ID an und aktiviere **Isolierte Demo einschließlich Wiederanlauf prüfen**. Ohne diese Auswahl läuft die reguläre Container-Abnahme. Die Option startet im selben GitHub-gehosteten Linux-Job die Vorschau mit dem bereits geprüften lokalen Image. Sie erzeugt dafür einen eigenen Compose-Projektnamen und verwendet temporäre Zugangsdaten und einen Gateway-Port auf Loopback. Nach HTTP- und Chromium-Prüfung startet sie nur die Demo-Datenbank neu. Anschließend prüft sie den Reset, die Ablehnung der alten Gastsitzung sowie einen frischen Login mit den Musteraufträgen.

Diese Abnahme prüft den Kandidaten in GitHub. Separater Demo-Host, öffentliche Origin, TLS-Proxy, Zugriffslimits und Ressourcen bleiben Gegenstand der späteren Host-Freigabe. [Container-Abnahme](release-abnahme.md#vorgebaute-images-prüfen)
## Abnahme vor einer öffentlichen Freigabe

- Betreibe den Stack auf einer separaten VM oder einem separaten, eigens geschützten Host ohne Zugriff auf Produktivvolumes, Netzwerk oder Secrets. Binde den vorgeschalteten TLS-Proxy an den Loopback-Port des Demo-Gateways. Setze `DESK_DEMO_ORIGIN` auf die eigene HTTPS-Demo-Adresse. Aktiviere am äußeren Proxy zusätzlich Anmeldebegrenzung pro Client, Zeitlimits und Zugriffsicherung für die Vorabnahme. Protokolliere weder Cookie noch Zugangsdaten.
- Prüfe vom vorgesehenen öffentlichen Zugriffspunkt, dass ausschließlich der TLS-Proxy antwortet und die DB, der interne Desk-Dienst und der Gateway-Port nicht direkt erreichbar sind. Verifiziere die Netzwerkgrenzen und stelle sicher, dass Datenbank und Desk keine externen Ziele erreichen.
- Prüfe den Einstieg im Browser mit dem Gastkonto, die beiden Beispielaufträge, Controlling und Bewegungen. Prüfe über den öffentlichen Host, dass Administration, Token, Passwortwechsel, Passkeys und externe Integrationen gesperrt sind. Simuliere einen vollständigen Reset und prüfe Wiederanlauf, Gastanmeldung sowie die Rückkehr zum synthetischen Ausgangsbestand.
- Prüfe Ressourcen, Last und Logaufbewahrung. Für die Freigabe stehen der konkrete Demo-Host, die öffentliche Origin und das betreute Reset-Fenster noch zur Entscheidung. Bis dahin bleibt das Routing öffentlich geschlossen.

Die automatisierten Prüfungen nutzen denselben Gateway-Einstieg. Für die Browserprüfung werden die Desktop-Testabhängigkeiten und Playwright-Chromium aus der [Entwicklungsdoku](entwicklung.md#prüfungen-und-dokumentation) benötigt. Setze die Prüfumgebung auf Hostseite und übergib ihr ausschließlich die Demo-Origin und das Demo-Gastpasswort. Nutze `--pilot` nur im abgeschotteten Schreibmodus. Dort erzeugt die Prüfung einen synthetischen Kontakt als Reset-Probe.

```bash
bun test tests/public-demo-gateway.test.ts
DESK_DEMO_ORIGIN=http://localhost:4321 DESK_DEMO_GUEST_PASSWORD="$demo_guest_password" bun demo/public/verify.ts
DESK_DEMO_ORIGIN=http://localhost:4321 DESK_DEMO_GUEST_PASSWORD="$demo_guest_password" bun demo/public/browser-check.ts
```
