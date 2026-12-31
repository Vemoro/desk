# Vergleichsbilder zum Zammad-Verbindungstest

Desk #546 und PR #547. Vorher ist `05968ffd6c58154503c41d42e2c23bb9e211dbc7`. Nachher ist der funktionale Stand `07cb05d143978f462a852c11f0684a13e626bbd2`. Der PR-Head `438774a505ddd6a9574e0ee640b9a9ab9c51c67b` ändert danach ausschließlich Dokumentation.

Chromium mit synthetischen Beispieldaten von Muster Auftragsservice. Desktop 1440 × 1000 Pixel, bei Smartphone-Aufnahmen Pixel-7-Emulation mit 1082 × 2202 Bildpixeln. Beide Ansichten jeweils hell und dunkel. Ticket 42 provoziert HTTP 401 beim Ticketabruf. Bei Ticket 43 meldet der Verlaufsabruf HTTP 403. Zammad wird von einem lokalen Testdienst simuliert.

~~~text
8ad75a80a6769ec2c9cabad4c4e8860c41a52ecbf283873d13ad76a8c6592ad0  before/desktop-dark-401.png
4bc40d0db2ef3dc65196e5c7e2904c49081463013a6dfc863cc99aa3abac2cb8  before/desktop-dark-403.png
3797a6bc9b1d3c78750bbc6e3b9cebbc072e2a10d88079a1856683a8eac8df70  before/desktop-light-401.png
ba0fd9512e501b9ca123dbd40ac45e35033bd2d89d7da7b617e0e7c722951587  before/desktop-light-403.png
a2b9497b4da333904c06b668f9c9907dcf304996c46bc39ab52ccd3d1da54cdf  before/smartphone-dark-401.png
adb05696557c9d735efb549b3de74d9e418583fd85fb5ae956a56f36b594977d  before/smartphone-dark-403.png
30bb9599d3a773a3ec9f3a7a3a37a93a60a9c2a2789d944d6e6d0ccae6de8f62  before/smartphone-light-401.png
0b1e5dbd73198c14614085a632f79f77668224fca9eb663b4fba6e2396ee8d16  before/smartphone-light-403.png
2d861981b4e84fe1b1e2fc3a1c7807d4990a960db5610c4f6ca281813bfe3b0a  after/desktop-dark-401.png
401932d8e2c5baa4d562189c6919748833f3b438ac3c8eed4b52794e4346c760  after/desktop-dark-403.png
59e32d45498f38738b45cd1070f201025a409eabe48ab2e5347644a0e334c019  after/desktop-light-401.png
8da0efebeed6de38661a6ab1e654ec33a8f39fa125d52bca64ef288430a0fd54  after/desktop-light-403.png
952d67c433a47a191cb75b086163dd50fce2f09e1b6f5edc84432fef7e403c80  after/smartphone-dark-401.png
ce55ce1e559b3b89f68cb56d7c7d49ee71451c8f616783daee5db661419eab3d  after/smartphone-dark-403.png
ecc6af746c8ad92a44a3d45410b057b44b9b37481f345c5cba87f241348d4487  after/smartphone-light-401.png
20a240eaffb16e7686c26c40088e6752394aa910e72b434366b17c8995fa7fc7  after/smartphone-light-403.png
~~~
