# Etap 1: nawigacja, konto i dostęp — wersja 1.1.0

Zmiana przygotowana na gałęzi `feat/navigation-access-stage1`, od `72f283c`.
Nie znaleziono AGENTS.md w projekcie ani sprawdzonych katalogach nadrzędnych.
Repozytorium zawierało już niezacommitowane prace nad importem i rejestrem
urządzeń; nie należy dołączać ich do tego wydania.

## Stan zastany i zmiana

Istniały: Firebase Auth (hasło i Google), polskie wiadomości resetowania hasła,
administracyjny callable wysyłający reset do istniejącego UID, zatwierdzanie
użytkowników i cofanie dostępu, chronione trasy, edycja publikacji w widokach,
reguły Firestore i Storage, pobieranie zdjęć jako chronione bloby, testy
uprawnień i workflow GitHub Pages.

Dodano grupy „O kole” i „Informacje” z istniejącymi podstronami. Członkowie
otrzymują bezpośrednio w menu członków koła, ogłoszenia, forum i rejestr.
Nagłówek zawiera ikonę logowania oraz menu konta i wylogowanie. Administrator
ma w nim zarządzanie użytkownikami. Dawny adres `/panel` przekierowuje na
`/konto`. Logowanie bez wcześniejszego adresu docelowego prowadzi do wspólnych
aktualności. Zapisane adresy forum, publikacji i urządzeń pozostają bez zmian.

Menu używa natywnych disclosures `details/summary`, obsługuje Tab, Escape,
zamykanie po wyborze, opuszczeniu nagłówka i kliknięciu poza nim. Układ mobilny
ma rozwijanie menu, a konto pozostaje dostępne w nagłówku. Wersja wyświetla
`1.1.0` i skrót commita nadany podczas budowania.

Aktywne profile z rolą inną niż `member` lub `admin` nie są już traktowane
jako członkowie: kontrola obejmuje interfejs, Firestore i Storage. Nie ma
migracji danych, zmiany oznaczeń publikacji ani produkcyjnego przełącznika ról.
Profil z brakującą lub nieznaną rolą wymaga sprawdzenia przez administratora.

Lint i testy pomijają lokalne kopie `*.local/` oraz zagnieżdżone zależności.
Zapobiega to uruchamianiu testów starych wydań znajdujących się w workspace.

## Dostęp

| Zasób / czynność | Gość | Członek | Administrator |
|---|---|---|---|
| Publiczne strony i zatwierdzone publikacje | Odczyt | Odczyt | Odczyt |
| Treści członkowskie i ich zdjęcia | Nie | Tak | Tak |
| Forum i ogłoszenia | Nie | Dotychczasowy odczyt i udział | Odczyt, udział i dotychczasowe zarządzanie |
| Rejestr urządzeń i chronione zdjęcia | Nie | Odczyt i dotychczasowe zgłoszenia/komentarze | Dodatkowo istniejące operacje administracyjne |
| Edycja opublikowanej treści w widoku | Nie | Nie | Tak, w istniejącym zakresie |
| Zarządzanie użytkownikami / administracyjny reset | Nie | Nie | Tak |
| Samodzielny reset istniejącego konta hasłowego | Tak | Tak | Tak |
| Samodzielne nadanie roli w API/Firestore | Nie | Nie | Nie; zmiany przez kontrolowany backend |

Konto zalogowane, ale niezatwierdzone, nie otrzymuje dostępu członkowskiego.
Konta wyłącznie Google zachowują dotychczasowy sposób logowania. Dodanie
hasła do takiego konta wymaga osobnego połączenia metod przez właściciela;
administracyjny reset nie tworzy ani nie łączy kont.

## Weryfikacja

Izolowana kopia plików przygotowanych do commita: 188 testów aplikacji w 30
plikach zakończonych powodzeniem, lint aplikacji i build zakończone powodzeniem.
Po końcowym dopracowaniu wzajemnego zamykania menu konta i menu mobilnego
ponownie przeszło 5 testów nawigacji. Backend: 11 testów i lint bez błędów.
Build zgłasza ostrzeżenie o dużym pakiecie JavaScript (około 947 kB przed gzip).
W workspace z zastanymi pracami importu przeszło także 129 testów emulatorowych
w 15 plikach. W izolowanej kopii przeszło 116 istniejących testów Firebase w 13
plikach. Osobno przeszło 7 nowych scenariuszy ról dla Firestore i Storage.
Łącznie: 123 testy Firebase przygotowanej zmiany, wszystkie zakończone
powodzeniem. Po ostatniej zmianie menu ponowiono także lint i build: bez błędów.
Emulatory używają lokalnego Node 24, podczas gdy runtime funkcji to Node 22;
nie zmieniano wersji runtime ani zależności backendu.

Testy jednostkowe blokują sieć, a integracyjne wymagają lokalnych emulatorów
projektu `demo-nemrod40`. Nie wykonuje się wysyłki do rzeczywistych osób.
Testy resetu sprawdzają ustawienie hasła, ponowne logowanie, ten sam UID,
niezmienioną rolę i brak nowego konta. Testy reguł sprawdzają także bezpośredni
odczyt danych i zdjęć przez gościa, członka, administratora oraz profile
nieaktywne, bez roli i z nieznaną rolą.

Host przeglądarkowy był niedostępny. Kontrola wizualna na komputerze i telefonie
pozostaje do wykonania. jsdom nie implementuje natywnego otwierania summary
klawiszem Enter/Space: testy sprawdzają semantykę disclosures, Tab i Escape,
a aktywację Enter/Space trzeba sprawdzić w przeglądarce.

Formularz ustawienia hasła z wiadomości pozostaje hostowany przez Firebase
(`handleCodeInApp: false`). Nie zmieniano konfiguracji szablonu ani adresu
obsługi akcji w produkcji. Mapowanie kodów wygasłego/użytego linku na polski
komunikat ma test jednostkowy; rzeczywisty wygasły link i wygląd formularza
Firebase wymagają osobnego sprawdzenia. Sam test mapowania nie potwierdza
działania hostowanego formularza.

## Publikacja po zatwierdzeniu

Push na `main` automatycznie publikuje stronę przez `.github/workflows/deploy.yml`.
Workflow uruchamia testy, lint i emulatory, a potem buduje GitHub Pages.
Nie publikuje reguł ani funkcji Firebase. Ta zmiana wymaga wcześniejszego
wdrożenia obu plików reguł:

```powershell
npx.cmd firebase deploy --project nemrod40pl --only firestore:rules,storage
```

Należy wdrażać zatwierdzony commit z czystego checkoutu, bez lokalnych zmian
importu. Funkcje resetu nie zmieniły się w tym etapie; ich konfiguracja i
wdrożenie są opisane w `docs/user-management.md`. Nie należy uruchamiać importu
ani migracji danych przy tej publikacji. Nie wykonano push ani deploy.

## Test akceptacyjny dla Pawła i zarządu

Lokalny podgląd: `http://127.0.0.1:4173/` (na tym komputerze). Podgląd korzysta
z istniejącej konfiguracji Firebase, więc ręczna wysyłka resetu może wysłać
prawdziwy e-mail. Automatyczne testy korzystają wyłącznie z atrap i emulatorów.

1. Na komputerze i telefonie sprawdzić wersję `1.1.0`, „O kole”, „Informacje”,
   ikonę logowania oraz brak wejścia „Strefa członkowska”. Sprawdzić również
   Tab, Shift+Tab, Enter, Spację i Escape, widoczny fokus i brak przewijania
   poziomego przy szerokości 360 px.
2. Bez logowania otworzyć zapisany adres urządzenia i członkowskiej publikacji.
   Dane i zdjęcia muszą pozostać niedostępne. Publiczna publikacja ma działać.
3. Zalogować się istniejącym kontem członka. Otworzyć ogłoszenia, forum i rejestr
   z menu, a następnie „Moje konto”. Zarządzanie użytkownikami i edycja
   opublikowanego wpisu mają być niedostępne.
4. Jako administrator sprawdzić zarządzanie użytkownikami i przycisk edycji
   istniejącej publikacji. Nie zmieniać widoczności ani ról w ramach oględzin.
5. Za zgodą właściciela wybranego konta testowego wysłać link z logowania,
   a następnie z zarządzania użytkownikami. Właściciel ustawia hasło samodzielnie.
   Paweł porównuje UID przed i po oraz dostęp do dotychczasowych danych.
   Sprawdzić ponowne użycie i wygaśnięcie linku. Nie przesyłać haseł zarządowi.
6. Wylogować się z nagłówka. Ponowne otwarcie chronionego adresu musi prowadzić
   do logowania. Przy odłączonej sieci sprawdzić czytelny błąd logowania/resetu.
