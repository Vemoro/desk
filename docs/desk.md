# Desk verwenden und betreiben

## Desk als Web-App installieren

Öffne die HTTPS-Adresse deiner Desk-Instanz. Wähle in Chrome oder Edge unter Windows die Installationsaktion in der Adressleiste oder im Browsermenü. In Chrome unter Android findest du sie im Browsermenü. Öffne unter iOS das Teilen-Menü in Safari, wähle **Zu Home-Bildschirm hinzufügen**, aktiviere **Als Web-App öffnen** und tippe auf **Hinzufügen**.

Starte Desk danach über das blaue Desk-Symbol im Startmenü oder auf dem Home-Bildschirm und melde dich wie gewohnt an. Die installierte App benötigt eine Verbindung zu deiner Desk-Instanz.

## Startdaten erneut laden

Wenn Desk die Anmeldesitzung erkennt und die Startdaten vorübergehend nicht laden kann, erscheint **Desk-Daten laden**. Wähle **Erneut laden**, um den ursprünglich geöffneten Bereich in derselben Sitzung zu öffnen. Bis der Abruf gelingt, stehen keine Arbeitsfunktionen zur Verfügung. Mit **Abmelden** kannst du die Sitzung beenden. Ist sie bereits abgelaufen, öffnet Desk die Anmeldung.

## Geöffnete Sitzung prüfen

Desk prüft die Sitzung, wenn ein anderer Tab eine Anmeldung oder Abmeldung meldet und wenn du einen zuvor verdeckten Desk-Tab wieder öffnest. Während **Sitzung prüfen** sind Arbeitsaktionen gesperrt. Stimmen Konto und Rolle weiterhin überein, bleibt der geöffnete Bereich mit deinen Eingaben erhalten. Bei einem Verbindungsfehler kannst du **Erneut prüfen** wählen oder dich abmelden. Bei einem Kontowechsel, einer geänderten Rolle oder einer abgelaufenen Sitzung öffnet Desk die Anmeldung.

## In Desk navigieren und suchen

Öffne **Suchen** in der Seitenleiste oder verwende **Strg+K** beziehungsweise **⌘ K** auf einem Mac. Die Suche findet Arbeitsbereiche, Projekte und Kontakte. Suche ein Projekt auch über Teile seiner Angebots- oder Rechnungsreferenz. Bei Telefonnummern kannst du Leerzeichen, Klammern und Bindestriche weglassen. Bei gleichen Namen helfen Angaben wie Kontakt, Kostenstelle, E-Mail oder Telefonnummer bei der Auswahl. Mit den Pfeiltasten wechselst du zwischen Treffern. Mit **Enter** wählst du den Treffer aus. **Escape** schließt die Suche.

Füge einen aus Zammad kopierten Ticketlink in die globale Suche ein, um **Kommunikation** im zugehörigen Projekt zu öffnen. Desk gleicht die gespeicherte bestätigte Instanzadresse und die interne Ticket-ID ab. Das funktioniert auch bei deaktivierter Integration oder wenn die ursprüngliche Zammad-Instanz inzwischen gewechselt wurde.

Am Desktop schaltest du die Seitenleiste mit **Seitenleiste einklappen** auf Symbole um. Die Beschriftung erscheint beim Zeigen auf ein Symbol. Desk merkt sich die Darstellung im Browser. Am Smartphone öffnest du die Navigation über **Menü**.

## Ein Auftrag

Die Kennzahl **Überfällige Aufgaben** in der **Übersicht** zählt alle offenen Aufgaben aktiver Projekte mit einem Termin vor dem heutigen Kalendertag des Browsers. Sie aktualisiert sich beim Tageswechsel und gilt unabhängig von den Filtern der Aufgabenliste.

In der **Übersicht** zeigt **Fällige Aufgaben** offene Aufgaben mit Termin aus aktiven Projekten. Unter **Aufgaben anzeigen** wählst du **Alle**, **Mir zugeordnet** oder **Ohne Zuständigkeit**. Unter **Aufgabentermine filtern** wählst du **Alle Termine**, **Überfällig**, **Heute**, **Später** oder **Ohne Termin**. Die letzte Auswahl zeigt offene Aufgaben aktiver Projekte, für die noch kein Termin festgelegt wurde. Die Überschrift wechselt dann zu **Offene Aufgaben ohne Termin**.

Desk zeigt bis zu zehn passende Aufgaben pro Seite. Mit **Zurück** und **Weiter** blätterst du durch die Treffer. Die Anzeige nennt den sichtbaren Bereich und die Gesamtzahl, zum Beispiel **11–20 von 23 Aufgaben angezeigt**. Bei einem Filterwechsel beginnt die Anzeige auf der ersten Seite. Bei Aufgaben mit Termin stehen die ältesten Termine zuerst. Die Ansicht ohne Termin sortiert nach Titel. **Überfällig**, **Heute** und **Später** richten sich nach dem Kalendertag deines Browsers. Beim Tageswechsel bleiben die Auswahlen gesetzt. Verschwindet durch den Tageswechsel eine fokussierte Zeile oder fallen die Seitenaktionen mit Tastaturfokus weg, springt der Fokus zum Terminfilter. Der Aufgabentitel springt zur konkreten Karte im Kanban und setzt dort den Tastaturfokus. Du kannst die Karte anschließend mit Enter bearbeiten. Blenden aktuelle Kanban-Filter eine verlinkte Karte aus, setzt Desk diese Filter für den Sprung zurück. Ist die Karte nicht verfügbar, bleibt das Projekt-Kanban mit einem Hinweis geöffnet. Über den Projektnamen öffnest du den Projektüberblick.

1. Einen Kontakt und ein Projekt anlegen. Aufgaben im Kanban verteilen und den Projektstatus auf Planung setzen.
2. Personal und Inventar vormerken. Das Ende einer Vormerkung muss nach dem Beginn liegen. Bei **Von** und **Bis** zeigt das Formular die Browser-Zeitzone für neue Eingaben. Geplante Einkaufskosten und Verkaufspositionen erfassen. **Einkauf netto** und **Verkauf netto** zeigen die jeweiligen Gesamtsummen des geöffneten Projekts direkt in der Kalkulation. Ohne Positionen stehen beide Summen auf 0,00 €. Unter **Angebotspositionen exportieren** prüfst du die Verkaufspositionen mit Menge und Netto-Einzelpreis. Die **Netto-Summe** unter der Liste bezieht sich auf die angezeigten Positionen. **CSV herunterladen** übernimmt deren Zeilen in die Datei. Bei einem Abruffehler kannst du die Vorschau erneut laden. Beim Entfernen einer Kalkulationsposition zeigt Desk ihren Namen zur Bestätigung.
3. Eine Angebotsreferenz ergänzen. Bei eingerichteter Haben-Verbindung die ID des vorhandenen Angebots eintragen und abgleichen. Desk zeigt den Status des Angebots an und kann die Bestätigung übernehmen. Ohne Haben wird der Projektstatus von Hand gesetzt.
4. Nach der Bestätigung Ressourcen fest reservieren. Personen können sich in festen Reservierungen zeitlich nicht überschneiden. Bei Geräten prüft Desk die am Lagerort verfügbare Menge im gewählten Zeitraum, bei Verbrauchsmaterial alle festen Reservierungen am Lagerort. Eine Freigabe gibt die reservierte Menge frei. Die Reservierung bleibt mit dem Status „Freigegeben“ sichtbar. Bereits ausgegebene Geräte bleiben bis zur Rückgabe sichtbar.
5. Im Projektlager Wareneingang erfassen. Das Team kann fest reservierte Geräte im gebuchten Zeitfenster ausgeben und später zurücknehmen. Bei einer festen Reservierung kann es Verbrauchsmaterial ausbuchen. Die Bestandsübersicht zeigt bei Geräten die aktuell geltenden festen Reservierungen und bei Verbrauchsmaterial alle offenen festen Reservierungen. Unter **Offene Ausgaben** kannst du nach Projekt, Lagerort und Artikel filtern. Die Trefferzahl zählt die sichtbaren Ausgabezeilen. Nach einer Teilrückgabe steht in der Zeile die verbleibende Menge. Die Tabelle **Lagerbewegungen** zeigt den Lagerort jeder Buchung. Über **Rückgabe erfassen** in der passenden Zeile springst du zum Buchungsformular. Für einen neuen Entwurf übernimmt es die Reservierung und setzt den Fokus auf **Menge**. Buche erst mit **Bewegung buchen**. Vergleiche bei der Auswahl den **Zeitraum** und bei gleich dargestellten Ausgaben die Reservierungs-ID. Bei einem offenen Sendeversuch zeigt Desk dessen ursprüngliche Angaben und fokussiert den Hinweis. Fehlt die Zeile nach einem Antwortverlust bereits, öffne **Ausgabe, Rückgabe oder Verbrauch** und wähle **Letzten Vorgang erneut senden**.
6. Ist-Kosten importieren oder per Belegreferenz zuordnen. Im Controlling stehen Netto-Plan- und Ist-Kosten nebeneinander. **Kostenquelle filtern** grenzt die Belegliste des geöffneten Projekts ein. **Belege suchen** prüft Referenz und Bezeichnung innerhalb des Projekts und lässt sich mit der Quellenwahl kombinieren. Bei aktiver Suche oder Quellenwahl addiert **Summe der gefilterten Belege** die Nettobeträge der Treffer einschließlich Gutschriften. Bei Treffern, die sich im Betrag ausgleichen, steht dort 0,00 €. Gibt es bei vorhandenen Projektbelegen keine Treffer, entfällt die Teilsumme. **Suche leeren** entfernt dann den Suchtext und behält die Quellenwahl bei. **Filter zurücksetzen** leert das Suchfeld und stellt die Quellenwahl auf **Alle Quellen**. Der Fokus kehrt ins Suchfeld zurück. Die Kennzahlen berücksichtigen weiterhin alle zugeordneten Belege und Planpositionen. Beim Projektwechsel werden Suche und Quellenwahl zurückgesetzt. Fällt die gewählte Quelle beim Nachladen weg, wählt Desk **Alle Quellen** und behält die Suche bei. Den Auftrag über „In Durchführung“ fortsetzen. Die in Haben oder einem anderen System erstellte Rechnung im Projekt referenzieren und den Projektstatus auf „Abgerechnet“ setzen.

Öffne im Projekt **Ressourcen & Kalkulation** und wähle in der Kalkulation bei der gewünschten Zeile **Position bearbeiten**. **Position aktualisieren** übernimmt deine Änderungen. Änderst du etwa den Einzelpreis, während jemand anderes die Menge speichert, verwendet Desk den neuen Preis mit der gespeicherten Menge. Beim Nachladen bleiben deine geänderten Eingaben im offenen Formular erhalten.

Hat jemand dasselbe Positionsfeld inzwischen anders gespeichert, zeigt Desk im Formular den aktuellen Wert, behält deinen Entwurf und lädt die Kalkulation neu. Wähle **Aktuellen Stand als Grundlage verwenden**, prüfe die Eingaben und verwende **Position aktualisieren** erneut, wenn du sie speichern willst.

Mit **Position entfernen** bestätigst du Bezeichnung, Art, Menge und Netto-Einzelpreis. Wurde die Position inzwischen geändert, bleibt sie erhalten. Wähle **Schließen** und prüfe die Werte nach dem erneuten Abruf. **Position entfernen** ist erst nach erfolgreichem Abruf wieder verfügbar. Bei einem Ladefehler hilft **Kalkulationspositionen erneut laden**.

Desk lädt die Positionen dieses Projekts beim Öffnen von **Ressourcen & Kalkulation** oder **Controlling**. Bei einem Ladefehler hilft **Kalkulationspositionen erneut laden**. Bereits angezeigte Planwerte können währenddessen veraltet sein.

Wähle unter **Kalkulation** die Aktion **Positionen aus Projekt übernehmen**. Wähle das **Quellprojekt**, markiere die gewünschten Positionen und prüfe Art, Menge, Netto-Einzelpreis und Gesamtsumme. Desk lädt die Positionen, sobald du die Quelle gewählt hast. Schlägt der Abruf fehl, wähle **Vorschau aktualisieren**. **Ausgewählte Positionen übernehmen** fügt nur diese Zeilen in die Kalkulation des geöffneten Projekts ein. Die übernommenen Positionen lassen sich dort bearbeiten. Das Quellprojekt behält seine eigenen Werte. Verkaufspositionen erscheinen anschließend auch unter **Angebotspositionen exportieren**.

Meldet Desk eine geänderte Quellposition, wähle **Vorschau aktualisieren**, markiere die gewünschten Positionen erneut und bestätige die Übernahme. Bleibt die Antwort nach dem Speichern unklar, wähle im selben Tab mit demselben Konto und Zielprojekt **Letzten Vorgang erneut senden**. Desk bestätigt einen bereits gespeicherten Vorgang, ohne weitere Positionen anzulegen.

Unter **Ist-Kosten erfassen** kannst du einen manuellen Beleg im Projekt anlegen. Wenn die Referenz bereits zu einem manuellen Beleg im selben Projekt gehört und Bezeichnung oder Betrag von deiner Eingabe abweichen, zeigt Desk beide Stände. Mit **Beleg korrigieren** übernimmst du die Änderung. Bei **Abbrechen** bleiben Beleg und Eingaben erhalten. Hat sich der Beleg im selben Projekt vor deiner Bestätigung geändert, zeigt Desk die aktuellen Werte und fragt erneut nach. Bei einer abweichenden Projektzuordnung meldet Desk einen Konflikt. Die Zuordnung änderst du unter **Ist-Kosten** in der Seitenleiste.

Unter **Controlling** lädt **Ist-Kosten der Auswahl als CSV herunterladen** alle passenden Belege des geöffneten Projekts in Tabellenreihenfolge herunter. Die Datei enthält Belegreferenz, Bezeichnung, Quelle und Nettobetrag in Euro. Suche und Quellenwahl gelten auch für den Download. Die Datei enthält Treffer aus allen Anzeigeseiten. Bei mehr als 50 passenden Projektbelegen zeigen **Weiter** und **Zurück** die anderen Seiten. Die Seitensteuerung nennt den sichtbaren Bereich und die Trefferzahl. Änderst du die Suche oder die Quellenwahl, beginnt die Liste wieder auf der ersten Seite. Bei leerer Auswahl ist die Aktion deaktiviert.

Im Projektüberblick unter **Auftrag und Abrechnung** zeigt Desk, welche Referenz für **Angebot** oder **Abgerechnet** noch fehlt. Trage sie ein und wähle **Referenzen speichern**, damit der Statuswechsel verfügbar wird. Eine bereits gespeicherte Haben-Angebots-ID genügt für **Angebot** auch bei deaktivierter Haben-Anbindung. Bei einem abgerechneten Projekt kannst du die Rechnungsreferenz korrigieren. Sie muss ausgefüllt bleiben. Fehlt sie bei einem früher abgerechneten Projekt, kannst du sie hier nachtragen.

Wenn zwei Personen dasselbe Projektfeld bearbeiten, zeigt Desk beim Konflikt den gespeicherten Wert. Das gilt für **Projektdaten**, Angebots- und Rechnungsreferenzen sowie den **externen Vorgang**. Dein Entwurf bleibt erhalten. Wähle **Aktuellen Stand als Grundlage verwenden**, prüfe deinen Entwurf und speichere erneut, wenn du deine Änderung übernehmen willst. Änderungen an verschiedenen Feldern lassen sich unabhängig speichern.

Wählst du **Abgesagt** oder **Abgerechnet**, zeigt Desk vor dem Statuswechsel den Projektnamen und die Folgen. Erst mit **Absage bestätigen** oder **Abrechnung bestätigen** wechselt der Status und Desk gibt offene Reservierungen frei. Mit **Abbrechen** oder Escape bleiben Status und Reservierungen erhalten.

Sind noch Karten in **Offen**, **In Arbeit** oder **Prüfung**, nennt der Dialog ihre Anzahl aus dem geladenen Projektstand. Die Karten bleiben nach der Bestätigung im Projekt-Kanban. Offene Aufgaben dieses Projekts mit Termin fallen aus **Fällige Aufgaben** in der Übersicht. Wähle **Abbrechen**, wenn du vor dem Statuswechsel ins Kanban wechseln möchtest.

Wenn Desk einen inzwischen geänderten Projektstatus meldet, prüfe den Auftrag erneut. Schließe bei einer Absage oder Abrechnung zuerst den Dialog. Wenn der Wechsel weiterhin passt, öffne einen neuen Dialog und bestätige ihn.

Solange Geräte ausstehen, zeigt **Auftrag und Abrechnung** auch, wie viele Geräte für das Projekt insgesamt zurückzugeben sind. Die Anzahl bleibt nach Abrechnung oder Absage sichtbar und sinkt mit jeder Rückgabe. Wähle **Ressourcen & Kalkulation öffnen** und aktiviere **Nur offene Geräteausgaben**, um die betroffenen Reservierungen zu sehen. Die Rückgabe buchst du im **Projektlager**.

Unter **Kontakte → Kontakt anlegen** prüft Desk beim Speichern, ob der Name oder die ausgefüllte E-Mail-Adresse mit einem vorhandenen Kontakt übereinstimmt. Äußere Leerzeichen und Groß- oder Kleinschreibung spielen beim Vergleich keine Rolle. Öffne einen Treffer aus der Liste oder wähle **Trotzdem anlegen** und bestätige den zusätzlichen Kontakt. **Abbrechen** erhält die Eingabe und die Trefferliste.

Ist nach einem Speicherversuch unklar, ob Desk den Kontakt angelegt hat, öffne **Kontakt anlegen** im selben Browser-Tab mit demselben Konto. Wähle **Letzten Vorgang erneut senden**. Desk verwendet die ursprünglichen Angaben und öffnet den Kontakt, sobald der Vorgang bestätigt ist. Das gilt auch für eine zuvor bestätigte Dublette. **Neuen Vorgang beginnen** verwirft die Wiederholung im Tab und macht die Eingabe wieder bearbeitbar. Prüfe vor einer neuen Anlage, ob der Kontakt bereits in der Liste steht. Musst du dich nach dem Speicherversuch neu anmelden, bleibt der Entwurf für das ursprüngliche Konto im selben Tab verfügbar.

Unter **Kontakte suchen** findest du Namen, E-Mail-Adressen und Rufnummern. Für die Rufnummernsuche kannst du einen Teil der Nummer eingeben. Desk vergleicht die Ziffern unabhängig von Leerzeichen, Pluszeichen, Klammern und Bindestrichen. Leerzeichen vor und nach dem Suchbegriff kannst du beim Einfügen stehen lassen. **Neuer Kontakt** öffnet das Formular aus dem Seitenkopf oder aus der leeren Liste.

**Projektbezug** ergänzt die Kontaktsuche. **Ohne Projekt** zeigt Kontakte ohne Zuordnung. **Mit offenem Projekt** zeigt Kontakte, die mindestens ein offenes Projekt haben. Unter **Nur beendete Projekte** erscheinen Kontakte mit mindestens einem Projekt, wenn alle ihre Projekte abgerechnet oder abgesagt sind. **Alle Kontakte** hebt die Einschränkung nach Projektbezug auf.

Sind Kontakte vorhanden und liefert die Suche mit **Alle Kontakte** keine Treffer, leert **Suche leeren** das Suchfeld. Bei eingeschränktem Projektbezug ohne Treffer setzt **Filter zurücksetzen** Suche und Projektbezug zurück. Ein geöffnetes Kontaktdetail bleibt beim Filtern erhalten. Legst du dort das erste Projekt an, erscheint der Kontakt anschließend unter **Mit offenem Projekt**.

Öffne einen Kontakt und wähle **Änderungen speichern**, um die bearbeiteten Felder zu speichern. Hat jemand inzwischen ein anderes Feld desselben Kontakts geändert, bleibt diese Änderung erhalten. Desk zeigt nach dem Speichern die bestätigten Werte im geöffneten Formular. Optionale Angaben kannst du durch Leeren des jeweiligen Feldes entfernen.

Bei einem Änderungskonflikt zeigt Desk die aktuell gespeicherten Werte der betroffenen Kontaktfelder. Deine Eingaben bleiben im Formular. **Aktuelle Werte übernehmen** verwendet die angezeigten Werte als neuen Ausgangsstand. Prüfe deinen Entwurf und wähle **Änderungen speichern**, um die Änderungen erneut zu versuchen.

Desk fragt bei einem offenen Kontaktentwurf nach, wenn du aus der Kontaktliste oder der Desk-Suche einen anderen Kontakt öffnest. Im Kontaktdetail gilt das auch für die Aktionen unter **Zugehörige Projekte** und für **Neues Projekt öffnen**. Mit **Weiter bearbeiten** oder Escape bleibst du beim bisherigen Kontakt. Der Fokus kehrt zur auslösenden Aktion zurück. **Entwurf verwerfen und wechseln** öffnet das gewählte Ziel und verwirft die ungespeicherten Kontakteingaben. Bei **Speicherung läuft** wartet der Wechsel auf das Ergebnis. Gelingt das Speichern, öffnet sich das zuerst gewählte Ziel. Bei einem Fehler oder Konflikt kannst du weiter bearbeiten oder den Entwurf verwerfen.

Unter **Interessenten und Kontakte** lädt **Sichtbare Kontakte als CSV herunterladen** die angezeigten Treffer in Tabellenreihenfolge herunter. Die Datei enthält Name, E-Mail und Telefon. Fehlende Angaben bleiben leer. Gibt es keine sichtbaren Kontakte, ist der Download deaktiviert.

Unter **Projekte** öffnet **Neues Projekt** das Projektformular. Ist noch kein Kontakt vorhanden, führt **Zu den Kontakten** zur Kontaktliste, wo du zuerst einen Kontakt anlegst.

Für einen ähnlichen Auftrag wähle im Formular optional ein **Quellprojekt**. Markiere die benötigten Aufgabentitel und Kalkulationspositionen. Die Positionsvorschau zeigt Menge, Netto-Einzelpreis und Summe. Wenn du noch keine Kalkulationsposition ausgewählt hast, kannst du Aufgabentitel schon während des ersten Positionsabrufs oder nach dessen Fehlschlag allein übernehmen. Verwende **Vorschau aktualisieren**, um die Positionen erneut zu laden. Fehlt danach ein zuvor ausgewählter Eintrag, bestätige mit **Fehlende Positionen aus Auswahl entfernen** oder **Fehlende Einträge aus Auswahl entfernen**, was bei der Anlage entfallen darf. **Projekt speichern** legt das Projekt mit dem neu gewählten Kontakt und den bestätigten Angaben gemeinsam an. Die ausgewählten Titel starten in **Offen**. Das Quellprojekt und seine Buchungen, Referenzen, Termine und Zuständigkeiten bleiben erhalten.

Hat sich eine bestätigte Quellzeile seit der Vorschau geändert, bleiben die Projektdaten im Formular. Wähle **Vorschau aktualisieren** und bestätige die aktuelle Auswahl erneut. Wenn die Serverantwort ausbleibt, prüft **Letzten Vorgang erneut senden** denselben bestätigten Auftrag. Eine gespeicherte Anlage erzeugt bei dieser Wiederholung kein zweites Projekt.

`POST /api/v1/projects` nimmt optional `preparation` mit `source_project_id` und mindestens einem bestätigten Eintrag in `cards` oder `lines` an. Karten enthalten ID und Titel. Positionen enthalten ID, Art, Bezeichnung, Menge und Netto-Einzelpreis in Cent. Eine fehlende Quelle ergibt HTTP 404. Geänderte bestätigte Zeilen ergeben HTTP 409 und lassen Projekt und Auswahl ungespeichert. Wiederhole eine Anfrage mit demselben `Idempotency-Key` und denselben Angaben, um die ursprüngliche Antwort abzurufen.

Unter **Projekte** kannst du die Suche mit **Status**, **Fälligkeit** und **Kontakt** kombinieren. Teile des Projektnamens, des Kontaktnamens, der Angebots- oder Rechnungsreferenz oder der Projektkostenstelle reichen für die Suche aus. Bei der Kostenstelle spielen äußere Leerzeichen und Groß- oder Kleinschreibung keine Rolle. **Offen** zeigt alle Projekte außer abgerechneten und abgesagten. **Heute**, **Überfällig** und **Nächste 7 Tage** beziehen sich auf den lokalen Kalendertag deines Browsers. **Nächste 7 Tage** zeigt Termine von morgen bis einschließlich zum siebten Kalendertag nach heute. **Überfällig** zeigt nur offene Projekte mit einem früheren Termin. Wähle bei **Fälligkeit** die Auswahl **Alle**, wenn du abgerechnete oder abgesagte Projekte unabhängig vom Termin sehen möchtest. **Ohne Termin** zeigt Projekte mit leerem Termin. Über **Kontakt** wählst du einen bestimmten Kontakteintrag. Desk ergänzt den Namen um die vorhandene E-Mail-Adresse und bei gleich beschrifteten Einträgen um die vorhandene Telefonnummer. Die vollständige Beschriftung des gewählten Kontakts steht unter dem Auswahlfeld. Bei identischen Angaben kannst du im Kontaktdetail die zugehörigen Projekte vergleichen. Bei der Rückkehr über **Projekte** in der Projektansicht oder über die Zurück-Funktion des Browsers bleiben Suche und Filter erhalten. Beim Neuladen oder Abmelden werden sie zurückgesetzt. **Filter zurücksetzen** zeigt wieder alle Projekte.

Mit **Projekte sortieren → Frühester Termin zuerst** ordnet Desk die sichtbaren Projekte nach ihrem Termin. Projekte ohne Termin stehen am Ende. Bei gleichen Terminen bleibt die bisherige Reihenfolge erhalten. **Standard** stellt die ursprüngliche Reihenfolge wieder her. Die gewählte Sortierung bleibt beim Zurückkehren aus dem Projektdetail und beim Zurücksetzen der Filter aktiv.

Mit **CSV herunterladen** erhältst du die Treffer der Projektliste in angezeigter Reihenfolge. Die Datei enthält Projekt, Kontakt, Status und Termin. Termine stehen im Format `JJJJ-MM-TT`. Bei Projekten ohne Termin bleibt das Feld leer. Bei null Treffern ist der Download deaktiviert.

Wenn du aus einem Projekt etwa **Kanban**, **Controlling** oder **Verlauf** teilen möchtest, öffne die Ansicht und kopiere ihre Adresse. Desk öffnet nach der Anmeldung den verlinkten Bereich. Ältere Projektlinks ohne Ansichtsangabe öffnen weiterhin den **Überblick**. Ist ein Projekt für dich nicht verfügbar, zeigt Desk einen Hinweis in der Projektliste.

Ungespeicherte **Projektdaten** bleiben beim Wechsel zwischen **Überblick** und anderen Ansichten desselben Projekts erhalten. Am laufenden Speichervorgang ändert der Wechsel nichts. Bei der Rückkehr zum **Überblick** ist das Formular bis zum Ende der Speicherung und Aktualisierung gesperrt. Beim Verlassen des Projekts oder Abmelden endet der ungespeicherte Entwurf.

Beim Speichern von **Projektdaten** oder einem **externen Vorgang** übernimmt Desk die geänderten Felder. So bleiben Änderungen anderer Personen an den übrigen Feldern erhalten. Zum Entfernen eines Termins, einer Kostenstelle, einer Projektnotiz oder eines Vorgangslinks leere das jeweilige Feld und speichere.

Im **Kanban** erfasst du Aufgaben mit **Karte hinzufügen** direkt in der passenden Spalte. Nach dem Speichern kannst du dort gleich den nächsten Titel eingeben. Wähle eine Karte oder öffne sie mit Enter, um Titel, Zuständigkeit, Fälligkeit oder Status zu ändern. Ziehe eine Karte auf die gewünschte Position innerhalb einer Spalte oder in eine andere Spalte. Der Einfügehinweis zeigt, wo sie abgelegt wird. Für Tastatur und Touch öffnet **Verschieben** an der Karte die Auswahl von Zielspalte und Zielposition. Desk speichert die Reihenfolge je Spalte. Weicht die aktuelle Spalte beim Speichern von der beim Öffnen des Dialogs oder beim Start des Ziehens sichtbaren Spalte ab, lädt Desk den aktuellen Stand. Beim Ziehen erscheint der Hinweis an der Karte oder bei ausgeblendeter Karte oberhalb des Boards. Schließe bei Bedarf den Verschiebedialog und starte die Aktion von der aktuellen Spalte aus erneut. Auf schmalen Bildschirmen lässt sich das Board horizontal scrollen.

Bleibt die Antwort nach dem Anlegen aus, zeigt Desk den offenen Vorgang in derselben Spalte an. **Letzten Vorgang erneut senden** prüft denselben Auftrag, auch nach dem Neuladen im selben Tab. **Neuen Vorgang beginnen** verwirft den lokalen Wiederholversuch. Eine bereits gespeicherte Karte bleibt bestehen.

Ändert jemand parallel ein Kartenfeld, das du ebenfalls bearbeitest, zeigt Desk den aktuellen Wert und lässt deinen Entwurf geöffnet. Mit **Aktuelle Werte verwenden** übernimmst du die aktuellen Werte der betroffenen Felder in den Entwurf. Mit **Entwurf behalten** kannst du deine Eingaben nochmals prüfen und bewusst speichern. Änderungen an anderen Feldern bleiben bestehen.

Im Kartendialog kannst du unter **Beschreibung** Arbeitsanweisungen als mehrzeiligen Klartext ergänzen, ändern oder löschen. Desk entfernt Leerraum am Anfang und Ende und erhält die Zeilenumbrüche innerhalb des Textes. Der bereinigte Text darf höchstens 5.000 Zeichen umfassen. **Karte speichern** übernimmt die Änderung. Escape oder **Schließen** verwirft den Entwurf. Die Schnellerfassung benötigt weiterhin nur einen Titel.

Mit **Link zur Karte kopieren** kannst du die Karte zum Beispiel bei einer Übergabe im Teamchat verlinken. Falls dein Browser das Kopieren ablehnt, kannst du den Link aus **Adresse der Karte** übernehmen. Der Empfänger öffnet den Link auf derselben Desk-Instanz und meldet sich bei Bedarf an. Dein Entwurf bleibt während des Kopierens geöffnet.

Wähle im Kanban des Zielprojekts **Aufgaben übernehmen** und dann das Quellprojekt. Markiere die Titel in der Liste. Desk zeigt darunter, wie viele Karten übernommen werden und in welcher Reihenfolge. **Ausgewählte Titel übernehmen** hängt die Karten an **Offen** an. Beschreibung, Termin und Zuständigkeit bleiben im Quellprojekt. Karten mit gleichem Titel lassen sich einzeln auswählen. Die Filter im Zielprojekt wirken erst auf die Anzeige der angelegten Karten.

Beim ersten Speichern prüft Desk die markierten Titel. Wurde ein Titel seit der Vorschau geändert oder seine Karte gelöscht, bleibt die gesamte Auswahl ungespeichert. Wähle **Vorschau aktualisieren** und markiere die gewünschten Titel erneut. Bei einer ausgebliebenen Antwort öffne **Aufgaben übernehmen** im selben Browser-Tab mit demselben Konto und wähle **Letzten Vorgang erneut senden**. Ist die Übernahme bereits gespeichert, bestätigt Desk dieselben Karten auch nach Änderungen im Quellprojekt.

Unter **Aufgaben suchen** gibst du einen Teil des Titels ein. Groß- und Kleinschreibung sowie Leerzeichen am Anfang und Ende spielen dabei keine Rolle. Unter **Aufgaben anzeigen** wählst du **Alle**, **Mir zugeordnet**, **Ohne Zuständigkeit** oder ein Teammitglied mit einer bestehenden Aufgabe in diesem Projekt. Gesperrte Teamkonten sind gekennzeichnet. Bei gleichen Anzeigenamen ergänzt Desk eine Kontokennung. Ordnet das Team die letzte passende Karte neu zu, bleibt die gewählte Person bis zum Zurücksetzen erkennbar. Karten müssen alle aktiven Filter erfüllen, damit sie in ihrer Spalte und im Zähler erscheinen. Beim nächsten Projekt beginnt die Suche leer und die Zuständigkeitsauswahl steht auf **Alle**.

Unter **Aufgabentermine filtern** zeigt **Überfällig** Aufgaben, deren Termin vor heute liegt und die noch offen, in Arbeit oder in Prüfung sind. **Heute** berücksichtigt auch erledigte Aufgaben mit heutigem Termin. **Ohne Termin** zeigt undatierte Aufgaben. Desk verwendet den Kalendertag des Browsers und aktualisiert die Ansicht beim Tageswechsel. Verschwindet dabei eine fokussierte Karte, wechselt der Fokus zur Terminauswahl. Das gilt auch beim Schließen des Dialogs einer inzwischen ausgeblendeten Karte. Die Terminauswahl wirkt zusammen mit Suche und Zuständigkeit. Beim nächsten Projekt ist wieder **Alle Termine** ausgewählt.

Mit **Filter zurücksetzen** leerst du die Suche und wechselst zu **Alle** und **Alle Termine**. Der Fokus kehrt zum Suchfeld zurück. Die gewählte Sortierung bleibt erhalten.

Unter **Aufgaben sortieren** ordnet **Frühester Termin zuerst** die sichtbaren Karten in jeder Spalte nach Fälligkeit. Karten mit demselben Termin behalten ihre Reihenfolge. Karten ohne Termin stehen am Ende. **Standard** zeigt wieder die gespeicherte Reihenfolge und ist beim nächsten Projekt voreingestellt.

Mit **Sichtbare Aufgaben als CSV herunterladen** erhältst du die Treffer des geöffneten Projekt-Kanbans. Die Datei enthält Aufgabe, Status, Zuständigkeit und Termin. Desk gibt die Spalten von links nach rechts aus und behält die sichtbare Kartenreihenfolge innerhalb jeder Spalte bei. Termine stehen im Format `JJJJ-MM-TT`. Ohne Zuständigkeit oder Termin bleibt das jeweilige Feld leer. Bei null Treffern ist der Download deaktiviert.

Zum manuellen Umordnen wähle **Standard**, **Alle** und **Alle Termine** und leere einen aktiven Suchbegriff. Status, Zuständigkeit und Fälligkeit kannst du weiterhin im Kartendialog ändern. In jeder Spalte kannst du auch bei aktiven Filtern eine undatierte Karte hinzufügen. Desk meldet nach dem Speichern, welche Filter du bei Bedarf ändern musst, um sie zu sehen.

Wähle unter **Kontakte** den Namen eines Kontakts. Unter **Zugehörige Projekte** stehen seine Projekte mit Status und Termin. Unter **Projektnamen suchen** reicht ein Teil des Namens. Groß- und Kleinschreibung sowie Leerzeichen am Anfang und Ende spielen keine Rolle. **Projektstatus filtern** schränkt die Treffer zusätzlich auf offene oder beendete Projekte ein. **Beendet** umfasst abgerechnete und abgesagte Projekte. Beim Leeren des Suchfelds bleibt der gewählte Status aktiv. **Filter zurücksetzen** im Leerergebnis hebt beide Einschränkungen auf. Beim Wechsel zu einem anderen Kontakt stehen wieder alle seine Projekte in der Liste. Wähle den Projektnamen, um das Projekt zu öffnen. Gleichnamige Kontakte zeigen jeweils ihre eigenen Projekte.

Unter **Zugehörige Projekte → Neues Projekt** legst du ein Projekt direkt für den geöffneten Interessenten an. Desk zeigt den zugeordneten Kontakt im Formular. Nach dem Speichern kannst du das Projekt über **Neues Projekt öffnen** aufrufen, auch wenn ein Filter den neuen Eintrag ausblendet. Wenn das Nachladen fehlschlägt, wähle zunächst **Projektliste aktualisieren**. Ist der Ausgang nach dem Speicherversuch unklar, öffne denselben Kontakt im selben Tab mit demselben Konto und wähle **Letzten Vorgang erneut senden**.

Wenn Desk meldet, dass eine Änderung gespeichert wurde und die Ansicht nicht aktualisiert werden konnte, wähle **Ansicht aktualisieren**. Desk ruft die Daten erneut ab. Der Schreibvorgang wird dabei nicht wiederholt. Ist deine Sitzung abgelaufen, meldet Desk die erfolgreiche Speicherung in der Anmeldemaske. Nach der Anmeldung lädt Desk die aktuelle Ansicht.

In der Ressourcenplanung und im Projektlager steht die Inventarnummer eines Einzelgeräts neben seinem Namen. Wähle unter **Ausgabe, Rückgabe oder Verbrauch** zuerst die Bewegungsart. Bei einer Ausgabe siehst du feste Gerätereservierungen im aktuellen Ausgabezeitfenster, bei einer Rückgabe Geräte mit offener Ausgabemenge und beim Verbrauch feste Reservierungen für Verbrauchsmaterial. Nach der Wahl der **Projektreservierung** zeigt Desk die vollständige Beschreibung mit Inventarnummer im Formular. Bei Artikeln ohne Inventarnummer zeigt Desk den Artikelnamen.

Nach der Auswahl zeigt **Noch … buchbar** die Obergrenze für die gewählte Bewegung. Bei Ausgabe und Verbrauch begrenzen der Rest der Reservierung und der physische Bestand am gewählten Lagerort die Menge. Bei Rückgabe zählt die offene Ausgabe. Ausgeschöpfte Reservierungen verschwinden für die jeweilige Bewegungsart aus der Auswahl. Eine Rückgabe erhöht den physischen Bestand. Für eine erneute Ausgabe aus derselben Reservierung zählt weiterhin jede bisherige Ausgabe gegen die reservierte Menge. Eine Verbrauchskorrektur kann die Menge für den Verbrauch wieder erhöhen. Desk prüft beim Buchen die aktuellen Mengen. Bei Bedarf lade die Ansicht neu.

`GET /api/v1/reservations` liefert unter `bookable_quantity` die nichtnegative ganzzahlige Mengenobergrenze für Ausgabe oder Verbrauch zum Zeitpunkt des Abrufs. Für Personal, vorläufige und freigegebene Reservierungen liefert das Feld `0`. Das Gerätezeitfenster gilt separat. `checked_out` gibt weiterhin die offene Ausgabemenge für Rückgaben an, auch bei einer freigegebenen Reservierung.

### Reservierungen im Projekt filtern

Öffne im Projekt **Ressourcen & Kalkulation**. Unter **Ressourcenplanung** findet **Ressourcen suchen** Teile von Personen- und Artikelnamen oder Inventarnummern. Die Suche lässt sich mit **Ressourcentyp**, **Lagerort**, **Status filtern**, **Am Datum** und **Nur offene Geräteausgaben** kombinieren. Ein bestimmter **Lagerort** zeigt nur Inventarreservierungen an diesem Ort. Mit **Alle Lagerorte** bleiben auch Personalreservierungen sichtbar. Das Datum wählt in der angezeigten Browser-Zeitzone alle Reservierungen aus, die den gewählten Tag überlappen. Endet eine Reservierung genau zum Tagesbeginn oder beginnt sie zum Tagesbeginn des Folgetags, erscheint sie bei dieser Auswahl nicht. Die Trefferzahl zählt nur die angezeigten Reservierungen. Nach einer Freigabe oder festen Reservierung bleiben die Filter aktiv. Mit **Filter zurücksetzen** siehst du wieder alle Reservierungen des Projekts.

Wähle an einer festen Gerätereservierung **Ausgabe vorbereiten**, um das Lagerformular zu öffnen. Desk lädt den aktuellen Stand. Liegt die Reservierung im Ausgabezeitfenster und ist noch eine Menge buchbar, übernimmt Desk genau diese Reservierung. Prüfe die Menge und bestätige mit **Bewegung buchen**. Ist die Reservierung nicht mehr verfügbar, bleibt die Auswahl leer. Bei einem Abruffehler kannst du mit **Reservierung erneut laden** erneut prüfen. Ein offener Sendeversuch hat Vorrang. Mit **Letzten Vorgang erneut senden** wiederholst du die ursprüngliche Buchung.

Wähle an einer festen Verbrauchsmaterialreservierung **Verbrauch vorbereiten**, um das Lagerformular zu öffnen. Desk lädt den aktuellen Stand. Bei buchbarer Restmenge übernimmt es genau diese Reservierung und setzt den Fokus auf **Menge**. Der Zeitraum der Reservierung begrenzt den Verbrauch nicht. Prüfe die Menge und bestätige mit **Bewegung buchen**. Ist die Reservierung nicht mehr verfügbar, bleibt die Auswahl leer. Bei einem Abruffehler kannst du mit **Reservierung erneut laden** erneut prüfen. Ein offener Sendeversuch hat Vorrang, auch wenn er zu einer anderen Bewegungsart gehört. Mit **Letzten Vorgang erneut senden** wiederholst du die ursprüngliche Buchung.

In bestätigten und laufenden Projekten kannst du sichtbare Vormerkungen gemeinsam fest reservieren. Markiere bis zu 50 Zeilen und öffne **Auswahl fest reservieren**. Desk zeigt Ressource, Zeitraum, Lagerort und Menge jeder Zeile und prüft, ob die Auswahl nach aktuellem Stand gemeinsam buchbar wäre. Die Vorabprüfung speichert keine Buchung. Bei einem Konflikt zeigt der Dialog den Grund. Betrifft der Konflikt eine bestimmte Zeile, nennt Desk auch diese Zeile. **Verfügbarkeit erneut prüfen** aktualisiert das Ergebnis für dieselbe Auswahl. Wenn eine Zeile verschoben oder freigegeben wurde, schließe den Dialog und wähle die aktuellen Vormerkungen aus.

Mit **Fest reservieren** und **Freigeben** änderst du eine einzelne Reservierung. Würde deine Aktion einen inzwischen geänderten Zeitraum oder Status betreffen, meldet Desk den Konflikt und lädt die Ressourcenplanung neu. Wähle im Freigabedialog **Schließen** und prüfe den neuen Stand, bevor du erneut fest reservierst oder **Freigeben** öffnest. Falls Desk weiterhin den alten Stand zeigt, wähle **Reservierungen aktualisieren**.

Mit `PATCH /api/v1/reservations/{id}` kannst du zusätzlich zum Zielstatus als `expected` den angezeigten `status` und die `period_revision` derselben Zeile übergeben. Weicht die Revision ab oder würde ein anderer Ausgangsstatus geändert, meldet Desk HTTP 409 mit `reservation_status_conflict`. Bei unverändertem Zeitraum kann ein schon erreichter Zielstatus ohne weiteren Verlaufseintrag erneut bestätigt werden. Aufrufe ohne `expected` behalten ihren Vertrag.

Mit **Festbuchung bestätigen** prüft Desk die Auswahl erneut und speichert sie gemeinsam. Wenn in der Zwischenzeit ein Konflikt entsteht, gibt Desk die betroffene Zeile an und bucht keine der neuen Vormerkungen fest. Scheitert nur der Abruf der Vorschau, kannst du die Verfügbarkeit erneut prüfen oder die Festbuchung anstoßen. Das Ergebnis zeigt die bestätigte Auswahl auch bei einem weiterhin aktiven Vormerkungsfilter. Ausgefilterte Zeilen verlassen vor der Bestätigung die Auswahl. Die Einzelaktionen stehen weiter zur Verfügung.

Bei unklarer Antwort kannst du unter **Buchungsversuch prüfen** denselben bestätigten Vorgang mit **Letzten Vorgang erneut senden** wiederholen. Der Dialog zeigt die ursprünglich bestätigte Auswahl ohne eine neue Verfügbarkeitsabfrage. Eine bereits bestätigte Buchung erzeugt bei der Wiederholung keinen zusätzlichen Verlaufseintrag.

`POST /api/v1/projects/{id}/reservations/preview` nimmt wie `/confirm` die ausgewählten Reservierungs-IDs mit ihrer Zeitraumrevision an. Eine Browsersitzung oder ein Schreib-Token ist erforderlich. HTTP 200 nennt gemeinsam buchbare Vormerkungen unter `available` und bereits feste Reservierungen unter `already_firm`. Bei einem Konflikt liefert HTTP 409 denselben fachlichen Grund wie die Festbuchung. Die Vorabprüfung bucht keine Ressourcen und speichert keinen Vorgangsschlüssel.

**Vormerkungen als CSV herunterladen** gibt die aktuell sichtbaren Reservierungen in Tabellenreihenfolge aus. Die Datei enthält Ressource, Beginn, Ende, Menge, Status und Lagerort. Beginn und Ende verwenden die Browser-Zeitzone mit dem zum jeweiligen Zeitpunkt gültigen UTC-Offset. Bei leerer Auswahl ist der Download deaktiviert.

Reicht der Bestand beim Festreservieren oder Verschieben einer festen Materialbuchung nicht, nennt Desk die verfügbare und die benötigte Stückzahl. Bei einer Einzelbuchung steht die Meldung an der betroffenen Reservierung, bei den anderen Aktionen im jeweiligen Dialog. Die Meldung bezieht sich auf den geprüften Lagerort und bei Geräten auf den beantragten Zeitraum. Bei Verbrauchsmaterial zählen offene feste Mengen am Lagerort auch bei getrennten Terminen. Bei einer Sammelbuchung berücksichtigt Desk außerdem die im selben Versuch bereits vorläufig gebundenen Mengen.

`GET /api/v1/reservations` liefert zu `starts_at` und `ends_at` die Felder `starts_at_submillisecond` und `ends_at_submillisecond`. Sie geben die zusätzlichen Mikrosekunden innerhalb der angegebenen Millisekunde als Ganzzahl von 0 bis 999 an. Desk nutzt sie für den genauen CSV-Export und beim Ende zusätzlich für den Tagesfilter.

Unter **Zeitraum** steht die verstrichene Dauer in Stunden und Minuten. Desk rundet auf volle Minuten ab. Mehr als 24 Stunden bleiben als Stunden sichtbar. Die Dauer ist unabhängig von der Browser-Zeitzone und berücksichtigt Zeitumstellungen. `GET /api/v1/reservations` liefert sie als ganze Minuten im Zahlenfeld `duration_minutes`.

### Uhrzeiten für Vormerkungen eingeben

Bei **Personal vormerken** und **Inventar vormerken** gelten **Von** und **Bis** in der angezeigten Browser-Zeitzone. Wird eine Ortszeit bei der Zeitumstellung übersprungen oder kommt sie zweimal vor, zeigt Desk einen Hinweis am betroffenen Feld. Wähle eine eindeutige Uhrzeit, um die Vormerkung zu speichern.

### Reservierungszeitraum ändern

Wähle unter **Ressourcen & Kalkulation** bei einer künftigen Buchung **Zeitraum ändern**. Passe **Von** oder **Bis** an und speichere. Desk verwendet die angezeigte Browser-Zeitzone. Kommt eine neu eingegebene Uhrzeit bei der Zeitumstellung zweimal vor, wähle eine eindeutige Uhrzeit. Bereits gespeicherte Zeitpunkte bleiben für unveränderte Felder genau erhalten. Der Dialog zeigt den Buchungsstatus. Ändert sich dieser beim Bearbeiten, bleibt der bisherige Zeitraum bestehen. Lade den Projektstand neu und öffne die Buchung erneut, bevor du den Zeitraum änderst.

Eine feste Buchung bleibt fest. Bei einer festen Buchung prüft Desk, ob die Person bereits fest eingeplant ist oder der freie Bestand für den neuen Zeitraum reicht. Bei einem Konflikt erscheint der Hinweis direkt am Formular. Der bisherige Zeitraum und deine Eingaben bleiben erhalten. Vorläufige Vormerkungen dürfen sich überschneiden. Im **Verlauf** stehen beide Zeiträume und die ausführende Person. Für freigegebene oder begonnene Buchungen, gesperrte Personen, abgeschlossene oder abgesagte Projekte und Reservierungen mit Lagerbewegungen ist die Zeitänderung gesperrt.

Die API liest und ändert den Zeitraum mit `GET` und `PATCH /api/v1/reservations/{id}/period`. Sende beim Ändern beide Zeitpunkte als `starts_at` und `ends_at` mit Zeitzone sowie die gelesene `revision`. `GET /api/v1/reservations/{id}/period/snapshot` liefert die Zeitrevision und den Status aus demselben Stand. Mit dem optionalen Feld `expected_status` schützt du die Zeitänderung zusätzlich gegen einen inzwischen geänderten Status. Im erweiterten Projektverlauf unter `GET /api/v1/projects/{id}/timeline` erscheinen auch Zeitänderungen. Der bisherige Endpunkt `GET /api/v1/projects/{id}/history` behält seinen Antwortvertrag.

Mit `GET /api/v1/reservations?include=movement-history` liefert die Liste zusätzlich `has_movements` je Reservierung. Der Wert bleibt auch nach einer vollständigen Rückgabe wahr, solange Lagerbewegungen der Reservierung zugeordnet sind.

### Offene Geräteausgaben in der Ressourcenplanung

**Noch ausgegeben** zeigt bei einer Gerätereservierung, wie viele Geräte zurückgegeben werden müssen. Die Zahl bleibt auch unter **Freigegeben** sichtbar. Nach einer Teilrückgabe sinkt sie um die zurückgegebene Menge. Sind alle Geräte zurück, zeigt die Spalte **0**. Bei Personal und Verbrauchsmaterial steht ein Gedankenstrich. **Nur offene Geräteausgaben** grenzt die Ressourcenplanung auf Geräte mit mindestens einer ausstehenden Rückgabe ein. Die Auswahl lässt sich mit Ressourcentyp, Status und Datum kombinieren. Bei aktiver Auswahl entfallen vollständig zurückgegebene Reservierungen beim nächsten Laden der Daten. **Filter zurücksetzen** deaktiviert die Auswahl.

Wähle **Rückgabe vorbereiten**, um die passende Reservierung im **Projektlager** zu laden. **Noch … buchbar** zeigt, wie viele Geräte noch ausstehen. Gib die zurückzugebende Menge ein und bestätige mit **Bewegung buchen**. Ist nichts mehr zurückzugeben, bleibt die Auswahl leer. Bei einem Abruffehler kannst du mit **Reservierung erneut laden** erneut prüfen. Ein offener Sendeversuch hat Vorrang. Mit **Letzten Vorgang erneut senden** wiederholst du die ursprüngliche Buchung.

### Wochenplanung öffnen

Unter **Wochenplanung** siehst du offene Reservierungen aus allen Projekten. Wähle ein Datum oder blättere wochenweise. Eine Woche reicht von Montag 00:00 Uhr bis zum folgenden Montag 00:00 Uhr in der angezeigten Browser-Zeitzone. Personal steht je Person, Inventar je Artikel und Lagerort mit Menge. **Vorgemerkt** und **Fest reserviert** sind direkt am Eintrag beschriftet. Eine Buchung über Mitternacht erscheint an beiden betroffenen Tagen, beim Wochenwechsel jeweils in der zugehörigen Woche. Am Tag der Herbstumstellung machen UTC-Offsets die wiederholte Stunde unterscheidbar. Mit **Buchungen suchen** findest du die Reservierungen der Woche nach Projekt, Ressource, Inventarnummer oder Lagerort. Beim Wochenwechsel bleibt der Suchtext stehen. **Suche zurücksetzen** zeigt wieder alle Buchungen der ausgewählten Woche. Offene Geräteausgaben findest du im **Projektlager**.

Wähle den Projektnamen im Eintrag, um den Projektüberblick zu öffnen. Wähle die Uhrzeit, um direkt zur hervorgehobenen Buchung unter **Ressourcen & Kalkulation** zu springen. Desk hebt dabei Filter auf, die diese Zeile ausblenden. Bei einer mehrtägigen Buchung führen die Uhrzeiten aller Tage zur selben Reservierung. Wenn du über den Browser oder das Seitenmenü zur Wochenplanung zurückkehrst, behält Desk die ausgewählte Woche und den Suchtext. Nach einem Sprung zur Reservierung setzt die Zurück-Funktion des Browsers den Fokus auf eine sichtbare Uhrzeit der Buchung. Ist keine sichtbar, erhält **Buchungen suchen** den Fokus. Nach dem Neuladen oder am Ende der Anmeldung wird die Suche zurückgesetzt. Bei einem Ladefehler kannst du **Reservierung erneut laden** wählen. Wenn deine Anmeldung abgelaufen ist, bleibt der Reservierungslink bei der erneuten Anmeldung erhalten.

Mit **Wochenbuchungen als CSV herunterladen** exportierst du alle Treffer der ausgewählten Woche projektübergreifend in chronologischer Reihenfolge. Eine Buchung erscheint einmal in der Datei, auch wenn sie in der Wochenansicht an mehreren Tagen steht. Beginn und Ende geben den vollständigen Buchungszeitraum mit dem jeweiligen UTC-Offset der Browser-Zeitzone an. Bei historischen Zeitzonen kann der Offset auch Sekunden enthalten. Die Datei enthält Projekt, Ressourcentyp, Ressource, Inventarnummer, Lagerort, Beginn, Ende, Menge und Status. Während des Ladens, bei einem Abruffehler oder ohne Treffer ist der Download deaktiviert.

**Eigene feste Einsätze als Kalenderdatei herunterladen** übernimmt deine fest reservierten Personaleinsätze aus den aktuellen Suchtreffern der ausgewählten Woche in eine `.ics`-Datei. Die Termine behalten ihre vollen Zeiträume und zeigen den Projekttitel. Der Kalender stellt die UTC-Zeitpunkte in seiner eigenen Zeitzone dar. Bei Sekundenbruchteilen rundet die Datei Beginn und Ende nach außen auf ganze Sekunden. Sobald die Woche vollständig geladen ist und eigene feste Einsätze gefunden wurden, steht der Download zur Verfügung. Importiere die Datei in deinen Kalender. Sie ist eine Momentaufnahme. Änderungen und Absagen in Desk werden im importierten Kalender nicht automatisch nachgeführt.

Für denselben Datensatz liefert `GET /api/v1/planning/reservations` die offenen Reservierungen für ein angegebenes Zeitfenster projektübergreifend. Übergib `from` und `to` als ISO-Zeitstempel mit Zeitzone für die Jahre 0001 bis 9999 und mit bis zu sechs Nachkommastellen. UTC-Offsets von −15:59 bis +15:59 sind möglich. `to` muss nach `from` liegen. Die Antwort enthält Buchungen, die vor `to` beginnen und nach `from` enden. Die Seitennavigation verwendet `limit` und entweder `offset` oder `cursor`.

### Projektverlauf ansehen

Öffne im Projekt **Verlauf**. Desk zeigt Statuswechsel, feste Reservierungen, Freigaben, Zeitänderungen, projektbezogene Lagerbewegungen und Änderungen an der Kalkulation. Die neuesten Ereignisse stehen oben. Die Ansicht nennt Zeitpunkt und ausführende Person, soweit sie gespeichert sind. Statuswechsel durch den Haben-Angebotsabgleich und automatische Freigaben beim Wechsel auf **Abgesagt** oder **Abgerechnet** sind gekennzeichnet.

Bei Kalkulationspositionen zeigt der Verlauf Anlage, Änderung, Entfernung und Übernahme. Geänderte Positionen enthalten die vorherigen und aktuellen Werte. Bei einer entfernten Position bleiben Bezeichnung, Art, Menge und Netto-Einzelpreis des letzten gespeicherten Stands sichtbar. Desk erfasst diese Änderungen ab Migration `027_calculation_line_history.sql`.

Mit **Ältere Ereignisse** liest du nach dem letzten sichtbaren Ereignis weiter, auch wenn zwischenzeitlich ein neuer Eintrag hinzukommt. **Neuere Ereignisse** führt zurück. Bei der Rückkehr zur jüngsten Seite lädt Desk die inzwischen hinzugekommenen Einträge.

Mit **Ereignisart filtern** grenzt du den Verlauf auf **Projektstatus**, **Ressourcenplanung**, **Lager** oder **Kalkulation** ein. Die Ressourcenplanung umfasst Festlegungen, Freigaben und Zeitraumänderungen. Die Auswahl durchsucht den gesamten Projektverlauf und beginnt bei den neuesten passenden Einträgen. **Alle Ereignisse** setzt den Filter zurück.

Desk zeichnet Statuswechsel, Festlegungen und Freigaben ab Migration `007_project_history.sql` sowie Zeitänderungen ab `012_reservation_periods.sql` auf. Vorhandene projektbezogene Lagerbewegungen erscheinen mit ihren ursprünglichen Buchungszeiten. Führe die Migration mit dem Befehl für deinen Installationsweg aus, bevor du die neue Version startest.

Über die API liefert `GET /api/v1/projects/{id}/activity` den vollständigen Verlauf. Bei `kind: calculation` enthält `calculation_change` die ID der Position und die Werte vor und nach dem Vorgang. Geldbeträge stehen in Cent. `GET /api/v1/projects/{id}/timeline` behält seinen bisherigen Umfang einschließlich Terminänderungen. `GET /api/v1/projects/{id}/history` behält ebenfalls seine bisherigen Ereignisarten. Mit `limit` und `offset` kannst du die Listen seitenweise lesen. Im Feld `source` kennzeichnet `haben` den manuellen Haben-Abgleich und `project` die automatische Freigabe durch Statuswechsel. `desk` steht für die übrigen Ereignisse.

Starte für die stabile Fortsetzung mit `GET /api/v1/projects/{id}/activity?limit=50&cursor=start`. Die bisherige `timeline` unterstützt die Fortsetzung ebenfalls. Übergib für die nächste Seite Ereignisart und ID aus der letzten gewünschten Zeile im Format `kind:UUID`, etwa `cursor=stage%3A00000000-0000-4000-8000-000000000001`. Verwende die tatsächlichen Werte der Zeile. Lasse `offset` weg oder setze ihn auf 0. Unbekannte oder projektfremde Anker ergeben HTTP 400. Beide Abrufarten liefern dieselben Felder. Sortiert wird nach Zeitpunkt absteigend, Ereignisart aufsteigend und ID aufsteigend.

Auf `/activity` wählt der optionale Parameter `category` zwischen `stage` für Statuswechsel, `planning` für Buchungen und Zeitraumänderungen, `warehouse` für Lagerbewegungen und `calculation` für Kalkulationsänderungen. Die Kategorie gilt vor der Seiteneinteilung. Behalte sie bei jeder Cursor-Fortsetzung bei und starte beim Wechsel der Kategorie mit `cursor=start`. Unbekannte Kategorien und Anker außerhalb der ausgewählten Kategorie ergeben HTTP 400.

### Bestandsliste als CSV herunterladen

Wähle im **Projektlager** unter **Bestand je Lagerort** die gewünschten Filter. **Sichtbaren Bestand als CSV herunterladen** gibt die gefilterten Zeilen in Tabellenreihenfolge aus. Die Auswahl muss Treffer enthalten und Bestandszahlen sowie Stammdaten müssen aktuell sein. **Unter Mindestbestand** hilft dir, fehlende Mengen für die Einkaufsabstimmung zu sammeln. Lass **Nur mit freiem Bestand** deaktiviert, wenn Artikel mit Bestand 0 enthalten sein sollen.

Die Datei enthält Artikelnummer, Name, Inventarnummer, Lagerort und die Mengen aus der Liste. Die Fehlmenge entspricht dem Abstand vom physischen Bestand zum Mindestwert und beträgt 0, sobald der Mindestwert erreicht ist. Ohne Mindestwert bleiben beide Felder leer. Die Datei enthält den angezeigten Stand zum Zeitpunkt des Downloads.

### Bestand je Lagerort abgleichen

Wähle im **Projektlager** unter **Bestand je Lagerort** die Aktion **Bestand abgleichen**. Wähle Artikel und Lagerort, trage die tatsächlich gezählte Menge als ganze Zahl ab 0 ein und begründe die Zählung. **Abweichung prüfen** zeigt den Buchbestand, die gezählte Menge und die Differenz. Prüfe die Angaben und wähle **Zählung speichern**.

Wurde am selben Artikel und Lagerort inzwischen eine Bewegung oder Zählung erfasst, hält Desk deine Eingaben bereit und zeigt den aktuellen Buchbestand. Die angezeigte Menge kann gleich geblieben sein. Wähle **Aktuellen Buchstand übernehmen** und prüfe die Differenz erneut. Wenn beim Senden die Verbindung abbricht, wähle im selben Tab mit demselben Konto **Zählung erneut senden**.

Desk erfasst jede bestätigte Zählung mit Zeitpunkt und Konto im **Zählverlauf**, auch bei einer Differenz von 0. Ein Zugang oder Abgang durch Zählung erscheint zusätzlich in den **Lagerbewegungen** und führt über **Zählung ansehen** zum zugehörigen Eintrag. Der Mindestwert und die Projektzuordnungen bleiben bestehen. Eine Bestandsminderung darf keine feste Reservierung ungedeckt lassen. Geräte mit Inventarnummer werden einzeln über ihren Lagerort verfolgt.

### Mindestbestand je Lagerort

Öffne im **Projektlager** unter **Bestand je Lagerort** die Aktion **Mindestbestand bearbeiten**. Wähle den Artikel und den Lagerort. Gib unter **Mindestbestand in Einheiten** einen ganzen Wert von 1 bis 1.000.000 ein und wähle **Mindestbestand speichern**. Über **Mindestbestand entfernen** löschst du den hinterlegten Wert. Einzelgeräte mit Inventarnummer werden über ihren jeweiligen Standort verfolgt.

Die Spalte **Physisch** zeigt den hinterlegten Mindestwert. Liegt der physische Bestand darunter, erscheint **Unter Mindestbestand**. Der Hinweis bezieht sich auf den jeweiligen Lagerort. Festreservierungen beeinflussen den Wert **Frei**. Eine Umlagerung oder ein Verbrauch kann den Mindestbestandshinweis ändern. Bei einem konfigurierten Mindestwert siehst du den Artikel am gewählten Lagerort auch ohne bisherige Lagerbewegung mit Bestand 0.

Aktiviere **Unter Mindestbestand**, um solche Zeilen zu sehen. Suche, Lagerort und **Nur mit freiem Bestand** wirken gemeinsam. Deaktiviere **Nur mit freiem Bestand**, wenn auch ein Bestand von 0 sichtbar sein soll. Du kannst alle Bestandsfilter mit **Filter zurücksetzen** leeren. Ändert jemand den Mindestwert, während dein Formular geöffnet ist, zeigt Desk den inzwischen gespeicherten Wert. Wähle **Aktuellen Stand übernehmen**, um die Ausgangslage zu aktualisieren. Deine Eingabe bleibt erhalten. Prüfe sie und speichere dann erneut.

### Bestand zwischen Lagerorten umlagern

Öffne **Projektlager → Bestand je Lagerort → Bestand umlagern**. Wähle Artikel, **Quelllager**, **Ziellager** und Menge. Für ein Gerät mit Inventarnummer buchst du genau ein Stück. Ausgegebene Geräte müssen vor der Umlagerung zurückgegeben werden. Reservierungen bleiben am bisherigen Lagerort.

Desk prüft den physischen Bestand am Quellort. Bei Geräten berücksichtigt Desk auch künftige Festreservierungen und schützt die höchste gleichzeitig benötigte Menge. Bei Verbrauchsmaterial bleibt die offene Restmenge aller Festreservierungen am Quellort. Der umlagerbare Bestand kann deshalb kleiner sein als der Wert **Frei** in der Bestandsübersicht.

Nach **Umlagerung buchen** erscheinen Abgang und Zugang in den **Lagerbewegungen**. Jede Zeile zeigt den anderen Lagerort auch bei einem aktiven Lagerortfilter. Bei einer unterbrochenen Übertragung wählst du im selben Browser-Tab mit demselben Konto **Letzten Vorgang erneut senden**. Desk bucht dabei höchstens einmal.

Mit **Umlagerung ansehen** prüfst du Artikel, Menge, Buchungszeit, ausführende Person und die beiden Buchungs-IDs gemeinsam. Die Ansicht zeigt die Gegenbuchung auch dann, wenn ihr Lagerort oder ihre Bewegungsart herausgefiltert ist. Fehlt im geladenen Journal ein eindeutiges Gegenstück, zeigt Desk die gewählte Buchung mit einem Hinweis an.

### Wareneingang mit Lieferscheinreferenz

Öffne im **Projektlager** den **Wareneingang** und gib bei Bedarf die **Lieferscheinreferenz** ein. Nach dem Buchen steht sie unter **Lagerbewegungen** in der Spalte **Lieferschein**. Buchungen ohne Referenz zeigen einen Gedankenstrich.

### Lagerbuchung korrigieren

Beim Öffnen des Projektlagers lädt Desk die **Lagerbewegungen** separat. Bestand und offene Ausgaben sind währenddessen bedienbar. Scheitert der Abruf, wähle **Lagerbewegungen erneut laden**. Eine vollständige Liste bleibt beim Wechsel zwischen Desk-Bereichen im selben Tab bis zum Sitzungsende oder Neuladen der Browserseite verfügbar. Nach einem Abruffehler kennzeichnet Desk sie als möglicherweise veraltet. Der CSV-Export verwendet dann diese Liste und die aktiven Filter. Beim Fehler nach einer gespeicherten Änderung zeigt Desk die Speicherbestätigung am Journal. Das erneute Laden wiederholt keine Buchung.

Öffne **Projektlager → Lagerbewegungen** und wähle beim ursprünglichen Wareneingang oder Verbrauch **Korrigieren**. Gib Menge und Begründung ein und wähle **Korrektur buchen**. Die neue Bewegung enthält die Begründung und einen Link zum Original, wenn es zu den aktiven Filtern passt. Der Link öffnet die passende Seite und fokussiert die Originalbuchung. Schließen die Filter das Original aus, zeigt Desk dessen Datum. Teilkorrekturen können zusammen höchstens die ursprüngliche Menge erreichen. Für eine Ausgabe verwendest du die Rückgabe.

Ist das Projekt in der Spalte **Projekt** verlinkt, öffnet der Projektname den Überblick. Bei Bewegungen mit Reservierungsbezug führt **Reservierung öffnen** zu der zugehörigen Zeile in **Ressourcen & Kalkulation**. Das gilt für Verbrauchskorrekturen und freigegebene Reservierungen. Ist das Ziel nicht verfügbar, zeigt Desk einen Hinweis. Nach einem Abruffehler kannst du mit **Reservierung erneut laden** erneut prüfen. Beim Zurückgehen im Browser bleiben die Journalfilter erhalten.

Unter **Lagerbewegungen suchen** findest du Bewegungen anhand von Teilen des Artikelnamens, der Artikelnummer, der Inventarnummer oder der Lieferscheinreferenz. Die Suche und die Filter für Bewegungsart, Projekt und Lagerort wirken zusammen. Mit **Alle Lagerorte** siehst du Bewegungen von jedem Standort, auf den die übrigen Filter zutreffen. Wähle **Ohne Projektbezug**, um Buchungen ohne Projektzuordnung zu sehen. Desk zeigt bis zu 50 Bewegungen pro Seite. Bei mehr als 50 Treffern blätterst du mit **Zurück** und **Weiter**. Die Seitennavigation nennt den angezeigten Bereich und die Trefferzahl. Filteränderungen beginnen auf der ersten Seite. **Filter zurücksetzen** öffnet die erste Seite aller Bewegungen und setzt den Fokus ins Suchfeld. Der CSV-Export enthält alle gefilterten Bewegungen über sämtliche Seiten. Auch ausgeblendete Korrekturen zählen zur bereits korrigierten Menge. Wenn du die Zeile eines geöffneten Korrekturformulars kurz ausblendest, bleiben deine Eingaben erhalten. Läuft die Buchung einer ausgeblendeten Korrektur noch, zeigt Desk den Fortschritt oberhalb der Tabelle. Wird die Buchung abgelehnt, erscheint dort der Fehler.

Mit **Vom Datum** und **Bis Datum** grenzt du die Bewegungen nach Buchungstagen ein. Beide Grenzen sind optional und schließen den jeweiligen Tag ein. Die angezeigte Browser-Zeitzone gilt auch für die Spalte **Zeitpunkt**. Der Datumsbereich wirkt zusammen mit der Suche sowie den Filtern für Bewegungsart, Projekt und Lagerort. Liegt **Bis Datum** vor **Vom Datum**, korrigiere die Eingabe am markierten Feld oder setze die Filter zurück.

Wähle in der Spalte **Projekt** den Namen des Auftrags, um ihn zu öffnen. Beim Zurückgehen zur Lageransicht bleiben die Bewegungsfilter innerhalb derselben Sitzung erhalten. Nach einer neuen Anmeldung sind die Filter leer. Buchungen ohne sichtbaren Projektbezug zeigen einen Gedankenstrich.

Mit **CSV herunterladen** exportierst du die gefilterten Lagerbewegungen über alle geladenen Seiten in der Reihenfolge der Liste. Die Datei enthält Zeitpunkt in UTC, Bewegung, Artikel, Lagerort, Projekt, Menge, Lieferschein und die erfassende Person. Bei einem leeren Ergebnis oder einem ungültigen Datumsbereich ist der Download deaktiviert.

Eine Verbrauchskorrektur schreibt die Menge dem Lagerort gut. Bei fester Reservierung steht die korrigierte Menge wieder für diese Reservierung bereit. Bei einer Korrektur des Wareneingangs prüft Desk den physischen Bestand. Für Geräte zählt die höchste gleichzeitige Restmenge aus laufenden und zukünftigen festen Reservierungen. Für Verbrauchsmaterial zählt der offene Bedarf aller festen Reservierungen. Ein vollständig zurückgenommener Wareneingang eines Einzelgeräts lässt sich anschließend neu buchen.

War die Antwort auf eine bereits gespeicherte Vollkorrektur unklar, öffne an der Originalbuchung **Korrektur prüfen** und wähle **Letzten Vorgang erneut senden**. Desk zeigt das Ergebnis der ursprünglichen Buchung.

### Bestand filtern

Desk lädt den Lagerbestand beim Öffnen des Projektlagers. Scheitert der Bestandsabruf, wähle **Lagerbestand erneut laden**. Bereits angezeigte Mengen bleiben mit einem Hinweis sichtbar, wenn sie veraltet sein können. Fehlen Artikel oder Lagerorte, wähle **Stammdaten aktualisieren**. Scheitert dieser Abruf, kannst du ihn dort wiederholen. Meldet Desk nach einer Buchung, dass die Ansicht noch aktualisiert werden muss, wähle **Ansicht aktualisieren**. **Offene Ausgaben** und **Lagerbewegungen** kannst du bei einem Bestandsfehler weiter öffnen.

Unter **Bestand je Lagerort** sucht **Bestand suchen** nach Teilen des Artikelnamens, der Artikelnummer oder der Inventarnummer. Groß- und Kleinschreibung spielen dabei keine Rolle. Eine Bestandszeile muss alle aktiven Filter erfüllen. **Nur mit freiem Bestand** zeigt Zeilen mit einem Wert größer als null in der Spalte **Frei**. Ergibt die Filterung keine Treffer, erscheint „Kein Bestand für diese Filter.“ **Filter zurücksetzen** leert Suche und Lagerortwahl und deaktiviert die Option.

Ohne aktive Filter zeigt ein leerer Bestand den nächsten Schritt. **Wareneingang erfassen** öffnet das Buchungsformular. Fehlen die Stammdaten, öffnet **Neuer Artikel** oder **Neuer Lagerort** das passende Formular.

Die Artikel- und Lagerortauswahl beim Wareneingang sowie der Lagerortfilter folgen der deutschen Namensreihenfolge. Bei gleichem Namen entscheidet die ID. Ein vollständiger Neuabruf übernimmt neue Namen und neu angelegte Stammdaten.

Unter **Projektlager → Bestand je Lagerort** öffnet **Lagerort umbenennen** die Auswahl aller vorhandenen Lagerorte, auch solcher ohne Bestand. Wähle den Ort, korrigiere den Namen und bestätige mit **Namen speichern**. Desk zeigt den neuen Namen in Bestandslisten, Reservierungen, Lagerbewegungen und CSV-Dateien. Die bisherigen Mengen und Buchungen bleiben dem Ort zugeordnet. Ist der Name bereits vergeben, korrigiere die Eingabe am Feld **Neuer Name**.

Bei einem Änderungskonflikt zeigt Desk den gespeicherten Namen und lässt deinen Entwurf im Feld stehen. Mit **Aktuellen Namen übernehmen** legst du den angezeigten Namen als neuen Ausgangsstand fest. Erst **Namen speichern** versucht die Änderung erneut. Mit **Schließen** oder Escape brichst du die Bearbeitung ab.

### Offene Ausgaben ab Einsatzende finden

In der **Übersicht** zählt **Offene Ausgaben ab Einsatzende** Reservierungen projektübergreifend, sobald ihr Einsatz beendet und mindestens ein Gerät noch ausgegeben ist. Auch freigegebene Reservierungen bleiben sichtbar. Wähle die Kennzahl, um **Offene Ausgaben** im **Projektlager** mit aktivem Filter **Nur ab Einsatzende** zu öffnen. Nach einer Teilrückgabe gehört die Reservierung weiter zur Zahl, bis alle Geräte zurück sind.

Im **Projektlager** zeigt **Offene Ausgaben** den Hinweis **Einsatzende erreicht**, sobald der geplante Zeitraum einer noch offenen Geräteausgabe endet. Das gilt auch bei abgesagten Projekten. Wenn du das Projektlager über die Seitenleiste öffnest, aktiviere **Nur ab Einsatzende** in der Liste. Der Filter wirkt gemeinsam mit Projekt, Lagerort und Artikel. Die Liste aktualisiert sich beim Erreichen des Einsatzendes und bei der Rückkehr zum Tab.

Die Zeile zeigt die noch ausgegebene Menge. Wähle **Rückgabe erfassen**, um das Buchungsformular zu öffnen. Für einen neuen Entwurf übernimmt Desk die passende Reservierung. Bei einem offenen Sendeversuch zeigt Desk dessen ursprüngliche Angaben.

### Ist-Kosten filtern

Die **Übersicht** lädt für **Kosten ohne Zuordnung** nur die Anzahl. Bei einem Fehler kannst du **Kostenanzahl erneut laden** wählen. Die Belege werden erst geladen, wenn du **Ist-Kosten** oder das **Controlling** eines Projekts öffnest. Bei einem Fehler hilft **Ist-Kosten erneut laden**. In der globalen Liste können bereits geladene Belege als veraltet angezeigt werden. Währenddessen sind Blättern und das Speichern von Zuordnungen direkt in der Liste gesperrt. Im Controlling lädt Desk Planwerte und Belege getrennt. Die Browseransichten Kalkulation und Controlling berechnen die Projektbeträge in ganzen Cent. Das gilt auch für die Abweichung und die Summe der gefilterten Belege einschließlich Gutschriften. Bereits vollständig geladene Planwerte bleiben bei einem erneuten Abruf mit einem Hinweis sichtbar. Für die Abweichung müssen sowohl Planwerte als auch Belege aktuell sein. Bei einem Fehler im Planabruf wähle **Kalkulationspositionen erneut laden**. Der CSV-Download ist nach dem vollständigen Laden für eine Auswahl mit Treffern verfügbar.

Der REST-Endpunkt `GET /api/v1/projects/{id}/controlling` liefert aggregierte Centbeträge standardmäßig als JSON-Zahlen. Bei sehr großen Summen können dabei einzelne Cent verloren gehen. Verwende für einen centgenauen Abruf `GET /api/v1/projects/{id}/controlling?amount_format=exact`. In diesem Modus enthalten `planned_buy`, `planned_sell`, `actual` und `difference` die exakten ganzen Cent als Dezimalzeichenketten, etwa `"1234"` für 12,34 € oder `"-1"` für −0,01 €. Für weitere Berechnungen in JavaScript kannst du diese Werte mit `BigInt` einlesen.

In **Ist-Kosten** lassen sich Belege nach Referenz oder Bezeichnung suchen und zugleich nach Quelle und Projektzuordnung filtern. Wählst du unter **Zuordnung filtern** den Eintrag **Ohne Zuordnung** und weist einem Beleg ein Projekt zu, verschwindet er aus der gefilterten Liste. Die Filter bleiben gesetzt. Bei mehr als 50 Treffern blätterst du mit **Weiter** und **Zurück** durch die Liste. Die Seitensteuerung nennt den sichtbaren Bereich und die Trefferzahl. Beim Speichern einer Projektzuordnung aus einer Tabellenzeile sind die Seitentasten gesperrt. Eine Filteränderung zeigt wieder die erste Seite. **Filter zurücksetzen** zeigt wieder alle Belege. Die Spalte **Kostenstelle** zeigt den am Beleg gespeicherten Wert. Bei einem Beleg ohne Kostenstelle steht dort „–“. Eine manuelle Projektzuordnung ändert diesen Belegwert nicht.

Beim Speichern prüft Desk die Zuordnung gegen den Stand beim Öffnen der Projektauswahl. Bei einer Abweichung öffnet Desk **Zuordnung für … prüfen**. Der Hinweis nennt den Beleg, das gespeicherte Projekt oder **Ohne Zuordnung** und gegebenenfalls die Sperre der automatischen Zuordnung. Der Hinweis bleibt erreichbar, wenn der Beleg aus der gefilterten Tabelle fällt. Wähle dort anhand des aktuellen Stands ein Projekt oder schließe den Hinweis.

Entfernst du das Projekt eines Belegs bewusst, bleibt der Beleg beim wiederholten CSV-Import ohne Projekt. Belegdaten wie der Betrag können sich dabei aktualisieren. Die Importvorschau zeigt **Zuordnung bewusst aufgehoben**. Du kannst dem Beleg später wieder ein Projekt zuweisen.

Für den REST-Import übernimmt ein ausgelassenes `project_id` die bestehende Zuordnungsentscheidung und kann einen bisher ungeklärten Beleg über die Kostenstelle zuordnen. `project_id: null` hält den Beleg bewusst ohne Projekt. Eine angegebene Projekt-ID weist ihn diesem Projekt zu. Der Beleg zeigt eine bewusst leere Zuordnung als `auto_assignment_blocked: true`.

Bei `PATCH /api/v1/costs/{id}` kannst du unter `expected_assignment` die zuvor gelesenen Werte für `project_id` und `auto_assignment_blocked` übergeben. Weicht einer der beiden Werte ab, antwortet Desk mit HTTP 409, dem Fehlercode `cost_assignment_conflict` und der gespeicherten Zuordnung in `current_assignment`. Bei bestätigter Basis speichert Desk die gewünschte Zuordnung. Ohne `expected_assignment` setzt der Aufruf die gewünschte Zuordnung direkt.

Die Datenbankmigration `016_cost_assignment_override.sql` erhält die gespeicherten Zuordnungen und Beträge. Bei Altbelegen ohne Projekt kann die automatische Zuordnung weiterhin greifen.

### Kosten einzeln erfassen

Unter **Ist-Kosten → Kosten einzeln erfassen** kannst du neue manuelle Belege mit oder ohne Projekt anlegen. Bei gleicher Referenz und Zuordnung gilt dieselbe Bestätigung wie im Projekt, auch wenn beide Eingaben ohne Zuordnung sind. Weichen Bezeichnung oder Betrag ab, zeigt Desk die bisherigen und die eingegebenen Werte. **Beleg korrigieren** übernimmt die Änderung. Bei **Abbrechen** bleiben Beleg und Eingaben erhalten. Bei abweichender Zuordnung bleiben die Eingaben stehen und Desk meldet einen Konflikt. Für eine bewusste Umbuchung nutze **Projektzuordnung** in der Zeile des vorhandenen Belegs.

### Kosten aus CSV übernehmen

Öffne unter **Ist-Kosten** den Bereich **Kosten aus CSV übernehmen**. **CSV prüfen** zeigt bei bis zu 500 gültigen Zeilen neue und wiederkehrende Belege, die voraussichtliche Projektzuordnung und Fehler mit Zeile und Feld. Bei größeren Importen bleibt die Prüfung der gespeicherten Belege und Projekte ausstehend. Teile die CSV auf und prüfe sie erneut. Du kannst die Vorschau abbrechen und die Eingabe korrigieren. Erst die Bestätigung übernimmt die gültigen Zeilen und berücksichtigt die aktuelle Projektzuordnung. Pro Zeile sind `reference`, `name` und der Nettobetrag in `amount` erforderlich. `cost_center` ist optional. Verwende eine stabile Referenz je Belegzeile. Der Import erkennt die Kombination aus Quelle und Referenz wieder und zeigt fehlende Projektzuordnungen unter Ist-Kosten.

Beim Bestätigen prüft Desk jeden gültigen Beleg gegen den Stand der Vorschau. Haben sich Bezeichnung, Nettobetrag oder Kostenstelle geändert oder wurde der Beleg inzwischen angelegt, bleibt der gesamte Import unverändert. **Import erneut prüfen** zeigt die CSV-Zeile und stellt die gespeicherten den vorgeschlagenen Werten gegenüber. Der CSV-Inhalt bleibt erhalten. Wähle **CSV erneut prüfen**, vergleiche die aktuellen Werte und bestätige anschließend die neue Vorschau.

`POST /api/v1/costs/import/preview` liest vorhandene Belege für bis zu 500 Kombinationen aus `source` und `reference` in `entries`. Die Antwort enthält die gefundenen Belege in HTTP 200. Für eine Übernahme mit geprüftem Ausgangsstand verwendet Desk `POST /api/v1/costs/import/checked`. Jede Zeile enthält `expected_document` mit `name`, `cents` und `cost_center` aus dem gelesenen Beleg oder `null` für einen neuen Beleg. Bei einer Abweichung liefert die API HTTP 409 mit `cost_import_conflict`, Belegquelle, Referenz und `current_document`. Beide Aufrufe erfordern eine Browsersitzung oder ein Schreib-Token. `POST /api/v1/costs` bleibt für Importe ohne Vorschau verfügbar.

## Haben

Für Angebote und Kontakte setzt du `HABEN_URL` und `HABEN_TOKEN` auf dem Desk-Server. Angebote benötigen Leserechte für Angebote. Für Kontakte stehen die benötigten Rechte, der erste Import, das Verknüpfen und die Wiederholung nach Fehlern im [Kontaktabgleich zwischen Desk und Haben](haben-kontaktabgleich.md).

Im Projektüberblick unter **Auftrag und Abrechnung → Haben-Angebot** gehört die gespeicherte Angebots-ID zu der Adresse, an der sie verknüpft wurde. Meldet **Angebot abgleichen** am Formular, dass das Angebot zu einer anderen Haben-Adresse gehört, bitte die Administration, die ursprüngliche Verbindung wiederherzustellen. Gleiche es anschließend erneut ab. Meldet Desk eine nicht eindeutig gespeicherte Herkunft, kläre die Angebotszuordnung zuerst mit der Administration. Ein Tokenwechsel unter derselben Adresse lässt die Zuordnung bestehen.

Um bewusst ein anderes Angebot zu verknüpfen, prüfe es in der konfigurierten Haben-Instanz. Trage unter **Auftrag und Abrechnung → Haben-Angebot** dessen andere ID ein und wähle **Angebot abgleichen**.

Wenn Desk meldet, dass sich eine Angebots- oder Rechnungsreferenz während des Abgleichs geändert hat, bricht es den Abgleich ab und erhält die gespeicherten Referenzen. Lade das Projekt neu, prüfe die Referenzen und starte den Abgleich bei Bedarf erneut. Über `POST /api/v1/projects/{id}/haben-offer` erkennst du diesen Konflikt an HTTP 409 und `haben_offer_reference_conflict`. Liefert Haben keine Rechnungsnummer, behält Desk die gespeicherte Rechnungsreferenz.

Unter **Ressourcen & Kalkulation → Angebotspositionen exportieren** kannst du die Verkaufspositionen als CSV herunterladen oder einen Angebotsentwurf in Haben anlegen. Für den Entwurf muss der Projektkontakt bereits mit einem Haben-Kunden verknüpft sein. Prüfe den Kunden sowie Einheit und Steuersatz jeder Position. **Entwurf in Haben anlegen** übergibt die bestätigten Verkaufspositionen und verknüpft die passende Angebots-ID. Der Projektstatus bleibt dabei gleich. Festschreiben, Versand und Abrechnung erfolgen in Haben. [Haben-API für Angebotsentwürfe](https://haben.app/api.html#angebotsentw%C3%BCrfe)

Die Administration legt ein Token mit `angebote:entwuerfe` an. Es enthält `angebote:lesen`. Setze auf dem Desk-Server `HABEN_OFFER_TAX_ORIGIN` auf die bestätigte Haben-Basisadresse und `HABEN_OFFER_TAX_TREATMENT` passend zu deren Firmeneinstellung auf `regulaer` oder `kleinunternehmer`. Bei Kleinunternehmern ist je Position nur 0 % zulässig. Desk prüft vor der Übergabe den OpenAPI-Vertrag der konfigurierten Instanz. Der unterstützte Vertrag ist in Haben v0.16.1 enthalten. Die CSV-Vorschau funktioniert auch bei deaktiviertem Schreibzugriff.

Wenn die Antwort ausbleibt, zeigt die Vorschau weiterhin die bestätigten Positionen. Prüfe zuerst in Haben, ob der Entwurf vorhanden ist. **Übergabe erneut versuchen** sendet dieselben Angaben an dieselbe Haben-Adresse. Dazu müssen die bestätigte Steuerbehandlung und der Projektkontakt weiterhin übereinstimmen. Das Projekt darf noch keine Angebotsreferenz haben. Ein gelöschter Entwurf kann bei der Wiederholung neu angelegt werden, solange Desk seine ID noch nicht kennt. Für eine bekannte ID fragt **Haben-Stand prüfen** das vorhandene Angebot lesend ab. Bei abweichenden Angebotsdaten oder geänderter Projektzuordnung öffne das Angebot zur Kontrolle und verknüpfe es bei Bedarf bewusst unter **Haben-Angebot** im Projektüberblick.

Fehlen die Haben-Adresse oder der Token oder ist inzwischen eine andere Haben-Adresse eingetragen, bleiben der gespeicherte Übergabestand und die bestätigten Positionen in der Vorschau sichtbar. Wenn die ursprüngliche Verbindung wieder eingerichtet ist, öffne die Vorschau erneut, um die Übergabe abzugleichen.

Für den ersten und jeden weiteren Schreibversuch muss die Haben-Adresse der Kundenverknüpfung zur Übergabe passen. Beim Statusabgleich einer Angebots-ID aus einer gespeicherten Übergabe prüft Desk auch im Projektüberblick deren ursprüngliche Haben-Adresse.

### Gebuchte Ist-Kosten prüfen

Setze auf dem Desk-Server `HABEN_URL` auf die Haben-Basisadresse und `HABEN_COSTS_TOKEN` auf einen eigenen Haben-Token mit dem Recht `ist-kosten:lesen`. Wähle unter `HABEN_COSTS_DIMENSION` die Kostenstellendimension deiner Desk-Projekte, `kost1` oder `kost2`. Der Abruf setzt eine Haben-Version mit dem [Ist-Kosten-Endpunkt](https://haben.app/api-leistungen.html#gebuchte-ist-kosten) voraus. In Haben v0.19.1 ist der Endpunkt noch nicht enthalten.

Unter **Einstellungen → Integrationen → Haben-Ist-Kosten-Zugriff prüfen** kann die Administration den separaten Ist-Kosten-Zugang prüfen. Desk zeigt die geprüfte Haben-Adresse und die konfigurierte Kostenstellendimension. Der Test liest höchstens eine Kostenzeile, blendet deren Inhalt aus und speichert keine Vorschau. Die Zuordnung zu konkreten Projekten prüfst du in der Importvorschau.

Öffne als Desk-Administrator **Ist-Kosten → Haben-Ist-Kosten abrufen**. Wähle den ersten und letzten Buchungstag, lade die Vorschau und prüfe Beträge, Kostenstellen und Projektvorschläge. Öffne eine **Zeile**, um ihren Beleg- und Buchungsbezug zu sehen. Mit **Geprüfte Zeilen übernehmen** speicherst du die geprüften Buchungszeilen. Wenn sich der Stand geändert hat, lade die Vorschau erneut. **Buchungsdetails** zeigt bei übernommenen Zeilen den Buchungstag, die beiden Kostenstellen und die Bezüge zu Beleg, Gegenbuchung oder Ersatzbeleg.

Mit einer Desk-Administratorsitzung liefert `POST /api/v1/integrations/haben/costs/preview` die gebuchten Aufwandszeilen. Sende den Zeitraum als JSON, etwa `{"from":"2026-01-01","to":"2026-01-31"}`. Beide Tage sind eingeschlossen. Die Vorschau zeigt bis zu 500 Zeilen mit Betrag in Cent, Buchungstag, Beleg- und Stornobezug sowie der vorgesehenen Projektzuordnung. Wähle bei mehr Zeilen einen kürzeren Zeitraum. Die Vorschau speichert keine Kosten.

Bestätige die Vorschau, wenn sie eine `revision` enthält. Sende denselben Zeitraum und die erhaltene Revision an `POST /api/v1/integrations/haben/costs/confirm`, etwa `{"from":"2026-01-01","to":"2026-01-31","revision":"<Wert aus der Vorschau>"}`. Verwende für beide POST-Anfragen dieselbe Administratorsitzung und einen `Origin`-Header mit dem konfigurierten `DESK_ORIGIN`. Browser senden den Header automatisch. Wenn Desk HTTP 409 wegen eines geänderten Stands meldet, lade eine neue Vorschau. Die Antwort `imported` zählt die neu übernommenen Zeilen.

Für einen einzelnen Buchungstag trägst du in beide Datumsfelder dasselbe Datum ein. Desk zeigt beim Laden die Zahl der gelesenen Zeilen. Prüfe den Tag seitenweise mit **Weiter** und **Zurück**. Die Bestätigung prüft den gesamten Tag erneut und übernimmt die Buchungen gemeinsam. Bei einem vorübergehenden Verbindungsfehler kannst du **Übernahme fortsetzen** wählen, sobald Desk die Aktion anbietet. Öffnest du den Dialog in derselben Administratorsitzung erneut, zeigt Desk den Stand der Bestätigungsprüfung oder das Ergebnis des abgeschlossenen Abrufs. Beide Zustände sind bis 15 Minuten nach dem ursprünglichen Start abrufbar. Beim Abschluss siehst du den Buchungstag und die Zahl der neu übernommenen Zeilen. **Neuen Abruf beginnen** öffnet die Datumsfelder für einen neuen Import. Falls die Statusabfrage fehlschlägt, wähle **Status erneut laden**. Ist die Vorschau abgelaufen oder hat sich der Buchungstag geändert, lade eine neue Vorschau. Die Vorschau gilt 15 Minuten ab Start und unterstützt höchstens 1.500 Zeilen. Für mehrere Buchungstage gilt weiterhin die Grenze von 500 Zeilen.

Der schrittweise Tagesabruf ist auch über `POST /api/v1/integrations/haben/costs/day` verfügbar. Verwende für alle Schritte dieselbe Administratorsitzung und denselben `Origin`-Header.

1. Starte mit `{"action":"start","day":"2026-01-31"}`. Desk liefert die Vorgangs-ID `id`. Pro Sitzung bleibt ein Vorgang 15 Minuten ab Start gültig. Ein neuer Start ersetzt den bisherigen Vorgang der Sitzung.
2. Sende `{"action":"advance","id":"<Vorgangs-ID>"}`, solange die Antwort `phase: prepare` meldet. Pro Schritt liest Desk bis zu 100 Haben-Zeilen. Ein Seitenabruf hat eine Frist von zwölf Sekunden. Bei einem vorübergehenden Abruffehler kannst du `advance` mit derselben Vorgangs-ID wiederholen. `count` zeigt die eingelesenen Zeilen. Bei `phase: ready` ist die erste Vorschauseite verfügbar. Weitere Seiten liefert `{"action":"preview","id":"<Vorgangs-ID>","offset":100}` mit entsprechendem Offset. Steht ein Hinweis in `blockedReason`, kläre zuerst den angezeigten Konflikt.
3. Prüfe die Zeilen in `rows` über alle Vorschauseiten und beginne danach die Übernahme mit `{"action":"confirm","id":"<Vorgangs-ID>"}`. Sende bei `phase: verify` weiter `advance`. Desk liest den Tag ab dem Anfang, prüft die Vorschau erneut und verbucht die Kosten gemeinsam. Bei `phase: done` zählt `imported` die neu übernommenen Zeilen. Wenn HTTP 409 einen geänderten oder abgelaufenen Vorgang meldet, starte eine neue Vorschau.

Dieser API-Weg unterstützt höchstens 1.500 Zeilen pro Buchungstag. Größere Tage meldet Desk mit HTTP 400. Bei einem Konflikt schreibt Desk keine Teilbeträge. Haben liefert beim Abruf keine Momentaufnahme. Wird während der Bestätigungsprüfung eine rückdatierte Zeile vor dem bereits gelesenen Cursor eingefügt, erfasst sie erst der nächste vollständige Abruf. Bereits gespeicherte Zeilen werden über ihren Haben-Ursprung und ihre Zeilen-ID erkannt.

Bei einer Zeitraumvorschau ohne `revision` erklärt `blockedReason`, warum Desk die Zeilen nicht übernehmen kann. Wer bereits Haben-CSV-Kosten gespeichert hat, führt den CSV-Weg bis zu einer gesondert geprüften Umstellung weiter. Nach der ersten API-Übernahme hält Desk weitere Haben-CSV-Übernahmen an, damit derselbe Aufwand nicht zweimal in den Saldo eingeht.

Gegenbuchungen folgen der ursprünglichen Projektzuordnung. Wenn die Originalbuchung fehlt, prüfe und übernimm zuerst den ursprünglichen Zeitraum oder einen Zeitraum mit beiden Buchungen. Ist die Zuordnung mehrdeutig, bleibt der gesamte Abruf ungebucht. Mit `GET /api/v1/integrations/haben/costs/{id}` liest du die gespeicherten Haben-Buchungsdaten. Verwende die Desk-Kosten-ID aus `GET /api/v1/costs`. Habens gebuchter Projektaufwand kann auch Abschreibungen enthalten. Er kann deshalb vom geplanten Einkauf abweichen.

Als angemeldetes Desk-Mitglied oder als Administrator kannst du bereits verbuchten Aufwand und seine Gegenbuchung unter **Ist-Kosten** gemeinsam zuordnen. Öffne **Gemeinsam zuordnen** an einer der beiden Buchungen. Der Dialog enthält alle Zeilen der Teilgruppe, auch wenn sie in der Liste ausgefiltert sind. Wähle ein Projekt und bestätige mit **Zuordnung speichern**. Mit **Ohne Projekt** löst du die Gruppe bewusst von ihrer bisherigen Zuordnung. Desk speichert alle Zeilen mit gesperrter automatischer Zuordnung. Bei geändertem Stand wähle **Gruppe erneut laden** und prüfe die Zeilen vor der nächsten Bestätigung. Desk sperrt unvollständige, mehrdeutige oder verkettete Buchungsgruppen. Der Ablauf verwendet die gespeicherten Desk-Daten und funktioniert bei abgeschalteter Haben-Verbindung.

Wende beim Update die regulären Migrationen an. `028_haben_cost_entries.sql` ergänzt die gespeicherten Buchungsbezüge. `029_haben_cost_day_previews.sql` legt die Tabelle für den schrittweisen Tagesabruf an. Bestehende Ist-Kosten bleiben erhalten.

## Zammad

`ZAMMAD_URL`, `ZAMMAD_TOKEN` und die Ticketgruppe `ZAMMAD_GROUP` setzen. Der Zammad-Zugang benötigt für die Gruppe die passenden Agentenrechte. Desk verwendet das Ticket für den Nachrichtenverlauf und die Übergabe ausgehender Antworten. Der Versand bleibt in Zammad nachvollziehbar. Ausgehende PDF-Anhänge sind bis 5 MB möglich. Ohne Zammad sind Kommunikationslink und Notiz im Projekt verfügbar.

Desk prüft die Anmeldung bei Zammad vor dem Anlageversuch. Schlägt die Prüfung fehl, bleiben die Angaben im Dialog. Lass den Zugang prüfen und wähle danach erneut **Ticket anlegen**.

Wenn Desk nach dem Anlageversuch bei Zammad keine eindeutige Antwort erhält, zeigt es **Ticketanlage ungeklärt**. Prüfe in der ursprünglichen Zammad-Instanz, ob ein Ticket angelegt wurde. Findest du es, trage unter **Ticket verknüpfen** die ID aus seiner Adresse ein. Desk prüft den Vorgangsbezug in den Ticket-Eigenschaften und in der internen Erstnotiz. Das Agenten-Token muss beides lesen dürfen. Hat Zammad die Notiz beim Zusammenführen auf ein anderes Ticket verschoben, fehlt dem Ziel der zugehörige Vorgangsbezug in seinen Ticket-Eigenschaften. Desk lehnt diese Verknüpfung ab. Bleibt die Suche leer, etwa wegen fehlender Rechte oder verzögerter Indexierung, bleibt die Anlage in Desk gesperrt. Du kannst im Projekt weiterarbeiten und einen **externen Vorgang** hinterlegen. [Interne Artikel in Zammad](https://docs.zammad.org/en/latest/api/ticket/articles.html#list-articles-by-ticket)

Meldet Desk, dass Zammad die Kunden-E-Mail abgelehnt hat, korrigiere die Adresse im Dialog und wähle erneut **Ticket anlegen**. Konnte Desk den Stand der Ticketanlage nicht abrufen, wähle **Stand erneut laden**.

API-Clients lesen den Stand unter `GET /api/v1/projects/{id}/zammad/ticket-creation`. Bei `pending` prüfen sie das Ticket in Zammad und verwenden `POST /api/v1/projects/{id}/zammad/link` mit dessen `id` und der angezeigten `revision` als `creation_revision`. Bei `different-origin` muss zuerst die ursprüngliche Verbindung wiederhergestellt werden. Beim Verknüpfen ohne offenen Vorgang kann `expected_unlinked: true` verhindern, dass eine inzwischen gespeicherte Zuordnung ersetzt wird.

Unter **Kommunikation** steht der Ticketkopf mit Betreff und Nummer mittig über dem Verlauf. In **Ticketdetails** kannst du das Ticket in Zammad öffnen und die Projektzuordnung verwalten. Der Verlauf zeigt eingehende E-Mails rechts und ausgehende links. Die Aktionen stehen unter dem jeweiligen Beitrag. Interne Notizen sind beschriftet und haben einen schraffierten Rand. Wenn Desk die Art des Eintrags nicht erkennen kann, steht dort **Art unbekannt**.

In ausreichend breiten und hohen Fenstern scrollen Verlauf und Sendeversuche unter **Ticketaktivität** unabhängig vom Notizeditor und der Detailspalte. Du kannst den Bereich per Tab fokussieren und mit der Tastatur scrollen. In schmalen oder niedrigen Fenstern scrollt die ganze Seite. Notizeditor und Details stehen dann unter der Ticketaktivität.

Wähle im Verlauf den Dateinamen mit Download-Symbol, um den Anhang zu speichern. Desk lädt die Datei mit der bestehenden Zammad-Verbindung. Lade- und Fehlermeldungen stehen am Anhang. Liefert Zammad für einen Anhang keine gültige Anhang-ID, zeigt Desk den Dateinamen ohne Downloadaktion.

Unter dem Verlauf ist zunächst **Interne Notiz** geöffnet. Beim Antworten oder Weiterleiten erscheint der E-Mail-Editor an dieser Stelle. Wenn du ihn schließt oder die E-Mail erfolgreich sendest, erscheint der bisherige Notizentwurf wieder. **In Notiz zitieren** fügt einen Auszug aus dem gewählten Beitrag in den Entwurf ein. **Notiz hinzufügen** speichert ihn intern in Zammad. Dafür braucht Desk ein Zammad-Agenten-Token mit Zugriff auf die Ticketgruppe. Desk prüft den Agentenzugriff, bevor es den Notiztext übergibt. [Zammad-Berechtigung für Ticket-Erwähnungen](https://docs.zammad.org/en/latest/api/ticket/mentions.html#list)

Bei ein- und ausgehenden E-Mails übernimmt **Text weiterleiten** den Nachrichtentext in einen neuen E-Mail-Entwurf. Die Empfängeradresse trägst du selbst ein. Bei Bedarf fügst du dem Entwurf ein PDF hinzu.

Bei einer externen eingehenden E-Mail mit gültiger Nachrichtenkennung und eindeutiger Adresse öffnet **Antworten** den Editor. Desk verwendet Reply-To, wenn das Feld einen Wert enthält. Andernfalls prüft Desk die Absenderadresse. Bei einer ungültigen oder mehrdeutigen Adresse bleibt die Nachricht lesbar. Der Editor zeigt den Empfänger und den bearbeitbaren Entwurfsbetreff. Den tatsächlichen Versandbetreff formatiert Zammad nach seiner Konfiguration. Zum eigenständigen Versand öffnest du **Antwort schreiben** und trägst den Empfänger ein.

Bei einem unklaren Versand wählst du unter **Kommunikation → Sendeversuche** beim gespeicherten Sendeversuch **Prüfen**. **Erneut senden** zeigt den Betreff zur Bestätigung. Desk sucht vor einer erneuten Sendung nach der Referenz des Versuchs im Ticketverlauf. Bleibt der Ausgang unklar oder wird der Versuch abgelehnt, steht die Meldung im Dialog. Nach **Schließen** kannst du einen weiteren Versuch ausdrücklich bestätigen.

Wenn Zammad den Verlauf vorübergehend nicht liefert, zeigt Desk die Fehlermeldung und die gespeicherten **Sendeversuche** der aktuellen Ticketzuordnung. Der sichtbare Status bleibt der zuletzt in Desk gespeicherte Stand. Wähle **Verlauf aktualisieren** für einen neuen Abruf. Bei diesem externen Fehler liefert `GET /api/v1/projects/{id}/zammad` weiterhin HTTP 502. `zammad_history_unavailable` enthält `revision` und `outgoing`, die begrenzte Liste lokaler Versuche ohne Nachrichtentexte und Anhänge.

Solange Desk auf Klarheit über den Sendeversuch wartet, bleiben die übermittelten Angaben im geöffneten Editor gesperrt. Wenn nach einem Verbindungsabbruch noch kein Versuch in der Liste steht, wählst du im Editor **Sendeversuch prüfen**. Findet Desk zu diesem Entwurf keinen gespeicherten Versuch, kannst du ihn über **Mit denselben Angaben fortfahren** unverändert erneut übermitteln. Nach einer bestätigten Ablehnung lässt sich über **Neuen Entwurf beginnen** eine bearbeitbare Nachricht vorbereiten. Hat sich die Antwortadresse geändert, lade den Verlauf neu und bestätige die aktualisierte Adresse über **Adresse … übernehmen**. Der Entwurf bleibt dabei erhalten.

Wende die Migrationen `008_zammad_reply.sql` und `009_zammad_internal_notes.sql` vor dem Start an, wie unter [Betrieb](#betrieb) beschrieben. Desk speichert bei artikelbezogenen Sendeversuchen die Nachrichtenkennung. Versuche für interne Notizen liegen in einer eigenen Tabelle. Ein älterer Desk-Stand zeigt diese Versuche nicht an. Lass bei offenen Notizversuchen im älteren Stand die Ticketverknüpfung bestehen, damit du sie nach der Rückkehr zum neuen Stand prüfen kannst.

Nach der Einrichtung oder einem Tokenwechsel in den administrativen Einstellungen unter „Integrationen“ die interne ID eines vorhandenen Zammad-Testtickets eintragen und „Zammad-Verbindung prüfen“ wählen. Die interne ID steht im Zammad-Ticketlink und kann von der sichtbaren Ticketnummer abweichen. Desk prüft den Lesezugriff auf das Ticket und seinen Verlauf. [Zammad-Ticket-API](https://docs.zammad.org/en/latest/api/ticket/index.html#show)

Unter **Kommunikation → Ticketdetails** kannst du die Ticketverknüpfung lösen, solange Desk für dieses Ticket noch keinen E-Mail- oder Notizversuch gespeichert hat. Wähle **Ticketverknüpfung lösen** und prüfe die im Dialog angezeigte Ticketnummer. Ticket und Verlauf bleiben in Zammad erhalten. Desk behält den Vorgangslink und die Kommunikationsnotiz des Projekts. Danach kannst du wieder ein Ticket verknüpfen. Sobald ein Versuch gespeichert ist, antwortet die REST-API beim Lösen oder Wechseln der Verknüpfung mit HTTP 409.

Bei einem verknüpften Ticket filtert **Ticketverlauf durchsuchen** die bereits geladenen Nachrichten nach Betreff, Nachrichtentext, sichtbarem Absender und sichtbaren Dateinamen von Anhängen. Bei Treffern zeigt Desk, wie viele der geladenen Nachrichten passen. Ein vorhandener Antwortentwurf bleibt beim Suchen erhalten.

Desk bindet jedes Ticket an die Zammad-Basisadresse, unter der es verknüpft wurde. Ändert sich die Adresse, bleiben die numerische Ticket-ID, lokale Sendeversuche und der externe Vorgangsverweis sichtbar. Verlauf, Dateiaktionen und Versand sind bis zur Wiederherstellung der passenden Adresse gesperrt. Ein Tokenwechsel unter derselben Adresse lässt die Zuordnung bestehen. Hat sich die Verknüpfung seit dem Öffnen in einem anderen Tab geändert, lade die Projektseite neu.

API-Clients lesen `ticket.revision` aus dem Kommunikationsverlauf und übermitteln den Wert für Downloads, E-Mails, interne Notizen und den Abgleich von Sendeversuchen als `revision`. Für das lokale Lösen übermitteln sie `zammad_ticket_revision` aus dem Projekt als `revision`. Dieser Wert ist auch bei fehlender Konfiguration, abweichender Adresse oder unbestätigter Zuordnung abrufbar. Mit jeder neuen Zuordnung ändert sich der Wert, auch wenn die Ticket-ID gleich bleibt.

## Betrieb

- Je nach Ticketbetrieb stehen drei Installationswege zur Auswahl. [Installationsplan mit und ohne Zammad](installation.md)
- Für den Start aus dem Quellcheckout `bun run build`, `bun run migrate` und `bun run start` ausführen. Beim Docker-Image die Migration vor dem Dienststart über einen einmaligen Container aus dem neuen Image ausführen. Verwende dafür `bun scripts/migrate.ts`, dieselbe `DATABASE_URL` und denselben Netzwerkzugang zu PostgreSQL wie für den Dienst.
- `DESK_ORIGIN` auf die externe HTTPS-Adresse setzen und `DESK_AUTH_SECRET` dauerhaft im Anwendungsprozess beziehungsweise im Docker-Dienst bereitstellen. Den Dienst hinter einem HTTPS-Reverse-Proxy betreiben. Für eine Demo eine separate Datenbank mit dem Suffix `_demo` verwenden.
- Die Administration findet **Team**, **API-Zugriff** und **Integrationen** in den Einstellungen. Am Smartphone öffnet die Bereichsliste eine eigene Ansicht mit dem Link **Zurück zu Einstellungen**. Die Adresse eines geöffneten Bereichs lässt sich direkt weitergeben. Wenn die Tokenliste nicht geladen werden konnte, starte unter **API-Zugriff** mit **Erneut laden** einen neuen Abruf. Der API-Vertrag ist unter `/api/v1/openapi.json` verfügbar. Schreibende Tickets, Kontakte und andere Vorgänge laufen über die jeweils eingerichteten Serverzugänge.
- `POST /api/v1/projects/{id}/reservations/confirm` bucht bis zu 50 ausgewählte Vormerkungen mit der jeweiligen `period_revision` aus `GET /api/v1/reservations` als gemeinsamen Vorgang. Die Anfrage enthält `reservations` als Liste aus `id` und `revision`. Die Antwort unterscheidet `confirmed` und `already_firm`. Bei einem Zeilenkonflikt liefert HTTP 409 `code: reservation_batch_conflict` zusammen mit `reservation_id` aus der Auswahl und `reason`. Bei einem ungeeigneten Projektstatus oder einem Schlüsselkonflikt fehlen Zeilen-ID und Grund. Verwende nach einer unklaren Antwort dasselbe Konto und denselben optionalen `Idempotency-Key`. Bei unveränderter Projekt-ID und Auswahl bestätigt Desk die ursprüngliche Antwort. Browser verwenden zusätzlich `Desk-Expected-Account`, damit ein inzwischen gewechseltes Konto die Bestätigung nicht ausführt.
- Bei `POST /api/v1/contacts`, `POST /api/v1/projects`, `POST /api/v1/movements`, `POST /api/v1/movements/{id}/corrections`, `POST /api/v1/tasks` und `POST /api/v1/reservations` kann ein optionaler `Idempotency-Key` übermittelt werden. Bei unklarer Antwort denselben Schlüssel und dieselben Angaben vom selben Konto erneut an denselben Endpunkt senden. Desk gibt die ursprüngliche Antwort mit HTTP 201 zurück. Bei Kontakten, Projekten und Karten enthält sie auch nach späteren Änderungen die ursprünglich gespeicherten Angaben und dieselbe ID. Andere gültige Angaben zum selben Schlüssel ergeben HTTP 409, wenn sie sich nach der Normalisierung unterscheiden. Ein ungültiger Request-Body ergibt HTTP 400. Bei Vormerkungen gelten Zeitangaben mit verschiedenen UTC-Offsets als gleich, wenn sie denselben Zeitpunkt bezeichnen. Für einen neuen Vorgang einen neuen Schlüssel verwenden. Ohne Schlüssel behandelt Desk jeden Aufruf als eigenen Vorgang.
- Bei `POST /api/v1/contacts`, `POST /api/v1/projects` und `POST /api/v1/tasks` kann `Desk-Expected-Account` die erwartete Konto-ID enthalten. Stimmt das Konto nicht überein, verweigert Desk die Anlage mit HTTP 403 vor dem Schreiben. Das Kontaktformular, das Projektformular und die Kanban-Schnellerfassung verwenden diese Prüfung bei einem Kontowechsel in einem anderen Tab. Diese Prüfung ist auch für **Ausgabe, Rückgabe oder Verbrauch** im Projektlager aktiv. Der optionale Kontokopf wird dafür an `POST /api/v1/movements` gesendet.
- Bei offener Projektanlage, Kartenanlage, Lagerbuchung oder Vormerkung behält die Oberfläche den Vorgang im Browser-Tab über das Neuladen hinweg. Bei unklarer Antwort im selben Formular **Letzten Vorgang erneut senden** wählen. Bei bestätigter Anlage aus der Projektliste wechselt Desk zum Projekt. Kann Desk dessen Daten nicht laden, rufe die Ansicht mit **Ansicht aktualisieren** erneut ab. Bei der Anlage aus dem Kontaktdetail bleibt der Kontakt geöffnet. [Hinweise zur Aktualisierung](#ein-auftrag) Bei Vormerkungen bleiben die ursprünglich bestätigten Zeitpunkte auch nach einem Wechsel der Browser-Zeitzone erhalten. **Neuen Vorgang beginnen** startet einen separaten Vorgang.
- Meldet das Projektformular einen Kontowechsel, lass das Formular geöffnet und melde dich im zweiten Tab desselben Browserprofils wieder mit dem ursprünglichen Konto an. Kehre zum Projektformular zurück. Nach einem abgelehnten ersten Speicherversuch kannst du dort die Angaben weiter bearbeiten und erneut speichern. War die Antwort auf einen vorherigen Speicherversuch unklar, wähle **Letzten Vorgang erneut senden**.
- Vor einem Update PostgreSQL sichern und die Wiederherstellung in einer getrennten Instanz prüfen. [PostgreSQL sichern und Wiederherstellung prüfen](sicherung.md)
- Für Desktop und Smartphone dieselbe HTTPS-Adresse verwenden.
- `curl -i http://127.0.0.1:3000/api/v1/ready` prüft die Bereitschaft ohne Anmeldung. Desk antwortet mit HTTP 200 und `{"ready":true}`, wenn PostgreSQL erreichbar ist und die protokollierten Migrationsnamen genau zum Build passen. Bei fehlenden oder zusätzlichen Einträgen, einem Datenbankfehler oder nach Ablauf des Zeitbudgets von zwei Sekunden lautet die Antwort HTTP 503 mit `{"ready":false}`. Fehlt `DATABASE_URL`, bricht der Start ab. Wende nötige Migrationen vor dem Dienststart an. Stelle für einen Wiederanlauf nach einem migrierten Update den früheren Build mit seiner passenden Vorab-Sicherung wieder her. Verwende bei Bedarf einen anderen Port. Die Prüfung ist unabhängig von Haben und Zammad. [Upgrade und Wiederanlauf](sicherung.md#upgrade-und-wiederanlauf-proben)
  Builds aus veröffentlichten Desk-Ständen bis einschließlich 0.3.0.0 prüfen, ob alle erwarteten Einträge vorhanden sind.
- Vor der ersten Veröffentlichung den vorgesehenen Stand mit dem [Prüfleitfaden zur Release-Abnahme](release-abnahme.md) protokollieren.

### Update für Lieferscheinreferenzen

Wende `011_delivery_reference.sql` vor dem Start mit dem unter [Betrieb](#betrieb) beschriebenen Migrationsbefehl an. Vorhandene Buchungen behalten ihre Daten und zeigen einen leeren Referenzwert. Beim API-Aufruf für einen Wareneingang ist `delivery_reference` optional. Desk entfernt äußere Leerzeichen und akzeptiert bis zu 160 Zeichen.

### Update für die Zammad-Ticketanlage

Wende `019_zammad_ticket_creations.sql` vor dem Start an. Bestehende Ticketverknüpfungen bleiben erhalten. Bei einem vorübergehenden Wechsel auf einen älteren Desk-Stand lege für Projekte mit ungeklärter Ticketanlage aus Desk keine neuen Tickets an. Der ältere Stand kann diese Sperre nicht anzeigen oder durchsetzen.

### Bestehende Zammad-Zuordnungen nach dem Update bestätigen

Nach `015_zammad_ticket_origin.sql` bleiben alte Ticket-IDs und Sendeversuche erhalten. Die damalige Zammad-Adresse fehlt in diesen Datensätzen. Bestätige eine alte Zuordnung nur, wenn du Projekt, numerische Ticket-ID und frühere Basisadresse anhand der damaligen Konfiguration und Ticketreferenz belegen kannst. Die heute konfigurierte Adresse und eine dort vorkommende Ticket-ID reichen dafür allein nicht aus.

Erstelle mit Shell- und Datenbankzugriff eine Vorschau für die ausgewählten Projekt-UUIDs. Prüfe jede Zeile gegen den Nachweis, bevor du die Vorschau übernimmst.

```bash
bun run zammad:confirm preview https://zammad.example.test 61e9e15a-3bfe-4123-aa3c-d457ec9fa249 > zammad-vorschau.json
bun run zammad:confirm apply < zammad-vorschau.json
```

In einer Docker-Compose-Installation verwende die Funktion `desk_compose` aus dem [passenden Installationsweg](installation.md) mit denselben Argumenten und der gleichen Umleitung.

```bash
desk_compose exec -T desk bun scripts/zammad-confirm.ts preview https://zammad.example.test 61e9e15a-3bfe-4123-aa3c-d457ec9fa249 > zammad-vorschau.json
desk_compose exec -T desk bun scripts/zammad-confirm.ts apply < zammad-vorschau.json
```

Bewahre die Vorschau wie andere Betriebsdaten auf.

Die Übernahme prüft Ticket-ID und Zuordnungsstand erneut. Eine geänderte oder widersprüchliche Zuordnung bricht die gesamte Übernahme ab. Eine bereits übernommene Vorschau kann erneut eingelesen werden. Der Befehl verändert nur die lokalen Zuordnungen und versendet keine Nachrichten. Für den Zugriff auf das Ticket muss später die bestätigte Basisadresse als `ZAMMAD_URL` eingerichtet sein.

### Update für Lagerkorrekturen

Wende `006_stock_corrections.sql` vor dem Start der neuen Version mit dem unter [Betrieb](#betrieb) beschriebenen Migrationsbefehl an. Vorhandene Lagerbewegungen bleiben erhalten. Sobald die Datenbank Korrekturbuchungen enthält, verwende mit dieser Datenbank eine Desk-Version mit Unterstützung für Lagerkorrekturen. Für einen Rückweg auf einen älteren Stand stelle eine Sicherung von vor der ersten Korrektur wieder her. Die Wiederherstellung setzt auch andere Änderungen seit der Sicherung zurück.

### Upgrade für den Bestandsabgleich

Wende `025_stock_counts.sql` vor dem Start mit dem unter [Betrieb](#betrieb) beschriebenen Migrationsbefehl an. Vorhandene Bestände, Bewegungen, Festreservierungen und Mindestwerte bleiben erhalten. Für einen Rückwechsel stelle die zugehörige Sicherung von vor der Migration wieder her. Dadurch gehen spätere Buchungen verloren.

### Update für Mindestbestände

Wende `024_stock_minimums.sql` vor dem Start mit dem unter [Betrieb](#betrieb) beschriebenen Migrationsbefehl an. Vorhandene Mengen, Reservierungen und Bewegungen bleiben erhalten. Für den Rückwechsel auf den früheren Build stelle die zugehörige Sicherung von vor der Migration wieder her.

### Update für Lagerumlagerungen

Wende `023_warehouse_transfers.sql` vor dem Start mit dem unter [Betrieb](#betrieb) beschriebenen Migrationsbefehl an. Vorhandene Buchungen und Bestände bleiben erhalten. Für den Rückwechsel auf den früheren Build stelle die zugehörige Sicherung von vor der Migration wieder her. Änderungen seit dieser Sicherung werden dadurch zurückgesetzt.

### Update auf Better Auth

Vor dem Update den bisherigen Desk-Dienst anhalten. PostgreSQL sichern und die Wiederherstellung in einer getrennten Instanz prüfen. Für den neuen Dienst `DESK_AUTH_SECRET` als dauerhaftes Secret setzen. Einen zufälligen Wert erzeugt `bun -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Rechte auf die Ausgabe beschränken. `DESK_ORIGIN` muss zur aufgerufenen Adresse passen.

Wende die Migrationen vor dem Start der neuen Version mit dem oben beschriebenen Befehl für deinen Installationsweg an. Die Migration `002_better_auth.sql` übernimmt vorhandene Passwort-Hashes und stellt Better Auth die Konten über `auth_users` bereit. Die UUIDs, Rollen, Zuordnungen und API-Tokens bleiben erhalten. Das Team meldet sich nach dem Update einmal neu an. Eine Sitzung läuft nach zwölf Stunden ab. Konten legt die Administration in Desk an. Die CLI verwendet im Quellcheckout `bun run admin` und im Runtime-Image `bun scripts/admin.ts`.

Beim Wechsel zwischen der früheren Anmeldung und Better Auth den laufenden Desk-Dienst anhalten. Wenn beide Anwendungsstände denselben Datenbankstand unterstützen, widerrufe die Sitzungen beider Versionen vor dem Start der Zielversion.

```sql
BEGIN;
DELETE FROM auth_sessions;
DELETE FROM sessions;
COMMIT;
```

Das Team meldet sich nach dem Wechsel neu an. Benötigt die Zielversion einen älteren Migrationsstand, stelle die zugehörige Vorab-Sicherung getrennt wieder her. Die Wiederherstellung setzt Geschäftsdaten auf den Sicherungszeitpunkt zurück. Leere vor dem Freigeben einer wiederhergestellten Datenbank die vorhandenen Desk-Sitzungstabellen. Vor Migration 002 ist das `sessions`. Nach Migration 002 sind es `sessions` und `auth_sessions`. [Wiederherstellung prüfen](sicherung.md#upgrade-und-wiederanlauf-proben)

### Eigenes Passwort ändern

Unter **Mein Konto → Passwort ändern** bestätigen Mitarbeitende und Administration ihr aktuelles Passwort und wählen ein anderes mit 12 bis 200 Zeichen. Der Wechsel ist nach der Erstanmeldung freiwillig. Bei einer neuen Anmeldung gilt das neue Passwort. Mit **Andere Browsersitzungen beenden** meldet Desk die übrigen Browser dieses Kontos ab. Die aktuelle Sitzung bleibt aktiv. Passkeys und API-Tokens behalten ihre Gültigkeit.

Desk aktualisiert bei einem Wechsel auch den Passwort-Hash für einen möglichen Anwendungs-Rollback. Eine zusätzliche Datenbankmigration ist dafür nicht erforderlich.

### Passkeys

Unter **Mein Konto → Passkeys** können Mitarbeitende und Administration eigene Passkeys benennen und einrichten. Auf der Anmeldeseite startet **Mit Passkey anmelden** die Freigabe im Browser. Desk benötigt einen Passkey, den der Browser ohne Eingabe der E-Mail-Adresse finden kann und den das Gerät etwa per PIN oder Biometrie bestätigt. Das bestehende Passwort kann weiterhin verwendet werden. Beim Entfernen eines Passkeys endet seine Verwendung in Desk. Der Browser oder Passwortmanager kann den lokalen Eintrag weiterhin anzeigen.

Passkeys gelten für den Host in `DESK_ORIGIN`. In Produktion ist eine HTTPS-Adresse erforderlich, für lokale Tests unterstützt der Browser `http://localhost`. Bei einem Wechsel auf einen anderen Host richten Mitarbeitende ihre Passkeys dort neu ein. Anmeldungen mit bestehenden Passwörtern bleiben möglich.

Wende `004_passkeys.sql` vor dem Start der neuen Version mit dem unter [Betrieb](#betrieb) beschriebenen Migrationsbefehl für deinen Installationsweg an.

### OpenID Connect für vorhandene Konten vorbereiten

Desk unterstützt einen festen OpenID-Connect-Anbieter. Wenn die Einrichtung aktiv ist, erscheint auf der Anmeldeseite **Mit Organisationskonto anmelden**. Die Anmeldung per Passwort und Passkey bleibt verfügbar. [Umfang und Abnahme](https://github.com/Vemoro/desk/issues/214)

1. Richte beim Anbieter einen vertraulichen Desk-Client für Authorization Code mit PKCE S256 ein. Registriere genau die externe `DESK_ORIGIN` mit dem Pfad `/api/auth/callback/desk-oidc`, etwa `https://desk.example.test/api/auth/callback/desk-oidc`.
2. Setze im Desk-Dienst `DESK_OIDC_ISSUER` auf den vollständigen HTTPS-Issuer, einschließlich eines vom Anbieter ausgegebenen Pfads. Hinterlege `DESK_OIDC_CLIENT_ID` und `DESK_OIDC_CLIENT_SECRET` in der Laufzeitkonfiguration. Desk prüft Discovery und verwendet nur HTTPS-Endpunkte. Beim [Selfhosting mit Compose](installation.md#eigenständiger-start-mit-docker-compose) setze die Variablen in `.env.selfhost` und aktualisiere den Dienst mit `desk_compose up -d desk`.
3. Bestätige das Subject in der Administration des Anbieters für genau diesen Desk-Client. Bei paarweisen Subjects kann derselbe Mensch in verschiedenen Clients verschiedene Werte haben. In Pocket ID öffne **Administration → OIDC Clients → Desk-Client → OIDC Data Preview**, wähle die Person und übernimm `sub` aus dem angezeigten ID-Token. Ordne das Subject einem bereits vorhandenen Desk-Konto zu. [Pocket-ID-Client einrichten](https://pocket-id.org/docs/setup/connect-an-app) · [Subjects in OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html#SubjectIDTypes)

```sh
bun scripts/oidc.ts bind mira@example.test 'synthetisches-client-subject'
bun scripts/oidc.ts remove mira@example.test
```

Führe die Befehle mit der Desk-Laufzeitkonfiguration aus. Beim Desk-Selfhosting verwende `desk_compose exec desk bun scripts/oidc.ts` mit denselben Argumenten. Erneutes Zuordnen derselben Identität zum selben Konto ist möglich. Eine andere Zuordnung benötigt zuerst `remove`. Beim Entfernen beendet Desk sämtliche Browsersitzungen dieses Kontos. Passwort, Passkeys und API-Tokens bleiben verwendbar.

Zum Deaktivieren entferne die drei OIDC-Variablen. Aktualisiere anschließend den Desk-Dienst mit seiner neuen Konfiguration. Bei Compose verwende `desk_compose up -d desk`. Bestehende Desk-Browsersitzungen behalten dabei ihre Laufzeit.

Richte für Zammad einen getrennten OIDC-Client beim selben Anbieter ein und verknüpfe das bestehende Zammad-Agentenkonto mit den passenden Gruppenrechten. Wenn der Ticketlink aus Desk ohne Zammad-Sitzung geöffnet wird, wähle in Zammad die OIDC-Aktion. Bei geteilter Anbietersitzung landet das Konto danach wieder im verknüpften Ticket. Öffnet der Tab in einem anderen Profil, meldet sich die Person beim Anbieter an. Das Verhalten ist für Pocket ID 2.19.3, Zammad 7.2.3-0015 und eine installierte Windows-PWA im geteilten Chromium-Profil belegt. Der mobile Wechsel bleibt Teil der Abnahme vor produktiver Aktivierung. [Desk-Ticketwechsel](https://github.com/Vemoro/desk/issues/87#issuecomment-7196080222) · [Windows-PWA](https://github.com/Vemoro/desk/issues/87#issuecomment-7196406607)

Zammad verwaltet seine Sitzungen und Gruppenrechte selbst. Beim getesteten Widerruf der Zammad-Clientfreigabe blieben bestehende Zammad-Sitzungen aktiv. Entziehe sie bei Bedarf direkt in Zammad. [Widerrufsprobe](https://github.com/Vemoro/desk/issues/87#issuecomment-7196639385)

### Teamkonten sperren und freigeben

Unter **Einstellungen → Team** kann die Administration ein Konto sperren. Desk widerruft dabei alle vorhandenen Sitzungen und API-Tokens dieses Kontos. Während der Sperre lehnt Desk Anmeldungen per Passwort, Passkey und OpenID Connect ab. Nach der Freigabe gelten die bisherigen Anmeldewege wieder, einschließlich einer vorhandenen OIDC-Zuordnung. API-Tokens müssen neu ausgestellt werden. Mindestens ein Administrationskonto bleibt aktiv.

Der Name bleibt bei vorhandenen Aufgaben und Reservierungen sichtbar. Eine Aufgabe lässt sich mit ihrer bisherigen Zuordnung weiter bearbeiten. Bei neuen Zuordnungen und Vormerkungen zeigt Desk nur aktive Konten an. Eine bestehende vorläufige Reservierung lässt sich freigeben. Verbindlich buchen lässt sie sich wieder nach Freigabe des Kontos.

Wende `005_team_access.sql` vor dem Start der neuen Version wie unter [Betrieb](#betrieb) beschrieben an. Vorhandene Konten und ihre Zuordnungen bleiben erhalten. Die Migration übernimmt vorhandene Konten zunächst als aktiv.

Bei einem Rückweg auf einen Desk-Stand vor der Kontensperre bleibt der gespeicherte Kontostatus erhalten. Die frühere Oberfläche bietet bei Aufgaben und Personalvormerkungen wieder alle Teamkonten an. Der frühere Dienst akzeptiert diese Zuordnungen.

### Desk-Stand für Fehlerberichte

Die installierte Desk-Version steht unten in der Seitenleiste. Unter **Mein Konto → Desk-Version** lässt sie sich zusammen mit dem Git-Commit kopieren. Am Smartphone öffnest du die Seitenleiste über **Menü**. Die angezeigte Desk-Programmversion stammt aus `deskVersion` in `package.json`. Das Feld `version` gibt die dreiteilige Version des internen Pakets an. Stelle den vollständigen Commit beim Bau des ausgecheckten Stands bereit.

```sh
build_commit="$(git rev-parse --verify HEAD)" &&
  DESK_BUILD_COMMIT="$build_commit" bun run build
build_commit="$(git rev-parse --verify HEAD)" &&
  docker build --build-arg "DESK_BUILD_COMMIT=$build_commit" -t desk:lokal .
```

Für Docker Compose steht der Aufruf im [Installationsleitfaden](installation.md#eigenständiger-start-mit-docker-compose). Starte anschließend den gebauten Dienst und vergleiche die unter **Desk-Version** angezeigte Angabe mit `git rev-parse HEAD`. Die Angabe bleibt bei einem Neustart desselben Builds erhalten. Ein Build ohne Commit-Angabe zeigt **Stand unbekannt**.

### Quellcode für den ausgelieferten Stand

Stelle den Quellcode des ausgelieferten Desk-Stands unter einer dauerhaften HTTPS-Adresse ohne Anmeldung bereit. Gib diese Adresse beim Bau als `DESK_SOURCE_URL` an. Beim Build aus dem Checkout ist das eine Umgebungsvariable. Bei Docker übergibst du sie mit `--build-arg "DESK_SOURCE_URL=$source_url"`. Bei Compose setzt du den Wert in `.env.selfhost` vor dem [Bau des Desk-Images](installation.md#eigenständiger-start-mit-docker-compose).

Mit gesetzter Adresse erscheint **Quellcode** in der Seitenleiste und **Desk-Quellcode** auf der Anmeldeseite sowie unter **Mein Konto → Desk-Version**. Ohne die Angabe bietet die Seitenleiste **Desk-Projekt auf GitHub** als Link zum Projekt-Repository. Auf der Anmeldung und der Kontoseite erscheint der Link zum ausgelieferten Stand nur mit gesetzter Adresse. Die Adresse gehört zum Build. Prüfe vor der Auslieferung, dass der verlinkte Quellstand der angezeigten Commit-ID entspricht und sich ohne Anmeldung abrufen lässt.

### Rollback einer fehlgeschlagenen Migration prüfen

Führe `bun scripts/rehearse-migration-rollback.ts` im Git-Checkout aus. Die Probe verwendet eine eigene PostgreSQL-Instanz und ein Docker-Image aus einer temporären Kopie des ausgecheckten Commits. Benötigt werden Git, tar, die in `package.json` angegebene Bun-Version und ein Docker-Kontext, der lokale Verzeichnisse einbinden und einen lokalen Loopback-Port bereitstellen kann. Der freie Port ist standardmäßig 4182. Über `DESK_ROLLBACK_TEST_PORT` lässt sich ein anderer Port wählen.

Die Probe ergänzt ausschließlich in der temporären Kopie zwei SQL-Dateien. Nach einem Fehler in der zweiten Datei prüft sie beide Testtabellen, das Migrationsprotokoll, den Bereitschaftsstatus und ein bereits gespeichertes Musterprojekt. Nach der Korrektur derselben Testdatei werden die Migrationen auf derselben Testdatenbank angewendet und alle vier Ergebnisse erneut geprüft. Kann die Probe ihre Testressourcen nicht vollständig entfernen, meldet sie die betroffenen Ressourcen und endet mit einem Fehlerstatus.

### Kanban-Reihenfolge über die REST-API

`GET /api/v1/tasks` gibt Aufgaben wie bisher paginiert nach Name und ID aus. `GET /api/v1/tasks/kanban` liefert alle Aufgaben mit ihren Kanban-Positionen in einem Datenstand. `kanban_position` ist eine positive Ganzzahl oder `null`. Sortiere das Board je Projekt und Status nach der Position. Karten ohne Position folgen nach Name und ID.

`PATCH /api/v1/projects/{id}/kanban/{taskId}` verschiebt eine Karte in den angegebenen `status`. Übergib in `before_task_id` die Karte in der Zielspalte, vor der sie stehen soll, oder `null` für das Spaltenende. Die Zielkarte muss eine andere Karte desselben Projekts in der Zielspalte sein. Ist sie dort inzwischen nicht mehr verfügbar, antwortet Desk mit HTTP 409. Mit dem optionalen `expected_status` kannst du die zuvor sichtbare Ausgangsspalte übermitteln. Weicht der aktuelle Status beim Schreiben davon ab, antwortet Desk mit HTTP 409 und `kanban_source_changed`. Die zuletzt gespeicherten Positionen und der Status der Karte bleiben erhalten. Eine erfolgreiche Antwort enthält Karten-ID, Status und gespeicherte Position. Bestehende Aufrufe zum Anlegen oder Ändern von Aufgaben bleiben gültig. Neue Karten und tatsächliche Statuswechsel ohne Positionsangabe gehen ans Spaltenende.

`POST /api/v1/tasks` akzeptiert optional `Idempotency-Key`. Wiederhole die Anlage mit demselben Schlüssel und denselben Angaben, um die ursprüngliche Antwort zu erhalten. Der Schlüssel gilt pro Konto und Endpunkt. Geänderte Angaben mit demselben Schlüssel ergeben HTTP 409. `Desk-Expected-Account` kann die UUID des erwarteten Kontos übergeben. Weicht das angemeldete Konto ab, antwortet Desk mit HTTP 403, bevor es die Karte verarbeitet.

`POST /api/v1/projects/{id}/kanban/checklist` übernimmt Titel aus einem anderen `source_project_id`. Übergib in `cards` die ausgewählten `id`- und `name`-Paare in der gewünschten Reihenfolge. Die Antwort enthält die neuen Karten-IDs, Titel und Positionen. Bei HTTP 409 mit `kanban_checklist_source_changed` wurde für diesen Vorgang keine Karte angelegt. Wiederhole die Anfrage mit demselben `Idempotency-Key`, unveränderten Angaben und demselben Konto, um das gespeicherte Ergebnis abzurufen. `Desk-Expected-Account` prüft das erwartete Konto.

`PATCH /api/v1/tasks/{id}` akzeptiert optional `expected_fields` mit dem zuletzt gelesenen Wert für jedes mitgesendete Kartenfeld. Verwende für Fälligkeiten den Datumsteil `YYYY-MM-DD` des gelesenen Werts oder `null`. Bei HTTP 409 mit `task_fields_conflict` enthält `current_fields` die inzwischen geänderten Werte. Der Request schreibt in diesem Fall kein Feld. Wenn der Zielwert bereits gespeichert ist, gilt das Feld als bestätigt. Bestehende Clients können die Vorbedingung weglassen.

Wende die Migrationen vor dem [Dienststart](#betrieb) an. `021_task_create_requests.sql` und `022_kanban_checklist_requests.sql` ergänzen die Wiederholbelege der Kartenanlage und der Checklistenübernahme. Vorhandene Karten und Positionen bleiben dabei erhalten. `010_kanban_order.sql` legt die Positionstabelle an und übernimmt die bisher sichtbare Reihenfolge je Projekt und Status nach Name und ID. Die Positionen liegen in einer eigenen Tabelle. Ein Rückwechsel auf einen älteren Anwendungsstand erhält die Positionen von Karten mit unverändertem Status. Karten, die dort neu angelegt werden oder den Status wechseln, stehen nach der Rückkehr am Ende ihrer Spalte.

### Projektfelder ändern

`PATCH /api/v1/projects/{id}` akzeptiert optional `expected_fields` mit den gespeicherten Ausgangswerten für genau die gesendeten Felder. Für `due` verwende `YYYY-MM-DD` oder `null`. Wurde eines der Felder zwischenzeitlich anders geändert, liefert Desk HTTP 409 mit `project_fields_conflict` und den betroffenen Werten in `current_fields`. Desk speichert in diesem Fall keines der gesendeten Felder. Bereits gespeicherte Sollwerte werden bei einem wiederholten PATCH akzeptiert. Aufrufe ohne `expected_fields` verwenden den bisherigen Teil-PATCH.

### Kalkulationspositionen ändern

Bei `PATCH /api/v1/lines/{id}` kannst du die gespeicherten Werte für genau die gesendeten Felder `kind`, `name`, `quantity` und `unit_cents` als `expected_fields` übergeben. Ein anders geänderter Feldwert führt zu HTTP 409 mit `calculation_fields_conflict` und den betroffenen Werten in `current_fields`. Desk speichert dann keines der gesendeten Felder und ergänzt den Projektverlauf nicht. Ein bereits gespeicherter Zielwert kann erneut bestätigt werden. Aufrufe ohne Ausgangswerte behalten das bisherige Verhalten.

Mit `POST /api/v1/lines/{id}/remove` übergibst du alle vier zuletzt bestätigten Werte als `expected_fields` und erhältst bei Erfolg HTTP 200 mit `id`. Bei einem abweichenden Feld liefert Desk HTTP 409 mit `calculation_fields_conflict` und dem aktuellen Stand in `current_fields`. Die Position und der Projektverlauf bleiben dabei unverändert. Eine fehlende Position ergibt HTTP 404. Der bisherige `DELETE`-Aufruf bleibt für bestehende Schnittstellennutzung verfügbar.

### Projektstatus ändern

Bei `PATCH /api/v1/projects/{id}/stage` kannst du den zuletzt sichtbaren Status als `expected_stage` senden. Ist der Zielstatus bereits erreicht, antwortet Desk mit HTTP 200 ohne weitere Änderungen. Bei einem anderen Ziel und abweichendem Ausgangsstatus antwortet Desk mit HTTP 409, `project_stage_conflict` und `current_stage`. Status, Reservierungen und Verlauf bleiben in diesem Fall erhalten. Ohne Ausgangsstatus gilt der bisherige Vertrag.

### Kontaktfelder ändern

Bei `PATCH /api/v1/contacts/{id}` kannst du für die übergebenen Felder `name`, `email`, `phone` und `notes` die zuvor gelesenen Originalwerte in `expected_fields` mitsenden. Die Schlüssel müssen genau den gesendeten Zielfeldern entsprechen. Fehlende, zusätzliche oder unbekannte Schlüssel ergeben HTTP 400. Ohne `expected_fields` gilt das bisherige Verhalten.

Desk prüft zuerst, ob der jeweilige Zielwert bereits gespeichert ist. Für die übrigen Felder vergleicht Desk die Voraussetzung mit dem gespeicherten Wert. Bei einer Abweichung liefert Desk HTTP 409 mit `code: "contact_fields_conflict"` und den aktuell gespeicherten Werten der kollidierenden Felder in `current_fields`. Der gesamte Request bleibt dann ohne Änderung. Ohne Konflikt liefert Desk den Kontakt mit HTTP 200 und ändert nur Felder, deren Zielwert noch nicht gespeichert ist. Der Vergleich erkennt Änderungen mit zwischenzeitlicher Rückkehr zum gleichen Wert nicht.

### Lagerort umbenennen

Bei `PATCH /api/v1/locations/{id}` kannst du zusammen mit `name` den zuvor gelesenen Namen in `expected_name` übergeben. Steht der gewünschte Name bereits in der Datenbank, liefert Desk HTTP 200 mit dem Lagerort, ohne ihn erneut zu ändern. Andernfalls liefert Desk HTTP 409 mit `code: "location_name_conflict"` und `current_name`, wenn der gespeicherte Name von `expected_name` abweicht. Ein Namensduplikat bleibt ein eigener HTTP-409-Fehler. Ohne `expected_name` gilt das bisherige Verhalten. Die Voraussetzung vergleicht den aktuellen Namenswert und erkennt keine zwischenzeitlichen Änderungen mit Rückkehr zu demselben Namen.

### Seitennavigation der REST-API

`limit` bestimmt die Höchstzahl der Einträge pro Seite (1 bis 200, Standard 100). `offset` überspringt Einträge am Anfang der aktuellen sortierten Liste (0 bis 1.000.000, Standard 0). Diese Parameter gelten für die folgenden GET-Listen:

| Routen unter `/api/v1` | Reihenfolge |
| --- | --- |
| `/tasks` | Name, ID |
| `/contacts`, `/projects`, `/locations`, `/items` | Name, ID im Offset-Modus. ID im Cursor-Modus. |
| `/lines` | Art, Name, ID im Offset-Modus. ID im Cursor-Modus. |
| `/reservations` | Im Offset-Modus Startzeit, bei gleichem Start Personal vor Geräten und Material, dann ID. Im Cursor-Modus ID. |
| `/planning/reservations` | Startzeit, ID im Offset-Modus. ID im Cursor-Modus. |
| `/projects/{id}/history` | Zeitpunkt absteigend, Ereignisart, ID |
| `/projects/{id}/timeline` | Zeitpunkt absteigend, Ereignisart aufsteigend, ID aufsteigend in beiden Modi. |
| `/projects/{id}/activity` | Zeitpunkt absteigend, Ereignisart aufsteigend, ID aufsteigend. Enthält auch Kalkulationsänderungen. |
| `/movements` | Buchungszeitpunkt absteigend, bei gleicher Zeit ID aufsteigend in beiden Modi. |
| `/stock/counts/{item_id}/{location_id}/history` | Zählzeitpunkt absteigend, bei gleicher Zeit ID aufsteigend in beiden Modi. |
| `/costs` | Nicht zugeordnete Kosten zuerst, Name, ID im Offset-Modus. ID im Cursor-Modus. |

Für die Projektliste des fiktiven Muster Auftragsservice öffnet `GET /api/v1/projects?limit=100&offset=0` die ersten 100 Projekte. `GET /api/v1/projects?limit=100&offset=100` liest die nächste Seite, etwa ab „Musterauftrag 101“, wenn die synthetischen Projekte entsprechend benannt sind. Erhöhe den Offset nach jeder vollen Seite um das Limit. Eine kürzere oder leere Seite beendet die Abfrage. Liegt der nächste Offset über 1.000.000, endet der Abruf möglicherweise vor dem Listenende. Änderungen zwischen den Abfragen können Einträge verschieben und dadurch doppelt erscheinen oder übersprungen werden.

Für einen Abruf nach unveränderlicher ID beginne bei `/projects`, `/contacts`, `/items`, `/locations`, `/lines` oder `/costs` mit `limit=200&cursor=start`, etwa `GET /api/v1/items?limit=200&cursor=start`. Verwende nach einer vollen Seite die letzte Eintrags-ID als `cursor`. Lass `offset` dabei weg oder setze ihn auf 0. Beide Modi liefern dasselbe Antwortformat. Umbenennungen, Änderungen der Kalkulationsart und Belegzuordnungen verschieben im Cursor-Modus keine Seitengrenze. Neuanlagen, Löschungen und Änderungen an bereits geladenen Einträgen können sich zwischen Abfragen auswirken. Desk nutzt diesen Abruf für Kontakte, Projekte einschließlich der CSV-Kostenvorschau, Artikel, Lagerorte, Kalkulationspositionen und Ist-Kosten. Für die Anzeige sortiert Desk nach deutscher Namensreihenfolge und bei gleichem Namen nach ID. Kalkulationspositionen stehen zuerst nach Art gruppiert, Einkauf vor Verkauf. Bei Ist-Kosten stehen offene Zuordnungen zuerst.

Bei `GET /api/v1/lines` grenzt der optionale Parameter `project_id` den Abruf auf ein bestehendes Projekt ein. Der Filter gilt vor Offset oder Cursor. Behalte ihn auf jeder Cursor-Folgeseite bei. Eine syntaktisch ungültige ID ergibt HTTP 400, ein unbekanntes Projekt HTTP 404. Ein bestehendes Projekt ohne Positionen liefert HTTP 200 mit `[]`.

Für die Wochenplanung gilt dieselbe Fortsetzung. Starte zum Beispiel mit `GET /api/v1/planning/reservations?from=2028-05-15T00:00:00Z&to=2028-05-22T00:00:00Z&limit=200&cursor=start` und verwende bei allen Folgeseiten dasselbe `from` und `to`. Terminänderungen innerhalb des Fensters verschieben die ID-Seitengrenze nicht. Ein neuer vollständiger Abruf berücksichtigt auch inzwischen verschobene Buchungen und Änderungen an der Zugehörigkeit zum Fenster. Desk sortiert die fertige Wochenliste nach Startzeit mit Sekundenbruchteilen und bei gleichem Start nach ID.

Für den Reservierungsbestand in Ressourcenplanung und Projektlager beginne mit `GET /api/v1/reservations?limit=200&cursor=start` und setze nach jeder vollen Seite mit der letzten Reservierungs-ID fort. Terminänderungen verschieben in diesem Modus keine Seitengrenze. Beide Modi liefern offene und buchbare Mengen zum jeweiligen Abruf sowie die genauen Zeitangaben. Desk stellt nach dem vollständigen Laden die Reihenfolge nach Startzeit mit Sekundenbruchteilen wieder her. Bei gleichem Start steht Personal vor Geräten und Material, danach entscheidet die ID.

`GET /api/v1/stock` ergänzt `minimum` und `below_minimum`. `minimum: null` und `below_minimum: false` kennzeichnen Zeilen ohne Mindestbestand. Ein festgelegter Mindestwert erzeugt auch ohne Bewegung eine Bestandszeile. Die Reihenfolge und bisherigen Mengen bleiben erhalten.

Rufe den aktuellen Wert und seine `revision` mit `GET /api/v1/stock/minimums/{item_id}/{location_id}` ab. Sende denselben Pfad per `PATCH` mit `minimum` und `expected_revision`. Verwende für `minimum` eine ganze Zahl von 1 bis 1.000.000. `minimum: null` entfernt den eingestellten Wert. Beim ersten Anlegen beträgt `expected_revision` nach einem entsprechenden Abruf `null`. Nach dem Entfernen bleibt eine Revision erhalten. HTTP 409 liefert im Feld `current` den aktuellen Mindestwert und seine Revision zur Prüfung. Konten mit Schreibzugriff und Schreib-Token können den Wert ändern.

Die REST-API bucht Umlagerungen mit `POST /api/v1/stock/transfers`. Übermittle `item_id`, `source_location_id`, `destination_location_id` und `quantity` mit einem `Idempotency-Key`. Wiederhole die Anfrage mit demselben Konto, Schlüssel und denselben Angaben, falls die Antwort ausbleibt. Die Antwort enthält `transfer_id`, `outgoing_id` und `incoming_id`. `GET /api/v1/movements` liefert die Bewegungen als `transfer_out` und `transfer_in` mit derselben `transfer_id`. Das Feld `transfer_location_id` nennt den jeweils anderen Lagerort. Die übrigen Bewegungsarten behalten ihre bisherigen Felder.

Für Lagerbewegungen beginne mit `GET /api/v1/movements?limit=200&cursor=start` und verwende nach jeder vollen Seite die letzte Bewegungs-ID als `cursor`. Lass `offset` weg oder setze ihn auf 0. Desk liest den genauen Buchungszeitpunkt aus der gespeicherten Bewegung und setzt die ursprüngliche Reihenfolge fort. Unbekannte Bewegungs-IDs ergeben HTTP 400. Neuere Eingänge vor dem Seitenanker erscheinen beim nächsten vollständigen Abruf. Im Projektlager verwenden die gefilterte Liste, der CSV-Export und die Korrekturmenge den vollständig geladenen Bewegungsbestand.

### Bestandsabgleich über die API

`GET /api/v1/stock/counts/{item_id}/{location_id}` liefert den physischen Buchbestand und die Revision des Artikel-Lagerort-Paars. Sende die Revision als `expected_revision` zusammen mit `counted` und `reason` per `POST` an dieselbe Adresse. Wiederhole eine unveränderte Anfrage mit demselben Konto und `Idempotency-Key`, um die ursprüngliche Antwort zu erhalten. Sie enthält die Zählungs-ID unter `id` und die Bewegungs-ID unter `movement_id`. Bei einer Differenz von 0 ist `movement_id` gleich `null`. Eine weitere Bewegung oder bestätigte Zählung am selben Paar ändert die Revision auch bei gleicher Menge. Bei veralteter Revision liefert HTTP 409 den Code `stock_count_conflict` und den aktuellen Stand unter `current`. Eine Minderung unter den fest reservierten Bedarf liefert HTTP 409 mit `stock_count_capacity`.

Mit `GET /api/v1/stock/counts/{item_id}/{location_id}/history?cursor=start` liest du die bestätigten Zählungen in absteigender Zeitfolge, bei gleichem Zeitpunkt nach aufsteigender ID. Sende beim Weiterblättern die letzte gelesene Zählungs-ID derselben Auswahl als Cursor. Lasse `offset` weg oder setze ihn auf 0. Neue Zählungen oberhalb des Ankers erscheinen beim nächsten Abruf ab dem Anfang. Unbekannte oder zur Auswahl unpassende Anker ergeben HTTP 400. Aufrufe mit `limit` und `offset` ohne Cursor sind weiterhin möglich. `GET /api/v1/stock/counts/{id}` liefert einen einzelnen Eintrag. In `GET /api/v1/movements` sind Buchungen aus Zählungen an `count_increase` oder `count_decrease` und am Feld `stock_count_id` erkennbar.

## Ansichten

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/kanban-dunkel.png">
  <img src="screenshots/kanban-hell.png" alt="Projekt-Kanban mit vier Statusspalten, Aufgabenfiltern und Karten mit Fälligkeit und Zuständigkeit">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/controlling-dunkel.png">
  <img src="screenshots/controlling-hell.png" alt="Controlling mit geplanten Einkaufskosten, Ist-Kosten und der Abweichung">
</picture>

[Projektlager auf dem Smartphone, hell](screenshots/projektlager-hell-handy.png) · [Projektlager auf dem Smartphone, dunkel](screenshots/projektlager-dunkel-handy.png)

## Navigation am Smartphone

Über **Menü** öffnest du die gruppierten Arbeitsbereiche und den unteren Bereich für Konto und Hilfe. Dort findest du auch den Designwechsel, die Dokumentation und die installierte Version. Nach Auswahl eines internen Bereichs schließt das Menü und der Tastaturfokus wechselt zum Hauptinhalt. Escape schließt es und bringt den Tastaturfokus zurück zum Schalter.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/navigation-dunkel-handy-offen.png">
  <img src="screenshots/navigation-hell-handy-offen.png" width="375" alt="Geöffnetes Handymenü mit Suche, Hauptnavigation, Designwechsel und Kontobereich">
</picture>
