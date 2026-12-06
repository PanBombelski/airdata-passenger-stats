#!/usr/bin/env python3
"""Lokalny serwer AeroStat do uruchamiania strony na własnym komputerze.

Zastępuje polecenie `python3 -m http.server`, które:
- nasłuchiwało na wszystkich interfejsach (strona widoczna w całej sieci Wi-Fi),
- pokazywało listę plików w folderach,
- udostępniało ukryte pliki, w tym cały folder .git.

Ten serwer:
- nasłuchuje tylko na 127.0.0.1 (dostęp wyłącznie z tego komputera),
- udostępnia tylko pliki o dozwolonych rozszerzeniach (allowlist),
- blokuje pliki i foldery ukryte (zaczynające się od kropki),
- nie pokazuje listy plików w folderach,
- dodaje nagłówki bezpieczeństwa HTTP (m.in. Content-Security-Policy).

Uruchomienie (w folderze projektu):  python3 serve.py
Inny port:                            python3 serve.py 8001
Używa tylko biblioteki standardowej Pythona.
"""

import functools
import http.server
import os
import sys
import urllib.parse

HOST = "127.0.0.1"
FOLDER = os.path.dirname(os.path.abspath(__file__))

# Dozwolone rozszerzenia plików (allowlist) i ich typy MIME
DOZWOLONE = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
}

NAGLOWKI_BEZPIECZENSTWA = {
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
        "connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; "
        "frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cache-Control": "no-cache",
}


class BezpiecznyHandler(http.server.SimpleHTTPRequestHandler):
    """Obsługa żądań z kontrolą ścieżki i nagłówkami bezpieczeństwa."""

    server_version = "AeroStat"   # nie ujawniamy wersji Pythona w nagłówku Server
    sys_version = ""

    def send_head(self):
        sciezka = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        if sciezka.endswith("/"):
            sciezka += "index.html"
        czesci = [c for c in sciezka.split("/") if c]
        # Pliki i foldery ukryte (np. .git) oraz próby wyjścia z folderu (..)
        if any(c.startswith(".") for c in czesci):
            self.send_error(404, "Nie znaleziono")
            return None
        rozszerzenie = os.path.splitext(sciezka)[1].lower()
        if rozszerzenie not in DOZWOLONE:
            self.send_error(404, "Nie znaleziono")
            return None
        return super().send_head()

    def list_directory(self, path):
        # Bez listy plików w folderach
        self.send_error(404, "Nie znaleziono")
        return None

    def guess_type(self, path):
        return DOZWOLONE.get(os.path.splitext(path)[1].lower(), "application/octet-stream")

    def end_headers(self):
        for nazwa, wartosc in NAGLOWKI_BEZPIECZENSTWA.items():
            self.send_header(nazwa, wartosc)
        super().end_headers()


def main():
    port = 8000
    if len(sys.argv) > 1:
        if not sys.argv[1].isdigit() or not 1024 <= int(sys.argv[1]) <= 65535:
            print("Podaj numer portu od 1024 do 65535, np.: python3 serve.py 8001")
            sys.exit(1)
        port = int(sys.argv[1])
    handler = functools.partial(BezpiecznyHandler, directory=FOLDER)
    with http.server.ThreadingHTTPServer((HOST, port), handler) as serwer:
        print(f"AeroStat działa: http://{HOST}:{port}  (zatrzymanie: Ctrl + C)")
        try:
            serwer.serve_forever()
        except KeyboardInterrupt:
            print("\nSerwer zatrzymany.")


if __name__ == "__main__":
    main()
