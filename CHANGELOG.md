# Release-Notizen

Jeder Eintrag nennt die Version und fasst Änderungen für Nutzende, Schritte für die Aktualisierung und bekannte Einschränkungen zusammen. Das Veröffentlichungsdatum steht beim jeweiligen [GitHub-Release](https://github.com/Vemoro/desk/releases).

## 0.6.0.0

### Ist-Kosten und Controlling

- Übernimm als Desk-Administrator gebuchte Aufwandszeilen aus einer Haben-Instanz mit Ist-Kosten-Schnittstelle. Desk zeigt Buchungen, Kostenstellen, Beträge und die vorgeschlagene Projektzuordnung vor der Übernahme an. Öffne bei übernommenen Zeilen die Buchungsdetails mit Beleg- und Stornobezug.
- Lade einen einzelnen Buchungstag mit bis zu 1.500 Zeilen schrittweise. Desk zeigt den Fortschritt und hält die Übernahme bis zur ausdrücklichen Bestätigung zurück. Die Vorschau gilt 15 Minuten. Für einen Zeitraum mit mehreren Tagen können bis zu 500 Zeilen übernommen werden. [Haben-Ist-Kosten](docs/desk.md#gebuchte-ist-kosten-pr%C3%BCfen)
- Ordne gespeicherten Aufwand und zugehörige Gegenbuchungen einem Projekt gemeinsam zu. Desk zeigt auch die Buchungen der Gruppe an, die der aktuelle Listenfilter ausblendet.
- Blättere in der globalen Ist-Kosten-Ansicht und im Projektcontrolling durch bis zu 50 Belege je Seite. Die Suche berücksichtigt in beiden Ansichten alle passenden Belege. Im Projektcontrolling gilt das auch für die gefilterte Teilsumme und den CSV-Export. Die Projektkennzahlen berücksichtigen den gesamten Auftrag.
- Die Übersicht lädt zunächst nur die Anzahl nicht zugeordneter Kosten. Desk lädt Belege beim Öffnen von **Ist-Kosten** oder **Controlling**. Das Projektcontrolling fragt nur die Belege des geöffneten Auftrags ab. Bei einem Ladefehler kannst du den Abruf in der betroffenen Ansicht wiederholen.
- Kalkulation und Controlling berechnen Planbeträge, Ist-Kosten und Abweichung auch bei großen Werten centgenau. Über die REST-API kannst du die Projektbeträge mit `amount_format=exact` als Dezimalzeichenketten in ganzen Cent abrufen. [Centgenauer Abruf](docs/desk.md#ist-kosten-filtern)

### Projekte, Suche und Lager

- Finde Projekte auch über Teile der Rechnungsreferenz und Kontakte über Telefonnummern mit oder ohne übliche Trennzeichen. Füge einen Zammad-Ticketlink in die globale Suche ein, um die Kommunikation des zugehörigen Projekts zu öffnen.
- Grenze die Projektliste auf Termine der nächsten sieben Tage ein. Wenn du aus einem geänderten Kontaktdetail ein Projekt öffnest, fragt Desk vor dem Verwerfen der Kontaktänderungen nach. Beim Wechsel zwischen Ansichten desselben Projekts bleiben ungespeicherte Projektdaten erhalten.
- Erkenne ausstehende Geräterückgaben ab dem vorgesehenen Einsatzende in der Übersicht und springe zur gefilterten Lageransicht.
- **Desk durchsuchen** zeigt die Trefferzahl direkt über der Liste. Bei mehr als 40 Treffern nennt Desk zusätzlich die Gesamtzahl. Der Fokus bleibt beim Tippen im Suchfeld.
- Hell-Dunkel-Design und Seitenleistenbreite lassen sich in der laufenden Ansicht auch ändern, wenn der Browser Anzeigeoptionen nicht speichern kann.
- Desk lädt den Bestand und das Journal erst beim Öffnen des Projektlagers. Anmeldung und Projektarbeit warten nicht auf diese Abrufe. Du kannst Bestands- und Journalabrufe bei einem Fehler separat wiederholen und die verfügbaren Lageransichten weiter nutzen. Der Bestands-CSV-Export braucht einen erfolgreich geladenen Bestand mit den zugehörigen Stammdaten.
- Blättere im Lagerjournal durch bis zu 50 Bewegungen pro Seite. Die Suche und der CSV-Export berücksichtigen alle passenden Bewegungen. Ist die Originalbuchung im aktuellen Filter enthalten, öffnet ihr Verweis die passende Seite.
- Desk lädt Kalkulationspositionen für das benötigte Projekt beim Öffnen der Kalkulation oder des Controllings und bei der Auswahl eines Quellprojekts. Einen fehlgeschlagenen Abruf kannst du in der jeweiligen Ansicht wiederholen. Bei der Vorbereitung eines ähnlichen Auftrags kannst du auch während eines Positionsfehlers Aufgabentitel übernehmen, wenn keine Positionen ausgewählt sind.

### Parallele Änderungen

- Desk schützt Projektdaten, externe Verweise sowie Angebots- und Rechnungsreferenzen, wenn jemand dasselbe Feld inzwischen anders gespeichert hat. Bei einem Konflikt siehst du den aktuellen Wert und behältst deinen Entwurf. Nach Übernahme des aktuellen Ausgangswerts kannst du erneut speichern. Das gilt auch beim Bearbeiten von Kalkulationspositionen. [Projektfelder ändern](docs/desk.md#projektfelder-ändern) · [Kalkulationspositionen ändern](docs/desk.md#kalkulationspositionen-ändern)
- Desk weist veraltete Bestätigungen für Projektstatuswechsel, das Entfernen von Kalkulationspositionen und einzelne Festlegungen oder Freigaben von Reservierungen ab. Entscheide nach der Aktualisierung anhand des neuen Stands erneut. [Projektstatus ändern](docs/desk.md#projektstatus-ändern) · [Ressourcenplanung](docs/desk.md#reservierungen-im-projekt-filtern)
- Beim Haben-Angebotsabgleich schützt Desk inzwischen gespeicherte Angebots- und Rechnungsreferenzen vor dem Überschreiben. Ändert sich beim Kontaktabgleich seit dem Vergleich ein Feld, zeigt Desk die aktuellen Werte und wartet auf eine neue Auswahl. [Haben-Kontaktabgleich](docs/haben-kontaktabgleich.md)

### Kommunikation

- Desk bestätigt einen Zammad-Versuch, wenn die Artikelantwort zum Ticket und zum konkreten Versuch passt. Bei unklarer Antwort bleiben PDF-Daten für die Prüfung erhalten. Der Ticketverlauf kann den gespeicherten Artikel später ohne erneuten Versand bestätigen.
- Ist der Zammad-Ticketverlauf vorübergehend nicht erreichbar, zeigt Desk die zuletzt gespeicherten E-Mail- und Notizversuche der aktuellen Ticketzuordnung. Du kannst den Verlauf separat erneut abrufen.

### REST-API

- Filtere Belege und Kalkulationspositionen über `GET /api/v1/costs?project_id=…` und `GET /api/v1/lines?project_id=…` vor der Seitennavigation nach Projekt. `GET /api/v1/reservations?include=movement-history` ergänzt je Reservierung das boolesche Feld `has_movements`. [Seitennavigation](docs/desk.md#seitennavigation-der-rest-api) · [Bewegungsbezug](docs/desk.md#reservierungszeitraum-ändern)
- Übergib beim Schreiben den gelesenen Ausgangsstand. Projektfelder und Kalkulationspositionen akzeptieren `expected_fields`, der Projektstatus `expected_stage` und der Reservierungsstatus `expected` mit Status und Zeitraumrevision. Mit `POST /api/v1/lines/{id}/remove` kannst du eine Kalkulationsposition nach Prüfung ihrer Feldwerte entfernen. [Projektfelder](docs/desk.md#projektfelder-ändern) · [Kalkulationspositionen](docs/desk.md#kalkulationspositionen-ändern) · [Projektstatus](docs/desk.md#projektstatus-ändern) · [Reservierungsstatus](docs/desk.md#reservierungen-im-projekt-filtern)
- `POST /api/v1/projects/{id}/haben-offer` meldet einen Konflikt mit inzwischen geänderten Angebots- oder Rechnungsreferenzen per HTTP 409. Bei der Kontaktauswahl kann `POST /api/v1/contacts/{id}/haben` beide verglichenen Feldstände über `expected_comparison` prüfen. [Haben-Angebot](docs/desk.md#haben) · [Kontaktabgleich](docs/haben-kontaktabgleich.md#erstabgleich-und-änderungen)
- Liefert Zammad keinen Ticketverlauf, enthält die Fehlerantwort von `GET /api/v1/projects/{id}/zammad` mit HTTP 502 und `zammad_history_unavailable` die gespeicherten Sendeversuche und die zugehörige Ticketrevision. Nachrichtentexte und Anhänge sind in dieser Antwort ausgeschlossen. [Zammad-Fehlerantwort](docs/desk.md#zammad)

### Installation und Aktualisierung

Der Installationseinstieg beschreibt Quellbuild und Compose mit einem freigegebenen Containerimage. Der verlinkte Installer für Desk 0.5.0.0 bleibt dem veröffentlichten Linux/amd64-Image und dessen Digest zugeordnet. Ein Containerimage für 0.6.0.0 benötigt eine eigene Freigabe mit passenden Quellen, Lizenzhinweisen und Installationsdateien.

Sichere vor dem Update die PostgreSQL-Datenbank und ihre Laufzeitkonfiguration. Wende vor dem Start die Migrationen `028_haben_cost_entries.sql` und `029_haben_cost_day_previews.sql` an. Sie ergänzen Buchungsbezüge und Vorbereitungsschritte für den Tagesimport. Bestehende Belege bleiben beim Upgrade erhalten. Für einen Rückwechsel zu 0.5.0.0 verwende die Vorab-Sicherung in einem getrennten Compose-Projekt mit einem neuen Datenbankvolume. [Compose-Sicherung und Wiederanlauf](docs/compose-update.md)

Die PWA-Abnahme auf einem echten iPhone bleibt offen. Der Haben-Direktimport setzt Haben ab 0.20.0 mit dem Recht `ist-kosten:lesen` und der konfigurierten Dimension `kost1` oder `kost2` voraus. Teams mit vorhandenen Haben-CSV-Buchungen führen ihren bisherigen Importweg bis zu einer gesondert geprüften Umstellung weiter. [iPhone-Abnahme](https://github.com/Vemoro/desk/issues/85) · [Haben-API](https://haben.app/api-leistungen.html#gebuchte-ist-kosten)

## 0.5.0.0

### Projektarbeit

- Lege einen ähnlichen Auftrag aus einem früheren Projekt an. Wähle die benötigten Aufgabentitel und Kalkulationspositionen aus der Vorschau. Desk speichert sie zusammen mit dem neuen Projekt.
- Filtere das Projekt-Kanban nach einer bestimmten zuständigen Person. Die Auswahl lässt sich mit Suche und Terminfiltern kombinieren.
- Der Projektverlauf zeigt Anlage, Übernahme, Änderungen und Löschung von Kalkulationspositionen mit den betroffenen Werten. Wenn verfügbar, zeigt Desk auch das zugehörige Konto. Filtere den gesamten Verlauf nach Projektstatus, Ressourcenplanung, Lager oder Kalkulation.
- Übernimm ausgewählte Aufgabentitel aus einem anderen Projekt als Checkliste ins Kanban. Desk zeigt die Titel vor dem Speichern an und hängt die ausgewählten Karten an die Spalte **Offen** an. Eine veraltete Auswahl lässt sich vor der Übernahme aktualisieren.
- Blättere in der Übersicht durch alle passenden fälligen Aufgaben. Mit **Ohne Termin** findest du offene Aufgaben aktiver Projekte, die noch eingeplant werden müssen. Beide Ansichten lassen sich nach Zuständigkeit filtern.
- Springe aus der Übersicht direkt zur zugehörigen Kanban-Karte. Im Karteneditor kannst du den Link zur Karte kopieren.
- Sind beim Abrechnen oder Absagen noch Kanban-Aufgaben offen, zeigt Desk ihre Anzahl im Bestätigungsdialog. Die Karten bleiben im Projekt erhalten. Aufgaben mit Termin fallen nach dem Wechsel aus **Fällige Aufgaben** in der Übersicht. [Desk-Anleitung](docs/desk.md#ein-auftrag)
- Lege ein Projekt direkt beim geöffneten Kontakt an. Desk übernimmt den Kontakt in das Projektformular.

- Lade die sichtbaren Aufgaben des geöffneten Projekt-Kanbans als CSV herunter. Die Datei enthält Aufgabe, Status, Zuständigkeit und Termin in der gefilterten Kartenreihenfolge.
- Filtere Kontakte danach, ob ihnen Projekte zugeordnet sind. Suche und CSV-Download verwenden die gleichen Treffer.

### Wochen- und Ressourcenplanung

- Die Buchungssuche bleibt beim Wechsel zum Projekt erhalten. Über die Uhrzeit eines Einsatzes gelangst du direkt zur passenden Reservierung.
- Lade gefilterte Wochenbuchungen als CSV herunter. Für die eigenen fest reservierten Personaleinsätze gibt es eine Kalenderdatei im ICS-Format. Die Kalendereinträge bilden den Stand zum Zeitpunkt des Exports ab.
- Wähle im Projekt mehrere Vormerkungen zur Festbuchung aus. Desk prüft beim Öffnen, ob die Auswahl gemeinsam buchbar ist, und erklärt erkennbare Konflikte vor der Bestätigung. Beim Bestätigen prüft Desk die Auswahl erneut und bucht sie nur vollständig.

- Übernimm ausgewählte Kalkulationspositionen aus einem anderen Projekt. In der Vorschau siehst du Art, Menge, Netto-Einzelpreis und Summe.
- Reicht der Bestand beim Festreservieren oder Verschieben nicht, zeigt Desk die verfügbare und die benötigte Materialmenge.

### Projektlager

- Lagere Geräte und Verbrauchsmaterial zwischen Lagerorten um. Desk schützt auch künftige Festreservierungen, erfasst Abgang und Zugang gemeinsam und zeigt den anderen Standort im Journal. Über **Letzten Vorgang erneut senden** lässt sich ein unklarer Versuch im selben Tab und Konto prüfen. Desk bucht den Vorgang dabei höchstens einmal.
- Hinterlege je Artikel und Lagerort einen Mindestbestand und filtere das Lager nach Unterschreitungen.
- Gleiche den physischen Bestand nach einer Zählung ab. Die Vorschau zeigt die Differenz. Der Zählverlauf hält auch bestätigte Zählungen ohne Differenz fest, und feste Reservierungen bleiben gedeckt.
- Lade den gefilterten Bestand je Lagerort als CSV herunter. Ist ein Mindestbestand hinterlegt, enthält die Datei auch den Mindestwert und die Fehlmenge.
- Wähle unter **Offene Ausgaben** die Aktion **Rückgabe erfassen**. Bei einem neuen Entwurf wählt Desk die zugehörige Reservierung im Buchungsformular aus. Prüfe die Menge und buche die Rückgabe.

- Erkenne offene Geräterückgaben ab dem geplanten Einsatzende und grenze die Liste darauf ein.
- Öffne im Lagerjournal beide Buchungen einer Umlagerung gemeinsam, auch wenn ein Filter eine der Buchungen in der Liste ausblendet.

- Öffne die Geräteausgabe, Geräterückgabe oder den Materialverbrauch direkt aus der Projektreservierung. Desk lädt die Reservierung und zeigt die aktuell buchbare Menge. Rückgaben lassen sich auch bei freigegebenen Reservierungen vorbereiten.
- Springe aus einer Lagerbewegung direkt zur zugehörigen Projektreservierung.

### Aktualisierung

Sichere die PostgreSQL-Datenbank und die Laufzeitkonfiguration. Wende vor dem Start mit `bun run migrate` im Quellcheckout oder `bun scripts/migrate.ts` im Laufzeit-Image die Migrationen `022_kanban_checklist_requests.sql`, `023_warehouse_transfers.sql`, `024_stock_minimums.sql`, `025_stock_counts.sql`, `026_calculation_copy_requests.sql` und `027_calculation_line_history.sql` an. Vorhandene Kalkulationspositionen bleiben erhalten. Die Verlaufseinträge beginnen mit Änderungen nach dem Update. Vorgangsbelege erkennen einen wiederholten Sendeversuch für bereits gespeicherte Kanban- oder Kalkulationsübernahmen. Für den Rückwechsel zu 0.4.0.0 verwende die passende Vorab-Sicherung. [Installation](docs/installation.md) · [Sicherung und Wiederanlauf](docs/sicherung.md)

Die PWA-Abnahme auf einem echten iPhone, die Live-Abnahmen an Haben und Zammad für diesen Stand sowie der lesende Abruf projektbezogener Ist-Kosten aus Haben bleiben offen. Ist-Kosten lassen sich in Desk weiter per CSV übernehmen oder manuell zuordnen. [iPhone-Abnahme](https://github.com/Vemoro/desk/issues/85) · [Haben-Ist-Kosten](https://github.com/Vemoro/desk/issues/6)

## 0.4.0.0

Desk erleichtert die Abstimmung über offene Projekte, Reservierungen und Belege. Versionskonflikte und unterbrochene Antworten lassen sich in der Projektarbeit gezielter klären.

### Projekte, Aufgaben und Planung

- Lade gefilterte Projekte, Kontakte, Vormerkungen und sichtbare Ist-Kosten als CSV herunter. Die Dateien übernehmen die Auswahl und Reihenfolge der jeweiligen Ansicht.
- Öffne fällige Aufgaben aus der Übersicht direkt im Kanban. Karten können mehrzeilige Beschreibungen enthalten. Beim Bearbeiten oder Verschieben schützt Desk Änderungen, die inzwischen von anderen gespeichert wurden.
- Wiederhole die Anlage von Projekten, Kontakten und Kanban-Karten nach einer unklaren Antwort. Desk erkennt den ursprünglichen Vorgang wieder. Hat sich das Konto in einem zweiten Tab geändert, lehnt Desk die Anlage aus dem ursprünglichen Formular ab.
- Verschiebe künftige Reservierungen im Projekt und suche in der Wochenplanung nach Projekt, Ressource oder Lagerort. Desk weist am Eingabefeld auf übersprungene oder doppelt vorkommende Uhrzeiten bei der Zeitumstellung hin.
- Prüfe die Folgen vor einer Absage oder Abrechnung. Offene Geräterückgaben bleiben im Projektüberblick sichtbar, und abgerechnete Projekte behalten die erforderliche Rechnungsreferenz.

### Projektlager und Controlling

- Benenne Lagerorte um und prüfe die noch buchbare Menge für Ausgabe, Rückgabe und Verbrauch. Die Bezeichnung ändert sich auch in Ansichten, die denselben Lagerort referenzieren.
- Desk hält Projekt-, Kontakt-, Lager-, Planungs- und Beleglisten beim seitenweisen Abruf vollständig. Gemeinsame Änderungen an Projektdaten, Kontaktfeldern, Kalkulationspositionen und Belegen werden bei Konflikten am betroffenen Vorgang angezeigt.
- Prüfe manuelle Ist-Kosten vor einer Korrektur. Ein CSV-Import weist doppelte Belegschlüssel und inzwischen geänderte Zuordnungen zurück. Eine bewusst aufgehobene Projektzuordnung bleibt bei erneutem Import erhalten.

### Haben und Zammad

- Übergebe bestätigte Verkaufspositionen als Angebotsentwurf an eine unterstützte Haben-Instanz. Desk hält den Übergabestand sichtbar, auch wenn die Verbindung gerade fehlt. Angebots- und Kontaktzuordnungen sind an ihre bestätigte Haben-Instanz gebunden. [Haben einrichten](docs/desk.md#haben)
- Zammad-Verläufe lassen sich nach Absender und Anhängen filtern. Zeilenumbrüche bleiben in HTML-Nachrichten erhalten. Bei unklarer Ticketanlage unterstützt Desk den Abgleich mit dem ursprünglichen Vorgang. Projekt-Tickets sind an ihre bestätigte Zammad-Instanz gebunden. [Zammad einrichten](docs/desk.md#zammad)

### Aktualisierung

Sichere vor dem Update die PostgreSQL-Datenbank und die Laufzeitkonfiguration. Wende vor dem Start mit `bun run migrate` im Quellcheckout oder `bun scripts/migrate.ts` im neuen Laufzeit-Image die Migrationen `012` bis `021` an. Sie ergänzen unter anderem Reservierungszeiträume, gespeicherte Haben-Übergaben und Instanzzuordnungen, Kartenbeschreibungen sowie Belege für wiederholbare Anlagen. Der Bereitschaftsendpunkt erwartet jetzt genau den Migrationsstand des Builds. Für einen Rückwechsel zu 0.3.0.0 verwende die getrennt geprüfte Vorab-Sicherung. [Installation](docs/installation.md) · [Sicherung und Wiederanlauf](docs/sicherung.md)

Bestätige nach der Migration die belegte ursprüngliche Instanzadresse für vorhandene Haben-Kontaktverknüpfungen und Zammad-Tickets. Bis dahin sind der Haben-Abgleich der betroffenen Kontakte und der Zugriff auf die betroffenen Zammad-Tickets gesperrt. [Haben-Altbestand bestätigen](docs/haben-kontaktabgleich.md#ursprüngliche-haben-adresse-für-altbestand-bestätigen) · [Zammad-Altbestand bestätigen](docs/desk.md#bestehende-zammad-zuordnungen-nach-dem-update-bestätigen)

Die PWA-Abnahme auf einem echten iPhone bleibt offen. Der lesende Abruf projektbezogener Ist-Kosten aus Haben ist weiterhin eine externe Abhängigkeit. In Desk lassen sich Ist-Kosten per CSV übernehmen oder manuell zuordnen. [iPhone-Abnahme](https://github.com/Vemoro/desk/issues/85) · [Haben-Ist-Kosten](https://github.com/Vemoro/desk/issues/6)

## 0.3.0.0

Desk erleichtert die Navigation und die tägliche Arbeit mit Projekten, Reservierungen, Lagerbewegungen und Belegen. Die Desktop-Seitenleiste lässt sich einklappen. Auf kleinen Bildschirmen bleiben die Aktionen in Bestätigungsdialogen beim Scrollen sichtbar.

### Projekte und Planung

- Öffne Arbeitsbereiche, Projekte und Kontakte über die globale Suche mit Strg+K oder ⌘ K. Zusätzliche Angaben helfen, gleichnamige Treffer zu unterscheiden.
- Filtere Kanban-Aufgaben nach Titel, Zuständigkeit oder Fälligkeit. Die Übersicht zeigt anstehende und überfällige Aufgaben, und die Projektliste hebt überfällige aktive Projekte hervor.
- Grenze Reservierungen im Projekt nach Kalendertag, Ressource oder Lagerort ein. Die Tabelle zeigt die Dauer und noch ausgegebene Mengen. Vor der endgültigen Freigabe zeigt Desk die betroffene Ressource und den Zeitraum, bei Inventar auch den Lagerort.
- Durchsuche längere Listen bei der Auswahl von Interessenten, Artikeln und Projekten. In den Ist-Kosten speichert Desk die Zuordnung erst nach bestätigter Auswahl.

### Projektlager und Controlling

- Erfasse beim Wareneingang optional eine Lieferscheinreferenz. Lagerbewegungen lassen sich nach Datum, Lagerort und Projekt eingrenzen, nach Artikel oder Lieferschein durchsuchen und als CSV exportieren.
- Prüfe die Netto-Einkaufs- und Verkaufssummen in der Kalkulation und die Angebotspositionen vor dem CSV-Export.
- Prüfe beim Ist-Kosten-Import die Belege und ihre Projektzuordnungen in einer Vorschau. Im Projekt lässt sich die Ist-Kosten-Teilsumme auf die aktuell sichtbaren Belege eingrenzen.

### Projektkommunikation

- Hinweise bei unklarem oder abgelehntem Zammad-Versand zeigen den nächsten Schritt. Aktionen stehen beim jeweiligen Sendeversuch. Gleichnamige Versuche lassen sich anhand des Zeitpunkts unterscheiden.

### Aktualisierung

Sichere vor dem Update die Datenbank und die Laufzeitkonfiguration. Führe vor dem Start die Migration `011_delivery_reference.sql` aus. Sie ergänzt das Feld für die optionale Lieferscheinreferenz. [Installation](docs/installation.md) · [Sicherung und Wiederanlauf](docs/sicherung.md)

Die PWA-Geräteabnahme auf einem iPhone bleibt offen. [Issue #85](https://github.com/Vemoro/desk/issues/85)

## 0.2.0.0

Desk 0.2.0.0 verbessert die tägliche Arbeit in der Projektliste, im Kanban und in der Projektkommunikation. Die Oberfläche verwendet ein einheitliches Raster, verständliche Feldmeldungen und nachprüfbare Tastaturführung in Hell und Dunkel.

### Highlights

- Karten im Kanban mit Maus, Touch oder Tastatur umordnen. Desk speichert die Reihenfolge je Projekt und Spalte. Karten lassen sich aus der Spalte anlegen und im Dialog bearbeiten.
- Projekte nach Kontakt, Status und Fälligkeit filtern, nach Projekttermin sortieren und über Angebotsreferenz, Rechnungsreferenz oder Kostenstelle suchen. Projektansichten können direkt verlinkt werden.
- Offene Ausgaben nach Artikel filtern, die Trefferzahl sehen und direkt zum zugehörigen Projekt wechseln. Lagerbewegungen lassen sich nach Bewegungsart und Projektbezug filtern. Fehlende Referenzen sind vor einem Projektstatuswechsel sichtbar.
- Im Projekt unter **Kommunikation** den Zeitpunkt des letzten Zammad-Sendeversuchs sehen und bei unklarem Ausgang zuerst den gespeicherten Versuch prüfen. Der Entwurf bleibt erhalten. Die PDF-Auswahl zeigt den vollständigen Dateinamen.
- Optional per OpenID Connect mit einem vorhandenen Desk-Konto anmelden. Passwort und Passkey bleiben verfügbar. Für die gemeinsame Anmeldung registrierst du Desk und Zammad als eigene Clients am selben Identitätsanbieter. [OpenID Connect einrichten](docs/desk.md#openid-connect-für-vorhandene-konten-vorbereiten)
- Eingabefehler stehen direkt am Feld und die Tastatur springt zum ersten Fehler. Projektstatus sind mit Text und Farbpunkt gekennzeichnet. Beim Widerruf eines API-Tokens, Entfernen eines Passkeys und Sperren eines Teamkontos zeigt Desk vorab die Auswirkungen.

### Aktualisierung

Sichere die Desk-Datenbank und die Laufzeitkonfiguration. Migriere vor dem ersten Start auf den neuen Stand. Die Migration `010_kanban_order.sql` ergänzt die gespeicherte Reihenfolge der Kanban-Karten. [Installation](docs/installation.md) · [Sicherung und Wiederanlauf](docs/sicherung.md)

Die separat offene PWA-Geräteabnahme auf einem echten iPhone bleibt in [#85](https://github.com/Vemoro/desk/issues/85) dokumentiert. Desk läuft für den allgemeinen Projektablauf mit optionalen Haben- und Zammad-Anbindungen.

## 0.1.0.0 (2026-11-26)

Desk ist eine selbst gehostete Projektverwaltung für kleine Teams. Die erste Version begleitet einen Auftrag von der Kundenanfrage über Planung, Kalkulation und Projektlager bis zur dokumentierten Rechnungsreferenz. Quellarchiv und Prüfsumme stehen im [GitHub-Release](https://github.com/Vemoro/desk/releases/tag/v0.1.0.0) bereit. [Abnahmeprotokoll](https://github.com/Vemoro/desk/issues/65)

### Projekte, Planung und Lager

- Kontakte, Projekte und Aufgaben im Kanban verwalten, Einkauf und Verkauf kalkulieren und belegbezogene Ist-Kosten Projekten zuordnen. Die Kontaktdetailansicht verlinkt zugehörige Projekte. Beim Anlegen von Kontakten weist Desk auf mögliche Dubletten hin. [Projektablauf](docs/desk.md#ein-auftrag) · [Kontakte und Projekte](https://github.com/Vemoro/desk/commit/474db214ef9e42aec6eb47f642f097aa9f25a850) · [Dublettenhinweis](https://github.com/Vemoro/desk/commit/6f54ebb4b12ec7428aaa38c5edac602fa3be6be0)
- Personal und Material im Projekt vormerken und die Belegung in der Wochenplanung einsehen. Das Projektlager zeigt je Lagerort, was physisch vorhanden, reserviert und frei ist. Geräte lassen sich anhand ihrer Inventarnummer unterscheiden. Wareneingang und Verbrauch können mit einer begründeten Gegenbuchung korrigiert werden. [Wochenplanung](https://github.com/Vemoro/desk/commit/68935756c9cb99430dcfa67cc8a610fadbe438c5) · [Inventarnummern](https://github.com/Vemoro/desk/commit/371bb61be824ba72b9cb7ddb89d217166af565ba) · [Lagerkorrekturen](https://github.com/Vemoro/desk/commit/8e2812a010ac13608956c85efce01265884a563c)
- Der Projektverlauf hält Statuswechsel, Festlegungen und Freigaben von Reservierungen sowie Lagerbewegungen fest. Auf Smartphones öffnet sich die Navigation über **Menü**. [Projektverlauf](https://github.com/Vemoro/desk/commit/e9cd3ed469ed606b4593ce3c000baba8b5451e1e) · [Handymenü](https://github.com/Vemoro/desk/commit/cf8a4d487ce03d891762536a10e1681aa61be64a)
- Die Kontaktsuche findet auch Telefonnummern. Bei Vormerkungen für Personal und Inventar zeigt Desk die Browser-Zeitzone an und prüft Beginn und Ende vor dem Speichern. [Kontaktsuche](https://github.com/Vemoro/desk/commit/f2d6cdf9c6bb8bb0e8b0c119d44836e34097ffea) · [Zeitraum](https://github.com/Vemoro/desk/commit/96f2b8c4c46539b4870477f96fdcee07197c0cb6) · [Zeitzone](https://github.com/Vemoro/desk/commit/fedbd00f1a0b8960be6c31a462e1ad502da1c176)

### Kommunikation und Anbindungen

- Die Projektkommunikation zeigt den Ticketverlauf und kennzeichnet ein- und ausgehende E-Mails sowie interne Notizen. Die Suche filtert Betreff und Text der geladenen Nachrichten. Bei einer eingehenden E-Mail mit eindeutiger Antwortadresse und gültiger Nachrichtenkennung öffnet **Antworten** den Editor mit Empfänger und Betreff. Zammad verschickt die E-Mail als Antwort auf die ausgewählte Nachricht. Dieser Bezug bleibt bei einer Wiederholung erhalten. PDF-Anhänge sind bis 5 MB möglich. [Zammad im Projekt](docs/desk.md#zammad) · [Artikelbezogene Antworten](https://github.com/Vemoro/desk/commit/3a9d8659b5a0304f7a281b9e682ea5fca317d4b7)
- Im verknüpften Ticket stehen Absender, Zeitpunkt und Aktionen direkt am Beitrag. In der zweispaltigen Ansicht scrollt der Verlauf separat. Unter dem Verlauf erscheint zunächst die interne Notiz. Beim Antworten oder Weiterleiten nimmt der E-Mail-Editor ihren Platz ein. Nach dem Schließen oder erfolgreichen Versand erscheint der Notizentwurf wieder. Interne Notizen haben einen schraffierten Rand. Du kannst aus Beiträgen zitieren und die Notiz direkt in Zammad speichern. **Text weiterleiten** übernimmt den Nachrichtentext einer E-Mail in einen neuen Entwurf. Anhänge mit Download-Symbol lassen sich direkt am Beitrag herunterladen. [Ticketbereich](docs/desk.md#zammad) · [Schreibfläche](https://github.com/Vemoro/desk/commit/4db8e303c065f6a7a5c9df620d459aa25843e0b3) · [Anhänge](https://github.com/Vemoro/desk/commit/b087c3db733646a8d571de3de17235948d719e82)
- Tickets lassen sich per Dialog anlegen oder zuordnen. Bei unklarem Versand bleiben die übermittelten Angaben im geöffneten Editor gesperrt. Sobald ein Sendeversuch angezeigt wird, lässt sich sein Status im Projekt prüfen. [Versand prüfen](docs/desk.md#zammad)
- Haben und Zammad sind optional. Desk kann vorhandene Haben-Angebote verknüpfen, ihren Status lesen und Kontakte mit Haben abgleichen. Ohne Anbindungen lassen sich externe Vorgänge als Referenzen, Links und Notizen am Projekt erfassen. [Haben](docs/desk.md#haben) · [Installation mit und ohne Zammad](docs/installation.md)

### Konten und API

- Unter **Mein Konto** können Nutzende das Passwort ändern, Passkeys verwalten und die installierte Desk-Version für einen Fehlerbericht kopieren. Ist im Build ein Git-Commit hinterlegt, wird er mit kopiert. Die Administration kann Teamkonten sperren und wieder freigeben. [Passkeys](docs/desk.md#passkeys) · [Passwort ändern](https://github.com/Vemoro/desk/commit/da9e2351ea2644a2f8ba86bcf3521b5ad95b8431) · [Kontozugriff](https://github.com/Vemoro/desk/commit/c2635f21fb0e28878ec14380e0e85aa6834068a4) · [Versionsanzeige](https://github.com/Vemoro/desk/commit/2b1104d4ae0bbfeb560e6c7549954d1c347ce5c4)
- Der laufende Dienst stellt seine OpenAPI-Beschreibung unter `/api/v1/openapi.json` bereit. Die Administration kann Desk-API-Tokens ausstellen und widerrufen. [Seitennavigation der REST-API](docs/desk.md#seitennavigation-der-rest-api)

### Installation und Aktualisierung

- Die Installation als Web-App und der Start im eigenen Fenster sind unter Windows und Android bestätigt. Die Abnahme auf einem echten iPhone steht aus. [Geräteabnahme](https://github.com/Vemoro/desk/issues/85) [Desk als Web-App installieren](docs/desk.md#desk-als-web-app-installieren)
- Für eine Erstinstallation eine leere PostgreSQL-17-Datenbank migrieren und das erste Administrationskonto anlegen. Zammad lässt sich optional anbinden. Die Installationsdoku beschreibt den mit Desk geprüften Aufbau einer neuen Zammad-Instanz und ihre getrennte Sicherung. Der Desk-Lizenztext liegt auch im Laufzeit-Image. [Installation](docs/installation.md) · [Lizenzinventar](docs/lizenzinventar.md)
- Bei einer vorhandenen Desk-Entwicklungsinstanz den Dienst vor dem Wechsel anhalten, PostgreSQL und die Laufzeitkonfiguration sichern und die Wiederherstellung getrennt prüfen. Die neue Version erst nach erfolgreicher Migration starten. [Sicherung und Wiederanlauf](docs/sicherung.md#upgrade-und-wiederanlauf-proben)
- Führe vor dem Start die Migrationen `008_zammad_reply.sql` und `009_zammad_internal_notes.sql` aus. Desk speichert damit den Bezug auf die beantwortete Nachricht und hält Sendeversuche für interne Notizen getrennt fest. Ein Desk-Stand vor Einführung von Migration 008 sendet die gespeicherte Antwortreferenz bei einem erneuten Versuch nicht mit. Kläre offene artikelbezogene Versuche vor dem Rückwechsel oder wiederhole sie später mit einem Stand, der die Referenz mitsendet. Lass bei offenen Notizversuchen die Ticketverknüpfung bestehen, damit du sie nach der Rückkehr zum neuen Stand prüfen kannst. [Zammad und Rückwechsel](docs/desk.md#zammad)
- `DESK_AUTH_SECRET` dauerhaft setzen und für `DESK_ORIGIN` die tatsächliche Browseradresse verwenden. Das Team meldet sich nach dem Wechsel auf Better Auth neu an. Wurde Better Auth bereits migriert, die Sitzungen beider Versionen vor dem Wechsel gemäß Betriebsanleitung widerrufen. Passkeys gelten für den Host der Anmeldeadresse. [Update auf Better Auth](docs/desk.md#update-auf-better-auth)

### Bekannte Einschränkungen und offene Abnahme

- Angebote und Rechnungen entstehen in Haben oder im eingesetzten Abrechnungssystem. Desk übergibt Angebotspositionen als CSV. Ist-Kosten lassen sich per Belegreferenz zuordnen oder aus einer CSV übernehmen. Angebotsentwürfe und der Abruf projektbezogener Ist-Kosten in Haben sind offene Schnittstellenaufgaben. [Angebotsentwürfe](https://github.com/Vemoro/desk/issues/5) · [Projektbezogene Ist-Kosten](https://github.com/Vemoro/desk/issues/6)
- Artikelbezogene Antworten mit PDF wurden mit Zammad 7.2.3-0015 und 7.3.0-0001 in isolierten Testumgebungen geprüft. Der Empfang einer PDF-Testmail über den eingerichteten Zammad-Mailkanal wurde auf dem Layout-Teststand bestätigt. Kontaktabgleich und Angebotsstatus wurden mit synthetischen Daten auf der getrennten Vemoro-Testinstanz von Haben abgenommen. [Bestätigter PDF-Empfang](https://github.com/Vemoro/desk/issues/65) · [Haben-Abnahme](https://github.com/Vemoro/desk/issues/65)
