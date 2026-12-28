# Lokalne logowanie Google do preflight V3

W lokalnym terminalu PowerShell, w katalogu projektu:

```powershell
npm.cmd run import:login
```

Komenda otworzy lokalną stronę w domyślnej przeglądarce. Kliknij **Zaloguj przez
Google** i wybierz konto administratora. Gdy przeglądarka nie otworzy się
automatycznie, użyj lokalnego adresu pokazanego w terminalu.
Nie wpisujesz hasła ani tokenu w terminalu. Tryb e-mail/hasło został usunięty.
Nie kopiuj tokenu do rozmowy, pliku, narzędzi terminala ani zmiennych środowiskowych.

Wymagania: Node i zainstalowane zależności projektu, dostęp do internetu,
włączony dostawca Google w Firebase oraz `localhost` w Authentication → Settings
→ Authorized domains projektu `nemrod40pl`. Brak tej domeny powoduje czytelny
komunikat; komenda nie zmienia automatycznie konfiguracji produkcji.
Zezwól na popup Google. Zamknięcie popupu pozwala ponowić logowanie, a Ctrl+C
w terminalu lub limit 10 minut kończy sesję lokalnego serwera.

Logowanie wykorzystuje Firebase `signInWithPopup` i `GoogleAuthProvider`.
`initializeAuth` otrzymuje `inMemoryPersistence` od początku sesji; nie używa
localStorage, IndexedDB ani sessionStorage do utrwalania poświadczeń Firebase.
Nie ma trybu przekierowania ani odtwarzania sesji aplikacji. Po przekazaniu
ID tokenu skrypt wylogowuje tę osobną sesję Firebase. Nie wylogowuje konta Google
ani sesji istniejącej aplikacji. Nie żąda dodatkowych uprawnień Google API.

ID token istnieje przejściowo w pamięci strony przeglądarki, następnie jest
przekazywany w treści POST do procesu Node i bezpośrednio do
`preflightWithIdToken`. Nie jest umieszczany w URL, logach, plikach, raportach,
Git ani `.env`. Refresh token nie jest przekazywany do Node. Sesja Firebase
nie jest zapisywana na dysku. Zwykłe cookies logowania Google są zarządzane
przez Google i przeglądarkę niezależnie od lokalnego narzędzia.
JavaScript nie gwarantuje fizycznego zerowania pamięci po zwolnieniu referencji.

Serwer nasłuchuje wyłącznie na `127.0.0.1`, na losowym porcie. Adres
`localhost` pozwala użyć autoryzowanej domeny Firebase. Punkt odbioru wymaga
zgodnego Origin, Host, jednorazowego losowego nonce oraz JSON o ograniczonej
wielkości. Odrzuca ponowne użycie. Odpowiedzi mają `Cache-Control: no-store`,
`Referrer-Policy: no-referrer` i CSP. Token nie jest odsyłany przeglądarce.
SDK jest budowane w pamięci z lokalnych zależności; nie powstaje plik bundla.

Przed preflight weryfikowane są projekt, ważność i dostawca Google w tokenie.
Następnie Firestore weryfikuje podpis tokenu przy odczycie
`authorizedUsers/{email}`. Wymagane są `active:true` i `role:"admin"`.
E-mail z tokenu jest używany bez zmiany wielkości liter, zgodnie z regułami.

Preflight obejmuje HEAD/origin/main/zdalny main, manifesty V3, pliki i SHA-256,
tożsamości urządzeń i rezerwacje, stan indeksu, dostęp do skonfigurowanego
bucketu oraz kolizje Storage i media. Porównuje wdrożone reguły z lokalnymi
oraz kontroluje uprawnienia zaufanego etapu indeksu. Te administracyjne odczyty
korzystają z istniejącej sesji OAuth Firebase CLI, odrębnej od Firebase Auth.
Odświeżone poświadczenie OAuth nie jest utrwalane ani wypisywane.

Pełny plan V3 obejmuje 21 urządzeń, 106 zdjęć i 106 dokumentów media;
cztery sporne/duplikujące się zdjęcia są pominięte. Ambona 33 ma ocenę 5,
ambona 34 etykietę `4+` i pustą ocenę liczbową. Obie mają `do_ustalenia`
i `approvedForUse:false`. Opiekunowie i brakujące GPS nie są zgadywane.

Po osobnym zatwierdzeniu finalnego zakresu istniejący importer uruchamia się:

```powershell
npm.cmd run import:devices -- apply --project nemrod40pl --confirm-project nemrod40pl --bucket nemrod40pl.firebasestorage.app --approval "POTWIERDZAM IMPORT 21 URZĄDZEŃ I 106 ZDJĘĆ V3" --manifest-sha256 HASH_Z_KONCOWEGO_PREFLIGHTU
```

Ta komenda wymaga nowego logowania Google, ponawia preflight i dopiero potem
buduje/weryfikuje zaufany indeks, aktywuje go, tworzy urządzenie, przesyła jego
zdjęcia, tworzy media i odczytuje wyniki. `deviceRegistry` jest celowo niezapisywalne
przez klientów; wyłącznie zaufany etap indeksu używa IAM. Wszystkie zapisy urządzeń,
zdjęć i media przechodzą przez Firebase Auth i reguły. Nie powstają inspections
ani issues. Wznowienie porównuje istniejące dokumenty z manifestem i pobiera zdjęcia
do sprawdzenia SHA-256. Nie ufa checkpointowi, nie nadpisuje i nie usuwa danych.

Wynik kontroli pojawi się w terminalu. Proces zakończy się **przed pierwszym
zapisem danych**, także przy poprawnym preflight. Nie importuje urządzeń,
nie aktywuje indeksu i nie przesyła zdjęć. Logowanie Auth jest jedyną operacją
uwierzytelnienia; nie wykonuje zapisów Firestore/Storage. Raport nie jest
zapisywany na dysku. Kody wyjścia: 0 — preflight zaliczony; 2 — kontrola
niezaliczona; 1 — logowanie anulowane lub błąd.

Testy z syntetycznymi tokenami i lokalnym serwerem, bez prawdziwego logowania:

```powershell
npm.cmd run test:import-login
```

Dokumentacja Firebase:
- https://firebase.google.com/docs/auth/web/google-signin
- https://firebase.google.com/docs/auth/web/auth-state-persistence
