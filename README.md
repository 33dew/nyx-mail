<div align="center">

<img src=".github/assets/icon.svg" width="80" height="80" alt="Nyx Mail">

# Nyx Mail

**Poczta w stylu Gmaila na własnym serwerze.**

Szybki klient webowy i PWA dla serwera [Stalwart](https://stalw.art), z panelem administratora<br>
do zarządzania domenami, skrzynkami i aliasami. Bez reklam, bez śledzenia, na Twoim VPS.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Node 24](https://img.shields.io/badge/node-24-5FA04E?logo=nodedotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-API-E36002?logo=hono&logoColor=white)
![JMAP](https://img.shields.io/badge/protokół-JMAP-5B43D6)
![PWA](https://img.shields.io/badge/PWA-iOS%20%C2%B7%20Android%20%C2%B7%20desktop-5A0FC8)

[Funkcje](#funkcje) ·
[Zrzuty ekranu](#zrzuty-ekranu) ·
[Architektura](#architektura) ·
[Uruchomienie](#uruchomienie-lokalnie) ·
[Wdrożenie](#wdrożenie-produkcyjne)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/thread-dark.webp">
  <img src="docs/screenshots/thread.webp" alt="Skrzynka odbiorcza z otwartym wątkiem">
</picture>

---

## Funkcje

**Poczta**

- Lista wątków, podgląd obok listy i widok pełnoekranowy, gwiazdki, archiwum, spam i kosz.
- Wyszukiwanie po całej skrzynce, foldery i etykiety, zaznaczanie wielu wątków i akcje zbiorcze.
- Bezpieczne wyświetlanie HTML: treść w odizolowanej ramce z własną polityką CSP, zdalne obrazy dopiero po kliknięciu.
- Skróty klawiszowe znane z Gmaila (`j` `k` `o` `e` `#` `s` `x` `/` `?`).

**Pisanie**

- Edytor z formatowaniem, załączniki do 50 MB z paskiem postępu, autouzupełnianie odbiorców.
- Wersje robocze zapisywane w tle, odpowiedź, odpowiedź wszystkim, przekazanie i szybka odpowiedź pod wątkiem.
- Wysyłanie z aliasów: kilka adresów nadawcy na jednym koncie, osobny podpis dla każdego adresu.

**Konta i powiadomienia**

- Do 5 kont zalogowanych jednocześnie i przełączanie bez ponownego logowania.
- Powiadomienia push (Web Push z VAPID) o nowej poczcie, działające także na iPhonie po dodaniu do ekranu głównego.
- Licznik nieprzeczytanych na ikonie aplikacji.

**Telefon**

- Osobny interfejs mobilny: przesunięcie w prawo archiwizuje, w lewo usuwa, przytrzymanie zaznacza.
- Instalacja jako PWA, jasny i ciemny motyw zgodny z ustawieniami systemu.

**Panel administratora**

- Domeny z automatycznym sprawdzaniem rekordów MX, SPF, DKIM i DMARC oraz konkretną podpowiedzią, co poprawić.
- Kreator dodawania domeny: rekordy DNS do skopiowania jednym kliknięciem, klucze DKIM generowane przez serwer, eksport w formacie BIND.
- Skrzynki z limitem miejsca, aliasami i rolą administratora, generator haseł tymczasowych i reset hasła.
- Aliasy i listy dystrybucyjne (także na adresy spoza serwera) oraz catch-all dla każdej domeny.
- Uprawnienia egzekwuje Stalwart: panel działa z danymi zalogowanego użytkownika, więc zwykłe konto po prostu nie ma do niego dostępu.

## Zrzuty ekranu

| | |
| :---: | :---: |
| ![Skrzynka odbiorcza](docs/screenshots/inbox.webp) | ![Skrzynka w ciemnym motywie](docs/screenshots/inbox-dark.webp) |
| Skrzynka odbiorcza | Ciemny motyw |
| ![Nowa wiadomość](docs/screenshots/compose.webp) | ![Domeny w panelu administratora](docs/screenshots/admin-domains.webp) |
| Pisanie wiadomości z wyborem nadawcy | Domeny ze stanem rekordów DNS |
| ![Kreator domeny](docs/screenshots/admin-dns.webp) | ![Nowa skrzynka](docs/screenshots/admin-new-mailbox.webp) |
| Kreator domeny: rekordy DNS | Zakładanie skrzynki |

<p align="center">
  <img src="docs/screenshots/m-inbox.webp" width="24%" alt="Skrzynka na telefonie">
  <img src="docs/screenshots/m-thread.webp" width="24%" alt="Wątek na telefonie">
  <img src="docs/screenshots/m-thread-dark.webp" width="24%" alt="Wątek na telefonie, ciemny motyw">
  <img src="docs/screenshots/m-admin.webp" width="24%" alt="Panel administratora na telefonie">
</p>

## Architektura

```
            przeglądarka / PWA
                    │ HTTPS
              ┌─────▼─────┐
              │   nginx   │  pliki statyczne, TLS
              └─────┬─────┘
                    │ /api
              ┌─────▼─────┐      ┌──────────────────┐
              │  Nyx API  │──────▶  Stalwart (JMAP)  │  SMTP · IMAP · DKIM · spam
              │   Hono    │      └──────────────────┘
              └─────┬─────┘
                    │
                 SQLite        sesje, subskrypcje push, klucze VAPID
```

- **Frontend** (`apps/web`): React 19, TanStack Query, Vite i `vite-plugin-pwa`. Cała poczta idzie przez JMAP, bez IMAP w przeglądarce.
- **API** (`apps/api`): Hono uruchamiany bezpośrednio przez Node 24 (`--experimental-strip-types`, bez kroku budowania). Przekazuje żądania JMAP do Stalwarta, trzyma sesje i wysyła powiadomienia push.
- **Sesje**: hasło do skrzynki jest szyfrowane AES-256-GCM i przechowywane po stronie serwera, przeglądarka dostaje tylko losowy token w ciasteczku `HttpOnly`.
- **Push**: dla każdego konta z włączonymi powiadomieniami API nasłuchuje strumienia zdarzeń JMAP (EventSource) i wysyła Web Push tylko o nowej, nieprzeczytanej poczcie w Odebranych.
- **Panel administratora** korzysta z API zarządzania Stalwarta (obiekty `x:Domain`, `x:Account`, `x:MailingList`) przez to samo proxy JMAP. Jedyny dodatkowy endpoint to sprawdzanie DNS, który porównuje plik strefy z serwera z odpowiedziami publicznych resolverów.

Zabezpieczenia API: sprawdzanie nagłówka `Origin` dla żądań zmieniających dane, limit prób logowania, nagłówki bezpieczeństwa, pobieranie załączników jako `attachment` z restrykcyjnym CSP.

## Uruchomienie lokalnie

Wymagania: Node 24, pnpm i działający serwer Stalwart (lokalnie albo zdalnie) z kontem pocztowym.

```sh
git clone https://github.com/33dew/nyx-mail.git
cd nyx-mail
pnpm install
cp apps/api/.env.example apps/api/.env
```

W `apps/api/.env` ustaw adres Stalwarta i klucz sesji:

```sh
STALWART_URL=https://mail.example.com
SESSION_SECRET=$(openssl rand -hex 32)
```

```sh
pnpm dev
```

Aplikacja działa pod `http://localhost:5173`, API pod `http://127.0.0.1:8787` (Vite przekazuje do niego `/api`). Zaloguj się adresem i hasłem konta ze Stalwarta.

### Konfiguracja

| Zmienna            | Domyślnie               | Opis                                                          |
| ------------------ | ----------------------- | ------------------------------------------------------------- |
| `STALWART_URL`     | `http://127.0.0.1:8080` | adres HTTP Stalwarta                                          |
| `SESSION_SECRET`   | losowy w trybie dev     | 32 bajty jako 64 znaki hex, wymagany w produkcji              |
| `MAIL_HOST`        |                         | publiczna nazwa serwera pocztowego, np. `mail.example.com`    |
| `DATABASE_PATH`    | `nyx-mail.db`           | plik SQLite z sesjami i subskrypcjami push                    |
| `HOST` / `PORT`    | `127.0.0.1` / `8787`    | adres nasłuchiwania API                                       |
| `SECURE_COOKIES`   | `true` w produkcji      | ciasteczka tylko przez HTTPS                                  |
| `TRUST_PROXY`      | `false`                 | ufaj `X-Forwarded-For` (włącz za nginx)                       |
| `SESSION_TTL_DAYS` | `30`                    | ważność sesji                                                 |
| `VAPID_*`          | generowane automatycznie | klucze Web Push, domyślnie tworzone i zapisywane w bazie     |

## Wdrożenie produkcyjne

Przykładowa konfiguracja jest w katalogu [`deploy/`](deploy): usługa systemd, vhost nginx i plik środowiskowy.

1. Postaw Stalwarta (np. z Dockera) z HTTP nasłuchującym na `127.0.0.1:8080` i skonfiguruj domenę pocztową.
2. Zbuduj frontend i skopiuj pliki na serwer:

   ```sh
   pnpm -C apps/web build
   rsync -a apps/web/dist/ serwer:/opt/nyx-mail/web/
   rsync -a apps/api/src apps/api/package.json serwer:/opt/nyx-mail/api/
   ssh serwer 'cd /opt/nyx-mail/api && npm install --omit=dev'
   ```

3. Utwórz `/etc/nyx-mail.env` na podstawie [`deploy/nyx-mail.env.example`](deploy/nyx-mail.env.example) i katalog `/var/lib/nyx-mail` należący do użytkownika usługi.
4. Zainstaluj [`deploy/nyx-mail.service`](deploy/nyx-mail.service) i [`deploy/nginx.conf`](deploy/nginx.conf), uzyskaj certyfikat (np. `certbot --nginx`) i uruchom `systemctl enable --now nyx-mail`.

Kolejne aktualizacje robi skrypt `pnpm run deploy` ([`scripts/deploy.sh`](scripts/deploy.sh)): typecheck, build, rsync i restart usługi. Host i adres ustawisz zmiennymi `DEPLOY_HOST` i `DEPLOY_URL`.

### Dostęp do panelu administratora

Panel pojawia się w menu konta tylko dla użytkowników z rolą administratora w Stalwarcie. Rolę nadasz w panelu Stalwarta albo przez CLI:

```sh
stalwart-cli update Account <id> --field 'roles={"@type":"Admin"}'
```

Później kolejnych administratorów można wskazywać już z poziomu Nyx Mail (opcja „Administrator serwera” przy skrzynce).

## Struktura repozytorium

```
apps/
  api/        Hono: sesje, proxy JMAP, Web Push, sprawdzanie DNS
  web/        React 19: poczta, ustawienia, panel administratora, PWA
deploy/       przykładowe pliki systemd, nginx i środowiska
scripts/      skrypt wdrożenia
docs/         zrzuty ekranu
```

## Licencja

[MIT](LICENSE) © 2026 Michał Romanowski
