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

Die exakten WebKit-Quellverweise und Lizenzdateien sind abrufbar. Die automatischen Archiv-Endpunkte für diesen Stand lieferten bei der Prüfung HTTP 422. Die Bereitstellung eines vollständigen, geprüften Quellbestands für WebKit samt passenden Bauunterlagen und Nachweis zum Austausch der eingebundenen Bibliothek steht aus. Der technische Image-Scan deckt diese Prüfung nicht ab.

Das lokal für den Vorläufer erzeugte Desk-Quellarchiv hat den SHA-256 `b31d48eabf5bb78d7f40391ed8be3c361c5a4d0fa12f2e90b8b72b71ebe88444`. Die zugehörige Commit-ID ist `fa6b7a672d89417a296bd40efbeb3000ef5d6182`. Desk-Lizenz, Urheberhinweis und Anwendungs-Drittanbieterhinweise aus Archiv und Image stimmen nach Vereinheitlichung der Zeilenenden überein. [Desk-Quellpakete](release-abnahme.md#quellpaket-des-kandidaten)
