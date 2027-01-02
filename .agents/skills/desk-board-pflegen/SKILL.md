---
name: desk-board-pflegen
description: Prüft Issues und Karten auf der Desk Roadmap und aktualisiert die vereinbarte Einordnung mit nachvollziehbarem Beleg.
---

# Desk Roadmap pflegen

Lies die [Bedingungen der Board-Status](../../../docs/roadmap.md#board-zustände). Verwende das Desk-Project von Vemoro und die Issue-Nummer aus `Vemoro/desk`.

```sh
gh project item-list 2 --owner Vemoro --limit 1000 --format json
gh issue view <nummer> --repo Vemoro/desk --json title,body,comments,state,projectItems
```

Ermittle zunächst fehlende Karten, ungeprüfte Aufgaben und auffällige Diskrepanzen zu den zugehörigen PRs. Die Project-Ansicht und die Issue-Abfrage ergänzen sich. Prüfe bei Listenlimits die Gesamtzahl im Export. Bei weniger Elementen als totalCount wiederhole den Export mit höherem Limit oder prüfe die fehlenden Karten mit der Board-Suche. Gleiche vor „Geplant“ den [Issue-Prüfnachweis](../../../docs/entwicklung.md#issue-review-vor-der-planung) mit der aktuellen Fassung ab. Belege die übrige Einordnung durch Umfang, Review, PR, Release oder die konkrete externe Abhängigkeit. Ein vorhandener Desk-Adapter bleibt eine Desk-Aufgabe.

## Abschluss und Veröffentlichung

Im öffentlichen Projekt bleiben **Item closed** und **Pull request merged** ausgeschaltet. **Auto-close issue** kann beim Wechsel nach **Erledigt** ein offenes Issue schließen. Prüfe deshalb vor dieser Zuordnung den Zustand **geschlossen** und den Schließgrund **abgeschlossen**. Verschiebe bestehende Karten einzeln mit Beleg.

- Verschiebe die Issue-Karte einer vollständig gemergten Produktänderung mit dem Merge-Beleg nach **Im nächsten Release**. Der Merge einer einzelnen PR-Karte löst keinen Auslieferungsstatus aus.
- Prüfe vor der Freigabe den Kandidatencommit mit dem [lokalen Roadmap-Abgleich](../../../docs/release-abnahme.md#roadmap-vor-der-freigabe-prüfen). Wiederhole den Abgleich bei Bedarf mit dem Commit des veröffentlichten Tags.
- Prüfe unmittelbar nach einer freigegebenen Veröffentlichung die enthaltenen Merges und lies die aktualisierten Statuswerte zurück. Folge dem [Release-Abgleich](../../../docs/release-abnahme.md#roadmap-nach-der-veröffentlichung).
- Reine Repository-Dokumentation kann nach dem vereinbarten Abschluss und mit Merge-Beleg nach **Erledigt**.
- Bei **nicht geplant** oder **Duplikat** bleibt der Status bis zur dokumentierten Einordnung bestehen. Verweise bei einem Duplikat auf das maßgebliche Issue. Archiviere die Karte bei Bedarf nach der dokumentierten Entscheidung.

Ändere Karten im autorisierten Auftrag mit dem verfügbaren GitHub-Werkzeug. Prüfe danach den Status am betroffenen Issue. Falls Schreibrechte oder Project-Zugriff fehlen, übergib die belegte Einordnung als Vorschlag. Erhalte vorhandene Zuweisungen und Prioritäten, bis der Maintainer eine Änderung entschieden hat. Der [Checkup](../../../docs/entwicklung.md#entwicklungsrunden-für-agenten) erfasst offene Entscheidungen und die nächste umsetzbare Aufgabe.
