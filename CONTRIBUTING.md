# An Desk mitwirken

[English contributing guide](CONTRIBUTING.en.md)

Du kannst Abläufe mit Beispieldaten testen, Fehler melden, die Doku verbessern oder an einer Funktion mitarbeiten.

## Fehler und Vorschläge

Prüfe die [vorhandenen Issues](https://github.com/Vemoro/desk/issues) und bei vorhandenem Board-Zugriff die [Desk Roadmap](https://github.com/orgs/Vemoro/projects/2). Ergänze eine neue Beobachtung im bestehenden Issue, wenn sie dieselbe Aufgabe betrifft. Über die [Issue-Auswahl](https://github.com/Vemoro/desk/issues/new/choose) findest du Formulare für Fehler und Verbesserungsvorschläge.

Bei einem Fehler helfen der geprüfte Stand, reproduzierbare Schritte sowie erwartetes und beobachtetes Verhalten. Bei einem Vorschlag beschreibe, wer die Änderung braucht, welchen Ablauf sie verbessert und woran sich das Ergebnis prüfen lässt. Beispiele und Screenshots verwenden synthetische oder anonymisierte Angaben. Für Sicherheitsprobleme und andere vertrauliche Informationen gilt der private Kontaktweg. [Sicherheitsmeldungen](SECURITY.md)

Du kannst Issues und Pull Requests auf Deutsch oder Englisch schreiben.

Allgemeine Fragen oder frühe Ideen passen in die [GitHub Discussions](https://github.com/Vemoro/desk/discussions).

### Beispiel für einen Fehlerbericht

Der fiktive Bericht „Kommunikationsnotiz fehlt nach dem Neuladen“ lässt sich mit einer lokalen Demo ohne Zammad prüfen. Melde dich als `mira@example.test` mit dem Passwort an, das du beim Laden der Beispieldaten über `DESK_DEMO_PASSWORD` gesetzt hast.

1. Getesteten Commit notieren und das Musterprojekt „Büroinstallation Westflügel“ öffnen.
2. Unter **Kommunikation** die **Kommunikationsnotiz** „Musterübergabe am Dienstag“ eintragen und **Verweis speichern** wählen.
3. Die Seite neu laden und **Kommunikation** erneut öffnen. Im Formular für Fehlerberichte als Erwartung festhalten, dass die Notiz sichtbar bleibt. Als Beobachtung eintragen, was tatsächlich zu sehen ist.

[Lokale Demo und Beispieldaten](docs/entwicklung.md#befehle-und-screenshot-workflow)

## Beiträge vorbereiten

1. Such dir eine freie Aufgabe unter „Geplant“. Sobald die Roadmap-Automatik eingerichtet ist, kannst du `/übernehmen` (oder `/uebernehmen`) als Kommentar im Issue schreiben. Der Bot bestätigt die Zuweisung, falls GitHub sie erlaubt. Mit `/freigeben` gibst du die Aufgabe zurück. Wenn die Automatik noch nicht eingerichtet ist oder GitHub die Zuweisung ablehnt, wende dich im Issue an die Maintainer. [Regeln zur Übernahme](docs/roadmap.md#issues-übernehmen-und-freigeben)
2. Erstelle für deinen Beitrag einen Branch in deinem Fork. Wenn du Schreibzugriff auf Desk hast, kannst du auch einen Branch im Desk-Repository verwenden. Führe die passenden Prüfungen mit synthetischen Daten aus. Bei Änderungen an der Oberfläche gehören vergleichbare Vorher- und Nachher-Bilder zum PR. [Prüfbefehle und Screenshot-Workflow](docs/entwicklung.md#befehle-und-screenshot-workflow)
3. Nutze die PR-Vorlage für Ergebnis, Issue, Prüfnachweise und Updatehinweise. Kennzeichne wesentliche KI-Unterstützung. Die Entwicklungsdoku beschreibt den Ablauf für Entwurf, Selbstprüfung, unabhängiges Review, CI und Freigabe. [Pull Requests](docs/entwicklung.md#pull-requests) · [Review und Freigabe](docs/entwicklung.md#änderungen-prüfen)

Für den Einsatz von Coding-Agenten gilt [AGENTS.md](AGENTS.md).
