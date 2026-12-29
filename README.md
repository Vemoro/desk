# Vergleichsbilder zu PR #499

Basis `3f22ef599235f72b0fdf780712072ae3cee22ce5` und Kandidat `19bc6639f0c438e9b9d21c7830c889107afde07e`. Die Builds liefen getrennt mit PostgreSQL-Demo-Datenbanken. Beide verwendeten denselben Demo-Datensatz und 1.700 synthetische manuelle Belege. Davon gehören 1.200 zum Projekt „Büroinstallation Westflügel“. Der verwendete Browser ist Windows-Chromium unter Playwright 1.65.1. Desktop 1440 × 950, Smartphone 375 × 812. Feste Browserzeit 20.03.2026 um 11 Uhr in Europe/Berlin. Beide Smartphone-Ansichten des Projektcontrollings zeigen den gleich positionierten Belegbereich.

Die Vergleichsmessung verwendete Chromium mit vierfacher CPU-Drosselung. Nach Leeren der Suche wartete sie auf die erwartete Anzahl DOM-Zeilen. Die Zeiten sind lokale Stichproben.

| Ansicht | Basis | Kandidat |
| --- | --- | --- |
| Globale Ist-Kosten | 1.703 Zeilen, 28.960 DOM-Elemente, 4.144 ms | 50 Zeilen, 859 DOM-Elemente, 173 ms |
| Projektcontrolling | 1.201 Zeilen, 10.816 DOM-Elemente, 1.235 ms | 50 Zeilen, 457 DOM-Elemente, 110 ms |

Für eine Wiederholung kopiere die beigefügten Prüfspezifikationen nach `e2e/`. Erzeuge in einer separaten Demo-Datenbank die synthetischen Materialproben. Setze `DESK_COST_SCALE_IMAGES` auf das Ausgabeziel. Am Kandidaten setzt du zusätzlich `DESK_SCALE_CANDIDATE=1`. Verwende die Playwright-Voraussetzungen der Desk-Entwicklungsdoku.