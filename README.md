<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/marke/desk-logo-dunkel.svg">
  <img src="docs/marke/desk-logo-hell.svg" alt="Desk" width="200">
</picture>

# Den ganzen Auftrag im Blick.

**Vemoro Desk ist Open-Source-Projektverwaltung für kleine Dienstleistungsteams, die Kundenaufträge auf dem eigenen Server organisieren.** Du erfasst Anfragen, planst Aufgaben, Personal und Material und behältst Lagerbestand und Projektkosten im Blick. Der Ablauf reicht vom ersten Kontakt bis zur dokumentierten Rechnungsreferenz.

[English README](README.en.md) · [Produktseite](https://vemoro.de/desk/) · [Demo ansehen](#desk-in-der-praxis) · [Stabile Releases](https://github.com/Vemoro/desk/releases/latest) · [Installation mit Docker Compose](docs/installation.md#eigenständiger-start-mit-docker-compose) · [Mitwirken](CONTRIBUTING.md)

[![Lizenz AGPL-3.0-only](docs/marke/badge-lizenz.svg)](LICENSE)
[![Betrieb mit Docker](docs/marke/badge-betrieb.svg)](docs/installation.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/marke/desk-auftragsablauf-dunkel.svg">
  <img src="docs/marke/desk-auftragsablauf-hell.svg" alt="Desk verbindet drei Schritte: Anfrage und Projekt erfassen, Aufgaben und Ressourcen planen, Ist-Kosten erfassen und die Rechnung referenzieren." width="960">
</picture>

[Warum Desk?](#warum-desk) · [Auftragsablauf](#so-läuft-ein-auftrag) · [Funktionsübersicht](#funktionsübersicht) · [Haben und Zammad](#haben-und-zammad) · [Schnellstart](#schnellstart) · [FAQ](#häufige-fragen)

> [!NOTE]
> Für Linux/amd64 steht ein geprüftes Compose-Paket bereit, das Desk 0.5.0.0 als vorgebautes Image startet. Das Quellarchiv und seine SHA-256-Prüfsumme findest du beim aktuellen stabilen Release. [Installation mit Image](docs/installation.md#freigegebenes-image-verwenden) · [Stabile Quellreleases](https://github.com/Vemoro/desk/releases/latest) · [Produktseite und Dokumentation](https://vemoro.de/desk/) · [Roadmap](docs/roadmap.md)

## Warum Desk?

Ein bestätigtes Angebot ändert die Planung. Welche Aufgaben sind offen? Wer ist verfügbar? Welches Gerät ist noch frei? Welche Belege gehören zum Auftrag? In Desk arbeitest du mit diesen Informationen am selben Projekt. In der Wochenplanung siehst du zusätzlich, welche Ressourcen projektübergreifend vorgemerkt oder fest gebucht sind.

Angebote und Rechnungen entstehen in Haben oder deinem Abrechnungssystem. Desk verwaltet die operative Projektarbeit und hält die zugehörigen Referenzen am Auftrag fest. Haben und Zammad kannst du je nach Bedarf anbinden.

## So läuft ein Auftrag

1. **Anfrage aufnehmen.** Lege Kontakt und Projekt an. Desk weist auf mögliche Kontaktdubletten hin und zeigt zugehörige Projekte im Kontaktdetail.
2. **Auftrag vorbereiten.** Verteile Aufgaben im Kanban, merke Personal und Inventar vor und kalkuliere Einkauf und Verkauf. Übergib Verkaufspositionen bei Bedarf als CSV an die Angebotserstellung.
3. **Ressourcen fest buchen.** Erfasse die Auftragsbestätigung von Hand oder lies den Status eines verknüpften Haben-Angebots ein. Bei festen Reservierungen prüft Desk zeitliche Konflikte für Personal und Geräte sowie die verfügbare Menge am Lagerort.
4. **Ausführen und abschließen.** Erfasse Materialausgaben, Rückgaben und Verbrauch. Ordne Belege zu, vergleiche Ist-Kosten mit der Kalkulation und hinterlege die Rechnungsreferenz.

In der Demo durchläuft der fiktive **Muster Auftragsservice** denselben Ablauf mit zwei Aufträgen. Für eine Büroinstallation plant das Team Montage und Material. Bei einer Veranstaltungsbetreuung koordiniert es Personal und Technik. Beide verwenden dieselben Projektzustände und dieselbe Lagerlogik. [Beide Musteraufträge im Test](e2e/core.spec.ts) · [Ansichten der Anwendung](docs/desk.md#ansichten)

## Funktionsübersicht

| Bereich | Was du in Desk erledigst |
| --- | --- |
| **CRM und Projekte** | Anfragen mit einem Kontakt als Projekt erfassen. Mögliche Kontaktdubletten prüfen, Projekte nach Status, Fälligkeit oder Kontakt filtern und gefilterte Projekt- und Kontaktlisten als CSV herunterladen. Angebots- und Rechnungsreferenzen am Projekt pflegen. |
| **Kanban und Aufgaben** | Karten mit Beschreibung, Zuständigkeit und Termin anlegen, filtern und zwischen Spalten verschieben. Fällige Aufgaben aus der Übersicht direkt im Kanban öffnen. |
| **Ressourcen und Wochenplanung** | Personal, Geräte und Material vormerken. Beim festen Buchen prüft Desk Zeitkonflikte und verfügbare Mengen. Die Wochenplanung zeigt Reservierungen projektübergreifend, und Projektvormerkungen lassen sich als CSV herunterladen. |
| **Kalkulation** | Einkauf und Verkauf mit Mengen und Einzelpreisen getrennt kalkulieren. Verkaufspositionen für ein Angebot prüfen und als CSV exportieren. |
| **Projektlager** | Physischen, reservierten und freien Bestand pro Lagerort prüfen. Wareneingang, Ausgabe, Rückgabe und Verbrauch buchen. Einzelgeräte anhand ihrer Inventarnummer zuordnen und offene Rückgaben verfolgen. |
| **Controlling** | Geplante Einkaufskosten mit belegbezogenen Ist-Kosten vergleichen. Belege manuell zuordnen oder nach CSV-Vorschau importieren. Die gefilterten Ist-Kosten eines Projekts als CSV ausgeben. |
| **Kommunikation** | Externe Vorgänge mit Link und Notiz am Projekt dokumentieren. Mit Zammad Tickets anlegen oder verknüpfen, Nachrichten lesen, interne Notizen erfassen und per E-Mail mit PDF-Anhang antworten. |
| **Team, Web-App und API** | Rollen für Administration und Mitarbeit vergeben. Mit Passwort oder Passkey anmelden, Desk unter Android und Windows als Web-App installieren und über eine versionierte REST-API mit OpenAPI und widerrufbaren Tokens anbinden. |

[Projektverlauf](docs/desk.md#projektverlauf-ansehen) · [Wochenplanung](docs/desk.md#wochenplanung-öffnen) · [Web-App installieren](docs/desk.md#desk-als-web-app-installieren)

## Desk in der Praxis

Die [41-Sekunden-Demo eines vollständigen Auftrags (MP4)](docs/media/desk-project-workflow-v0.4.0.0.mp4) zeigt Desk 0.4.0.0 vom neuen Kontakt über Aufgaben, Ressourcen, Lager und Ist-Kosten bis zur Rechnungsreferenz. Die Aufnahme ist stumm, mit deutscher Oberfläche und englischen Einblendungen.

Der [34-Sekunden-Rundgang durch eine Büroinstallation (MP4)](docs/media/desk-kurzdemo.mp4) zeigt die Projektansichten in Desk 0.3.0.0 mit deutschen Einblendungen. Beide Videos verwenden fiktive Daten.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/controlling-dunkel.png">
  <img src="docs/screenshots/controlling-hell.png" alt="Desk 0.4.0.0 vergleicht geplante Einkaufskosten mit einem erfassten Beleg im Musterprojekt Veranstaltungsbetreuung." width="960">
</picture>

[Projektlager am Smartphone](docs/screenshots/projektlager-hell-handy.png) · [Weitere Ansichten und mobile Navigation](docs/desk.md#ansichten)

## Haben und Zammad

| Anbindung | Zusammenspiel |
| --- | --- |
| **Haben** | Angebote und Rechnungen entstehen in Haben. Desk exportiert Verkaufspositionen als CSV oder übergibt sie bei unterstützter Anbindung als Angebotsentwurf. Desk liest den Angebotsstatus ein und gleicht einzelne verknüpfte Kontakte auf Anstoß in beide Richtungen ab. |
| **Zammad** | Ein Ticket neu anlegen oder verknüpfen, den Verlauf im Projekt lesen und Antworten mit PDF-Anhang über Zammad versenden. |
| **Eigenständiger Betrieb** | Desk führt Projekte, Kalkulation, Lager und Controlling mit manuellen Referenzen weiter. Vorgangslinks und Kommunikationsnotizen bleiben am Projekt. |

[Haben](https://haben.app/) · [Haben-Anbindung in Desk](docs/desk.md#haben) · [Zammad-Anbindung in Desk](docs/desk.md#zammad)

In Desk 0.4.0.0 und im Quellstand für 0.5.0.0 kannst du projektbezogene Ist-Kosten per CSV übernehmen oder Belege manuell zuordnen. Den aktuell veröffentlichten Stand findest du unter [Releases](https://github.com/Vemoro/desk/releases/latest). Der direkte Abruf ist im Desk-Entwicklungsstand mit der Haben-Schnittstelle für gebuchte Ist-Kosten geprüft. Für den produktiven Einsatz brauchst du veröffentlichte Versionen beider Anwendungen, die diesen Abruf unterstützen. [Stand der Haben-Kostenanbindung](https://github.com/Vemoro/desk/issues/6)

## Schnellstart

Für den eigenen Server stehen zwei Compose-Wege bereit. [Mit vorgebautem Image installieren (Linux/amd64)](docs/installation.md#freigegebenes-image-verwenden) · [Aus dem Quellarchiv bauen](docs/installation.md#aus-dem-quellstand-bauen)

Für die lokale Entwicklung brauchst du die in `package.json` angegebene Bun-Version und PostgreSQL. Docker Compose kann die Entwicklungsdatenbank starten.

1. Im Repository `docker compose up -d db` ausführen.
2. `.env.example` als `.env` kopieren. `DATABASE_URL` prüfen und `DESK_AUTH_SECRET` mit einem zufälligen Wert aus mindestens 32 Zeichen belegen.
3. `bun install --frozen-lockfile` und danach `bun run migrate` ausführen.
4. Ein eigenes Passwort als Umgebungsvariable `DESK_ADMIN_PASSWORD` setzen. Das Konto mit `bun run admin admin@example.test "Desk Admin"` anlegen.
5. `bun run dev --port 5173 --strictPort` starten und `http://localhost:5173` öffnen. Bei einem anderen Port `DESK_ORIGIN` an die Browseradresse anpassen.

Die Betriebsdoku führt durch den Containerbetrieb und die drei Installationswege mit neuer Zammad-Instanz, mit bestehender Instanz oder ohne Zammad. [Betrieb](docs/desk.md#betrieb) · [Installationswege](docs/installation.md) · [Demo-Daten und Screenshots](docs/entwicklung.md#befehle-und-screenshot-workflow)

## Häufige Fragen

**Kann ich Desk für verschiedene Auftragstypen einsetzen?**

Ja. Desk verwendet einen gemeinsamen Projektablauf. Du legst Kontakte, Aufgaben, Termine, Ressourcen und Lagerorte passend zu deinem Team an.

**Kann ich Angebote und Rechnungen aus Desk erstellen?**

In Desk kalkulierst du die Positionen und exportierst sie als CSV. Mit einer unterstützten Haben-Anbindung kannst du daraus einen Angebotsentwurf anlegen. Versand und Abrechnung erfolgen in Haben oder deinem Abrechnungssystem. Angebotsstatus und Rechnungsreferenz bleiben am Projekt.

**Wo finde ich die Schnittstellenbeschreibung?**

In einer laufenden Desk-Instanz unter `/api/v1/openapi.json`. Die Betriebsdoku beschreibt auch die Seitennavigation der API. [REST-API](docs/desk.md#seitennavigation-der-rest-api)

## Mitwirken

Desk steht unter der AGPL-3.0-only. Du kannst Fehler melden, Vorschläge einbringen oder einen Beitrag vorbereiten. [Mitwirken](CONTRIBUTING.md) · [Sicherheitsmeldungen](SECURITY.md) · [Entwicklungsregeln](docs/entwicklung.md) · [Lizenz](LICENSE) · [Urheberhinweis](public/desk-notice.txt) · [Lizenzinventar der Auslieferung](docs/lizenzinventar.md) · [Drittanbieterhinweise](public/third-party-notices.txt)
