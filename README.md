# Desk #511 / Vergleichsbilder

Basis #505 bei 1cfe65249ff6dbed3fba9d74a90810e1caa6bc44, Kandidat eaec30707f1594d79d6bbcb223d1dd1584934482.

Chromium 159. Desktop 1440 × 960, Smartphone 390 × 844. Dieselbe Anmeldung mit synthetischen Testdaten in getrennten Demo-Datenbanken. Für jeden Lauf wird die entsprechende helle oder dunkle Anzeigeoption vorgegeben. Ein Testskript blockiert `Storage.setItem` ausschließlich für den Anzeigeschlüssel `desk-theme` und löst dabei einen synthetischen `QuotaExceededError` aus.

Die Basis landet in beiden Fällen auf der Fehlermeldung. Der Kandidat zeigt dieselbe Anmeldung in der vorgegebenen Darstellung. Die getrennten Playwright-Tests decken Navigation, gesperrten Zugriff und das Umschalten im angemeldeten Zustand ab.
