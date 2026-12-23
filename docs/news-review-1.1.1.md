# Poprawki odbioru d19ed93 — 1.1.1

## Ustalenia

Aktualności i Ogłoszenia już korzystały z jednej kolekcji Firestore
`announcements`. Różniły się widoki i filtr miejsc wyświetlania. Publiczny
szczegół nie oferował edycji, komentarzy i reakcji; funkcje istniały w drugim,
członkowskim widoku tych samych rekordów.

Odczyt metadanych produkcji 24.12.2026 (bez treści i bez zapisu): 11 dokumentów,
9 approved, 1 pending, 1 private; 11 z members, 10 z news, 2 z activity,
6 z dawnym slugiem. Oznaczenia miejsc mogą się nakładać. Publiczne zapytanie
news/activity sprawdzono na istniejących regułach i indeksie: HTTP 200,
9 wyników. Forum pozostaje osobną kolekcją i sekcją dyskusji.

## Zmiana

Nagłówek ma poprawione odstępy, typografię, większe pola kliknięcia i dotyku,
zaokrąglone podmenu oraz dyskretny znak plus/minus rysowany SVG. Usunięto
tekstowy znak strzałki. Natywne details/summary nadal otwierają się kliknięciem,
Enter i Spacją; Escape zamyka podmenu i oddaje fokus. Pozostają grupy „O kole”
i „Informacje”. Nie ma drugiego linku „Ogłoszenia”.

Jedna lista `/aktualnosci` pokazuje gościowi wpisy publiczne, członkowi również
wewnętrzne i oczekujące. Administrator dodaje aktualność na liście, a edytuje
ją bezpośrednio w szczególe przez „Edytuj”, niezależnie od autorstwa. Zachowano
proponowanie wpisów przez członków. Publiczne udostępnienie oraz ponowne
udostępnienie po edycji nadal wymagają osobnego zatwierdzenia; samo zapisanie
nie upublicznia wpisu ani zdjęć. Dla członka dyskusja jest bezpośrednio pod
aktualnością. Gość nie odczytuje ani nie zapisuje komentarzy i reakcji.

| Adres | Zachowanie |
|---|---|
| `/panel/informacje` | Przekierowanie do `/aktualnosci` |
| `/panel/ogloszenia` | Przekierowanie do `/aktualnosci` |
| `/aktualnosci/{slug}` | Ten sam dokument `legacy-{slug}` |
| `/aktualnosci/wpis/{id}` | Ten sam dokument `{id}` |

Nie zmieniono dokumentów, identyfikatorów, autorów, dat utworzenia, widoczności,
komentarzy, reakcji ani ścieżek zdjęć. Nie wykonano migracji, zapisu produkcyjnego
ani publikacji. Dotychczasowe reguły już pozwalają każdemu aktywnemu adminowi
edytować dowolną gotową publikację i zabraniają edycji przez autora bez roli
admin. Pozostają kontrola wersji edycji, niezmienny autor oraz historia czasu
i osoby aktualizującej. Pliki reguł i indeksy nie zmieniają się w tym commicie.

## Weryfikacja

Izolowana kopia plików przygotowanych do commita, bez zastanych prac importu:

- 197 testów aplikacji w 32 plikach: wszystkie przeszły.
- 19 testów emulatorowych w 3 plikach dotyczących publikacji, edycji i zdjęć:
  wszystkie przeszły, w tym edycja przez drugiego administratora, zachowanie
  autora i dat, komentarzy i reakcji, prywatność wpisów/zdjęć i odmowa edycji
  przez zwykłego autora. Testy korzystają wyłącznie z demo-nemrod40.
- Lint oraz build: poprawne. Pozostaje ostrzeżenie o dużym pakiecie JS.
- Testy tras sprawdzają oba stare adresy listy, oba formaty adresu szczegółu
  oraz zachowanie ochrony rejestru. Testy widoków sprawdzają role, przycisk
  dodawania, edycję, komentarz, reakcję, błędy zapisu i wylogowanie.
- Ręcznie sprawdzono Chrome: nagłówek desktopowy, kliknięcie podmenu,
  natywne Enter/Spację, zamykanie Escape oraz emulację responsywną 390 i 360 px,
  otwieranie menu i podmenu oraz zamknięcie po wybraniu linku. Nie sprawdzono
  fizycznego telefonu ani Safari. Nie wykonywano rzeczywistych zapisów
  publikacji lub komentarzy na produkcji.

Podgląd lokalny: `http://127.0.0.1:4174/aktualnosci`. Korzysta z istniejącego
Firebase. Produkcyjny CORS Storage dopuszcza wyłącznie domeny nemrod40.pl,
więc zdjęcia pobierane jako chronione bloby mogą w lokalnym podglądzie pokazać
„Zdjęcie niedostępne”; obrazy statyczne działają. Nie zmieniano CORS ani reguł
w celu podglądu. Funkcjonalne testy galerii wykonano na emulatorze.

## Odbiór

1. Sprawdzić wersję 1.1.1 i oba podmenu na komputerze oraz przy szerokości
   360–390 px: kliknięcie, ponowne kliknięcie, Tab, Enter, Spacja i Escape.
2. Jako gość przejść na Aktualności i pod stary adres listy. Widoczne mają być
   wyłącznie zatwierdzone publikacje, bez formularza dodawania i dyskusji.
3. Jako członek otworzyć wpis publiczny i wewnętrzny, sprawdzić komentarz
   i serduszko. Brak przycisku „Edytuj”; pozostaje propozycja nowego wpisu.
4. Jako administrator sprawdzić „Dodaj aktualność” oraz „Edytuj” przy cudzym
   wpisie. Do prób zapisu używać emulatora; zwykły podgląd ma produkcyjny Firebase.
5. Wylogować się podczas oglądania wpisu wewnętrznego: treść i dyskusja mają
   zniknąć. Forum i rejestr nadal wymagają członkostwa.
