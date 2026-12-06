# AeroStat

Aplikacja internetowa do analizy ruchu pasażerskiego na polskich lotniskach, oparta na publicznych statystykach z lat 2007–2023 (ruch krajowy, regularny i czarterowy).

Repozytorium: `airdata-passenger-stats`. Projekt wcześniej nazywał się `airtraffic-anomalies`; zakres zmienił się po konsultacjach z prowadzącym (patrz [Zakres projektu](#zakres-projektu)).

## Zakres projektu

Pierwszy pomysł polegał na wykrywaniu nietypowych tras lotniczych na podstawie danych OpenSky. Po konsultacjach z prowadzącym projekt został zmieniony na prostszą aplikację opartą na kwartalnych statystykach lotnisk.

### Funkcje

- **Ranking:** top 10 lotnisk według liczby pasażerów albo operacji pasażerskich, dla wybranego roku i kwartału lub całego roku. Niepełne lata są oznaczone.
- **Porównywarka:** dwa lub trzy lotniska na jednym wykresie liniowym, w ujęciu rocznym lub kwartalnym, dla wybranego zakresu lat. Brakujące kwartały są przerwą w linii, a nie zerem.
- **Zmiany:** lotniska z największym wzrostem lub spadkiem między dwoma wybranymi latami (np. 2019 i 2023). Porównujemy sumy roczne tylko dla lotnisk, które mają wszystkie 4 kwartały w obu latach; pozostałe są wymienione pod tabelą.
- **Sezonowość:** udział każdego kwartału w roku dla wybranego lotniska.
- **Eksport CSV:** każdą tabelę można pobrać z aktualnymi filtrami (UTF-8 z BOM i średnikami, żeby Excel poprawnie pokazywał polskie znaki). Dostępny dla zalogowanych.
- **Panel „Motyw”:** motyw jasny, ciemny lub zgodny z systemem, powiększanie i pomniejszanie liter oraz czytanie strony na głos (wbudowana funkcja przeglądarki).
- **Konto:** rejestracja, logowanie i wylogowanie. Zalogowani mogą oznaczać ulubione lotniska gwiazdką (☆ / ★) w tabelach i listach lotnisk.
- **Strona „Bezpieczeństwo” (link w stopce):** działające demonstracje skrótu SHA-256 i kontroli integralności, szyfrowania i deszyfrowania AES-GCM oraz kodowania Base64.

## Biblioteki i źródła

- **Brak zewnętrznych bibliotek, czcionek i CDN.** Strona używa wyłącznie HTML, CSS i JavaScriptu. Wykresy są rysowane w SVG przez własny kod projektu.
- **Funkcje przeglądarki:** Web Crypto API (SHA-256, PBKDF2, AES-GCM), Web Speech API (czytanie strony na głos).
- **Lokalny serwer:** `serve.py`, tylko biblioteka standardowa Pythona.
- **Tylko do testów (nie jest częścią strony):** [Playwright dla Pythona](https://playwright.dev/python/) uruchamia `testy/testy_bezpieczenstwa.py`.
- **Dane:** dane.gov.pl (link w sekcji [Dane](#dane)).

## Jak uruchomić

Strony wczytują plik `data/LOTY.csv` i sprawdzają go przez Web Crypto API, na co przeglądarka pozwala tylko przez HTTPS albo na własnym komputerze. Uruchom dołączony serwer:

1. Otwórz terminal w folderze projektu.
2. Uruchom serwer:
   - macOS / Linux: `python3 serve.py`
   - Windows: `python serve.py` (albo `py serve.py`)
3. Otwórz w przeglądarce **http://127.0.0.1:8000**.
4. Serwer wyłączysz, naciskając w terminalu **Ctrl + C**.

`serve.py` działa tylko na tym komputerze (127.0.0.1), udostępnia tylko pliki strony, nie pokazuje listy plików ani plików ukrytych (np. `.git`) i wysyła nagłówki bezpieczeństwa. Nie używaj w tym projekcie `python3 -m http.server`.

Strona jest też opublikowana przez GitHub Pages (HTTPS): https://panbombelski.github.io/airdata-passenger-stats/

### Testy bezpieczeństwa

```
pip install playwright
python -m playwright install chromium
python3 serve.py            # w jednym terminalu
python3 testy/testy_bezpieczenstwa.py http://127.0.0.1:8000 testy/wyniki
```

## Makiety

Makiety desktopowe (1200 px) i mobilne (390 px), w tym panel motywu:

![Makieta desktop](design/desktop-1200.svg)
![Makieta mobile](design/mobile-390.svg)
![Desktop z panelem motywu](design/desktop-theme-open.svg)
![Mobile z panelem motywu](design/mobile-theme-open.svg)

## Dane

- **Plik:** [`data/LOTY.csv`](data/LOTY.csv) (rozdzielany średnikami, UTF-8)
- **Kolumny:** `nazwa_zmiennej`, `port_lotniczy`, `rok`, `kwartal`, `liczba_pasazerow`, `liczba_operacji_pasazerskich`
- **Zakres:** 15 polskich lotnisk, lata 2007–2023, kwartały 1–4
- **Liczba wierszy:** 829 (pełna siatka miałaby 1020, więc część kombinacji lotnisko–kwartał nie występuje)
- **Źródło:** *https://dane.gov.pl/pl/dataset/3791,ruch-lotniczy-w-polsce-przewozy-pasazerskie-operac/resource/55624/table?page=1&per_page=20&q=&sort=*

**Ważne:** pasażer na trasie krajowej jest liczony dwukrotnie (na lotnisku odlotu i przylotu). Suma dla wszystkich lotnisk zawyża więc liczbę pasażerów krajowych. Porównania między lotniskami są uczciwe, bo każde liczy pasażerów w ten sam sposób.

## Struktura repozytorium

```
airdata-passenger-stats/
├── index.html            Strona Start (hero, kafelki, o projekcie)
├── ranking.html          Ranking
├── porownywarka.html     Porównywarka
├── zmiany.html           Zmiany
├── sezonowosc.html       Sezonowość
├── kontakt.html          Kontakt i źródła danych („Media”)
├── rejestracja.html      Zakładanie konta
├── bezpieczenstwo.html   Demonstracje: skrót, szyfrowanie, kodowanie
├── css/
│   └── style.css         Wszystkie style, kolory jako zmienne dla obu motywów
├── js/
│   ├── dane.js           Wspólne wczytywanie danych: kontrola SHA-256, walidacja wierszy, bezpieczny eksport CSV
│   ├── theme.js          Panel „Motyw”: kolory, wielkość liter, czytanie na głos
│   ├── menu.js           Menu na telefonie (☰)
│   ├── konto.js          Konta (skróty haseł PBKDF2), ulubione, dostęp do CSV
│   ├── demo.js           Demonstracje na stronie „Bezpieczeństwo”
│   ├── ranking.js
│   ├── porownywarka.js
│   ├── zmiany.js
│   └── sezonowosc.js
├── img/                  Logo (wersja jasna i ciemna), ilustracja, favicon
├── data/
│   └── LOTY.csv
├── design/               Makiety (SVG i draw.io)
├── testy/
│   └── testy_bezpieczenstwa.py   22 automatyczne testy bezpieczeństwa
├── serve.py              Lokalny serwer z ustawieniami bezpieczeństwa
├── luki.md               Rejestr problemów bezpieczeństwa
├── README.md
└── README.pl.md
```

## Aktualny etap

1. **Makiety:** zrobione. Mapa strony, makiety desktopowa i mobilna zatwierdzone przez prowadzącego.
2. **Implementacja:** zrobione. Prototyp w HTML, CSS i JavaScript z danymi wczytywanymi z pliku CSV.
3. **Analiza:** zrobione. Ranking, porównywarka, zmiany i sezonowość.
4. **Eksport:** zrobione. Pobieranie przefiltrowanych danych jako CSV.
5. **Weryfikacja i bezpieczeństwo:** zrobione. Problemy opisane i poprawione w [`luki.md`](luki.md), 22 automatyczne testy bezpieczeństwa (przed zmianami zaliczone 9/22, po zmianach 22/22).
6. **Wdrożenie:** zrobione. Lokalny serwer `serve.py` i GitHub Pages (HTTPS).

## Bezpieczeństwo

Etap bezpieczeństwa jest opisany w [`luki.md`](luki.md). Najważniejsze zmiany:

- hasła nie są zapisywane: tylko sól i skrót PBKDF2-SHA-256 (600 000 iteracji),
- rejestracja i logowanie są walidowane (HTML5, wyrażenia regularne, reguły JavaScript), a liczba nieudanych prób jest ograniczona do 5,
- plik z danymi jest sprawdzany skrótem SHA-256, zanim zostanie pokazany,
- eksport CSV jest chroniony przed wstrzykiwaniem formuł,
- każda strona ma Content-Security-Policy; `serve.py` dodaje nagłówki bezpieczeństwa.

Strona nie ma backendu, więc konta działają tylko w jednej przeglądarce i mogą zostać zmienione przez osobę z dostępem do niej. **Nie używaj prawdziwego hasła podczas testów.**

## Kontekst

Projekt studencki (Politechnika Rzeszowska).

## English version

See [README.md](README.md).
