# Testy backendu

## Struktura

Katalogi odpowiadają temu, **czego test wymaga do uruchomienia** - to samo
rozróżnienie, po którym dzielą się projekty w `jest.config.js` i joby w CI.

```
__tests__/
├── setup.ts                  # admin SDK + guard "nie na produkcji" (integration, e2e)
├── unit/                     # bez emulatora, bez sieci
│   ├── handlers/             # cienka warstwa: walidacja, autoryzacja, mapowanie błędów
│   ├── repositories/         # kontrakty repozytoriów na implementacji in-memory
│   ├── schemas/              # reguły schematów Zod
│   ├── utils/
│   └── *.test.ts             # serwisy
├── integration/              # dispatchery + serwisy przeciwko emulatorowi Firestore
│   └── repositories/         # te same kontrakty, co w unit/, ale na Firestore
├── e2e/                      # pełne przebiegi sesji nauki
├── rules/                    # firestore.rules oczami klienta (bez admin SDK)
├── contracts/                # współdzielone zestawy przypadków (patrz niżej)
└── helpers/                  # fabryki, niezmienniki, runner rund
```

## Uruchamianie

```bash
cd functions

npm run test:unit          # szybki gate, bez emulatora
npm run test:integration   # integration + e2e, startuje emulator sam
npm run test:rules         # reguły Firestore
npm run test               # wszystko po kolei
npm run test:coverage      # unit + progi pokrycia (to gate'uje CI)
```

### Wymagania lokalne

Emulator Firestore potrzebuje Javy **w wersji 21 lub wyższej** (nowsze
firebase-tools odmawiają startu na starszej), a na macOS z Homebrew OpenJDK
zwykle nie jest w `PATH` (`/usr/bin/java` to stub, który zgłasza "Unable to
locate a Java Runtime"). Przed testami emulatorowymi:

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk
export PATH="$JAVA_HOME/bin:$PATH"
```

Nie trzeba startować emulatora ręcznie - `test:integration` i `test:rules`
robią to przez `firebase emulators:exec`. `__tests__/setup.ts` odmawia
uruchomienia, jeśli `FIRESTORE_EMULATOR_HOST` nie jest ustawiony albo projekt
nie kończy się na `-test`: te testy tworzą i usuwają dokumenty bez pytania,
więc wycelowanie ich w prawdziwą bazę musi być niemożliwe, a nie tylko
niezalecane.

## Wzorce, które warto zachować

### Testy kontraktowe repozytoriów

`contracts/*.contract.ts` to zestawy przypadków bez własnego `describe`,
uruchamiane dwa razy: raz przeciwko implementacji in-memory (`unit/`,
milisekundy) i raz przeciwko Firestore (`integration/`, emulator). Dzięki temu
atrapa używana w testach serwisów nie może zacząć kłamać względem prawdziwego
repozytorium - a to jest najdroższy rodzaj fałszywej zieleni.

Nowe repozytorium: dopisz kontrakt w `contracts/`, podłącz go w obu miejscach.

### Autoryzacja

`integration/authorization.test.ts` iteruje po **całej** mapie
`DOMAIN_ACTIONS` i dla każdej akcji żąda `unauthenticated` od wołającego bez
tokena. Kubełek autoryzacyjny ustala `types/schemas/api/authorization.ts`,
a kompilator nie przepuści akcji, która nie trafiła do żadnego.

`unit/schemas/requestIdentity.test.ts` skanuje wszystkie schematy żądań
i wymaga, by żaden nie przyjmował `userId`: tożsamość wołającego pochodzi
wyłącznie z `request.auth.uid`. Wyjątki (gdzie `userId` oznacza *cel*, nie
wołającego) są wymienione i uzasadnione w tym pliku.

Oba istnieją, bo przegląd zastał 30 z 83 akcji bez jakiegokolwiek sprawdzenia
`request.auth`, a 18 z nich brało `userId` z payloadu - czyli dowolny
zalogowany użytkownik czytał i zapisywał dane dowolnego innego. Testy auth
istniały wcześniej w sześciu plikach, ale `rankingHandlers` i `searchHandlers`
nie miały ich wcale. Pokrycie wymuszane listą jest odporne na dopisanie akcji;
pokrycie zależne od pamięci autora nie jest.

### Przepływ nauki SRS

Cztery miejsca, w których łatwo zepsuć sesję, i gdzie to sprawdzamy:

**Co sesja podaje.** `getDueCards`, `getDueReverseCards` i `initReverseFields`
decydują o całej zawartości kolejki. Są w kontrakcie repozytorium, więc jadą
zarówno na atrapie, jak i na Firestore - i musiały tam trafić, bo rozjazd
między nimi przepuścił realny błąd: atrapa deduplikowała `getDueReverseCards`,
a Firestore nie, więc każdy test `LearnService` był zielony, podczas gdy sesje
dwukierunkowe podawały tę samą kartę dwa razy. Jeśli dopisujesz metodę
wpływającą na kolejkę, dopisz ją do kontraktu.

**Budżety dzienne.** `remainingNewItemBudget`, `allocateNewItemBudget`
i `takeWithinLimit` (`src/domain/sessionAssembly.ts`) to czyste funkcje -
testuj je bezpośrednio, bez repozytoriów. Budżet liczy się w **pozycjach**
(karta × kierunek), nie w kartach: w talii dwukierunkowej jedna karta kosztuje
dwie pozycje, a strona odwrotna karty zaległej to też nowy materiał i wychodzi
z tego samego budżetu. Limit powtórek nieustawiony znaczy "bez limitu", nie
"zero" - `takeWithinLimit` rozróżnia `undefined` od `0` i warto to utrzymać.

**Tasowanie nowych kart.** `randomSort` decyduje o **widoczności**, nie tylko
o kolejności: ścieżka tasowana w `getNewCards` filtruje po tym polu
nierównością, a Firestore pomija dokumenty, które go nie mają. Karta zapisana
bez niego nigdy nie trafia do tasowanej sesji, i to po cichu - nic nie znika
z licznika, bo karta po prostu nie wchodzi do kolejki. Niezmiennik: każdy zapis
nowej karty do kopii użytkownika idzie przez `parseNewUserCard`
(`src/utils/cardUtils.ts`), stare dane naprawia
`scripts/backfill-random-sort.js`, a reset talii przelosowuje pole, żeby
powtórna nauka nie powtarzała poprzedniej kolejności. Blok "randomSort
invariant" w `integration/deckFunctions.test.ts` sprawdza każdą ścieżkę zapisu,
a kontrakt repozytorium **utrwala samą pułapkę** - przypadek "nie podaje karty
zapisanej bez randomSort" jest zielony celowo. Jeśli kiedyś uczynisz
`getNewCards` samonaprawiającym, zmień ten przypadek świadomie. Atrapa
in-memory odwzorowuje to pomijanie; wcześniej ignorowała `shuffleNewCards`
w całości i dlatego ścieżka tworzenia bez tego pola nie dawała ani jednej
czerwieni.

**Granica dnia.** Statystyki dzienne mają jedno źródło resetu i trzy ścieżki
odczytu, co już raz się rozjechało. Niezmienniki do trzymania:
- zapis przez `updateDailyStats` liczy różnicę **wewnątrz transakcji**, więc
  agregat użytkownika nigdy nie wyprzedza licznika talii. Czego **nie** da się
  zagwarantować, to który z dwóch równoległych zapisów wygra - klient wysyła
  wartości absolutne, więc zostaje ten, który dotarł później. Testy
  współbieżności sprawdzają spójność, nie konkretną liczbę; asercja na liczbę
  byłaby asercją na wyścig.
- każdy odczyt statystyk talii przepuszcza je przez `statsForToday`, bo reset
  dzienny żyje tylko w `startLearningSession`. Bez tego ekran talii, biblioteka
  i dashboard pokazują wczorajsze liczniki.

Niezmiennik licznika po stronie klienta (`__tests__/utils/cardSchedulingHelper.test.ts`
w katalogu głównym repo) jest **zamkiem, nie raportem błędu**: suma sześciu
liczników dziennych nie zmienia się przy żadnej odpowiedzi, a karta jest
liczona jako ukończona dokładnie wtedy, gdy opuszcza kolejkę. To dziś działa;
test istnieje, bo arytmetyka jest rozsmarowana po długim łańcuchu `if`/`else`,
a objawem regresji byłby licznik dryfujący przez długą sesję, nie wyjątek.

### Reguły Firestore

`rules/` celowo **nie** korzysta z `setup.ts`: admin SDK omija reguły, więc test
reguł przez admina przechodzi zawsze i nie znaczy nic. Jedynym klientem jest
`@firebase/rules-unit-testing`, a reguły są czytane z pliku
`firestore.rules` w repo - sprawdzany jest wdrażany artefakt, nie jego opis.

### Czekanie na stan

Używaj `waitFor()` z `helpers/testHelpers.ts`, nie `waitForFirestore()`. Stały
`sleep` jest albo za krótki (migotanie), albo za długi (wolno), a zapisy przez
admin SDK są już scommitowane w momencie, gdy `await` wraca. `waitForFirestore`
ma sens tylko przy czekaniu na trigger i jest oznaczony jako `@deprecated`.

## Pisanie nowego testu handlera

```ts
it("rejects an anonymous caller before validating", async () => {
  await expect(
    wrapAction(deckFunctions.deckApi, "getDeckCards")(
      createMockCallableRequest({ auth: null, data: {} })
    )
  ).rejects.toMatchObject({ code: "unauthenticated" });
});
```

Dwie rzeczy, które łatwo pomylić:

- Tożsamość idzie w `auth`, nie w `data`. Schematy są `.strict()`, więc
  `userId` w payloadzie to `invalid-argument`.
- Guard autoryzacyjny stoi **przed** parsowaniem, więc pusty payload bez tokena
  daje `unauthenticated`, a nie `invalid-argument`. Anonimowy wołający nie ma
  się dowiedzieć, jakiego kształtu żądania oczekuje handler.

`wrapAction(dispatcher, action)` wstrzykuje pole `action`, bo operacje callable
są skonsolidowane w jedną funkcję na domenę.
