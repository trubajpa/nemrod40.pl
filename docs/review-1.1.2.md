# Wersja 1.1.2 — publikacje i materiały wewnętrzne

Zmiana do przeglądu, bez publikacji i bez zapisu danych produkcyjnych.
Baza: 1.1.1, commit `1a14625`. Zastane prace nad importem i rejestrem urządzeń
pozostają poza tą zmianą. W repozytorium i katalogach nadrzędnych nie znaleziono AGENTS.md.

## Zachowanie aplikacji

- Edycja, widoczność i powrót do listy znajdują się pod dyskusją; pasek zawija się na telefonie.
- Formularze mają trzy checkboxy: Aktualności, Działalność, Publiczne. Wymagana jest
  co najmniej jedna sekcja. Nowy wpis jest domyślnie prywatny.
- `visibility` jest niezależne od `workflowState`. Zapis edycji nie zmienia statusu
  szkicu/oczekującego ani zapisanej widoczności. Zatwierdzenie jest osobną czynnością.
- Starsze `publicStatus`, identyfikatory, autorzy, daty i stare adresy pozostają zgodne.
  Aktualności i Działalność filtrują sekcję oraz dostęp. Forum pozostaje osobne.
- Treści wyróżnione dla członków pochodzą z Firestore dopiero po sprawdzeniu roli.
  Chronione zdjęcia i film korzystają z odczytu blob sprawdzanego regułami Storage;
  aplikacja nie generuje linków z tokenem. Film ładuje się na żądanie, bez autoplay.
- Znak w „Zakotwiczeni w regionie” to istniejący przezroczysty herb Nemrodu, mimo
  historycznej nazwy pliku `logo-pzl-dekoracyjne.png`. Biały wariant jest uzyskany
  filtrem CSS wyłącznie w tym miejscu. Oba główne CTA mają tę samą klasę złotego przycisku.

| Dostęp | Gość | Członek | Administrator |
| --- | --- | --- | --- |
| Opublikowane publiczne wpisy przypisane do sekcji | tak | tak | tak |
| Wpisy członkowskie i oczekujące | nie | tak | tak |
| Bezpośredni odczyt zachowanego szkicu | nie | tak, zgodnie z dotychczasowym modelem członkowskim | tak |
| Komentarze i reakcje | nie | tak, przy gotowym wpisie | tak |
| Propozycja nowego wpisu | nie | tak, dotychczasowa funkcja | tak |
| Edycja dowolnego wpisu / zatwierdzanie | nie | nie | tak |
| Biesiada, inwentaryzacja i ich media | nie | tak | tak |
| Nadpisanie lub usunięcie oryginałów `memberMedia` przez klienta | nie | nie | nie |

## Wymagana migracja przed uruchomieniem

Inspekcja produkcji była tylko do odczytu. Zastano 11 dokumentów announcements.
Plan aktualizuje ich metadane dostępu i sekcji, bez zastępowania treści, autorów,
dat, identyfikatorów ani podkolekcji komentarzy/reakcji. Brak przypisania do sekcji
w starym wpisie członkowskim oznacza Aktualności, nadal prywatne.

Istniejąca Biesiada (`legacy-biesiada-kola-lowieckiego-nemrod`) zostaje wymuszona
jako członkowska. Jej dotychczasowy adres nadal działa po zalogowaniu. Dotychczas
statyczna inwentaryzacja otrzymuje jeden nowy, prywatny dokument
`internal-device-inventory`, z zachowaną treścią i ośmioma zdjęciami. Data utworzenia
nowego dokumentu oznacza czas migracji, nie zmyśloną datę wydarzenia.

Film MP4 i osiem zdjęć urządzeń były publicznymi zasobami statycznymi. Zostają
usunięte z nowego pakietu strony. Dziesięć kopii w `memberMedia/<id>/<sha256>.<ext>`
obejmuje te dziewięć plików i prywatną kopię wspólnego herbu, używanego w Biesiadzie.
Sam ogólny herb pozostaje publiczny w innych miejscach strony.
Manifest: `scripts/internal-media-manifest.json`. Oryginały nie są kasowane ze
źródłowej kopii migracyjnej. Nie stwierdzono zewnętrznych linków z tokenem w tym
zestawie odwołań Biesiady/inwentaryzacji.

Prywatne lokalne materiały operatora (ignorowane przez Git):

- `.internal-media.local/source/` — oryginalne bajty, sprawdzone z manifestem;
- `.internal-media.local/original-media-1.1.1.zip` — kopia źródeł;
  SHA256 `BF149119B36094BB6E8C672D64CC444ED27549716E73D17CF8CFA5A48BCCCC9E`;
- `.internal-media.local/announcements-before.json` — snapshot do przeglądu;
- `.internal-media.local/plan.json` — warunkowy plan z czasami wersji dokumentów.

Plan z inspekcji ma SHA256
`4e9c4d8605b6781ca27e6fe4bd467720fd7b491d8ea238414a946e4371b5d2ea`.
Zmiana danych od czasu planowania wymaga ponownego planu i przeglądu.
Do wykonania potrzebna jest osobna zgoda obejmująca migrację danych, Storage,
reguły i indeks, a następnie publikację kodu. Ten etap niczego nie wdraża.

## Procedura wdrożenia po zatwierdzeniu

1. Zabezpieczyć bieżący artefakt strony oraz wdrożone reguły Firestore i Storage;
   wykonać pełny backup kolekcji z podkolekcjami. Lokalny snapshot dokumentów
   głównych nie zastępuje pełnego backupu. Zapewnić operatorowi prywatną kopię mediów.
2. Na czas przełączenia wstrzymać edycje. Utworzyć nowy indeks z
   `firestore.indexes.json` i zaczekać na gotowość. Nie usuwać starego indeksu.
3. Wdrożyć reguły Storage (nowy prefiks tylko dla członków, bez zapisów klientów).
4. Odświeżyć plan bez zapisów:

   ```powershell
   node scripts/migrate-internal-content.mjs --project nemrod40pl
   ```

5. Po przeglądzie konkretnego planu wykonać go z jego dokładną sumą:

   ```powershell
   $env:NEMROD_APPROVED_MEDIA_MIGRATION='1.1.2'
   node scripts/migrate-internal-content.mjs --project nemrod40pl --apply --approved-plan-sha <SHA256_ZATWIERDZONEGO_PLANU>
   Remove-Item Env:NEMROD_APPROVED_MEDIA_MIGRATION
   ```

   Skrypt sprawdza wszystkie źródła i wersje dokumentów przed kopiowaniem,
   nie nadpisuje innych obiektów, weryfikuje bajty, brak tokenów/publicznych ACL
   i anonimową odmowę odczytu każdej kopii. Dopiero potem wykonuje jeden atomowy,
   warunkowy commit dokumentów. Zapisuje receipt; nie usuwa oryginałów.
   Nie uruchamiać ponownie po sukcesie bez zbadania receipt.
6. Wdrożyć reguły Firestore oraz wyłącznie zatwierdzony commit strony istniejącym
   mechanizmem GitHub Pages. Wymagane są obie zmiany: sam frontend nie zabezpiecza
   danych, a nowe publiczne zapytania wymagają metadanych i indeksu.
7. Anonimowo sprawdzić stary adres Biesiady, API i wszystkie stare adresy statyczne
   oraz nowe obiekty Storage; sprawdzić sesje członka/admina i numer 1.1.2.
   Stary URL pliku nie może zwracać filmu/zdjęcia (fallback HTML/404 nie jest plikiem).
   Potwierdzić usunięcie publicznych kopii z aktualnego artefaktu i cache CDN.

CORS pozostaje bez zmian. Dotychczas publicznych kopii pobranych przez odbiorców,
cache pośredników i historii Git nie da się odebrać samą migracją. Nie przepisujemy
historii repozytorium. Do zakończenia zatwierdzonego przełączenia produkcja 1.1.1
nadal zawiera stare publiczne zasoby. Nie należy ogłaszać ich ochrony przed wdrożeniem.
GitHub Actions przed wysłaniem artefaktu uruchamia `scripts/check-private-artifact.mjs`:
sprawdza nazwy, sumy bajtów usuniętych plików oraz odwołania/metadane w plikach tekstowych.

## Wycofanie

Wycofanie danych jest możliwe na podstawie backupu, a kopie mediów nie są kasowane.
Nie przywracać automatycznie Biesiady jako publicznej ani starych publicznych plików
wraz z artefaktem 1.1.1. Bezpieczny rollback interfejsu musi zachować nowe prywatne
metadane, reguły i usunięcie publicznych mediów. Przywracanie pełnego starego
artefaktu/reguł wymaga osobnej decyzji, ponieważ ponownie ujawniłoby te materiały.

## Odbiór lokalny dla Pawła i zarządu

W lokalnym podglądzie sprawdzić Start i O kole, złote CTA i biały herb. Na szerokości
360 i 390 px otworzyć menu dotykiem oraz podmenu klawiszami Enter/Spacja.
W publikacji przejść pod komentarze: powrót, widoczność i administratorowe Edytuj
mają się zawijać bez kolizji. Otworzyć nowy formularz: Publiczne ma być odznaczone;
odznaczenie obu sekcji blokuje zapis. Na istniejącym wpisie sprawdzić zapis
bez zmiany zaznaczeń i statusu. W emulatorze można używać wyłącznie kont testowych.
Na produkcji nie tworzyć wpisów testowych. Przed publikacją zapoznać się z planem
migracji powyżej — sam kod 1.1.2 nie jest samodzielnym wdrożeniem.

## Wyniki kontroli 2026-12-24

Kontrole uruchomiono na izolowanej kopii plików indeksu Git, bez zastanych prac:

- testy aplikacji: 35 plików, 210 testów — PASS;
- pełny istniejący zestaw emulatorowy Auth/Functions/Firestore/Storage:
  16 plików, 130 testów — PASS; w tym trzy role, kombinacje sekcji/widoczności,
  zachowanie szkicu/oczekującego, odmowy odczytu/zapisu i migracja faktycznym adapterem;
- backend: 11 testów — PASS, lint backendu — PASS;
- lint frontendu/skryptów i build z włączonym Storage — PASS;
- kontrola publicznego artefaktu: 26 plików, brak chronionych oryginałów i metadanych — PASS;
- build zgłasza znane ostrzeżenie o rozmiarze pakietu; nie przerywa kompilacji.

Ręcznie otwarto podgląd gościa na komputerze i obejrzano nagłówek/stronę główną.
Pełna kontrola formularzy, białego herbu, obu CTA i paska pod komentarzami oraz
kontrola 360/390 px i Enter/Spacja pozostają **niewykonane ręcznie**. Narzędzie
przeglądarkowe zgłaszało `The browser access host is unavailable`; natywne
sterowanie działającym Chrome wielokrotnie przerywało akcje komunikatem
`user input was detected in this window`. Nie nadpisywano równoległej pracy użytkownika.
Testy komponentów sprawdzają role, kolejność dolnego paska, trzy checkboxy,
domyślną prywatność i zachowanie ustawień; nie zastępują odbioru wizualnego.

Lokalny podgląd: `http://127.0.0.1:4175/`. Korzysta wyłącznie z syntetycznych danych
projektu `demo-nemrod40` w emulatorach. Ignorowana konfiguracja developerska
`.internal-media.local/preview-vite.config.mjs` dołącza połączenia z emulatorami
i sesję konta testowego; nie jest częścią commita ani artefaktu produkcyjnego.
Do przeglądu ról można otworzyć:

- `http://127.0.0.1:4175/?reviewRole=guest`
- `http://127.0.0.1:4175/aktualnosci/wpis/review?reviewRole=member`
- `http://127.0.0.1:4175/aktualnosci/wpis/review?reviewRole=admin`

Podgląd wyświetla „1.1.2 · review”. Odłączenie emulatorów wyłącza dane testowe;
nie następuje przełączenie na produkcję. Nie ma publicznego wdrożenia podglądu.
Żadne konto, rola, wpis, komentarz, reakcja ani plik produkcyjny nie zostały zmienione.
