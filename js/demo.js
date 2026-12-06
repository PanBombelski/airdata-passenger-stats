'use strict';
/* global AeroStatDane */ // obiekt z js/dane.js
// =========================================================
// demo.js – strona „Bezpieczeństwo”: demonstracja
// 1) funkcji skrótu SHA-256 i wykrywania zmian (integralność),
// 2) szyfrowania i deszyfrowania AES-GCM (Web Crypto API),
// 3) kodowania Base64 (to NIE jest ochrona danych).
// Wszystkie wyniki są wstawiane przez textContent (jako tekst, nie HTML).
// Nie używamy tu prawdziwych sekretów ani danych osobowych.
// =========================================================

(function () {
  const $ = id => document.getElementById(id);
  const MAKS_TEKST = 500;

  // --- Pomocnicze: bajty <-> Base64 / szesnastkowo ---
  function bajtyNaBase64(bajty) {
    let tekst = '';
    new Uint8Array(bajty).forEach(b => { tekst += String.fromCharCode(b); });
    return btoa(tekst);
  }

  function tekstNaBase64(tekst) {
    return bajtyNaBase64(new TextEncoder().encode(tekst));
  }

  function base64NaTekst(b64) {
    const bajty = Uint8Array.from(atob(b64), z => z.charCodeAt(0));
    return new TextDecoder().decode(bajty);
  }

  // Walidacja pola tekstowego: niepuste, w limicie długości
  function sprawdzTekst(pole, komunikat) {
    const tekst = pole.value;
    if (tekst.trim() === '') {
      komunikat.textContent = 'Wpisz tekst.';
      return null;
    }
    if (tekst.length > MAKS_TEKST) {
      komunikat.textContent = `Tekst może mieć najwyżej ${MAKS_TEKST} znaków.`;
      return null;
    }
    komunikat.textContent = '';
    return tekst;
  }

  // =========================================================
  // 1. SHA-256 i integralność
  // =========================================================
  async function skrotTekstu(tekst) {
    return AeroStatDane.sha256Hex(new TextEncoder().encode(tekst));
  }

  // Zmienia jeden znak tekstu (ostatnią cyfrę albo ostatni znak)
  function zmienJedenZnak(tekst) {
    const i = tekst.search(/\d(?!.*\d)/);
    if (i !== -1) {
      const cyfra = (Number(tekst[i]) + 1) % 10;
      return tekst.slice(0, i) + cyfra + tekst.slice(i + 1);
    }
    const ostatni = tekst.slice(-1) === 'a' ? 'b' : 'a';
    return tekst.slice(0, -1) + ostatni;
  }

  function uruchomSkrot() {
    const formularz = $('demo-hash-form');
    const pole = $('demo-hash-tekst');
    const komunikat = $('demo-hash-blad');

    formularz.addEventListener('submit', async function (zdarzenie) {
      zdarzenie.preventDefault();
      const tekst = sprawdzTekst(pole, komunikat);
      if (tekst === null) {
        return;
      }
      const zmieniony = zmienJedenZnak(tekst);
      const [skrotA, skrotB] = await Promise.all([skrotTekstu(tekst), skrotTekstu(zmieniony)]);
      $('demo-hash-oryginal').textContent = tekst;
      $('demo-hash-skrot-a').textContent = skrotA;
      $('demo-hash-zmieniony').textContent = zmieniony;
      $('demo-hash-skrot-b').textContent = skrotB;
      $('demo-hash-wynik').textContent = skrotA === skrotB
        ? 'Skróty są takie same – dane się nie zmieniły.'
        : 'Skróty są różne → wykryto zmianę danych (zmieniono tylko jeden znak).';
      $('demo-hash-wyniki').hidden = false;
    });

    // Kontrola integralności pliku z danymi aplikacji
    $('demo-plik-btn').addEventListener('click', async function () {
      const wynik = $('demo-plik-wynik');
      $('demo-plik-oczekiwany').textContent = AeroStatDane.OCZEKIWANY_SHA256;
      try {
        const odpowiedz = await fetch(AeroStatDane.PLIK_DANYCH, { cache: 'no-cache' });
        if (!odpowiedz.ok) {
          throw new Error('status ' + odpowiedz.status);
        }
        const skrot = await AeroStatDane.sha256Hex(await odpowiedz.arrayBuffer());
        $('demo-plik-obliczony').textContent = skrot;
        wynik.textContent = skrot === AeroStatDane.OCZEKIWANY_SHA256
          ? 'Zgodne – plik data/LOTY.csv nie został zmieniony.'
          : 'NIEZGODNE – plik data/LOTY.csv został zmieniony. Strony z danymi go odrzucą.';
      } catch (blad) {
        console.error('AeroStat: kontrola pliku', blad);
        $('demo-plik-obliczony').textContent = '—';
        wynik.textContent = 'Nie udało się pobrać pliku z danymi.';
      }
      $('demo-plik-wyniki').hidden = false;
    });
  }

  // =========================================================
  // 2. Szyfrowanie AES-GCM
  // =========================================================
  // Klucz istnieje tylko w pamięci tej karty i nie da się go odczytać
  // (extractable: false). Po odświeżeniu strony znika.
  let klucz = null;
  let ostatni = null; // { iv, szyfrogram }

  function uruchomSzyfrowanie() {
    const formularz = $('demo-aes-form');
    const pole = $('demo-aes-tekst');
    const komunikat = $('demo-aes-blad');
    const przyciskOdszyfruj = $('demo-aes-odszyfruj');
    const przyciskZmien = $('demo-aes-zmien');

    formularz.addEventListener('submit', async function (zdarzenie) {
      zdarzenie.preventDefault();
      const tekst = sprawdzTekst(pole, komunikat);
      if (tekst === null) {
        return;
      }
      klucz = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      // Nowy, losowy wektor IV (12 bajtów) przy każdym szyfrowaniu
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const szyfrogram = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, klucz, new TextEncoder().encode(tekst));
      ostatni = { iv: iv, szyfrogram: new Uint8Array(szyfrogram) };

      $('demo-aes-jawny').textContent = tekst;
      $('demo-aes-iv').textContent = bajtyNaBase64(iv);
      $('demo-aes-szyfrogram').textContent = bajtyNaBase64(szyfrogram);
      $('demo-aes-odszyfrowany').textContent = '—';
      $('demo-aes-wynik').textContent = 'Zaszyfrowano kluczem AES-256 wygenerowanym w przeglądarce.';
      $('demo-aes-wyniki').hidden = false;
      przyciskOdszyfruj.disabled = false;
      przyciskZmien.disabled = false;
    });

    async function odszyfruj(dane) {
      try {
        const jawny = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ostatni.iv }, klucz, dane);
        $('demo-aes-odszyfrowany').textContent = new TextDecoder().decode(jawny);
        $('demo-aes-wynik').textContent = 'Odszyfrowano poprawnie – tekst jest taki sam jak przed szyfrowaniem.';
      } catch {
        // AES-GCM sprawdza znacznik uwierzytelniający: zmieniony szyfrogram jest odrzucany
        $('demo-aes-odszyfrowany').textContent = '—';
        $('demo-aes-wynik').textContent = 'Odszyfrowanie odrzucone: szyfrogram został zmieniony (znacznik uwierzytelniający GCM się nie zgadza).';
      }
    }

    przyciskOdszyfruj.addEventListener('click', function () {
      if (ostatni) {
        odszyfruj(ostatni.szyfrogram);
      }
    });

    przyciskZmien.addEventListener('click', function () {
      if (!ostatni) {
        return;
      }
      const zmieniony = ostatni.szyfrogram.slice();
      zmieniony[0] ^= 1; // zmiana jednego bitu
      $('demo-aes-szyfrogram').textContent = bajtyNaBase64(zmieniony) + '  (zmieniony 1 bit)';
      odszyfruj(zmieniony);
    });
  }

  // =========================================================
  // 3. Base64 – kodowanie, nie szyfrowanie
  // =========================================================
  function uruchomBase64() {
    const formularz = $('demo-b64-form');
    const pole = $('demo-b64-tekst');
    const komunikat = $('demo-b64-blad');
    formularz.addEventListener('submit', function (zdarzenie) {
      zdarzenie.preventDefault();
      const tekst = sprawdzTekst(pole, komunikat);
      if (tekst === null) {
        return;
      }
      const zakodowany = tekstNaBase64(tekst);
      $('demo-b64-zakodowany').textContent = zakodowany;
      $('demo-b64-odkodowany').textContent = base64NaTekst(zakodowany);
      $('demo-b64-wyniki').hidden = false;
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.crypto || !crypto.subtle) {
      $('demo-status').textContent = 'Demonstracje wymagają bezpiecznego połączenia (HTTPS lub adres 127.0.0.1).';
      return;
    }
    uruchomSkrot();
    uruchomSzyfrowanie();
    uruchomBase64();
  });
})();
