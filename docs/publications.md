# Wspólna publikacja treści

Jeden formularz na liście `/aktualnosci`, jedno repozytorium i jedna kolekcja
Firestore `announcements` (nazwa zachowana dla zgodności identyfikatorów).
`/panel/ogloszenia` i `/panel/informacje` przekierowują do `/aktualnosci`.
Gość widzi zatwierdzone wpisy z news lub activity; członek także istniejące
wpisy wewnętrzne i oczekujące. Zapytanie publiczne używa array-contains-any,
więc wpis widoczny w obu miejscach występuje na liście raz. Działalność oraz
strona główna zachowują dotychczasowe wybory publikacji. Forum, konta i rejestr
urządzeń pozostają niezależne. Nie przenosi się dokumentów ani podkolekcji.

Wpis ma tytuł (`subject`), treść, autora/UID, serwerową datę, typ,
`placements` (members/news/activity), `publicStatus` (private/pending/approved),
`photos` (kolejność ścieżek), `mainPhoto`, `ready`, `approvedBy`, `approvedAt`.
Wszystkie nowe wpisy trafiają do members; dwa publiczne miejsca są opcjonalne
i mogą być zaznaczone jednocześnie. Samo zaznaczenie nie publikuje publicznie.
Nawet wpis administratora wymaga osobnego zatwierdzenia po zapisaniu zdjęć.
Reguły dopuszczają zatwierdzenie tylko przez aktualnego aktywnego admina.

Najpierw powstaje szkic ready=false. Autor przesyła do 12 zdjęć (JPG/PNG/WebP,
do 10 MB) do `publications/{id}/{file}`, następnie zapisuje kolejność, zdjęcie
główne i ready=true. Nieudany zapis nie pokazuje częściowego wpisu w listach.
Po tym etapie zwykły autor nie może zmienić treści lub zdjęć zatwierdzanych przez admina.
Aktywny administrator ma przycisk „Dodaj aktualność” na liście. Członek zachowuje
możliwość zaproponowania wpisu; domyślnie jest on członkowski. Publiczna
publikacja nadal wymaga zatwierdzenia administratora. Przy każdej przeglądanej
publikacji administrator ma przycisk „Edytuj” i formularz edycji tytułu,
treści, typu, kategorii, miejsc wyświetlania, daty wydarzenia i galerii.
`dateLabel` jest opcjonalnym tekstem (do 80 znaków), więc może zawierać sam
miesiąc i rok. `createdAt` pozostaje rzeczywistą serwerową datą utworzenia.

Edycja aktualizuje ten sam dokument: ID, `legacySlug`, autor, `createdAt`,
komentarze i reakcje pozostają niezmienione. Transakcja sprawdza `editVersion`,
zwiększa go i zapisuje `updatedAt`/`updatedBy`. Nieaktualny formularz nie
nadpisuje zmian innego administratora. Po edycji wybór news/activity oznacza
pending i wymaga ponownego zatwierdzenia; sam members oznacza private.
Reguły sprawdzają rolę, dozwolone pola, wersję, audyt i całą galerię.

Administrator dodaje nowe pliki przez ten sam mechanizm Storage do
`publications/{id}/{file}`. Nowy plik nieprzypisany jeszcze do galerii jest
prywatny nawet wtedy, gdy poprzednia wersja wpisu jest publiczna. Po usunięciu
przypisania plik pozostaje w Storage i nie jest publicznie dostępny. Archiwalne
ścieżki statyczne można zachować i przestawić wyłącznie z istniejącej galerii.
Storage nie pozwala nadpisać obiektów. Publiczny odczyt wymaga approved,
ready=true i obecności konkretnego pliku w photos. Nieprzypisane pliki pozostają
prywatne. Blob jest pobierany przez getBlob i zwalniany po zamknięciu widoku;
getDownloadURL i linki z tokenami nie są używane. Rejestr urządzeń korzysta
z tego samego pomocniczego pobierania blobów, z dotychczasowymi regułami.

Komentarze bez odpowiedzi i jedno serduszko na UID są bezpośrednio pod treścią
aktualności, dla aktywnych członków, również pod wpisami publicznymi. Gość nie
subskrybuje komentarzy ani reakcji. Wylogowanie usuwa treści wewnętrzne z
otwartego widoku i listy. Stare kciuki nie są usuwane
z danych historycznych; nowy formularz i reguły pozwalają tylko na serduszko.

Przejście zachowuje sześć starych aktualności, ich slugi, daty tekstowe,
zdjęcia i film. Autor nieznany w starym materiale jest oznaczony nazwą koła.
Po zakończonej migracji listy i szczegóły odczytują aktualny dokument Firestore,
również pod starym adresem `/aktualnosci/{legacySlug}`. Nowe wpisy mają stały
adres `/aktualnosci/wpis/{id}` niezależny od tytułu. Statyczna kopia nie jest
pokazywana przy braku dostępu, błędzie odczytu lub usunięciu miejsca
wyświetlania. `legacySlug` zapobiega duplikatom po imporcie. Opis i galeria Działalności
pozostają stałą treścią strony, a nowe wpisy pokazują się pod nimi.

## Historyczna migracja — nie uruchamiać przy poprawkach 1.1.1

Poniższy skrypt dotyczy historycznego połączenia, które już wykonano. Obecne
poprawki scalają widoki tych samych dokumentów i nie wymagają migracji,
wdrożenia nowych reguł ani indeksów.

Migracja używa Admin SDK i poświadczeń środowiska serwera, nigdy klucza w
przeglądarce. Domyślnie tylko raportuje plan. Tryb --apply uzupełnia stare
ogłoszenia jako prywatne, zachowując autora, datę i podkolekcje. Importuje
brakujące aktualności pod stałymi ID legacy-{slug}; ponowienie nie duplikuje
ani nie nadpisuje istniejących wpisów.

```powershell
node scripts/migrate-publications.mjs --project demo-nemrod40
node scripts/migrate-publications.mjs --project demo-nemrod40 --apply
```

Produkcja wymaga osobnego wdrożenia reguł Firestore i Storage oraz indeksu
z firestore.indexes.json, migracji z --project nemrod40pl i publikacji aplikacji.
Nie należy migrować produkcji z poświadczeniami emulatora. Testy migracji
uruchamiają skrypt dwa razy na demo-nemrod40 i sprawdzają zachowanie danych.
