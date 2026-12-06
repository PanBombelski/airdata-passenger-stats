'use strict';
// =========================================================
// dane.js – wspólne wczytywanie danych z data/LOTY.csv
// oraz bezpieczny eksport do pliku CSV.
//
// Zabezpieczenia w tym pliku:
// 1. Kontrola integralności: skrót SHA-256 pobranego pliku musi być
//    równy skrótowi zapisanemu poniżej. Zmieniony plik nie jest pokazywany.
// 2. Walidacja każdego wiersza wyrażeniami regularnymi (allowlist),
//    z limitem długości sprawdzanym PRZED dopasowaniem.
// 3. Limit rozmiaru pliku.
// 4. Czytelne komunikaty błędów bez szczegółów technicznych
//    (szczegóły trafiają tylko do konsoli przeglądarki).
// 5. Eksport CSV odporny na wstrzykiwanie formuł (CSV injection).
//
// Strony korzystają z obiektu AeroStatDane – nic więcej nie trafia
// do zakresu globalnego.
// =========================================================

/* exported AeroStatDane */
const AeroStatDane = (function () {
  const PLIK_DANYCH = 'data/LOTY.csv';

  // Skrót SHA-256 pliku data/LOTY.csv (polecenie: sha256sum data/LOTY.csv).
  // Po świadomej aktualizacji danych trzeba tu wpisać nowy skrót.
  const OCZEKIWANY_SHA256 = '714bbe5e8a3185452ea1153815900f343e06a11311e32632dae00ea2b5ebb353';

  // Plik ma ok. 113 KB – większy plik uznajemy za błędny.
  const MAKS_ROZMIAR_BAJTOW = 512 * 1024;
  const MAKS_LICZBA_WIERSZY = 5000;

  const WYMAGANE_KOLUMNY = ['port_lotniczy', 'rok', 'kwartal', 'liczba_pasazerow', 'liczba_operacji_pasazerskich'];

  // Dozwolone formaty pól (allowlist). Każdy wzorzec opisuje CAŁE pole (^...$).
  const WZORCE = {
    // Nazwa lotniska: litery (także polskie), spacja, kropka, ukośnik i myślnik; 2–60 znaków
    lotnisko: /^[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż][A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż .\/-]{1,59}$/,
    // Rok: 1900–2099
    rok: /^(?:19|20)\d{2}$/,
    // Kwartał: jedna cyfra od 1 do 4
    kwartal: /^[1-4]$/,
    // Liczba pasażerów lub operacji: liczba całkowita ≥ 0, bez zer wiodących, do 9 cyfr
    liczba: /^(?:0|[1-9]\d{0,8})$/
  };
  const MAKS_DLUGOSC = { lotnisko: 60, rok: 4, kwartal: 1, liczba: 9 };

  // Błąd z komunikatem przeznaczonym dla użytkownika
  class BladDanych extends Error {
    constructor(komunikat) {
      super(komunikat);
      this.name = 'BladDanych';
    }
  }

  // Sprawdza pole: najpierw długość, potem wzorzec
  function poprawnePole(rodzaj, wartosc) {
    return typeof wartosc === 'string' &&
      wartosc.length <= MAKS_DLUGOSC[rodzaj] &&
      WZORCE[rodzaj].test(wartosc);
  }

  // Skrót SHA-256 jako tekst szesnastkowy (Web Crypto API)
  async function sha256Hex(bajty) {
    const skrot = await crypto.subtle.digest('SHA-256', bajty);
    return Array.from(new Uint8Array(skrot), b => b.toString(16).padStart(2, '0')).join('');
  }

  // Zamienia tekst pliku na listę poprawnych wierszy
  function parsuj(tekst) {
    const linie = tekst.replace(/^﻿/, '').trim().split(/\r?\n/);
    if (linie.length < 2 || linie.length > MAKS_LICZBA_WIERSZY) {
      throw new BladDanych('Plik z danymi ma nieprawidłowy format.');
    }
    const naglowki = linie.shift().split(';').map(n => n.trim());
    if (!WYMAGANE_KOLUMNY.every(k => naglowki.includes(k))) {
      throw new BladDanych('Plik z danymi ma nieprawidłowy format (brak wymaganych kolumn).');
    }
    const indeks = Object.fromEntries(WYMAGANE_KOLUMNY.map(k => [k, naglowki.indexOf(k)]));

    const wiersze = [];
    let odrzucone = 0;
    linie.forEach(linia => {
      if (!linia.trim()) {
        return;
      }
      const pola = linia.split(';').map(p => p.trim());
      const lotnisko = pola[indeks.port_lotniczy] || '';
      const rok = pola[indeks.rok] || '';
      const kwartal = pola[indeks.kwartal] || '';
      const pasazerowie = pola[indeks.liczba_pasazerow] || '';
      const operacje = pola[indeks.liczba_operacji_pasazerskich] || '';

      // Puste pole liczby = brak danych (to nie jest zero)
      const liczbaOk = v => v === '' || poprawnePole('liczba', v);
      if (!poprawnePole('lotnisko', lotnisko) || !poprawnePole('rok', rok) ||
          !poprawnePole('kwartal', kwartal) || !liczbaOk(pasazerowie) || !liczbaOk(operacje)) {
        odrzucone++;
        return;
      }
      wiersze.push({
        lotnisko: lotnisko,
        rok: Number(rok),
        kwartal: Number(kwartal),
        pasazerowie: pasazerowie === '' ? null : Number(pasazerowie),
        operacje: operacje === '' ? null : Number(operacje)
      });
    });

    if (!wiersze.length) {
      throw new BladDanych('Plik z danymi nie zawiera poprawnych wierszy.');
    }
    if (odrzucone) {
      console.warn(`AeroStat: pominięto ${odrzucone} wierszy o niepoprawnym formacie.`);
    }
    return wiersze;
  }

  // Pobiera plik, sprawdza rozmiar i skrót, zwraca poprawne wiersze
  async function wczytajWiersze() {
    if (!window.crypto || !crypto.subtle) {
      throw new BladDanych('Strona wymaga bezpiecznego połączenia (HTTPS lub adres 127.0.0.1), aby sprawdzić integralność danych.');
    }

    let odpowiedz;
    try {
      odpowiedz = await fetch(PLIK_DANYCH, { cache: 'no-cache' });
    } catch (blad) {
      console.error('AeroStat: błąd sieci przy pobieraniu danych', blad);
      throw new BladDanych('Nie udało się pobrać danych. Sprawdź połączenie i uruchom stronę przez serwer (instrukcja w README).');
    }
    if (!odpowiedz.ok) {
      console.error('AeroStat: serwer zwrócił status', odpowiedz.status);
      throw new BladDanych('Plik z danymi jest chwilowo niedostępny. Spróbuj odświeżyć stronę.');
    }

    const bajty = await odpowiedz.arrayBuffer();
    if (bajty.byteLength === 0 || bajty.byteLength > MAKS_ROZMIAR_BAJTOW) {
      throw new BladDanych('Plik z danymi ma nieprawidłowy rozmiar.');
    }

    const skrot = await sha256Hex(bajty);
    if (skrot !== OCZEKIWANY_SHA256) {
      console.error('AeroStat: niezgodny skrót SHA-256 danych', { oczekiwany: OCZEKIWANY_SHA256, otrzymany: skrot });
      throw new BladDanych('Dane nie przeszły kontroli integralności (skrót SHA-256 jest inny niż oczekiwany). Wyniki nie zostaną pokazane.');
    }

    return parsuj(new TextDecoder('utf-8').decode(bajty));
  }

  // Tekst komunikatu dla użytkownika – bez szczegółów technicznych
  function komunikatBledu(blad) {
    if (blad instanceof BladDanych) {
      return blad.message;
    }
    console.error('AeroStat: nieoczekiwany błąd', blad);
    return 'Wystąpił nieoczekiwany błąd. Odśwież stronę i spróbuj ponownie.';
  }

  // --- Eksport CSV ---

  // Liczba zapisana tekstem (np. "-3,4" albo "12"): nie jest formułą
  const WZORZEC_LICZBY_CSV = /^-?\d{1,12}(?:,\d{1,4})?$/;

  // Jedna komórka CSV. Tekst zaczynający się od = + - @ (albo tabulacji)
  // Excel mógłby potraktować jako formułę – dopisujemy wtedy apostrof.
  function komorkaCSV(wartosc) {
    if (wartosc === null || wartosc === undefined) {
      return '';
    }
    if (typeof wartosc === 'number') {
      return Number.isFinite(wartosc) ? String(wartosc) : '';
    }
    let tekst = String(wartosc);
    if (tekst.length <= 20 && WZORZEC_LICZBY_CSV.test(tekst)) {
      return tekst;
    }
    if (/^[=+\-@\t\r]/.test(tekst)) {
      tekst = "'" + tekst;
    }
    return '"' + tekst.replace(/"/g, '""') + '"';
  }

  // Zapisuje plik CSV: UTF-8 z BOM, średniki, wiersze oddzielone CRLF
  function pobierzPlikCSV(nazwaPliku, naglowek, wiersze) {
    const linie = [naglowek, ...wiersze].map(w => w.map(komorkaCSV).join(';'));
    const blob = new Blob(['﻿' + linie.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nazwaPliku.replace(/[^A-Za-z0-9._-]/g, '_');
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    wczytajWiersze: wczytajWiersze,
    komunikatBledu: komunikatBledu,
    komorkaCSV: komorkaCSV,
    pobierzPlikCSV: pobierzPlikCSV,
    sha256Hex: sha256Hex,
    OCZEKIWANY_SHA256: OCZEKIWANY_SHA256,
    PLIK_DANYCH: PLIK_DANYCH
  };
})();
