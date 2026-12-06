# Security issues register (luki.md)

This file lists the security issues found in AeroStat and what was done about each one.
The first version kept them on purpose; the security stage (course *Bezpieczeństwo i ochrona danych*)
fixed or reduced them. Results of the before/after tests are in `testy/testy_bezpieczenstwa.py`
(22 tests: 9/22 passed before the changes, 22/22 after).

Status values: **fixed** (removed in code), **mitigated** (risk reduced, a limit remains),
**accepted** (cannot be fixed without a backend; documented).

| ID | Issue | OWASP Top 10:2025 | Risk before | Status |
|----|-------|-------------------|-------------|--------|
| P01 | Passwords stored in plain text in `localStorage` | A04, A07 | High | mitigated |
| P02 | Login state can be forged (plain login name in `localStorage`) | A01, A07 | High | mitigated |
| P03 | No validation of registration data (length, format, password rules) | A06, A07, A10 | Medium | fixed |
| P04 | No limit on failed login attempts, no alert | A07, A09 | Medium | mitigated |
| P05 | Data read from `localStorage` shown in the page without checks | A08, A05 | Medium | fixed |
| P06 | No integrity check of `data/LOTY.csv` | A08 | Medium | fixed |
| P07 | Formula injection in exported CSV files | A05 | Medium | fixed |
| P08 | Technical error details shown to users, no size limit on data | A10 | Low | fixed |
| P09 | No Content-Security-Policy or other security headers | A02 | Medium | fixed |
| P10 | Development server open to the local network, folder listing and `.git` served | A02 | High | fixed |
| P11 | CSV parser copied in four files, no central validation | A06 | Low | fixed |
| P12 | Unused files; CSV access check based on button text | A06 | Low | fixed |
| P13 | Registration reveals whether a login name is taken | A07 | Low | accepted |
| P14 | Access checks (login, CSV download) run only in the browser | A01 | Low | accepted |
| P15 | Third-party code | A03 | – | not applicable (no external libraries) |

---

## P01. Passwords stored in plain text

- **Before:** registration saved `{ login, haslo }` in `localStorage`. Anyone with access to the browser could read every password (test T08).
- **Change:** `js/konto.js` stores only a random 16-byte salt and a PBKDF2-SHA-256 hash (600 000 iterations, Web Crypto API). Old accounts are converted once and the plain password is deleted.
- **Limit:** a real application keeps password hashes on a server and uses a slow function such as Argon2id. Hashes in the browser can still be copied and attacked offline.

## P02. Forged login state

- **Before:** the session was a plain login name in `localStorage`; typing any name in the console made the page show that user as logged in (test T10).
- **Change:** the session lives in `sessionStorage` (cleared when the tab closes), expires after 30 minutes without activity and is accepted only if its format is valid and the account exists.
- **Limit:** a person with access to the browser can still create a session for an existing account. Real sessions need a server and secure, HTTP-only cookies.

## P03. No validation of registration data

- **Before:** any login (300 characters, HTML) and any password (`a`) were accepted (tests T02–T05).
- **Change:** HTML5 attributes (`required`, `minlength`, `maxlength`, `pattern`), two regular expressions (login, password) and JavaScript rules: equal passwords, password must not contain the login, unique login, at most 20 accounts per browser.

## P04. No limit on failed logins

- **Before:** unlimited attempts (test T09).
- **Change:** 5 failed attempts lock the account for 60 seconds; after a successful login the user sees how many failed attempts happened since the last login. Unknown accounts get the same message and similar response time.
- **Limit:** the counter is stored in the browser and can be cleared; real rate limiting belongs on the server.

## P05. Unchecked data from `localStorage`

- **Before:** favourite airports were shown exactly as stored, including HTML text and names that do not exist (test T11). Values were inserted with `textContent`, so no code ran, but invalid data was trusted.
- **Change:** favourites are filtered against the list of 15 airports (allowlist, max 15 items); theme and text-size values are checked against allowed values (test T12); broken JSON is handled (test T13).

## P06. No integrity check of the data file

- **Before:** a changed `data/LOTY.csv` was displayed without any warning (test T15).
- **Change:** `js/dane.js` computes the SHA-256 hash of the downloaded file and compares it with the expected hash. If they differ, no data is shown. `.gitattributes` stops Git from changing line endings in the file.
- **Note:** after an intended data update, the expected hash in `js/dane.js` must be updated.

## P07. Formula injection in CSV export

- **Before:** text from the data was written to CSV as is. A cell such as `=HYPERLINK(...)` would run as a formula in Excel (test T16).
- **Change:** one shared export function (`AeroStatDane.pobierzPlikCSV`) quotes text cells and adds `'` before cells starting with `=`, `+`, `-`, `@`, tab or CR. Numbers stay unchanged.

## P08. Technical error messages

- **Before:** the Seasonality page showed messages such as `HTTP 404` from the exception (test T14).
- **Change:** all data pages show short, user-friendly messages; technical details go only to the browser console. The data file has size and row-count limits, and every row is checked with regular expressions.

## P09. No Content-Security-Policy

- **Before:** an injected inline script ran (test T18).
- **Change:** every page has a CSP `<meta>` tag (`default-src 'none'; script-src 'self'; style-src 'self'; ...`). `serve.py` also sends CSP and other headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
- **Limit:** GitHub Pages cannot send custom headers, so `frame-ancestors` (clickjacking protection) works only with `serve.py`.

## P10. Development server

- **Before:** `python3 -m http.server` listened on all interfaces, listed folders and served `/.git/config` (test T19).
- **Change:** `serve.py` listens only on `127.0.0.1`, serves only allowed file types, blocks hidden files and folder listings, and adds security headers.

## P11–P12. Code review findings

- The CSV parser was copied in four page scripts; it is now one module (`js/dane.js`) with validation.
- Unused files `img/logo.png` and `img/logo.jpg` were removed.
- Export buttons are marked with `data-wymaga-logowania` instead of being recognised by their label.

## P13–P14. Accepted risks

- Registration must say that a login is taken, so login names can be guessed. Login messages do not reveal it (test T21).
- The login and the CSV restriction run only in the browser. The data is public, so the impact is low, but a real restriction needs a server.

## P15. Third-party code

The site uses no external libraries, fonts or CDNs. It uses only browser APIs (Web Crypto, Web Speech) and the Python standard library (`serve.py`). Subresource Integrity is therefore not needed. Playwright is used only to run the tests and is not part of the site.
