# Vergleichsbilder zu PR #495

Basis 3f22ef599235f72b0fdf780712072ae3cee22ce5, Kandidat 3f6bdbc4f8a75aa8cd51549a8334141da487da3f. Aufnahmen am jeweils gebauten Desk-Dienst mit getrennten PostgreSQL-Datenbanken und synthetischen Daten. Playwright 1.65.1 unter Windows mit Chromium. Desktop 1440 × 950, Smartphone 375 × 812. Feste Browserzeit 20.03.2026 um 11 Uhr in Europe/Berlin.

Die Basis zeigt dieselben ersten 100 synthetischen Buchungen über die bisherige Vorschau. Ein Tag mit 501 Zeilen lässt sich auf der Basis nicht öffnen. Der Kandidat zeigt dieselben Zeilen als Seite 1 von 501. Ein Prüflauf mit echtem Desk-Backend und einem getrennten lokalen Haben-Testdienst ist im PR dokumentiert.

Für eine Wiederholung kopiere die beigefügte Prüfspezifikation in das e2e-Verzeichnis des betreffenden Stands. Setze DESK492_SHOTS auf das Zielverzeichnis und starte Playwright wie in der Desk-Entwicklungsdoku beschrieben.