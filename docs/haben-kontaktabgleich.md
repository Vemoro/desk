# Kontaktabgleich zwischen Desk und Haben

Der erste Desk-Kern kann aktive Kontakte aus Haben importieren und einzelne verknüpfte Kontakte in beide Richtungen abgleichen. Jeder Import und jeder Abgleich wird in Desk bewusst ausgelöst. Desk läuft auch mit eigenen, unverknüpften Kontakten. Hintergrundabgleich, automatische Dublettenbereinigung und die Übernahme von Löschungen oder Archivierungen sind spätere Erweiterungen.

## Schnittstelle und Rechte

Die vorgesehene Instanz lieferte am 25. November 2026 unter `/api/v1/openapi.json` Haben REST-API `1.0.0` aus. Der Abruf der Beschreibung gelang ohne Token. Eine Anfrage an die Kontaktliste ohne Token lieferte HTTP 401. Die API-Version bezeichnet die Schnittstelle. Die Anwendungsversion und die Rechte eines konkreten Tokens sind damit nicht festgestellt. Lese- und Schreibfälle wurden mit einem simulierten Haben-Dienst geprüft. Die Abnahme mit Testkontakten an der vorgesehenen Haben-Instanz wird über Issue #65 geführt. [Haben-API-Dokumentation](https://haben.app/api.html) · [Issue #65](https://github.com/Vemoro/desk/issues/65)

| Aufgabe in Desk | Haben-Route unter `/api/v1` | Recht |
| --- | --- | --- |
| Aktive Kontakte importieren | `GET /kontakte` | `kontakte:lesen` |
| Einen verknüpften Kontakt lesen oder seine Daten übernehmen | `GET /kontakte/{id}` | `kontakte:lesen` |
| Neuen Haben-Kontakt aus Desk anlegen | `POST /kontakte` | `kontakte:schreiben` |
| Haben-Kontakt mit Desk-Daten aktualisieren | `PATCH /kontakte/{id}` | `kontakte:schreiben` |

`kontakte:schreiben` enthält das Leserecht. Für reinen Import und Übernahmen nach Desk reicht das Leserecht. Wenn Desk eine Änderung an Haben senden soll, braucht das Token Schreibrecht. Lege ein eigenes Token für Desk an und konfiguriere es über `HABEN_TOKEN`. Setze `HABEN_URL` auf die HTTPS-Basisadresse der vorgesehenen Instanz, etwa `https://haben.example.test`. Desk ergänzt den Pfad `/api/v1`. Das Haben-Token ist Teil der Serverkonfiguration. [Haben-API und Tokenrechte](https://haben.app/api.html)

In **Einstellungen → Integrationen** kann eine Administration über **Haben-Kontaktzugriff prüfen** vor dem Import die konfigurierte Basisadresse und die Leseberechtigung prüfen. Desk führt dafür einen Abruf mit höchstens einem Kontakt aus und zeigt nur die Basisadresse und das Prüfergebnis. Dabei werden keine Kontakte importiert. Die Prüfung deckt den lesenden Kontaktzugriff ab. Haben zählt sie im regulären API-Aufrufprotokoll. [Haben-API-Grundlagen](https://haben.app/api-grundlagen.html#grundlagen)

## Identität und Felder

Desk speichert am Kontakt die UUID des zugehörigen Haben-Kontakts sowie die bestätigte Basisadresse. Eine UUID kann in einer Desk-Instanz nur einem Desk-Kontakt zugeordnet sein. Desk koordiniert Einzelabgleich und Import anhand dieser UUID. Namen und E-Mail-Adressen dienen der Dublettenprüfung beim Import. Das Team bestätigt die Zuordnung zu einem vorhandenen Haben-Kontakt über dessen UUID. Desk erwartet in Detail- und Änderungsantworten dieselbe UUID und alle gemeinsamen Felder. Eine vorhandene Verknüpfung lässt sich über den Abgleich nicht auf einen anderen Kontakt umbiegen. Nach einem Adresswechsel sperrt Desk den Abgleich bestehender Zuordnungen und ausstehender Exporte von der bisherigen Adresse. Eine Token-Erneuerung an derselben Adresse erlaubt den weiteren Abgleich. Bei getrennten Haben-Backends unter derselben Adresse muss die Administration die Zuordnungen vor dem Abgleich prüfen.

| Desk | Haben | Zuständigkeit |
| --- | --- | --- |
| Name | `name` | Gemeinsames Feld, in Desk 1 bis 160 Zeichen |
| E-Mail | `email` | Gemeinsames Feld, eine Adresse bis 254 Zeichen oder leer |
| Telefon | `telefon` | Gemeinsames Feld, in Desk bis 250 Zeichen oder leer |
| Notiz, Projekte und Zuordnungen | | Desk |
| Kontakt-, Kunden- und Lieferantennummern, Anschrift, Steuer- und Bankdaten, Status, Ansprechpartner | | Haben |

Die API von Haben kann mehrere E-Mail-Adressen für einen Kontakt zurückgeben. Desk überspringt solche Kontakte beim Sammelimport und bricht einen Einzelabgleich mit einem Hinweis auf die Feldgrenzen ab. Dasselbe gilt für andere Werte, die nicht in die Desk-Kontaktfelder passen. Fehlt in einer API-Antwort ein benötigtes Feld oder hat es den falschen Datentyp, meldet Desk einen Schnittstellenfehler. Ein Einzelabgleich behält dabei die bisherigen Werte. Ein Import verarbeitet die betroffene Seite erst nach einer gültigen Antwort. Ändert sich die gemeldete Gesamtzahl, wiederholt sich eine Kontakt-ID oder weicht die Seitenlänge von der erwarteten Anzahl ab, meldet Desk einen unvollständigen Import. Bereits übernommene Kontakte bleiben gespeichert. Starte den Import erneut, um fehlende Kontakte zu ergänzen. Die Offset-Schnittstelle kann Änderungen übersehen, bei denen Gesamtzahl und gelesene IDs unauffällig bleiben.

`POST /api/v1/haben/contacts/import` liefert bei diesem Teilabbruch HTTP 409, den Code `haben_contact_import_incomplete` sowie einen Meldungstext in `error` und die Anzahl neu gespeicherter Kontakte dieses Abrufs in `imported`. Wenn noch kein Kontakt übernommen wurde, ist `imported` gleich 0. Scheitert der Abruf einer Seite oder ist ihre Antwort ungültig, liefert Desk HTTP 502. Sind bereits Kontakte aus diesem Lauf gespeichert, enthält auch diese Antwort den Teilabbruchcode, `imported` und den Grund in `error`. Desk aktualisiert die Kontaktliste. Bei einem Abruffehler ohne Schreibfortschritt liefert die API nur die Fehlermeldung in `error`.

Beim Schreiben nach Haben sendet Desk nur die drei gemeinsamen Felder. [Kontaktfelder in Haben](https://haben.app/kontakte.html) · [Haben-OpenAPI](https://haben.app/api.html)

## Ursprüngliche Haben-Adresse für Altbestand bestätigen

Nach der Migration bleiben vorhandene Haben-IDs, gespeicherte Feldstände und ausstehende Exporte erhalten. Für deren Herkunft verwende einen belegten früheren Konfigurationsstand oder eine dokumentierte Zuordnung. Aktuelle Erreichbarkeit, identische UUIDs und übereinstimmende Felder genügen als Herkunftsnachweis jeweils nicht. Bestätige nur Einträge, deren ursprüngliche Adresse feststeht.

Bis zur Bestätigung sind der Einzelabgleich, die Wiederaufnahme einer Anlage und die Nutzung der Kunden-ID für einen Haben-Entwurf gesperrt. Lokale Kontakte und die CSV-Vorschau bleiben verwendbar.

Wende zuerst alle Migrationen des installierten Desk-Stands an. Die Herkunftsbestätigung setzt `014_haben_contact_origin.sql` voraus. Führe die folgenden Befehle mit administrativem Shell-Zugriff aus. Setze `DATABASE_URL` für die Desk-Datenbank und `HABEN_URL` passend zur laufenden Desk-Instanz im Prozess, der den Befehl ausführt. Dann erstelle eine Vorschau für die ausgewählten Desk-Kontakt-IDs. Mehrere IDs derselben belegten Adresse können gemeinsam übergeben werden.

```sh
bun run haben:kontakt-herkunft preview https://haben.example.test 289af062-ba48-4003-bc70-9df14ed899ba > haben-auswahl.json
```

Prüfe die Adresse, die lokalen IDs, die vorhandenen Haben-IDs und den jeweils gespeicherten Exportstatus in der Vorschau. Bestätige dann dieselbe Adresse und die unveränderte Datei.

```sh
bun run haben:kontakt-herkunft apply https://haben.example.test haben-auswahl.json
```

Die Bestätigung arbeitet ausschließlich in der Desk-Datenbank. Sie ändert weder Kontaktdaten noch Projektbezüge. Wurde ein ausgewählter Eintrag zwischenzeitlich geändert, erstelle eine neue Vorschau für die weiterhin ungebundenen Einträge. Die erfolgreiche Wiederholung derselben Bestätigung meldet null weitere Änderungen.

Für die eigenständige Compose-Installation verwende die Funktion `desk_compose` aus der Installationsanleitung. So gelten dasselbe Compose-Projekt und gegebenenfalls dieselbe Proxy-Konfiguration wie beim Start. Der laufende Desk-Dienst stellt die Datenbank- und Haben-Konfiguration bereit. Übergib die geprüfte Vorschaudatei beim Bestätigen über die Standardeingabe. [Eigenständiger Start mit Docker Compose](installation.md#eigenständiger-start-mit-docker-compose)

```sh
desk_compose exec -T desk \
  bun scripts/haben-contact-origin.ts preview https://haben.example.test 289af062-ba48-4003-bc70-9df14ed899ba \
  > haben-auswahl.json
desk_compose exec -T desk \
  bun scripts/haben-contact-origin.ts apply https://haben.example.test /dev/stdin < haben-auswahl.json
```

Die Vorschau enthält interne IDs und bleibt bei der Administration.

## Erstabgleich und Änderungen

- **Import.** Wähle in Desk unter **Kontakte** die Aktion **Aus Haben importieren**. Desk liest die Haben-Liste seitenweise. Auf gültigen Seiten überspringt es archivierte Kontakte, Werte außerhalb der Desk-Feldgrenzen und UUIDs, die bereits zugeordnet sind. Gibt es einen unverknüpften Desk-Kontakt mit demselben Namen oder derselben nicht leeren E-Mail-Adresse, legt der Import keinen zweiten Kontakt an. Groß- und Kleinschreibung sind dabei unerheblich. Verknüpfe den vorhandenen Kontakt anschließend einzeln per UUID.
- **Vorhandenen Haben-Kontakt verbinden.** Öffne den Kontakt in Haben unter **Verkauf → Kontakte**. Die UUID ist der letzte Abschnitt der Browseradresse `/kontakte/<UUID>`. Öffne in Desk den entsprechenden Kontakt, trage sie unter **Haben-Kontakt** in **Vorhandene Haben-Kontakt-ID** ein und wähle **Abgleichen**. Stimmen die gemeinsamen Felder überein, speichert Desk die Verknüpfung. Bei unterschiedlichen Werten zeigt es beide Stände zur Auswahl. Wählst du **Desk übernehmen**, speichert Desk die bestätigte ID vor der ersten Änderung in Haben. [Kontaktliste im Haben-Quellstand](https://github.com/Speicherstadt/haben/blob/0613ebf0efc7ca4d9bdd0aa359a1581dd4a4764b/apps/web/src/routes/_app/kontakte/index.tsx)
- **Neuen Haben-Kontakt anlegen.** Suche zuerst in Haben nach einem vorhandenen Kontakt. Existiert keiner, starte **Abgleichen** mit leerem ID-Feld. Desk übernimmt die von Haben bestätigte UUID. Wenn es bereits einen Kontakt gibt, verwende dessen ID.
- **Verknüpften Kontakt abgleichen.** Desk vergleicht die drei Felder auf beiden Seiten mit dem zuletzt bestätigten gemeinsamen Stand. Hat nur eine Seite Änderungen, übernimmt Desk deren Stand. Haben beide Seiten unterschiedliche Änderungen, wählt das Team **Desk übernehmen** oder **Haben übernehmen**. Die Auswahl gilt für die drei gemeinsamen Felder zusammen. Gleiche Werte benötigen keine Änderung in Haben.
- **Archivierte oder fehlende Haben-Kontakte.** Desk behält den lokalen Kontakt und seine Zuordnungen. Ein archivierter Kontakt wird beim Einzelabgleich abgewiesen. Wenn Haben einen verknüpften Kontakt nicht mehr findet, zeigt Desk den Fehler zur bestehenden Zuordnung.

Ändert sich einer der angezeigten Stände vor deiner Auswahl, zeigt Desk den aktualisierten Vergleich. Der Tastaturfokus wechselt von der Übernahmeaktion zum Hinweis. Prüfe beide Seiten und wähle erneut **Desk übernehmen** oder **Haben übernehmen**. Die alte Auswahl übernimmt keine Felder.

API-Aufrufer verwenden bei einer Konfliktentscheidung mit `prefer` die in der Konfliktantwort gelieferte Adresse `origin` unverändert als `expected_origin`. Ohne dieses Feld lehnt Desk die Eingabe ab. Stimmt die Adresse inzwischen nicht mehr, antwortet Desk mit HTTP 409. Lade dann den Kontaktvergleich erneut.

Für dieselbe Prüfung wie in der Oberfläche übergib `haben_id` als `link_id` und beide vollständigen Feldstände aus dem Vergleich als `expected_comparison` mit `desk` und `haben`. Beide enthalten `name`, `email` und `phone`. Bei einem inzwischen geänderten Stand antwortet Desk mit HTTP 201, `action: "conflict"`, `comparison_changed: true` und den aktuell gelesenen Werten. Entscheide erneut anhand dieser Werte. Bei einer vorbereiteten Erstverknüpfung kann die bestätigte Haben-ID dabei bereits gespeichert sein. Bestehende Aufrufe ohne `expected_comparison` behalten ihren bisherigen Vertrag.

## Nach Fehlern wiederholen

| Fall | Vorgehen |
| --- | --- |
| Der Import bricht nach Seite eins ab | Import erneut starten. Bereits übernommene UUIDs bleiben einmalig. |
| Haben lehnt die Anlage mit einem dokumentierten Validierungs- oder Berechtigungsfehler ab | Ursache beheben und den Export erneut auslösen. Desk gibt ihn nach einer eindeutigen Ablehnung wieder frei. |
| Die Antwort auf eine Anlage geht verloren oder Desk wird währenddessen beendet | Desk speichert vor dem Senden, dass eine Anlage aussteht. Prüfe Haben und verknüpfe die vorhandene UUID. Wenn keine Anlage feststellbar ist, lege den Kontakt nach der Prüfung bewusst in Haben an und verknüpfe ihn danach. |
| Die Antwort auf eine Änderung geht verloren, auch bei der Erstverknüpfung | **Abgleichen** erneut starten. Desk liest den aktuellen Stand anhand der gespeicherten UUID ein. Ist die Änderung dort angekommen, genügt der gelesene Stand. Bei abweichenden Änderungen gelten die Konfliktregeln. |

Der veröffentlichte Haben-Vertrag für Kontakte beschreibt weder einen Idempotenzschlüssel für die Anlage noch eine Versionsbedingung für Änderungen. Desk wiederholt unklare Anlagen daher nicht automatisch. Bei einem Einzelabgleich zwischen Abfrage und Änderung in Haben bleibt ein paralleler Zugriff auf denselben Kontakt außerhalb von Desk möglich. Führe konkurrierende Änderungen nach Möglichkeit nacheinander aus. [Haben-OpenAPI](https://haben.app/api.html) · [Haben-Routen im Quellstand](https://github.com/Speicherstadt/haben/blob/0613ebf0efc7ca4d9bdd0aa359a1581dd4a4764b/apps/web/src/server/modules/api/routes.ts)
