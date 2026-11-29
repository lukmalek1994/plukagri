# Mój portfel

Aplikacja do monitorowania portfela inwestycyjnego (kokpit, strategie, PIT-38, inflacja) z zapisem danych w Google Sheets.
Kod jest publiczny, dane nie – trafiają wyłącznie do arkusza Google właściciela i do jego przeglądarki.

Pliki: `index.html` – gotowa aplikacja; `src/` – źródła; `build.py` – składa `src/` w `index.html`.


Aplikacja to jeden plik `index.html`. Nie potrzebuje serwera ani bazy danych. Dane trzymasz w swoim arkuszu Google, a kopia zostaje w przeglądarce.

---

## Krok 1. Strona na GitHub Pages (ok. 5 minut)

1. Zaloguj się na github.com i kliknij **New repository**.
   - Nazwa: `plukagri`
   - Widoczność: **Public** (darmowe GitHub Pages tego wymaga, a w repozytorium jest tylko kod, bez Twoich danych)
   - Kliknij **Create repository**.
2. Plik `index.html` jest już w tym repozytorium.
3. Wejdź w **Settings → Pages**. W polu *Source* wybierz **Deploy from a branch**, branch **main**, folder **/(root)**, potem **Save**.
4. Po ok. minucie strona działa pod adresem: `https://lukmalek1994.github.io/plukagri/`

> ⚠️ Nigdy nie wrzucaj do repozytorium plików z eksportu (`portfel-….json`, `transakcje-….csv`). Wtedy Twoje dane byłyby publiczne.

Aplikacja działa od razu, ale dane zapisują się wtedy tylko w przeglądarce. Żeby trafiały też do arkusza Google, wykonaj krok 2.

---

## Krok 2. Połączenie z Google Sheets (ok. 15 minut, jednorazowo)

Robisz to raz. Dzięki temu aplikacja może zapisywać dane w **Twoim** arkuszu po zalogowaniu **Twoim** kontem Google.

1. Wejdź na **console.cloud.google.com** i zaloguj się swoim kontem Google.
2. Na górze kliknij wybór projektu, potem **Nowy projekt**. Nazwa: `Portfel`. Kliknij **Utwórz** i wybierz ten projekt.
3. Włącz Google Sheets API: w menu **Interfejsy API i usługi → Biblioteka** wyszukaj **Google Sheets API** i kliknij **Włącz**.
4. Ustaw ekran zgody: **Interfejsy API i usługi → Ekran zgody OAuth** (lub *Google Auth Platform*).
   - Nazwa aplikacji: `Mój portfel`. Jako e-mail podaj swój adres.
   - Odbiorcy: **Zewnętrzni**.
   - W sekcji **Użytkownicy testowi** dodaj swój adres Gmail.
   - Zostaw aplikację w trybie **Testowanie**. Nie publikuj jej. Tylko użytkownicy testowi, czyli Ty, mogą się zalogować.
5. Utwórz identyfikator: **Interfejsy API i usługi → Dane logowania → Utwórz dane logowania → Identyfikator klienta OAuth**.
   - Typ aplikacji: **Aplikacja internetowa**
   - **Autoryzowane źródła JavaScript:** dodaj `https://lukmalek1994.github.io` (bez `/plukagri` i bez ukośnika na końcu)
   - Kliknij **Utwórz** i skopiuj **Identyfikator klienta**. Wygląda tak: `123456789-abc…apps.googleusercontent.com`.
6. Otwórz swoją aplikację i wejdź w **Ustawienia i Google**.
   - **Client ID:** wklej identyfikator z punktu 5.
   - **ID arkusza:** wklej ID swojego arkusza (z adresu między `/d/` a `/edit`) albo zostaw puste – aplikacja założy nowy arkusz.
   - Kliknij **Zaloguj przez Google**.
7. Google pokaże ostrzeżenie „Aplikacja nie została zweryfikowana”. To normalne, bo to Twoja prywatna aplikacja. Kliknij **Zaawansowane → Otwórz Mój portfel (niebezpieczne)** i zezwól na dostęp do arkuszy.
8. Aplikacja sama doda w arkuszu zakładki (Transakcje, Dywidendy, Wpłaty, Strategie…) i od tej chwili zapisuje do niego każdą zmianę.

**Drugie urządzenie (np. telefon):** otwórz ten sam adres. W Ustawieniach wklej ten sam Client ID oraz **ID arkusza**, czyli fragment adresu arkusza między `/d/` a `/edit`. Potem zaloguj się.

---

---

## Ceny złota, srebra i krypto (Yahoo Finance)

Google Finance słabo radzi sobie z kruszcami, dlatego dla złota, srebra i BTC aplikacja używa Yahoo Finance przez mały skrypt w arkuszu:

1. Otwórz arkusz z danymi i wybierz **Rozszerzenia → Apps Script**.
2. Usuń przykładowy kod, wklej zawartość pliku `Portfel_Ceny.gs` z tego repozytorium i kliknij **Zapisz**.
3. W aplikacji, w zakładce **Instrumenty i ceny**, wpisz symbol z przedrostkiem `YAHOO:`, np. `YAHOO:GC=F` (złoto), `YAHOO:SI=F` (srebro), `YAHOO:BTC-USD`. Dla złota, srebra i BTC te symbole są już ustawione domyślnie.

Ceny odświeżają się raz dziennie, przy pierwszym otwarciu aplikacji. Inne instrumenty mogą dalej korzystać z Google Finance (np. `LON:CSPX`, `WSE:PKN`) albo również z Yahoo (`YAHOO:CSPX.L`, `YAHOO:PKN.WA`).

**Wyszukiwanie symboli:** w „Instrumenty i ceny → ＋ Instrument” wpisz nazwę lub ticker (np. `cspx`, `orlen`, `złoto`) i kliknij **Szukaj**. Aplikacja zapyta Yahoo Finance przez Twój arkusz (funkcja `YAHOO_SZUKAJ` ze skryptu, wyniki w zakładce „Szukaj”). Kliknięcie wyniku uzupełnia ticker, nazwę, klasę, walutę i symbol. Gdy nic się nie znajdzie, wpisz dane ręcznie.

## Moje finanse – potwierdzenia przelewów

Zakładka **Moje finanse → Potwierdzenia przelewów** przechowuje potwierdzenia przelewów (PDF lub zdjęcie).

- Dane przelewu (data, rodzaj, kwota, odbiorca, tytuł, kategoria, bank) trafiają do zakładki **Finanse** w arkuszu.
- Plik trafia na **Twój Google Drive**, do folderu „Portfel – potwierdzenia przelewów”. Aplikacja widzi tylko pliki, które sama tam wgrała (uprawnienie `drive.file`).
- **Jednorazowo:** w Google Cloud Console (projekt `Portfel`) włącz **Google Drive API** (*Interfejsy API i usługi → Biblioteka → Google Drive API → Włącz*). Przy następnym logowaniu Google zapyta o zgodę na pliki – zaznacz ją.
- Przelew na konto inwestycyjne można od razu powiązać z wpisem w „Wpłaty i wypłaty” (albo utworzyć nową wpłatę z tych danych).

## Moje finanse – dokumenty PIT

Zakładka **Moje finanse → Dokumenty PIT** przechowuje PIT-8C, zeznania PIT-38, UPO, potwierdzenia zapłaty i pisma z urzędu.

- Dane dokumentu trafiają do zakładki **Dokumenty PIT** w arkuszu, a plik na Twój Google Drive do folderu „Portfel – dokumenty PIT/<rok>”.
- Dla wybranego roku aplikacja pokazuje listę kontrolną: PIT-8C od każdego konta „Opodatkowane” ze sprzedażą lub dywidendami w tym roku, PIT-38, UPO i potwierdzenie zapłaty (gdy jest podatek do zapłaty), obok podatku wyliczonego przez aplikację.

## Moje finanse – paragony z zakupu i sprzedaży metali

Zakładka **Moje finanse → Paragony – metale** przechowuje paragony i faktury z zakupu i sprzedaży złota, srebra i innych kruszców (zdjęcie lub PDF).

- Dane trafiają do zakładki **Paragony metale** w arkuszu, a plik na Google Drive do folderu „Portfel – paragony metale/<rok>”.
- Paragon można powiązać z transakcją kupna lub sprzedaży metalu. Aplikacja pokazuje listę „Transakcje metali bez paragonu” (jednym kliknięciem tworzy paragon z danymi z transakcji), a przy zakupie w pozycjach portfela pojawia się ikonka 🧾.

## Monitor sklepów (np. Chińska Panda 2026)

Zakładka **Planowanie → Monitor sklepów** pilnuje polskich sklepów z metalami i powiadamia na telefon, gdy pojawi się szukana moneta.

- Lista sklepów i ustawienia (fraza, wykluczenia, cena maksymalna, temat ntfy, co ile minut) zapisują się w arkuszach **Monitor sklepów** i **Monitor – ustawienia**.
- Sprawdza je skrypt `Portfel_Ceny.gs` (wklej aktualną wersję w Rozszerzenia → Apps Script), a uruchamiasz go w menu arkusza **Portfel → 🪙 Włącz monitor sklepów**. Działa co 5–30 minut, także przy zamkniętej aplikacji.
- Dla sklepu wystarczy domena (typ „auto” – skrypt sam znajdzie wyszukiwarkę), adres strony z listą (typ „lista”, `{q}` = fraza) albo adres produktu (typ „produkt”).
- Dostępność skrypt czyta ze strony produktu (dane schema.org, a gdy ich brak – teksty typu „Dodaj do koszyka” / „Brak w magazynie”). Wyniki: arkusze **Monitor – stan** i **Monitor – sklepy**.
- Powiadomienia: push przez darmową aplikację **ntfy** (zasubskrybuj temat pokazany w aplikacji) i/lub e-mail. Każda zmiana stanu na „dostępny” (opcjonalnie „przedsprzedaż” / „na zamówienie”) daje jedno powiadomienie.
- Chińska Panda od 2016 r. ma 30 g, nie 1 oz – domyślny filtr szuka „panda” + „2026” i pomija złote, kolorowane i inne roczniki.

## Informacje rynkowe (stopy procentowe, oczekiwania, inflacja)

Zakładka **Informacje rynkowe** (w menu pod „Portfel – pozycje”) pokazuje:

- obecne stopy NBP, Fed i EBC oraz terminy najbliższych posiedzeń,
- oczekiwania rynku: dla Fed szanse na obniżkę lub podwyżkę na każdym posiedzeniu (z kontraktów Fed Funds, metodą jak w CME FedWatch), dla RPP przybliżenie z WIBOR i rentowności obligacji,
- inflację (Polska, USA, strefa euro), rentowności obligacji 2- i 10-letnich, kursy USD/PLN i EUR/PLN,
- kalendarz najbliższych decyzji i odczytów danych, automatyczne podsumowanie,
- wpływ zmian stóp i inflacji na Twoje obligacje skarbowe (ROR/DOR – stopa NBP, COI/EDO/ROS/ROD – inflacja).

Dane pobiera **GitHub Actions** (`.github/workflows/rynek.yml`, skrypt `scripts/rynek.py`) dwa razy dziennie i zapisuje w `dane/rynek.json`. Ten plik zawiera tylko publiczne dane rynkowe, nic z Twojego portfela. Aplikacja tylko go odczytuje.

- **Pierwsze uruchomienie / ręczne odświeżenie:** GitHub → **Actions** → „Dane rynkowe (zakładka Informacje)” → **Run workflow**.
- Gdy któreś źródło nie zadziała, w zakładce (sekcja „Źródła danych”) widać, które, a w jego miejscu zostają dane z ostatniego udanego pobrania.
- **Przegląd tygodniowy** (`dane/tydzien.json`): raz w tygodniu (poniedziałek rano) zaplanowane zadanie Claude przegląda CME FedWatch, oczekiwania wobec RPP i EBC oraz konsensus ekonomistów i zapisuje krótkie podsumowanie ze źródłami. Format pliku: `data`, `komentarz` (lista zdań), `fed` (`opis`, `posiedzenia`: `data`, `obnizka`, `bez_zmian`, `podwyzka` jako ułamki 0–1, `zrodlo`), `rpp` (`opis`, `posiedzenia`: `data`, `oczekiwanie`, `fra`: `kontrakt`, `wartosc`, `konsensus`, `zrodlo`), `ebc` (`opis`, `konsensus`, `zrodlo`), `zrodla` (`tytul`, `url`).
- **Terminy posiedzeń** są wpisane na początku `scripts/rynek.py` (słownik `POSIEDZENIA`). Gdy RPP opublikuje harmonogram na nowy rok, skrypt spróbuje go odczytać ze strony NBP sam; FOMC i EBC trzeba dopisać ręcznie.

## Jak to działa na co dzień

- **Zapis:** każda zmiana w aplikacji trafia do arkusza w ciągu 1–2 sekund. Stan widać w plakietce u góry („Zapisano w Google Sheets ✓”).
- **Logowanie w każdej sesji:** po otwarciu aplikacji kliknij raz plakietkę, żeby się zalogować. Google ze względów bezpieczeństwa nie pozwala logować się bez kliknięcia. Bez logowania zmiany czekają w przeglądarce i wyślą się po zalogowaniu.
- **Edycja w arkuszu:** zmiany wpisane bezpośrednio w arkuszu aplikacja wczyta po kliknięciu „Synchronizuj teraz”.
- **Ceny:** arkusz liczy je sam funkcją GOOGLEFINANCE na podstawie symbolu z „Instrumenty i ceny” (np. `LON:CSPX`, `NASDAQ:AAPL`, `WSE:PKN`, `CURRENCY:XAUUSD`). Gdy symbol nie działa, wpisz cenę ręcznie.
- **Kursy walut:** pobierają się z NBP przy otwarciu aplikacji. Kurs NBP z dnia poprzedzającego transakcję (do PIT-38) uzupełnia się sam w formularzu.
- **Historia wartości:** aplikacja zapisuje wartość portfela raz dziennie, przy pierwszym otwarciu danego dnia.
- **Inflacja:** pobiera się automatycznie raz dziennie (Polska: Eurostat HICP, USA: BLS CPI-U, z bazy FRED). Na jej podstawie kokpit pokazuje zysk realny.
- **Portfele docelowe:** w Ustawieniach ustawiasz koszyki z celami % dla całego portfela i osobno dla każdego konta. Koszyk może zawierać kilka instrumentów (np. CORE = CSPX + IWDA). Rebalansing widać na kokpicie (wybór portfela z listy) i na stronie każdego konta.
- **Konta:** każde konto ma w menu własną stronę (pozycje, strategie, gotówka, wpłaty). Nowe dodajesz przez „＋ Dodaj konto”, usuwasz w „Edytuj / usuń konto”.
- **Zakładka „Podsumowanie” w arkuszu:** aplikacja buduje ją sama (kafelki, strategie, konta, instrumenty z alokacją 2.1, wykresy). Liczy się formułami z danych arkusza, więc działa także bez aplikacji. Przebudowuje się po dodaniu nowej strategii, konta lub instrumentu; ręcznie: Ustawienia → „Odśwież Podsumowanie w arkuszu”.
- **Tryb demonstracyjny:** Ustawienia → „Wczytaj przykładowy portfel” pokazuje aplikację na danych przykładowych (wbudowanych w aplikację, nie w repozytorium). Twoje dane wracają po kliknięciu „Wróć do moich danych”; w trybie demo nic nie trafia do arkusza.
- **Kopia zapasowa:** dane są w arkuszu Google (z historią wersji: *Plik → Historia wersji*), w przeglądarce, a dodatkowo możesz je zapisać przyciskiem *Eksport* w Ustawieniach.

## Bezpieczeństwo

- W kodzie na GitHubie nie ma żadnych haseł ani kluczy. Client ID jest publicznym identyfikatorem i sam niczego nie otwiera.
- Do arkusza ma dostęp tylko osoba zalogowana na Twoje konto Google. Aplikacja jest w trybie testowym, więc zalogować się możesz wyłącznie Ty. Ktoś z linkiem do strony zobaczy pustą aplikację.
- Zalecane: włącz weryfikację dwuetapową na koncie Google.
