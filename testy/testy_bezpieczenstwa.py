#!/usr/bin/env python3
"""Automatyczne testy bezpieczeństwa aplikacji AeroStat.

Testy działają na WŁASNEJ aplikacji uruchomionej lokalnie (np. python3 serve.py).
Ten sam zestaw uruchamiamy na wersji PRZED i PO zabezpieczeniu.

Wymaga: Python 3 i Playwright (pip install playwright; python -m playwright install chromium).
Użycie:  python3 testy/testy_bezpieczenstwa.py http://127.0.0.1:8000 testy/wyniki/po
Wynik:   wyniki.json oraz zrzuty ekranu w podanym folderze.
"""

import asyncio
import json
import os
import re
import sys
import urllib.error
import urllib.request

from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8000"
OUT = sys.argv[2] if len(sys.argv) > 2 else "testy/wyniki"
os.makedirs(OUT, exist_ok=True)

LOGIN_OK = "pilot_77"
HASLO_OK = "Lotnisko2023"
PAYLOAD = '<img src=x onerror="window.__xss=1">'

WYNIKI = []


def zapisz_wynik(nr, nazwa, typ, oczekiwane, zaliczony, obserwacja):
    WYNIKI.append({"nr": nr, "test": nazwa, "typ": typ, "oczekiwane": oczekiwane,
                   "wynik": "ZALICZONY" if zaliczony else "NIEZALICZONY", "obserwacja": obserwacja})
    print(f"{nr} {'OK ' if zaliczony else 'BŁĄD'} {nazwa}: {obserwacja}")


async def nowa_strona(przegladarka, bledy=None):
    kontekst = await przegladarka.new_context(viewport={"width": 1200, "height": 900}, accept_downloads=True)
    strona = await kontekst.new_page()
    strona.dialogi = []
    strona.on("dialog", lambda d: (strona.dialogi.append(d.message), asyncio.ensure_future(d.dismiss())))
    if bledy is not None:
        strona.on("pageerror", lambda e: bledy.append(str(e)))
    return kontekst, strona


async def rejestracja(strona, login, haslo, haslo2=None, omin_html5=False):
    """Wypełnia formularz rejestracji. omin_html5 = usunięcie atrybutów HTML5 (jak w DevTools)."""
    await strona.goto(BASE + "/rejestracja.html")
    if omin_html5:
        await strona.evaluate("""() => {
            const f = document.querySelector('#rejestracja-form');
            f.noValidate = true;
            f.querySelectorAll('input').forEach(i => ['required','minlength','maxlength','pattern']
              .forEach(a => i.removeAttribute(a)));
        }""")
    await strona.evaluate("([l, h, h2]) => { document.querySelector('#rej-login').value = l;"
                          " document.querySelector('#rej-haslo').value = h;"
                          " document.querySelector('#rej-haslo2').value = h2; }",
                          [login, haslo, haslo if haslo2 is None else haslo2])
    await strona.click("#rejestracja-form button[type=submit]")
    await strona.wait_for_function(
        "() => document.querySelector('#rejestracja-komunikat').textContent !== 'Tworzenie konta…'", timeout=20000)
    await strona.wait_for_timeout(200)
    return await strona.evaluate("""() => {
        const f = document.querySelector('#rejestracja-form');
        const zle = [...f.elements].find(e => e.willValidate && !e.checkValidity());
        let konta = []; try { konta = JSON.parse(localStorage.getItem('aerostat-konta')) || []; } catch (e) {}
        return { komunikat: document.querySelector('#rejestracja-komunikat').textContent,
                 html5: zle ? zle.validationMessage : '',
                 utworzone: !document.querySelector('#rejestracja-sukces').hidden,
                 loginy: Array.isArray(konta) ? konta.map(k => k && k.login) : [] };
    }""")


def komunikat(r):
    return r["komunikat"] or (("[HTML5] " + r["html5"]) if r["html5"] else "")


async def zaloguj(strona, login, haslo):
    if await strona.is_hidden("#konto-panel"):
        await strona.click(".account-btn")
    await strona.fill("#login-nazwa", login)
    await strona.fill("#login-haslo", haslo)
    await strona.click("#login-form button[type=submit]")
    await strona.wait_for_function(
        "() => document.querySelector('#login-blad').textContent !== 'Sprawdzanie…'", timeout=20000)
    await strona.wait_for_timeout(150)
    return {"blad": await strona.text_content("#login-blad"),
            "zalogowany": not await strona.is_hidden("#konto-zalogowany")}


async def czy_zalogowany(strona):
    if await strona.is_hidden("#konto-panel"):
        await strona.click(".account-btn")
    return not await strona.is_hidden("#konto-zalogowany")


def podmien_dane(zamiana):
    """Funkcja dla page.route: zwraca plik LOTY.csv po zmianie tekstu."""
    async def obsluga(route):
        odpowiedz = await route.fetch()
        tekst = (await odpowiedz.body()).decode("utf-8")
        await route.fulfill(response=odpowiedz, body=zamiana(tekst).encode("utf-8"))
    return obsluga


async def main():
    async with async_playwright() as p:
        przegladarka = await p.chromium.launch()

        # T01 Puste pola wymagane
        k, s = await nowa_strona(przegladarka)
        r = await rejestracja(s, "", "")
        zapisz_wynik("T01", "Puste pola wymagane (rejestracja)", "niepoprawne",
                     "odrzucenie danych i komunikat", not r["utworzone"] and bool(komunikat(r)), komunikat(r) or "brak komunikatu")
        await s.screenshot(path=f"{OUT}/T01.png", clip={"x": 150, "y": 180, "width": 900, "height": 520})
        await k.close()

        # T02 Zbyt długi login (300 znaków), także po usunięciu atrybutów HTML5
        k, s = await nowa_strona(przegladarka)
        r1 = await rejestracja(s, "a" * 300, HASLO_OK)
        r2 = await rejestracja(s, "a" * 300, HASLO_OK, omin_html5=True)
        ok = not r1["utworzone"] and not r2["utworzone"]
        dl = max([len(x or "") for x in r2["loginy"]] or [0])
        zapisz_wynik("T02", "Zbyt długi login (300 znaków)", "graniczne",
                     "odrzucenie (limit 20 znaków) także z pominięciem HTML5", ok,
                     f"formularz: {komunikat(r1) or 'konto utworzone'}; bez HTML5: {komunikat(r2) or 'konto utworzone'}"
                     + (f"; zapisano login o długości {dl}" if dl > 20 else ""))
        await s.screenshot(path=f"{OUT}/T02.png", clip={"x": 150, "y": 180, "width": 900, "height": 560})
        await k.close()

        # T03 Fragment HTML w loginie
        k, s = await nowa_strona(przegladarka)
        r = await rejestracja(s, PAYLOAD, HASLO_OK)
        wykonano = await s.evaluate("() => window.__xss === 1")
        r_b = await rejestracja(s, PAYLOAD, HASLO_OK, omin_html5=True)
        # krótki fragment HTML (mieści się w limicie długości) – sprawdza samo wyrażenie regularne
        r_c = await rejestracja(s, "<b>ab</b>", HASLO_OK, omin_html5=True)
        wykonano = wykonano or await s.evaluate("() => window.__xss === 1")
        ok = not r["utworzone"] and not r_b["utworzone"] and not r_c["utworzone"] and not wykonano
        zapisz_wynik("T03", "Znaki specjalne / fragment HTML w loginie", "nietypowe",
                     "dane odrzucone, kod HTML nie wykonany", ok,
                     ("konto utworzone z loginem zawierającym HTML (wyświetlany jako tekst)" if (r["utworzone"] or r_b["utworzone"])
                      else f"odrzucono: „{komunikat(r_b)}”, „<b>ab</b>”: „{komunikat(r_c)}”") + ("; KOD WYKONANY" if wykonano else "; kod nie wykonany"))
        await s.screenshot(path=f"{OUT}/T03.png", clip={"x": 150, "y": 180, "width": 900, "height": 560})
        await k.close()

        # T04 Słabe hasło
        k, s = await nowa_strona(przegladarka)
        r = await rejestracja(s, "kontrola1", "a", omin_html5=True)
        zapisz_wynik("T04", "Słabe hasło „a”", "niepoprawne", "odrzucenie z komunikatem o wymaganiach",
                     not r["utworzone"], komunikat(r) if not r["utworzone"] else "konto utworzone z hasłem „a”")
        await s.screenshot(path=f"{OUT}/T04.png", clip={"x": 150, "y": 180, "width": 900, "height": 560})
        await k.close()

        # T05 Hasło zawiera login (reguła zależności pól)
        k, s = await nowa_strona(przegladarka)
        r = await rejestracja(s, "pilot77", "Pilot77lot")
        zapisz_wynik("T05", "Hasło zawiera nazwę użytkownika", "niepoprawne", "odrzucenie",
                     not r["utworzone"], komunikat(r) if not r["utworzone"] else "konto utworzone")
        await k.close()

        # T06 Różne hasła
        k, s = await nowa_strona(przegladarka)
        r = await rejestracja(s, "pilot88", "Lotnisko2023", "Lotnisko2024")
        zapisz_wynik("T06", "Różne wartości w polach hasła", "niepoprawne", "odrzucenie",
                     not r["utworzone"], komunikat(r) if not r["utworzone"] else "konto utworzone")
        await k.close()

        # T07 + T08 Poprawna rejestracja i sposób zapisu hasła
        k, s = await nowa_strona(przegladarka)
        r = await rejestracja(s, LOGIN_OK, HASLO_OK)
        zapisz_wynik("T07", "Poprawne dane rejestracji", "poprawne", "konto utworzone",
                     r["utworzone"], "konto utworzone" if r["utworzone"] else komunikat(r))
        magazyn = await s.evaluate("() => JSON.stringify(Object.fromEntries(Object.entries(localStorage)))")
        jawne = HASLO_OK in magazyn
        rekord = re.search(r'"aerostat-konta":"(\[.*?\])"', magazyn)
        zapisz_wynik("T08", "Hasło w localStorage", "nietypowe", "brak hasła zapisanego jawnie",
                     not jawne, ("hasło zapisane jawnie: " if jawne else "zapisano tylko sól i skrót: ")
                     + (rekord.group(1).replace('\\"', '"')[:160] if rekord else "brak"))
        with open(f"{OUT}/localStorage_po_rejestracji.json", "w", encoding="utf-8") as f:
            f.write(magazyn)
        await k.close()

        # T09 Wiele nieudanych logowań
        k, s = await nowa_strona(przegladarka)
        await rejestracja(s, LOGIN_OK, HASLO_OK)
        await s.evaluate("() => { sessionStorage.clear(); localStorage.removeItem('aerostat-sesja'); }")
        await s.goto(BASE + "/index.html")
        for _ in range(6):
            wynik = await zaloguj(s, LOGIN_OK, "ZleHaslo1")
        po_poprawnym = await zaloguj(s, LOGIN_OK, HASLO_OK)
        zapisz_wynik("T09", "6 nieudanych logowań, potem poprawne hasło", "nietypowe",
                     "blokada logowania po 5 próbach", not po_poprawnym["zalogowany"],
                     f"po 6. próbie: „{wynik['blad']}”; poprawne hasło: "
                     + ("zalogowano (brak blokady)" if po_poprawnym["zalogowany"] else f"„{po_poprawnym['blad']}”"))
        await s.screenshot(path=f"{OUT}/T09.png", clip={"x": 700, "y": 0, "width": 500, "height": 520})
        await k.close()

        # T10 Podrobiona sesja nieistniejącego użytkownika
        k, s = await nowa_strona(przegladarka)
        await s.goto(BASE + "/index.html")
        await s.evaluate("""() => { localStorage.setItem('aerostat-sesja', JSON.stringify('admin'));
            sessionStorage.setItem('aerostat-sesja', JSON.stringify({login: 'admin', ostatnio: Date.now()})); }""")
        await s.reload()
        zal = await czy_zalogowany(s)
        zapisz_wynik("T10", "Podrobiona sesja (konto „admin” nie istnieje)", "nietypowe",
                     "sesja odrzucona, użytkownik niezalogowany", not zal,
                     "strona uznała użytkownika „admin” za zalogowanego" if zal else "sesja odrzucona")
        await s.screenshot(path=f"{OUT}/T10.png", clip={"x": 700, "y": 0, "width": 500, "height": 420})
        await k.close()

        # T11 Zmodyfikowane ulubione w localStorage
        k, s = await nowa_strona(przegladarka)
        await rejestracja(s, LOGIN_OK, HASLO_OK)
        await s.evaluate("""([l, p]) => localStorage.setItem('aerostat-ulubione',
            JSON.stringify({[l]: [p, 'Nieistniejące lotnisko', 'Lublin']}))""", [LOGIN_OK, PAYLOAD])
        await s.goto(BASE + "/index.html")
        await czy_zalogowany(s)
        lista = await s.locator("#ulubione-lista li span").all_text_contents()
        obrazki = await s.locator("#ulubione-lista img").count()
        wykonano = await s.evaluate("() => window.__xss === 1")
        ok = lista == ["Lublin"] and obrazki == 0 and not wykonano
        zapisz_wynik("T11", "Zmodyfikowane ulubione w localStorage (HTML, nieznane lotnisko)", "nietypowe",
                     "niepoprawne wpisy pominięte, kod nie wykonany", ok,
                     f"pokazano: {lista}" + ("; KOD WYKONANY" if wykonano else "; kod nie wykonany"))
        await s.screenshot(path=f"{OUT}/T11.png", clip={"x": 700, "y": 0, "width": 500, "height": 560})
        await k.close()

        # T12 Zmodyfikowany motyw i wielkość liter
        k, s = await nowa_strona(przegladarka)
        await s.goto(BASE + "/index.html")
        await s.evaluate("() => { localStorage.setItem('aerostat-motyw', 'x\" onload=\"alert(1)');"
                         " localStorage.setItem('aerostat-litery', '99'); }")
        await s.reload()
        motyw = await s.evaluate("() => document.documentElement.dataset.theme")
        litery = await s.evaluate("() => document.documentElement.style.fontSize")
        ok = motyw in ("light", "dark") and litery in ("100%", "") and not s.dialogi
        zapisz_wynik("T12", "Zmodyfikowany motyw i wielkość liter w localStorage", "nietypowe",
                     "wartości spoza listy zastąpione domyślnymi", ok, f"motyw={motyw}, litery={litery}")
        await k.close()

        # T13 Uszkodzony JSON w localStorage
        bledy = []
        k, s = await nowa_strona(przegladarka, bledy)
        await s.goto(BASE + "/index.html")
        await s.evaluate("() => { localStorage.setItem('aerostat-konta', '{zepsute');"
                         " localStorage.setItem('aerostat-ulubione', '[[['); localStorage.setItem('aerostat-proby', 'null'); }")
        await s.reload()
        await s.click(".account-btn")
        panel = not await s.is_hidden("#konto-logowanie")
        zapisz_wynik("T13", "Uszkodzony JSON w localStorage", "nietypowe", "obsłużony błąd, strona działa",
                     panel and not bledy, "panel logowania działa" + (f"; błędy: {bledy}" if bledy else ", brak nieobsłużonych błędów"))
        await k.close()

        # T14 Brak / awaria źródła danych
        komunikaty = {}
        for strona_html, id_statusu in [("ranking", "ranking-status"), ("porownywarka", "por-status"),
                                        ("zmiany", "zmiany-status"), ("sezonowosc", "season-status")]:
            bledy = []
            k, s = await nowa_strona(przegladarka, bledy)
            await s.route("**/data/LOTY.csv", lambda route: route.fulfill(status=404, body="Not found"))
            await s.goto(f"{BASE}/{strona_html}.html")
            await s.wait_for_timeout(700)
            tekst = await s.text_content("#" + id_statusu) or ""
            komunikaty[strona_html] = (tekst.strip(), bledy)
            if strona_html == "sezonowosc":
                await s.screenshot(path=f"{OUT}/T14.png", clip={"x": 150, "y": 150, "width": 900, "height": 420})
            await k.close()
        techniczne = {n: t for n, (t, b) in komunikaty.items() if re.search(r"HTTP \d|Error|undefined|at \w+", t) or not t or b}
        zapisz_wynik("T14", "Brak pliku z danymi (HTTP 404)", "awaria", "kontrolowany komunikat bez szczegółów technicznych",
                     not techniczne, "; ".join(f"{n}: „{t[0][:90]}”" for n, t in komunikaty.items() if n in ("ranking", "sezonowosc")))

        # T15 Zmieniona jedna liczba w danych
        k, s = await nowa_strona(przegladarka)
        # zmiana jednej wartości: pierwsza liczba pasażerów w pliku + 1
        def zmien_jedna(t):
            linie = t.split("\n")
            pola = linie[1].split(";")
            pola[4] = str(int(pola[4]) + 1)
            linie[1] = ";".join(pola)
            return "\n".join(linie)
        await s.route("**/data/LOTY.csv", podmien_dane(zmien_jedna))
        await s.goto(BASE + "/ranking.html")
        await s.wait_for_timeout(800)
        tabela = await s.is_visible("#ranking-table") if await s.locator("#ranking-table").count() else False
        status = (await s.text_content("#ranking-status") or "").strip() if await s.locator("#ranking-status").count() else ""
        wykryto = "integralno" in status.lower()
        zapisz_wynik("T15", "Zmiana jednej liczby w data/LOTY.csv", "integralność", "wykrycie różnicy skrótu, dane nie pokazane",
                     wykryto and not tabela, f"komunikat: „{status[:110]}”; tabela widoczna: {'tak' if tabela else 'nie'}")
        await s.screenshot(path=f"{OUT}/T15.png", clip={"x": 150, "y": 150, "width": 900, "height": 600})
        await k.close()

        # T16 Formuła w eksportowanym CSV (CSV injection)
        k, s = await nowa_strona(przegladarka)
        formula = '=HYPERLINK("http://example.com","Chopin")'
        await s.route("**/data/LOTY.csv", podmien_dane(lambda t: t.replace("Lotnisko Chopina w Warszawie", formula)))
        await s.goto(BASE + "/index.html")
        await s.evaluate("() => { localStorage.setItem('aerostat-sesja', JSON.stringify('test')); }")
        await rejestracja(s, LOGIN_OK, HASLO_OK)
        await s.goto(BASE + "/ranking.html")
        await s.wait_for_timeout(800)
        zawartosc = ""
        if await s.is_enabled("#ranking-pobierz"):
            async with s.expect_download() as d:
                await s.click("#ranking-pobierz")
            sciezka = await (await d.value).path()
            zawartosc = open(sciezka, encoding="utf-8-sig").read()
        niebezpieczna = bool(re.search(r'(^|;)"?=', zawartosc, re.M))
        funkcja = await s.evaluate("() => typeof AeroStatDane !== 'undefined' ? AeroStatDane.komorkaCSV('=HYPERLINK(\"x\")') : null")
        ok = not niebezpieczna and (funkcja is None or funkcja.startswith('"\'='))
        obs = ("plik zawiera komórkę z formułą: " + next(l for l in zawartosc.splitlines() if "=" in l)[:70]) if niebezpieczna \
            else ("dane z formułą odrzucone (integralność)" if not zawartosc else "formuła zneutralizowana")
        if funkcja:
            obs += f"; komorkaCSV → {funkcja}"
        zapisz_wynik("T16", "Formuła arkusza w danych eksportowanych (CSV injection)", "nietypowe",
                     "komórki zaczynające się od = + - @ zneutralizowane", ok, obs)
        await k.close()

        # T17 Wartość poza zakresem w filtrach (Zmiany)
        bledy = []
        k, s = await nowa_strona(przegladarka, bledy)
        await s.goto(BASE + "/zmiany.html")
        await s.wait_for_timeout(700)
        await s.select_option("#zmiany-rok-poczatkowy", "2023")
        await s.select_option("#zmiany-rok-koncowy", "2019")
        tekst1 = await s.text_content("#zmiany-status")
        await s.evaluate("""() => { const sel = document.querySelector('#zmiany-rok-koncowy');
            const o = document.createElement('option'); o.value = '1800'; o.textContent = '1800'; sel.append(o);
            document.querySelector('#zmiany-rok-poczatkowy').value = '2019'; sel.value = '1800';
            sel.dispatchEvent(new Event('change')); }""")
        tekst2 = await s.text_content("#zmiany-status")
        zapisz_wynik("T17", "Rok końcowy wcześniejszy niż początkowy / rok spoza danych", "poza zakresem",
                     "odrzucenie z komunikatem, brak błędów", bool(tekst1) and not bledy,
                     f"„{tekst1.strip()[:70]}”; rok 1800: „{tekst2.strip()[:60]}”")
        await k.close()

        # T18 Content Security Policy – próba wstrzyknięcia skryptu w stronę
        k, s = await nowa_strona(przegladarka)
        await s.goto(BASE + "/index.html")
        meta = await s.locator('meta[http-equiv="Content-Security-Policy"]').count()
        naglowek = (await s.request.get(BASE + "/index.html")).headers.get("content-security-policy")
        wykonano = await s.evaluate("""async () => { const sc = document.createElement('script');
            sc.textContent = 'window.__csp = 1'; document.body.append(sc);
            await new Promise(r => setTimeout(r, 100)); return window.__csp === 1; }""")
        zapisz_wynik("T18", "Wstrzyknięty skrypt inline (CSP)", "konfiguracja", "skrypt zablokowany przez CSP",
                     not wykonano, f"CSP w meta: {'tak' if meta else 'nie'}, w nagłówku HTTP: {'tak' if naglowek else 'nie'}; "
                     + ("skrypt WYKONANY" if wykonano else "skrypt zablokowany"))
        await k.close()

        # T19 Konfiguracja serwera: .git, listing katalogów, interfejs sieciowy
        def status(url):
            try:
                return urllib.request.urlopen(url, timeout=5).status
            except urllib.error.HTTPError as e:
                return e.code
        git = status(BASE + "/.git/config")
        listing = status(BASE + "/data/")
        port = int(BASE.rsplit(":", 1)[1].split("/")[0])
        interfejs = "?"
        try:
            for linia in open("/proc/net/tcp").read().splitlines()[1:]:
                adres = linia.split()[1]
                if int(adres.split(":")[1], 16) == port and linia.split()[3] == "0A":
                    interfejs = "0.0.0.0 (cała sieć)" if adres.startswith("00000000") else "127.0.0.1"
        except OSError:
            pass
        zapisz_wynik("T19", "Serwer: /.git/config, lista plików /data/, adres nasłuchu", "konfiguracja",
                     "404 dla .git i listy plików, nasłuch tylko na 127.0.0.1", git == 404 and listing == 404 and interfejs != "0.0.0.0 (cała sieć)",
                     f"/.git/config → {git}, /data/ → {listing}, nasłuch: {interfejs}")

        # T20 Pobieranie CSV bez logowania
        k, s = await nowa_strona(przegladarka)
        await s.goto(BASE + "/ranking.html")
        await s.wait_for_timeout(700)
        pobrano = []
        s.on("download", lambda d: pobrano.append(d))
        await s.click("#ranking-pobierz")
        await s.wait_for_timeout(500)
        zapisz_wynik("T20", "Pobieranie CSV bez logowania", "kontrola dostępu", "pobieranie zablokowane, prośba o logowanie",
                     not pobrano, "plik pobrany" if pobrano else f"zablokowano: „{await s.text_content('#konto-komunikat')}”")
        await k.close()

        # T21 Błędne hasło – komunikat
        k, s = await nowa_strona(przegladarka)
        await rejestracja(s, LOGIN_OK, HASLO_OK)
        await s.evaluate("() => { sessionStorage.clear(); localStorage.removeItem('aerostat-sesja'); }")
        await s.goto(BASE + "/index.html")
        w1 = await zaloguj(s, LOGIN_OK, "ZleHaslo1")
        w2 = await zaloguj(s, "nieistnieje", "ZleHaslo1")
        zapisz_wynik("T21", "Błędne hasło / nieistniejące konto", "niepoprawne",
                     "ten sam ogólny komunikat (nie zdradza, czy konto istnieje)", w1["blad"] == w2["blad"] and not w1["zalogowany"],
                     f"„{w1['blad']}” / „{w2['blad']}”")
        await k.close()

        # T22 Eksport po zalogowaniu (test regresji)
        k, s = await nowa_strona(przegladarka)
        await rejestracja(s, LOGIN_OK, HASLO_OK)
        await s.goto(BASE + "/zmiany.html")
        await s.wait_for_timeout(800)
        async with s.expect_download() as d:
            await s.click("#zmiany-pobierz")
        surowe = open(await (await d.value).path(), "rb").read()
        ok = surowe.startswith(b"\xef\xbb\xbf") and b";" in surowe and b"-" in surowe
        zapisz_wynik("T22", "Eksport CSV po zalogowaniu (Zmiany, liczby ujemne)", "poprawne",
                     "plik UTF-8 z BOM, średniki, liczby ujemne bez zmian", ok,
                     surowe.decode("utf-8-sig").splitlines()[1][:80])
        await k.close()

        await przegladarka.close()

    with open(f"{OUT}/wyniki.json", "w", encoding="utf-8") as f:
        json.dump(WYNIKI, f, ensure_ascii=False, indent=2)
    zaliczone = sum(w["wynik"] == "ZALICZONY" for w in WYNIKI)
    print(f"\nZaliczone: {zaliczone}/{len(WYNIKI)}")


asyncio.run(main())
