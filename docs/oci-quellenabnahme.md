# Quellen- und Lizenznachweise für OCI-Images

Eine öffentliche Image-Freigabe bezieht sich auf einen Registry-Digest und die darin enthaltenen Plattformen. Prüfe jede Plattform für denselben Auslieferungsstand. Die sichtbare Dateiliste des gestarteten Containers zeigt nach einem Paketupdate nur die oberste Dateisicht. Der Registry-Export kann frühere Paketstände in unteren Schichten enthalten. Die Prüfung umfasst diese Stände. [Docker-Image-Export](https://docs.docker.com/reference/cli/docker/image/save/) · [OCI-Abnahme](https://github.com/Vemoro/desk/issues/454)

## Image inventarisieren

Notiere Desk-Commit, Basisimage-Digest, Registry-Digest, Plattform und die ID, die `docker image inspect` meldet. Bei einem lokalen Kandidaten ohne Registry-Digest erfasst du den Index und das Plattformmanifest des OCI-Exports. Vergleiche diese Angaben mit dem Build- und Scan-Protokoll. Lokale IDs, Exportdatei, OCI-Index und Plattformmanifest haben eigene Hashes und können je nach Docker-Image-Speicher unterschiedlich angezeigt werden. [Docker-Manifest](https://docs.docker.com/reference/cli/docker/manifest/) · [Containerprüfung](release-abnahme.md#vorgebaute-images-prüfen)

Setze `image` auf genau ein lokal vorliegendes Alpine-Desk-Image und erstelle den Nachweis neben dem Checkout. Verwende Python 3.11 oder neuer und Docker mit OCI-Export.

```bash
docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$image"
docker image save --output candidate.tar "$image"
python3 scripts/inspect-alpine-image.py candidate.tar --architecture amd64 > candidate-apk.json
```

Der Befehl überprüft Index, Plattformmanifest, Konfiguration und die komprimierten sowie unkomprimierten Schichtprüfsummen. Der Bericht erfasst jede Paketdatenbank in den exportierten Schichten sowie zusätzliche `.apk`-Dateien, die separat zu prüfen sind. Fehlende Paketdatenbanken, widersprüchliche Digests und nicht unterstützte Exportformate brechen die Prüfung ab. Prüfe die Paketstände gruppiert nach Paketname und Version. Verwende den Aports-Commit und das Quellpaket des jeweiligen Eintrags für die Bauanweisung.

## Quellen und Lizenztexte abgleichen

1. Lade das zu jedem Stand gehörende `APKBUILD` am festgehaltenen Aports-Commit. Prüfe Archiv, Patches und sonstige Dateieingaben gegen die Prüfsummen in der Bauanweisung. Bei einem Stand ohne separates Archiv prüfe die Quelldateien und Installationsbefehle direkt am Commit. Führe fremde Bauanweisungen für den Quellenabgleich nicht aus.
2. Ermittle die Lizenztexte zu den tatsächlich enthaltenen Ständen. Berücksichtige die Auswahl und Installation der Dateien je Architektur. Dokumentiere auch ältere Stände aus unteren Schichten. Bewahre pro Datei Herkunft, Prüfsumme und Zuordnung zum Paketstand auf. [Alpine APKBUILD](https://github.com/alpinelinux/abuild/blob/master/APKBUILD.5.scd)
3. Erfasse Bun-Revision, Architekturvariante, Herkunft und Prüfsumme der ausgelieferten Bun-Datei. Gehe die von Bun eingebundenen Komponenten und ihre Quellen sowie Lizenz- und Bereitstellungshinweise am exakten Bun-Stand durch. Prüfe darunter WebKit/JavaScriptCore und TinyCC. [Bun-Lizenzhinweise](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/LICENSE.md)
4. Vergleiche Desk-Quellstand, `bun.lock`, Quellcode-Link, Desk-Lizenz und die [Drittanbieterhinweise](../public/third-party-notices.txt) mit dem gebauten Image. Verknüpfe den Desk-Quellstand und den Nachweis der enthaltenen Abhängigkeiten. [Desk-Lizenzinventar](lizenzinventar.md)
5. Halte fehlende oder abweichende Dateien bei der betroffenen Plattform fest und sperre die Freigabe bis zur Klärung. Wiederhole die Prüfung bei einem neuen Registry-Digest. Der veröffentlichte Digest, die zugänglichen Quellen und der Pull aus der öffentlichen Registry brauchen nach der Paketfreigabe einen eigenen Nachweis.

## Erster lokaler Nachweis für Linux amd64

Der exportierte Vorläufer aus Desk-Commit `fa6b7a672d89417a296bd40efbeb3000ef5d6182` enthält 28 Dateisystemschichten. Der lokale OCI-Index lautet `sha256:29bfc0e7a025b600628cd66e75a58039bcb3114abe126178fab4bc9b5bfb77ed`. Das zugehörige Linux/amd64-Manifest lautet `sha256:0de00028ef8f665cbd1a3505220b7ce1d2cd526d50c76f5e4eccf0c157650228`. Der Export enthält für dieselbe Plattform die APK-Datenbanken aus den Schichten 1, 5 und 7 mit insgesamt 26 unterschiedlichen Paket-/Versionspaaren. Schicht 5 enthält den Paketstand des Bun-Basisimages mit 18 Paketen. Schicht 7 enthält den aktualisierten Paketstand. Nach dem Update bleiben unter anderem frühere BusyBox-, APK-Tools-, OpenSSL- und zlib-Stände in den unteren Schichten. [Paket- und Schichtinventar](oci-pruefnachweise/fa6b7a6-linux-amd64-apk.json)

Der spätere GitHub-Lauf auf `0367cf5569b1ba80e15599843a2aaf4d1c10d907` prüfte ein neu gebautes Image mit Compose und Trivy. Dieses Image hat einen eigenen Prüfbeleg. Das lokale Paket- und Schichtinventar deckt den ersten Vorläufer ab. [GitHub-Containerprüfung](https://github.com/Vemoro/desk/actions/runs/52177797310)

### Alpine-Quellen im lokalen Vorläufer

Die 26 Paket-/Versionspaare stammen aus 15 unterschiedlichen Aports-Ständen. Die Bauanweisungen sind durch SHA-256, referenzierte Archive, Patches und Dateieingaben durch die SHA-512 der jeweiligen Bauanweisung belegt. Alle 182 unterschiedlichen Dateien wurden abgerufen und geprüft. Die beiden großen Archive für GCC 15.2.0 und OpenSSL 3.5.9 wurden nach abgebrochenen Downloads in Bereichen abgerufen und nach dem vollständigen Zusammenfügen geprüft. Alpine Base erzeugt die ausgelieferten Release-Dateien aus der Bauanweisung ohne separates Quellarchiv. [Aports-Bauanweisungen](oci-pruefnachweise/fa6b7a6-linux-amd64-aport-recipes.tsv) · [Dateien und Prüfsummen](oci-pruefnachweise/fa6b7a6-linux-amd64-aport-files.tsv)

### Laufzeit und Anwendung im lokalen Vorläufer

Der Bun-Binärstand des Vorläufers ist `1.4.5+a7733435c`. Seine Binärdatei hat den SHA-256 `cf5d285ddbe256785a5121a3c113191a6b577504976374c7cfd5aedca609b720` und stimmt mit der Datei im gepinnten Basisimage überein. Der Vorläufer verwendet den Bun-Alpine-Index `sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b`. Darin verweist das attestierte Linux/amd64-Manifest `sha256:0a00c7befef11ec66adbc46655c64274108124546e32b5be8e571270d8c8ba31` auf den offiziellen Alpine-Build aus Revision `a7733435cf40429e3b35c36072769df2052b80f1`. Das Rezept wählt die Musl-Baseline-Variante. Die signierte Prüfsummenliste wurde mit dem Schlüssel aus dem gepinnten Build-Rezept geprüft. Der SHA-256 des vollständigen Baseline-ZIP lautet `96fb94108eed872ff623ed39007d6b5699a83a5d0086fcfba84921c18145e3e6`. Die extrahierte Bun-Datei stimmt bytegenau mit der des Desk-Kandidaten überein. [Bun-Build](https://github.com/oven-sh/bun/actions/runs/44490612123/job/135445582260) · [Alpine-Rezept](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/dockerhub/alpine/Dockerfile) · [Bun-Lizenzhinweise](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/LICENSE.md)

Bun meldet WebKit `d6375c72affe0f70222cdcb45012b10f0bf3a9d5` und TinyCC `05f0fafaa3be31e31d7b4b5c17dc60f62c991171`. Das WebKit-Rezept bindet ICU 78.3 ein. Der Bun-Quellstand nennt die Lizenzen der eingebundenen Komponenten. Die Desk-Drittanbieterhinweise betreffen die Anwendungsabhängigkeiten. Die entsprechenden Hinweise und Quellen für die Bun-Laufzeit müssen im Verteilungsnachweis ergänzt werden. [WebKit und ICU](https://github.com/oven-sh/WebKit/blob/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/icu/source.json) · [WebKit Musl-Bau](https://github.com/oven-sh/WebKit/blob/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/Dockerfile.musl) · [TinyCC](https://github.com/oven-sh/tinycc/tree/05f0fafaa3be31e31d7b4b5c17dc60f62c991171)

Für drei Quellarchive liegen zusätzliche Prüfbelege vor. Die SHA-256-Werte bezeichnen die jeweils geprüfte Archivdatei.

| Komponente | Prüfung | SHA-256 |
| --- | --- | --- |
| [Bun `a7733435`](https://github.com/oven-sh/bun/tree/a7733435cf40429e3b35c36072769df2052b80f1) | 24.729 Dateien und 9 symbolische Links des Archivs stimmen in Inhalt und Git-Dateimodus mit dem vollständigen Git-Baum überein. Das Archiv enthält die Bun-Lizenzhinweise und die Bauanweisungen. | `f9815b6fbf8459d39936cf42cfd1f632b0e90eb5cd56af7437cac4b540bb6cf8` |
| [TinyCC `05f0fafa`](https://github.com/oven-sh/tinycc/tree/05f0fafaa3be31e31d7b4b5c17dc60f62c991171) | Alle 542 Archivdateien einschließlich `COPYING` stimmen in Inhalt und Git-Dateimodus mit dem gepinnten Git-Baum überein. Buns zusätzlicher Patch `patches/tinycc/tcc.h.patch` und der zugehörige Buildschritt liegen im Bun-Archiv. | `50750680312923a59fdd36ae41f7091d8e35e51909d0e0b25b0b33ea9534bc08` |
| [ICU 78.3](https://github.com/unicode-org/icu/releases/tag/release-78.3) | Die Prüfsumme von `icu4c-78.3-sources.tgz` stimmt mit der WebKit-Baueingabe überein. Das Archiv enthält `LICENSE` und `license.html`. Die WebKit-spezifische Anpassung und die Aufbereitung der ICU-Daten stehen im WebKit-Quellbaum. | `3a2e7a47604ba702f345878308e6fefeca612ee895cf4a5f222e7955fabfe0c0` |

Die Bun-Lizenzhinweise beschreiben den Austausch von WebKit über `build:local`. Dieses Ziel verwendet den lokalen Debug-Bau. Für den geprüften Vorläufer ist ein eigener Test des Bun-Release-Baus für Linux x64 mit Musl und Baseline-Option erforderlich. Prüfe dabei die Zuordnung der WebKit-LTO-Artefakte und des statisch eingebundenen ICU. Die vollständigen Laufzeit-Lizenzhinweise bleiben eine eigene Abnahme. [Lokaler Bun-Bau](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/package.json) · [Bun-Release-Bau](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/.buildkite/ci.ts) · [Musl-Bauanweisungen](https://github.com/oven-sh/WebKit/blob/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/Dockerfile.musl)

### WebKit-Quellen und Austauschprobe

Der automatische GitHub-Archivendpunkt für WebKit `d6375c72affe0f70222cdcb45012b10f0bf3a9d5` lieferte HTTP 422. Ein vollständiger flacher Git-Clone dieses Commits lieferte den Root-Baum `26b64acb953715409b4b484443baec30789eee75`. Das daraus erzeugte lokale Archiv hat den SHA-256 `02e8c4ddf04b2a171ad8d9093bc25c49c4bc3c54897c6b752700c2b04adf022c`. Alle 470.851 regulären Dateien und 45 symbolischen Links wurden mit dem Git-Baum abgeglichen. Der Abgleich erfasste Pfade, Inhalte, Ausführungsbits und Linkziele. Der Baum enthält die WebKit-Lizenzdateien, das Musl-Baurezept und die ICU-Anpassungen. [Quellarchiv-Beleg](oci-pruefnachweise/webkit-d6375c7-quellarchiv.json) · [Unabhängige Nachprüfung](https://github.com/Vemoro/desk/issues/454#issuecomment-8154131604)

Das unveränderte WebKit-Musl-LTO-Binärarchiv wurde gegen den Upstream-Digest geprüft. Der Trockenlauf von WebKits `lanes.mjs` lieferte nach Vereinheitlichung des Ausgabeorts dieselben Build-Argumente wie der historische Upstream-Job für `bun-webkit-linux-amd64-musl-lto`. Der dort verwendete Toolchain-Tag ließ sich bei der lokalen Prüfung nicht auflösen. Das Rezept kann die Toolchain aus `Dockerfile.musl` bauen. Erfasse bei diesem Weg die tatsächlich verwendeten Werkzeugversionen und Basisdigests. [Build-Argumente](oci-pruefnachweise/webkit-d6375c7-linux-amd64-bauparameter.json) · [Upstream-Build](https://github.com/oven-sh/WebKit/actions/runs/39676823750/job/119489031460) · [WebKit-Binärarchiv](https://github.com/oven-sh/WebKit/releases/tag/autobuild-d6375c72affe0f70222cdcb45012b10f0bf3a9d5)

Buns Fetcher hat im Vorlauf acht statische Bibliotheken aus dem unveränderten Archiv über seinen Prefetch-Pfad eingelesen. Die extrahierten Dateien stimmen mit dem Archiv überein. Mit synthetischen Testarchiven wurde geprüft, dass die Auswahl eines Ersatzarchivs ein frisches Zielverzeichnis braucht. Ein bestehender Cache mit gleicher Identität behält die bisherigen Dateien.

1. Baue die WebKit-Variante `bun-webkit-linux-amd64-musl-lto` mit einem eindeutigen Testmarker im gepinnten JavaScriptCore-Quellstand. Prüfe den Hash des erzeugten Archivs.
2. Verwende frische Build-, Cache- und Prefetch-Verzeichnisse für Buns Linux-x64-Ziel mit Musl und Baseline-Option. Halte den gelesenen Archiveintrag und die tatsächlich gelinkten Bibliotheken mit ihren Prüfsummen fest.
3. Prüfe den Testmarker gegen das unveränderte Original, teste `Intl` und starte Desk mit der ausgetauschten Laufzeit. Dokumentiere den Lauf getrennt vom vorhandenen Kontrolllauf. [Prefetch- und Kontrollprobe](https://github.com/Vemoro/desk/issues/454#issuecomment-8153711331) · [Bun-Prefetch-Implementierung](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/scripts/build/download.ts)

Der vollständige Austauschtest für Linux/amd64 ist bestanden. Der isolierte Prüfworkflow hat WebKit mit Testmarker gebaut und die markierte JavaScriptCore-Bibliothek aus einem frischen Prefetch-Cache im Bun-Build für x64 mit Musl und Baseline-Option verwendet. Der Bun-Build nutzte auf einem x64-Host Clang 23.1.1 und den gepinnten Rust-Nightly `nightly-2026-09-15`. Der WebKit-Build nutzte Alpine Clang 23.1.8. Die Prüfsumme der Bibliothek stimmte auch im Cache des Bun-Builds. Der native Kontrolllauf mit dem ursprünglichen Bun lieferte den normalen Fehlertext. Der neu gelinkte Bun ergänzte `[desk-relink-probe]`. Beide lieferten mit `Intl.DateTimeFormat` den Wert `02.01.2030`. [Isolierter CI-Lauf](https://github.com/Vemoro/desk/actions/runs/52428989463) · [Prüfskript am ausgeführten Commit](https://github.com/Vemoro/desk/blob/d2f7cbdaa288d46a3a9cfe15559e16fead899cec/scripts/check-oci-bun-relink.sh)

| Gegenstand | SHA-256 |
| --- | --- |
| Markiertes WebKit-Archiv im Prefetch-Cache | `8c3afbfb91e4dbc42a6ee1fe9b5baaac687622d36c58a53574af2a41b94401d6` |
| Markierte JavaScriptCore-Bibliothek | `ff885a2432578855feacdc82b8ff3b8b24dea77eeb8ec5af91aa99eb84625d0d` |
| Neu gelinktes Bun | `82a860bffbb4be4dbcf2ffd699cbb967a60bbabe9efffa271336e58f3ca11db8` |
| Linker-Map des Bun-Builds | `8c7804c288c85cdbfbb771196fc7e6a67441237c061a3b8434c7c71787d103fa` |

Die Compose-Abnahme verwendete genau dieses Bun im lokalen Prüfimage `sha256:35799b3f9d90c86ee3405832441e5487e841af123ec9a3a2e82c5eb2bbf9b41d` für Desk `1beed8867bf6c8ca29cba45d2d3dc4f31144dd4b`. Sie prüfte Migration, Adminanlage, PWA-Manifest, Anmeldung mit Commit-Anzeige, die Anwendungs-Drittanbieterhinweise und die Zammad-CLI-Vorschau. Der Workflow veröffentlichte keine Testbinärdateien. Die auslieferbaren Lizenzhinweise und Quellverweise sowie der endgültige öffentliche Registry-Digest brauchen weiterhin eigene Nachweise. [Ergebnis in Issue #454](https://github.com/Vemoro/desk/issues/454#issuecomment-8178153879)

Bei der Suche nach Laufzeithinweisen im Vorläufer `fa6b7a6` enthielten die vier geprüften Lizenz- und Doku-Verzeichnisse in den 28 OCI-Schichten keine Dateieinträge. Die drei geprüften Anwendungs-Hinweisdateien liegen unter `/desk`. Prüfe für das auszuliefernde Image auch abweichende Pfade und mitgelieferte Hinweise. Die öffentliche Bereitstellung der Quellen, die vollständigen Laufzeit-Hinweise und die Abnahme des Registry-Digests bleiben eigene Prüfschritte. [Suchumfang und Anwendungs-Hinweise](oci-pruefnachweise/fa6b7a6-linux-amd64-hinweisdateien.json)

Das lokal für den Vorläufer erzeugte Desk-Quellarchiv hat den SHA-256 `b31d48eabf5bb78d7f40391ed8be3c361c5a4d0fa12f2e90b8b72b71ebe88444`. Die zugehörige Commit-ID ist `fa6b7a672d89417a296bd40efbeb3000ef5d6182`. Desk-Lizenz, Urheberhinweis und Anwendungs-Drittanbieterhinweise aus Archiv und Image stimmen nach Vereinheitlichung der Zeilenenden überein. [Desk-Quellpakete](release-abnahme.md#quellpaket-des-kandidaten)
