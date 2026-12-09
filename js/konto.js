// =========================================================
// konto.js – panel „Konto”: logowanie, wylogowanie, ulubione
// lotniska, strona rejestracji oraz blokada pobierania CSV
// dla osób niezalogowanych.
//
// Zabezpieczenia (etap „Bezpieczeństwo i ochrona danych”):
// - hasło NIE jest zapisywane: zapisujemy tylko sól i skrót PBKDF2-SHA-256
//   (600 000 iteracji, Web Crypto API),
// - walidacja danych: atrybuty HTML5 + wyrażenia regularne + reguły w JS,
// - limit nieudanych logowań (blokada na 60 s) i informacja o próbach,
// - sesja w sessionStorage, ważna 30 minut bez aktywności,
//   sprawdzana przy każdym odczycie (konto musi istnieć),
// - dane z pamięci przeglądarki są sprawdzane (allowlist), a nie
//   przyjmowane bezwarunkowo.
//
// OGRANICZENIE: aplikacja nie ma serwera. Wszystko dzieje się
// w przeglądarce, więc osoba z dostępem do tego komputera może zmienić
// zapisane dane. Prawdziwe konta wymagają backendu (opis w luki.md).
// =========================================================

// Cały kod jest w osobnym zakresie (funkcja wywoływana od razu).
// Wcześniej funkcje odczytaj() i zapisz() z theme.js i konto.js
// nadpisywały się nawzajem, przez co motyw nie zapisywał się poprawnie.
(function () {
  'use strict';

  // Nazwy wpisów w pamięci przeglądarki
  const KLUCZ_KONTA = 'aerostat-konta';       // localStorage: [{ login, sol, skrot, iteracje }]
  const KLUCZ_SESJA = 'aerostat-sesja';       // sessionStorage: { login, ostatnio }
  const KLUCZ_ULUBIONE = 'aerostat-ulubione'; // localStorage: { login: [nazwy lotnisk] }
  const KLUCZ_PROBY = 'aerostat-proby';       // localStorage: { login: { nieudane, blokadaDo, odOstatniego } }

  // Limity i reguły
  const ZASADY = {
    LOGIN_MIN: 3,
    LOGIN_MAX: 20,
    HASLO_MIN: 8,
    HASLO_MAX: 64,
    MAKS_KONT: 20,              // tyle kont można założyć w jednej przeglądarce
    MAKS_ULUBIONYCH: 15,        // tyle jest lotnisk w danych
    MAKS_PROB: 5,               // nieudane logowania przed blokadą
    BLOKADA_MS: 60 * 1000,      // czas blokady po 5 nieudanych próbach
    SESJA_MS: 30 * 60 * 1000,   // sesja wygasa po 30 min bez aktywności
    ITERACJE: 600000            // PBKDF2-SHA-256 (zalecenie OWASP)
  };

  // Wyrażenia regularne (allowlist – opisują, co JEST dozwolone)
  // Login: 3–20 znaków, litery a–z / A–Z, cyfry oraz . _ -; na początku i końcu litera lub cyfra
  const WZORZEC_LOGIN = /^[A-Za-z0-9][A-Za-z0-9._-]{1,18}[A-Za-z0-9]$/;
  // Hasło: 8–64 znaki bez spacji, co najmniej jedna mała litera, jedna wielka i jedna cyfra
  const WZORZEC_HASLO = /^(?=\S*[a-ząćęłńóśźż])(?=\S*[A-ZĄĆĘŁŃÓŚŹŻ])(?=\S*\d)\S{8,64}$/;
  // Zapis szesnastkowy soli (16 bajtów) i skrótu (32 bajty)
  const WZORZEC_SOL = /^[0-9a-f]{32}$/;
  const WZORZEC_SKROT = /^[0-9a-f]{64}$/;

  // Lotniska z pliku data/LOTY.csv (kolumna port_lotniczy) – allowlist dla ulubionych
  const LOTNISKA = [
    'Bydgoszcz',
    'Gdańsk im. Lecha Wałęsy',
    'Katowice - Pyrzowice',
    'Kraków - Balice',
    'Lotnisko Chopina w Warszawie',
    'Lotnisko Warszawa - Radom',
    'Lublin',
    'Olsztyn-Mazury',
    'Poznań - Ławica',
    'Rzeszów - Jasionka',
    'Szczecin - Goleniów',
    'Warszawa/Modlin',
    'Wrocław - Strachowice',
    'Zielona Góra - Babimost',
    'Łódź',
  ];

  // Funkcje panelu Konto, z których korzystają gwiazdki ulubionych.
  // Właściwą treść dostają w uruchomPanelKonta(); do tego czasu nic nie robią.
  let otworzPanelKonta = function () {};
  let odswiezPanelKonta = function () {};

  // --- Odczyt i zapis pamięci przeglądarki (zawsze w try/catch) ---
  // Uszkodzony JSON albo zablokowana pamięć nie mogą zatrzymać strony.
  function odczytaj(klucz, domyslna, magazyn) {
    try {
      const tekst = (magazyn || localStorage).getItem(klucz);
      return tekst === null ? domyslna : JSON.parse(tekst);
    } catch {
      return domyslna;
    }
  }

  function zapisz(klucz, wartosc, magazyn) {
    try {
      (magazyn || localStorage).setItem(klucz, JSON.stringify(wartosc));
    } catch {
      // Brak zapisu nie psuje strony.
    }
  }

  function usun(klucz, magazyn) {
    try {
      (magazyn || localStorage).removeItem(klucz);
    } catch {
      // Nic nie robimy.
    }
  }

  function czyObiekt(wartosc) {
    return wartosc !== null && typeof wartosc === 'object' && !Array.isArray(wartosc);
  }

  // --- Walidacja ---
  // Długość sprawdzamy PRZED dopasowaniem wyrażenia regularnego.
  function poprawnyLogin(login) {
    return typeof login === 'string' &&
      login.length >= ZASADY.LOGIN_MIN && login.length <= ZASADY.LOGIN_MAX &&
      WZORZEC_LOGIN.test(login);
  }

  // Zwraca komunikat błędu albo null, gdy dane są poprawne
  function sprawdzRejestracje(login, haslo, haslo2) {
    if (login === '' || haslo === '' || haslo2 === '') {
      return 'Uzupełnij wszystkie pola.';
    }
    if (login.length < ZASADY.LOGIN_MIN || login.length > ZASADY.LOGIN_MAX) {
      return `Nazwa użytkownika musi mieć od ${ZASADY.LOGIN_MIN} do ${ZASADY.LOGIN_MAX} znaków.`;
    }
    if (!WZORZEC_LOGIN.test(login)) {
      return 'Nazwa użytkownika może zawierać tylko litery bez polskich znaków, cyfry oraz . _ - i musi zaczynać się oraz kończyć literą lub cyfrą.';
    }
    if (haslo.length < ZASADY.HASLO_MIN || haslo.length > ZASADY.HASLO_MAX) {
      return `Hasło musi mieć od ${ZASADY.HASLO_MIN} do ${ZASADY.HASLO_MAX} znaków.`;
    }
    if (!WZORZEC_HASLO.test(haslo)) {
      return 'Hasło musi zawierać małą literę, wielką literę i cyfrę oraz nie może zawierać spacji.';
    }
    // Reguła zależności między polami: hasło nie może zawierać loginu
    if (haslo.toLowerCase().includes(login.toLowerCase())) {
      return 'Hasło nie może zawierać nazwy użytkownika.';
    }
    // Reguła zależności między polami: oba hasła muszą być takie same
    if (haslo !== haslo2) {
      return 'Hasła nie są takie same.';
    }
    return null;
  }

  // --- Kryptografia (Web Crypto API) ---
  function naHex(bajty) {
    return Array.from(new Uint8Array(bajty), b => b.toString(16).padStart(2, '0')).join('');
  }

  function zHex(tekst) {
    return new Uint8Array(tekst.match(/../g).map(b => parseInt(b, 16)));
  }

  // Skrót hasła: PBKDF2-SHA-256 z solą i dużą liczbą iteracji (celowo wolny).
  // Sam SHA-256 jest za szybki do przechowywania haseł.
  async function skrotHasla(haslo, solHex, iteracje) {
    const material = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(haslo), 'PBKDF2', false, ['deriveBits']);
    const bity = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: zHex(solHex), iterations: iteracje }, material, 256);
    return naHex(bity);
  }

  // Porównanie bez wczesnego przerwania (czas nie zależy od miejsca różnicy)
  function rowneTeksty(a, b) {
    if (a.length !== b.length) {
      return false;
    }
    let roznica = 0;
    for (let i = 0; i < a.length; i++) {
      roznica |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return roznica === 0;
  }

  // --- Dane kont ---
  // Odczytane konta sprawdzamy: zły rekord jest pomijany, a nie przyjmowany
  function poprawneKonto(konto) {
    return czyObiekt(konto) && poprawnyLogin(konto.login) &&
      typeof konto.sol === 'string' && WZORZEC_SOL.test(konto.sol) &&
      typeof konto.skrot === 'string' && WZORZEC_SKROT.test(konto.skrot) &&
      Number.isInteger(konto.iteracje) && konto.iteracje >= 100000 && konto.iteracje <= 2000000;
  }

  function pobierzKonta() {
    const lista = odczytaj(KLUCZ_KONTA, []);
    return Array.isArray(lista) ? lista.filter(poprawneKonto).slice(0, ZASADY.MAKS_KONT) : [];
  }

  function znajdzKonto(login) {
    const szukany = String(login).toLowerCase();
    return pobierzKonta().find(k => k.login.toLowerCase() === szukany) || null;
  }

  // Stare konta (z jawnym hasłem z poprzedniej wersji strony) zamieniamy
  // na skrót, a jawne hasło usuwamy. Usuwamy też starą sesję z localStorage.
  async function migrujStareKonta() {
    usun(KLUCZ_SESJA, localStorage);
    const lista = odczytaj(KLUCZ_KONTA, []);
    if (!Array.isArray(lista) || !lista.some(k => czyObiekt(k) && 'haslo' in k)) {
      return;
    }
    const nowe = [];
    for (const konto of lista) {
      if (poprawneKonto(konto)) {
        nowe.push(konto);
      } else if (czyObiekt(konto) && poprawnyLogin(konto.login) && typeof konto.haslo === 'string' &&
                 konto.haslo.length <= ZASADY.HASLO_MAX) {
        const sol = naHex(crypto.getRandomValues(new Uint8Array(16)));
        nowe.push({ login: konto.login, sol: sol, skrot: await skrotHasla(konto.haslo, sol, ZASADY.ITERACJE), iteracje: ZASADY.ITERACJE });
      }
    }
    zapisz(KLUCZ_KONTA, nowe.slice(0, ZASADY.MAKS_KONT));
  }

  // --- Sesja (sessionStorage – znika po zamknięciu karty) ---
  function rozpocznijSesje(login) {
    zapisz(KLUCZ_SESJA, { login: login, ostatnio: Date.now() }, sessionStorage);
  }

  // Zwraca login zalogowanej osoby albo null.
  // Sesja jest ważna tylko, gdy ma poprawny format, nie wygasła
  // i należy do istniejącego konta.
  function pobierzZalogowanego() {
    const sesja = odczytaj(KLUCZ_SESJA, null, sessionStorage);
    const teraz = Date.now();
    const poprawna = czyObiekt(sesja) && poprawnyLogin(sesja.login) &&
      Number.isFinite(sesja.ostatnio) && sesja.ostatnio <= teraz &&
      teraz - sesja.ostatnio < ZASADY.SESJA_MS;
    const konto = poprawna ? znajdzKonto(sesja.login) : null;
    if (!konto) {
      if (sesja !== null) {
        usun(KLUCZ_SESJA, sessionStorage);
      }
      return null;
    }
    // Aktywność przedłuża sesję
    if (teraz - sesja.ostatnio > 60 * 1000) {
      rozpocznijSesje(konto.login);
    }
    return konto.login;
  }

  function wyloguj() {
    usun(KLUCZ_SESJA, sessionStorage);
  }

  // --- Ulubione (tylko nazwy z listy LOTNISKA, bez powtórzeń) ---
  function oczyscUlubione(lista) {
    if (!Array.isArray(lista)) {
      return [];
    }
    return lista.filter((nazwa, i) => LOTNISKA.includes(nazwa) && lista.indexOf(nazwa) === i)
      .slice(0, ZASADY.MAKS_ULUBIONYCH);
  }

  function pobierzUlubione(login) {
    const wszystkie = odczytaj(KLUCZ_ULUBIONE, {});
    return czyObiekt(wszystkie) && Object.prototype.hasOwnProperty.call(wszystkie, login)
      ? oczyscUlubione(wszystkie[login]) : [];
  }

  function zapiszUlubione(login, lista) {
    const odczytane = odczytaj(KLUCZ_ULUBIONE, {});
    const wszystkie = czyObiekt(odczytane) ? odczytane : {};
    wszystkie[login] = oczyscUlubione(lista);
    zapisz(KLUCZ_ULUBIONE, wszystkie);
  }

  // --- Nieudane logowania ---
  function pobierzProby(login) {
    const wszystkie = odczytaj(KLUCZ_PROBY, {});
    const wpis = czyObiekt(wszystkie) ? wszystkie[login.toLowerCase()] : null;
    return {
      nieudane: czyObiekt(wpis) && Number.isInteger(wpis.nieudane) ? wpis.nieudane : 0,
      blokadaDo: czyObiekt(wpis) && Number.isFinite(wpis.blokadaDo) ? wpis.blokadaDo : 0,
      odOstatniego: czyObiekt(wpis) && Number.isInteger(wpis.odOstatniego) ? wpis.odOstatniego : 0
    };
  }

  function zapiszProby(login, wpis) {
    const odczytane = odczytaj(KLUCZ_PROBY, {});
    const wszystkie = czyObiekt(odczytane) ? odczytane : {};
    wszystkie[login.toLowerCase()] = wpis;
    zapisz(KLUCZ_PROBY, wszystkie);
  }

  // --- Rejestracja i logowanie ---
  // Dodaje konto i od razu loguje. Zwraca komunikat błędu albo null.
  async function zarejestruj(login, haslo) {
    const konta = pobierzKonta();
    if (znajdzKonto(login)) {
      return 'Taka nazwa użytkownika jest już zajęta.';
    }
    if (konta.length >= ZASADY.MAKS_KONT) {
      return `W tej przeglądarce można założyć najwyżej ${ZASADY.MAKS_KONT} kont.`;
    }
    const sol = naHex(crypto.getRandomValues(new Uint8Array(16)));
    const skrot = await skrotHasla(haslo, sol, ZASADY.ITERACJE);
    konta.push({ login: login, sol: sol, skrot: skrot, iteracje: ZASADY.ITERACJE });
    zapisz(KLUCZ_KONTA, konta);
    rozpocznijSesje(login);
    return null;
  }

  // Sprawdza dane logowania. Zwraca { ok, komunikat, nieudaneWczesniej }.
  async function zaloguj(login, haslo) {
    const NIEPOPRAWNE = 'Nieprawidłowa nazwa użytkownika lub hasło.';
    if (login.length > ZASADY.LOGIN_MAX || haslo.length > ZASADY.HASLO_MAX) {
      return { ok: false, komunikat: NIEPOPRAWNE };
    }
    const proby = pobierzProby(login);
    const teraz = Date.now();
    if (proby.blokadaDo > teraz) {
      const sekundy = Math.ceil((proby.blokadaDo - teraz) / 1000);
      return { ok: false, komunikat: `Zbyt wiele nieudanych prób. Spróbuj ponownie za ${sekundy} s.` };
    }

    const konto = znajdzKonto(login);
    // Dla nieistniejącego konta też liczymy skrót – odpowiedź trwa podobnie długo
    const sol = konto ? konto.sol : '00000000000000000000000000000000';
    const skrot = await skrotHasla(haslo, sol, konto ? konto.iteracje : ZASADY.ITERACJE);

    if (!konto || !rowneTeksty(skrot, konto.skrot)) {
      proby.nieudane += 1;
      proby.odOstatniego += 1;
      if (proby.nieudane >= ZASADY.MAKS_PROB) {
        proby.nieudane = 0;
        proby.blokadaDo = teraz + ZASADY.BLOKADA_MS;
        zapiszProby(login, proby);
        return { ok: false, komunikat: `Zbyt wiele nieudanych prób. Logowanie zablokowane na ${ZASADY.BLOKADA_MS / 1000} s.` };
      }
      zapiszProby(login, proby);
      return { ok: false, komunikat: NIEPOPRAWNE };
    }

    zapiszProby(login, { nieudane: 0, blokadaDo: 0, odOstatniego: 0 });
    rozpocznijSesje(konto.login);
    return { ok: true, nieudaneWczesniej: proby.odOstatniego };
  }

  // ---------------------------------------------------------
  // Strona rejestracja.html: obsługa formularza
  // ---------------------------------------------------------
  function obsluzRejestracje() {
    const formularz = document.getElementById('rejestracja-form');
    if (!formularz) {
      return; // to nie jest strona rejestracji
    }

    const komunikat = document.getElementById('rejestracja-komunikat');
    const sukces = document.getElementById('rejestracja-sukces');
    const przyciskWyslij = formularz.querySelector('button[type="submit"]');

    formularz.addEventListener('submit', async function (zdarzenie) {
      zdarzenie.preventDefault();

      const login = formularz.elements['login'].value.trim();
      const haslo = formularz.elements['haslo'].value;
      const haslo2 = formularz.elements['haslo2'].value;

      // Walidacja w JS działa także wtedy, gdy ktoś usunie atrybuty HTML5
      const blad = sprawdzRejestracje(login, haslo, haslo2);
      if (blad) {
        komunikat.textContent = blad;
        return;
      }

      przyciskWyslij.disabled = true;
      komunikat.textContent = 'Tworzenie konta…';
      try {
        const bladZapisu = await zarejestruj(login, haslo);
        if (bladZapisu) {
          komunikat.textContent = bladZapisu;
          return;
        }
      } catch (bladKrypto) {
        console.error('AeroStat: błąd rejestracji', bladKrypto);
        komunikat.textContent = 'Nie udało się utworzyć konta. Strona wymaga połączenia HTTPS lub adresu 127.0.0.1.';
        return;
      } finally {
        przyciskWyslij.disabled = false;
      }

      // Konto utworzone i zalogowane – pokazujemy potwierdzenie
      komunikat.textContent = '';
      formularz.reset();
      formularz.hidden = true;
      sukces.hidden = false;
      document.getElementById('rejestracja-login-info').textContent = login;
    });
  }

  // ---------------------------------------------------------
  // Panel Konto w nagłówku
  // ---------------------------------------------------------
  function uruchomPanelKonta() {
    const przycisk = document.querySelector('.account-btn');
    const panel = document.getElementById('konto-panel');
    if (!przycisk || !panel) {
      return;
    }

    const widokLogowania = document.getElementById('konto-logowanie');
    const widokZalogowany = document.getElementById('konto-zalogowany');
    const formLogowania = document.getElementById('login-form');
    const bladLogowania = document.getElementById('login-blad');
    const komunikatKonta = document.getElementById('konto-komunikat');
    const nazwaZalogowanego = document.getElementById('konto-nazwa');
    const wybor = document.getElementById('ulubione-wybor');
    const formUlubione = document.getElementById('ulubione-form');
    const listaUlubionych = document.getElementById('ulubione-lista');
    const przyciskWyloguj = document.getElementById('wyloguj-btn');

    // Lista do wyboru uzupełniana z tej samej tablicy co wyżej
    LOTNISKA.forEach(function (nazwa) {
      const opcja = document.createElement('option');
      opcja.value = nazwa;
      opcja.textContent = nazwa;
      wybor.appendChild(opcja);
    });

    // --- Otwieranie i zamykanie ---
    function ustawPanel(otwarty) {
      panel.hidden = !otwarty;
      przycisk.setAttribute('aria-expanded', otwarty ? 'true' : 'false');
    }

    przycisk.addEventListener('click', function () {
      ustawPanel(panel.hidden);
    });

    document.addEventListener('keydown', function (zdarzenie) {
      if (zdarzenie.key === 'Escape' && !panel.hidden) {
        ustawPanel(false);
        przycisk.focus();
      }
    });

    // Uwaga: używamy composedPath(), bo po kliknięciu „Usuń” lista się odświeża
    // i kliknięty przycisk znika z dokumentu – zwykłe panel.contains() by go nie znalazło.
    document.addEventListener('click', function (zdarzenie) {
      const sciezka = zdarzenie.composedPath();
      if (!panel.hidden && sciezka.indexOf(panel) === -1 && sciezka.indexOf(przycisk) === -1) {
        ustawPanel(false);
      }
    });

    // --- Widok: logowanie albo zalogowana osoba ---
    function odswiezWidokPanelu() {
      const login = pobierzZalogowanego();
      if (!login) {
        widokLogowania.hidden = false;
        widokZalogowany.hidden = true;
        przycisk.setAttribute('aria-label', 'Konto – zaloguj się');
        return;
      }

      widokLogowania.hidden = true;
      widokZalogowany.hidden = false;
      nazwaZalogowanego.textContent = login;
      przycisk.setAttribute('aria-label', 'Konto – zalogowano jako ' + login);

      // Lista ulubionych lotnisk tej osoby
      listaUlubionych.textContent = '';
      const ulubione = pobierzUlubione(login);
      if (ulubione.length === 0) {
        const pusta = document.createElement('li');
        pusta.className = 'konto-pusta';
        pusta.textContent = 'Nie masz jeszcze ulubionych lotnisk.';
        listaUlubionych.appendChild(pusta);
      }
      ulubione.forEach(function (nazwa) {
        const pozycja = document.createElement('li');
        const tekst = document.createElement('span');
        tekst.textContent = nazwa;
        const usun = document.createElement('button');
        usun.type = 'button';
        usun.className = 'konto-usun';
        usun.textContent = 'Usuń';
        usun.setAttribute('aria-label', 'Usuń z ulubionych: ' + nazwa);
        usun.addEventListener('click', function () {
          zapiszUlubione(login, pobierzUlubione(login).filter(function (n) { return n !== nazwa; }));
          odswiezWidok();
        });
        pozycja.appendChild(tekst);
        pozycja.appendChild(usun);
        listaUlubionych.appendChild(pozycja);
      });
    }

    // Pełne odświeżenie: panel oraz wszystkie gwiazdki na stronie
    function odswiezWidok() {
      odswiezWidokPanelu();
      odswiezGwiazdki();
    }

    // Udostępniamy te funkcje gwiazdkom ulubionych (są poza panelem)
    otworzPanelKonta = function (komunikat) {
      ustawPanel(true);
      komunikatKonta.textContent = komunikat || '';
    };
    odswiezPanelKonta = odswiezWidok;

    // --- Logowanie ---
    const przyciskZaloguj = formLogowania.querySelector('button[type="submit"]');
    formLogowania.addEventListener('submit', async function (zdarzenie) {
      zdarzenie.preventDefault();
      const login = formLogowania.elements['login'].value.trim();
      const haslo = formLogowania.elements['haslo'].value;

      if (login === '' || haslo === '') {
        bladLogowania.textContent = 'Wpisz nazwę użytkownika i hasło.';
        return;
      }

      przyciskZaloguj.disabled = true;
      bladLogowania.textContent = 'Sprawdzanie…';
      let wynik;
      try {
        wynik = await zaloguj(login, haslo);
      } catch (bladKrypto) {
        console.error('AeroStat: błąd logowania', bladKrypto);
        wynik = { ok: false, komunikat: 'Logowanie wymaga połączenia HTTPS lub adresu 127.0.0.1.' };
      } finally {
        przyciskZaloguj.disabled = false;
      }

      if (!wynik.ok) {
        bladLogowania.textContent = wynik.komunikat;
        formLogowania.elements['haslo'].value = '';
        return;
      }

      bladLogowania.textContent = '';
      formLogowania.reset();
      // Informacja (alert) o nieudanych próbach logowania na to konto
      komunikatKonta.textContent = wynik.nieudaneWczesniej > 0
        ? `Uwaga: od ostatniego logowania było ${wynik.nieudaneWczesniej} nieudanych prób logowania na to konto.`
        : '';
      odswiezWidok();
    });

    // --- Wylogowanie ---
    przyciskWyloguj.addEventListener('click', function () {
      wyloguj();
      komunikatKonta.textContent = '';
      odswiezWidok();
    });

    // --- Dodawanie ulubionego lotniska ---
    formUlubione.addEventListener('submit', function (zdarzenie) {
      zdarzenie.preventDefault();
      const login = pobierzZalogowanego();
      if (!login) {
        return;
      }
      const nazwa = wybor.value;
      const ulubione = pobierzUlubione(login);
      if (!LOTNISKA.includes(nazwa)) {
        komunikatKonta.textContent = 'Wybierz lotnisko z listy.';
        return;
      }
      if (ulubione.indexOf(nazwa) !== -1) {
        komunikatKonta.textContent = 'To lotnisko już jest na liście.';
        return;
      }
      ulubione.push(nazwa);
      zapiszUlubione(login, ulubione);
      komunikatKonta.textContent = '';
      odswiezWidok();
    });

    // --- Blokada pobierania CSV dla niezalogowanych ---
    // Przyciski eksportu mają atrybut data-wymaga-logowania (wcześniej
    // rozpoznawaliśmy je po napisie „Pobierz CSV”, co było kruche).
    // Ta kontrola działa w przeglądarce, więc nie zastępuje kontroli na serwerze.
    document.addEventListener('click', function (zdarzenie) {
      const przyciskCsv = zdarzenie.target.closest ? zdarzenie.target.closest('[data-wymaga-logowania]') : null;
      if (!przyciskCsv) {
        return;
      }
      if (pobierzZalogowanego()) {
        return; // zalogowany – pobieranie działa normalnie
      }
      // Niezalogowany: nie pozwalamy na zdarzenie kliknięcia i otwieramy panel
      zdarzenie.preventDefault();
      zdarzenie.stopImmediatePropagation();
      ustawPanel(true);
      komunikatKonta.textContent = 'Pobieranie CSV jest dostępne tylko dla zalogowanych.';
    }, true); // true = faza przechwytywania, działa przed skryptami stron

    odswiezWidok();
  }

  // ---------------------------------------------------------
  // Gwiazdki ulubionych lotnisk (☆ = nie ma w ulubionych, ★ = jest)
  // - w tabelach Rankingu i Zmian: gwiazdka przed nazwą lotniska,
  // - w Porównywarce i Sezonowości: gwiazdka obok listy wyboru lotniska.
  // Ulubione zapisują się tylko po zalogowaniu.
  // ---------------------------------------------------------

  // Tabele, w których wiersze zawierają nazwę lotniska
  const TABELE_Z_LOTNISKAMI = ['ranking-body', 'zmiany-body'];
  // Listy wyboru lotniska, przy których stawiamy gwiazdkę
  const LISTY_LOTNISK = ['por-airport-1', 'por-airport-2', 'por-airport-3', 'season-airport'];

  function czyUlubione(nazwa) {
    const login = pobierzZalogowanego();
    return login ? pobierzUlubione(login).indexOf(nazwa) !== -1 : false;
  }

  // Dodaje lotnisko do ulubionych albo je usuwa
  function przelaczUlubione(nazwa) {
    const login = pobierzZalogowanego();
    if (!login) {
      otworzPanelKonta('Zaloguj się, aby zapisywać ulubione lotniska.');
      return;
    }
    const lista = pobierzUlubione(login);
    const nowaLista = lista.indexOf(nazwa) === -1
      ? lista.concat([nazwa])
      : lista.filter(function (n) { return n !== nazwa; });
    zapiszUlubione(login, nowaLista);
    odswiezPanelKonta(); // odświeża listę w panelu i wszystkie gwiazdki
  }

  // Ustawia wygląd i opis gwiazdki dla danego lotniska
  function ustawGwiazdke(przycisk, nazwa) {
    const ulubione = czyUlubione(nazwa);
    przycisk.textContent = ulubione ? '★' : '☆';
    przycisk.setAttribute('aria-pressed', ulubione ? 'true' : 'false');
    przycisk.setAttribute('aria-label', 'Ulubione lotnisko: ' + nazwa);
    przycisk.title = ulubione ? 'Usuń z ulubionych' : 'Dodaj do ulubionych';
  }

  function utworzGwiazdke(nazwa) {
    const przycisk = document.createElement('button');
    przycisk.type = 'button';
    przycisk.className = 'fav-star';
    przycisk.dataset.lotnisko = nazwa;
    przycisk.addEventListener('click', function (zdarzenie) {
      // Bez tego kliknięcie „dotarłoby” do dokumentu i od razu zamknęło otwarty panel
      if (!pobierzZalogowanego()) {
        zdarzenie.stopPropagation();
      }
      przelaczUlubione(przycisk.dataset.lotnisko);
    });
    ustawGwiazdke(przycisk, nazwa);
    return przycisk;
  }

  // Dodaje gwiazdkę do wiersza tabeli (do komórki, która zaczyna się nazwą lotniska)
  function udekorujWiersz(wiersz) {
    if (wiersz.querySelector('.fav-star')) {
      return;
    }
    const komorki = wiersz.querySelectorAll('td');
    for (let i = 0; i < komorki.length; i++) {
      const pierwszy = komorki[i].firstChild;
      const tekst = pierwszy && pierwszy.nodeType === Node.TEXT_NODE ? pierwszy.textContent.trim() : '';
      if (LOTNISKA.indexOf(tekst) !== -1) {
        komorki[i].classList.add('fav-cell');
        komorki[i].insertBefore(utworzGwiazdke(tekst), pierwszy);
        wiersz.classList.toggle('fav-row', czyUlubione(tekst));
        return;
      }
    }
  }

  // Gwiazdka obok listy wyboru lotniska
  function dodajGwiazdkeDoListy(id) {
    const lista = document.getElementById(id);
    if (!lista) {
      return;
    }
    // Lista i gwiazdka w jednej linii
    const obudowa = document.createElement('span');
    obudowa.className = 'fav-select';
    lista.parentNode.insertBefore(obudowa, lista);
    obudowa.appendChild(lista);

    const gwiazdka = utworzGwiazdke(lista.value);
    obudowa.appendChild(gwiazdka);

    function aktualizuj() {
      const nazwa = lista.value;
      gwiazdka.dataset.lotnisko = nazwa;
      gwiazdka.hidden = LOTNISKA.indexOf(nazwa) === -1; // np. pusta opcja „brak”
      if (!gwiazdka.hidden) {
        ustawGwiazdke(gwiazdka, nazwa);
      }
    }

    lista.addEventListener('change', aktualizuj);
    // Opcje dochodzą dopiero po wczytaniu CSV – wtedy też odświeżamy gwiazdkę
    new MutationObserver(aktualizuj).observe(lista, { childList: true });
    aktualizuj();
  }

  // Odświeża wszystkie gwiazdki i podświetlenie wierszy (np. po zalogowaniu)
  function odswiezGwiazdki() {
    document.querySelectorAll('.fav-star').forEach(function (przycisk) {
      const nazwa = przycisk.dataset.lotnisko;
      if (LOTNISKA.indexOf(nazwa) === -1) {
        return;
      }
      ustawGwiazdke(przycisk, nazwa);
      const wiersz = przycisk.closest('tr');
      if (wiersz) {
        wiersz.classList.toggle('fav-row', czyUlubione(nazwa));
      }
    });
  }

  function uruchomGwiazdki() {
    TABELE_Z_LOTNISKAMI.forEach(function (id) {
      const tbody = document.getElementById(id);
      if (!tbody) {
        return;
      }
      // Skrypty stron rysują tabele na nowo po każdej zmianie filtrów,
      // więc obserwujemy dodawanie wierszy i za każdym razem dokładamy gwiazdki.
      const obserwator = new MutationObserver(function () {
        tbody.querySelectorAll('tr').forEach(udekorujWiersz);
      });
      obserwator.observe(tbody, { childList: true });
      tbody.querySelectorAll('tr').forEach(udekorujWiersz);
    });

    LISTY_LOTNISK.forEach(dodajGwiazdkeDoListy);
  }

  // Uruchamiamy po wczytaniu HTML
  document.addEventListener('DOMContentLoaded', function () {
    uruchomPanelKonta();
    obsluzRejestracje();
    uruchomGwiazdki();
    // Stare konta z jawnym hasłem zamieniamy na skrót (jednorazowo)
    if (window.crypto && crypto.subtle) {
      migrujStareKonta().then(() => odswiezPanelKonta()).catch(blad => console.error('AeroStat: migracja kont', blad));
    }
  });
})();
