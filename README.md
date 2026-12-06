# AeroStat

A web application for exploring passenger traffic at Polish airports, based on public statistics from 2007 to 2023 (domestic traffic, regular and charter flights).

Repository: `airdata-passenger-stats`. The project was formerly called `airtraffic-anomalies`; the scope changed after consultation with the course instructor (see [Project scope](#project-scope)).

## Project scope

The first idea was to detect unusual flight routes using OpenSky data. After consultation with the course instructor, the project was changed to a simpler, data-based application built on quarterly airport statistics.

### Features

- **Ranking:** top 10 airports by passengers or passenger operations, for a selected year and quarter or a whole year. Incomplete years are marked.
- **Comparison:** two or three airports on one line chart, yearly or quarterly, for a selected range of years. Missing quarters are shown as gaps, not zeros.
- **Changes:** airports with the largest growth or decline between two selected years (e.g. 2019 vs 2023). Yearly totals are compared only for airports with all four quarters in both years; the others are listed under the table.
- **Seasonality:** share of each quarter in the yearly total for a selected airport.
- **CSV export:** each table can be downloaded with the current filters (UTF-8 with BOM, semicolons, so Excel shows Polish characters correctly). Available to logged-in users.
- **Theme panel („Motyw”):** light, dark or system theme, larger or smaller text, and reading the page aloud with the browser's built-in speech synthesis.
- **Account („Konto”):** registration, login and logout. Logged-in users can mark favorite airports with a star (☆ / ★) in tables and airport lists.
- **Security page („Bezpieczeństwo”, link in the footer):** working demonstrations of SHA-256 hashing and integrity checking, AES-GCM encryption and decryption, and Base64 encoding.

## Libraries and sources

- **No external libraries, fonts or CDNs.** The site uses only HTML, CSS and JavaScript. Charts are drawn as SVG by the project's own code.
- **Browser APIs:** Web Crypto API (SHA-256, PBKDF2, AES-GCM), Web Speech API (reading the page aloud).
- **Local server:** `serve.py`, Python standard library only.
- **Tests only (not part of the site):** [Playwright for Python](https://playwright.dev/python/) runs `testy/testy_bezpieczenstwa.py`.
- **Data:** dane.gov.pl (link in [Data](#data)).

## How to run

The pages load `data/LOTY.csv` and check it with the Web Crypto API, which browsers allow only over HTTPS or on the local machine. Run the included local server:

1. Open a terminal in the project folder.
2. Start the server:
   - macOS / Linux: `python3 serve.py`
   - Windows: `python serve.py` (or `py serve.py`)
3. Open **http://127.0.0.1:8000** in a browser.
4. Stop the server with **Ctrl + C** in the terminal.

`serve.py` listens only on this computer (127.0.0.1), serves only the site's file types, never lists folders or hidden files such as `.git`, and sends security headers. Do not use `python3 -m http.server` for this project.

The site is also published with GitHub Pages (HTTPS): https://panbombelski.github.io/airdata-passenger-stats/

### Running the security tests

```
pip install playwright
python -m playwright install chromium
python3 serve.py            # in one terminal
python3 testy/testy_bezpieczenstwa.py http://127.0.0.1:8000 testy/wyniki
```

## Wireframes

Desktop (1200 px) and mobile (390 px) wireframes, including the theme panel:

![Desktop wireframe](design/desktop-1200.svg)
![Mobile wireframe](design/mobile-390.svg)
![Desktop with theme panel](design/desktop-theme-open.svg)
![Mobile with theme panel](design/mobile-theme-open.svg)

## Data

- **File:** [`data/LOTY.csv`](data/LOTY.csv) (semicolon-separated, UTF-8)
- **Columns:** `nazwa_zmiennej`, `port_lotniczy`, `rok`, `kwartal`, `liczba_pasazerow`, `liczba_operacji_pasazerskich`
- **Scope:** 15 Polish airports, years 2007–2023, quarters 1–4
- **Rows:** 829 (a full grid would have 1020, so some airport–quarter combinations are missing)
- **Source:** *https://dane.gov.pl/pl/dataset/3791,ruch-lotniczy-w-polsce-przewozy-pasazerskie-operac/resource/55624/table?page=1&per_page=20&q=&sort=*

**Important:** passengers on domestic routes are counted twice (once at the departure airport and once at the arrival airport). Totals for all airports therefore overstate the number of domestic passengers. Comparisons between airports are fair, because each airport counts in the same way.

## Repository structure

```
airdata-passenger-stats/
├── index.html            Start page (hero, tiles, about the project)
├── ranking.html          Ranking
├── porownywarka.html     Comparison
├── zmiany.html           Changes
├── sezonowosc.html       Seasonality
├── kontakt.html          Contact and data sources ("Media")
├── rejestracja.html      Account registration
├── bezpieczenstwo.html   Hashing, encryption and encoding demonstrations
├── css/
│   └── style.css         All styles, colors as variables for both themes
├── js/
│   ├── dane.js           Shared data loading: SHA-256 check, row validation, safe CSV export
│   ├── theme.js          Theme panel: colors, text size, reading aloud
│   ├── menu.js           Mobile menu (☰)
│   ├── konto.js          Accounts (PBKDF2 password hashes), favorites, CSV access
│   ├── demo.js           Security page demonstrations
│   ├── ranking.js
│   ├── porownywarka.js
│   ├── zmiany.js
│   └── sezonowosc.js
├── img/                  Logo (light and dark versions), illustration, favicon
├── data/
│   └── LOTY.csv
├── design/               Wireframes (SVG and draw.io)
├── testy/
│   └── testy_bezpieczenstwa.py   22 automated security tests
├── serve.py              Local server with security settings
├── luki.md               Security issues register
├── README.md
└── README.pl.md
```

## Current status

1. **Wireframes:** done. Site map, desktop and mobile wireframes approved by the instructor.
2. **Build:** done. Static HTML, CSS and JavaScript prototype with data loaded from the CSV file.
3. **Analysis:** done. Ranking, comparison, changes and seasonality.
4. **Export:** done. CSV download of the filtered data.
5. **Verification and security:** done. Issues listed and fixed in [`luki.md`](luki.md), 22 automated security tests (9/22 passed before the changes, 22/22 after).
6. **Delivery:** done. Local server `serve.py` and GitHub Pages (HTTPS).

## Security

The security stage is documented in [`luki.md`](luki.md). Main changes:

- passwords are never stored: only a salt and a PBKDF2-SHA-256 hash (600 000 iterations),
- registration and login are validated (HTML5, regular expressions, JavaScript rules) and limited to 5 failed attempts,
- the data file is checked with SHA-256 before it is shown,
- CSV export is protected against formula injection,
- every page has a Content-Security-Policy; `serve.py` adds security headers.

The site has no backend, so accounts work only in one browser and can be changed by a person with access to it. **Do not use a real password when testing.**

## Context

University project (Politechnika Rzeszowska).

## Polish version

See [README.pl.md](README.pl.md).
