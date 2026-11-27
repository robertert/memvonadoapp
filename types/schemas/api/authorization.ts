/**
 * Kanoniczna klasyfikacja autoryzacyjna akcji callable.
 *
 * `dispatchers.ts` mówi, *która* funkcja obsługuje daną akcję. Ten plik mówi,
 * *czego wolno jej wymagać od wołającego*. Rozdzielenie jest celowe: akcję
 * da się dodać do dispatchera bez zastanowienia, ale nie da się jej dodać bez
 * zaklasyfikowania tutaj - `AUTHORIZATION_EXHAUSTIVE` niżej jest błędem
 * kompilacji, dopóki każda akcja z `DOMAIN_ACTIONS` nie trafi do dokładnie
 * jednego kubełka.
 *
 * Powstało po przeglądzie, w którym 30 z 83 akcji nie dotykało `request.auth`
 * w ogóle, a 18 z nich brało `userId` z payloadu kontrolowanego przez klienta
 * (czyli: dowolny zalogowany użytkownik czytał i zapisywał dane dowolnego
 * innego). Kubełek jest kontraktem, który test tabelaryczny
 * `functions/__tests__/integration/authorization.test.ts` wymusza na każdej
 * akcji osobno.
 */

import { DOMAIN_ACTIONS, type AnyAction } from "./dispatchers";

/**
 * Bez auth. Wołane, zanim użytkownik się zaloguje.
 *
 * Każda pozycja to świadoma decyzja o ujawnieniu danych anonimowemu
 * wołającemu, nie wygoda implementacyjna.
 */
export const PUBLIC_ACTIONS = [
  // Rozwiązywanie deep linku memvocado://user/{username} przed logowaniem.
  "getUserByUsername",
] as const;

/**
 * Wymaga auth, ale nie wiąże tożsamości z payloadem.
 *
 * Dwa przypadki:
 *  - dane globalne, nie per-user (sezon, ligi, konfiguracja, publiczne talie),
 *  - akcje, których celem *jest* ktoś inny - te nazywają go `targetUserId`
 *    (albo `userId` w znaczeniu "edytor do dodania"), a wołającego biorą
 *    z tokena i sprawdzają uprawnienia w serwisie.
 */
export const AUTHENTICATED_ACTIONS = [
  "serverNow",
  "getCurrentSeason",
  "getLeagueInfo",
  "getAllLeaguesInfo",
  "getAvocadoConfig",
  "checkUsernameAvailability",
  "getPopularDecks",
  "getDeckDetails",
  "getDeckCards",
  "getSourceDeckCard",
  // Cel to inny użytkownik; wołający z tokena. Te akcje przyjmują
  // `targetUserId` (albo `userId` w znaczeniu "edytor"), nigdy tożsamości
  // wołającego - ta przychodzi wyłącznie z `request.auth.uid`.
  "getPublicUserProfile",
  "toggleFollow",
  "searchUsers",
  "addDeckEditor",
  "removeDeckEditor",
  "getDeckEditors",
  // Oglądanie publicznego profilu: `targetUserId` opcjonalny, brak = własne
  // dane. `getUserDecks` z obcym celem zwraca tylko talie publiczne - filtruje
  // serwer, bo wcześniej robił to klient po pobraniu wszystkich.
  "getUserDecks",
  "getUserActivityHeatmap",
] as const;

/**
 * Wymaga auth, a tożsamość bierze **wyłącznie** z `request.auth.uid`.
 *
 * Schema żądania takiej akcji nie ma prawa zawierać `userId`. Schematy są
 * `.strict()`, więc po usunięciu pola próba wstrzyknięcia obcego `userId`
 * kończy się `invalid-argument` - ochrona jest w typie, nie w pamięci autora
 * kolejnego handlera.
 */
export const OWNED_ACTIONS = [
  "ensureUserDocument",
  "completeOnboarding",
  "avoQuery",
  "getAvoQueryLimit",
  "getAvocadoStatus",
  "harvestAvocado",
  "createDeckWithCards",
  "getUserDeckDetails",
  "getUserDeckCards",
  "getUserDueDeckCards",
  "getDeckDailyStats",
  "getUserNewDeckCards",
  "startLearningSession",
  "getDailyUserStats",
  "resetDeck",
  "flipDeckCards",
  "updateDeckSettings",
  "updateUserDeckSettings",
  "startLearningDeck",
  "deleteDeck",
  "checkCardChanges",
  "syncDeckCards",
  "updateCardContent",
  "updateDeck",
  "importAnkiDeck",
  "recordDeckView",
  "toggleDeckLike",
  "checkIfLiked",
  "addCardToDeck",
  "checkDuplicateCardFront",
  "startAIOSession",
  "getCardsByIds",
  "processFile",
  "scanDocument",
  "extractTextFromImage",
  "getUserGroup",
  "getNotifications",
  "markNotificationRead",
  "getLeaderboard",
  "getUserRanking",
  "getFollowingRankings",
  "searchDecks",
  "getSearchLogs",
  "translateText",
  "getTranslationLimit",
  "getTranslationSuggestions",
  "updateUserStreakOnLogin",
  "updateUserStreakIfQualified",
  "undoCard",
  "updateCardProgressAllInOne",
  "updateCardProgress",
  "getUserProgress",
  "getUserSettings",
  "updateUserSettings",
  "getUserProfile",
  "getUserAwards",
  "isCurrentUserAdmin",
] as const;

/**
 * Operacje, które **nie mogą** istnieć jako callable.
 *
 * Każda z nich pisze dane uprzywilejowane, a żadna nie ma konsumenta - ani
 * w aplikacji, ani w backendzie (sprawdzone: jedyny realny konsument
 * powiadomień to `NotificationService.notifyLeagueAdvance`, używany przez
 * trigger `onLeagueAdvance`). Jako callable były wyłącznie powierzchnią ataku:
 * `submitPoints` nadawał dowolne punkty ligowe dowolnemu użytkownikowi,
 * `weeklyRollOver` zamykał sezon globalnie bez żadnego auth,
 * `createNotification` wstrzykiwał dowolną treść z deep linkiem.
 *
 * Nazwy zostają tutaj, a nie tylko w historii gita, bo test tabelaryczny
 * sprawdza ich **nieobecność** w `DOMAIN_ACTIONS`. Przywrócenie którejkolwiek
 * wymaga wykreślenia jej stąd i zaklasyfikowania wyżej - czyli świadomej
 * decyzji, nie przypadkowego dopisania do mapy.
 */
export const FORBIDDEN_CALLABLE_ACTIONS = [
  "submitPoints",
  "weeklyRollOver",
  "createNotification",
  "notifyStreakBroken",
  "notifySeasonEnd",
  "assignUserToGroup",
  "updateUserLeague",
] as const;

export type PublicAction = (typeof PUBLIC_ACTIONS)[number];
export type AuthenticatedAction = (typeof AUTHENTICATED_ACTIONS)[number];
export type OwnedAction = (typeof OWNED_ACTIONS)[number];
export type ForbiddenCallableAction =
  (typeof FORBIDDEN_CALLABLE_ACTIONS)[number];

/** Każda akcja wymagająca zalogowania (czyli wszystko poza `PUBLIC_ACTIONS`). */
export type GuardedAction = AuthenticatedAction | OwnedAction;

/** Akcja zaklasyfikowana w tym pliku. */
export type ClassifiedAction = PublicAction | GuardedAction;

/**
 * Błąd kompilacji, dopóki każda zadeklarowana akcja nie jest zaklasyfikowana.
 *
 * Komunikat kompilatora nazywa winowajcę: `Type '"nowaAkcja"' does not satisfy
 * the constraint 'never'`. Dopisanie akcji do `DOMAIN_ACTIONS` bez decyzji
 * autoryzacyjnej nie przechodzi.
 *
 * Akcje z `FORBIDDEN_CALLABLE_ACTIONS` liczą się tu jako zaklasyfikowane -
 * ich nieobecność w `DOMAIN_ACTIONS` sprawdza test tabelaryczny w runtime,
 * bo "tego pola nie ma" nie jest stanem, który da się wyrazić typem.
 */
type AssertNever<T extends never> = T;

export type ALL_ACTIONS_CLASSIFIED = AssertNever<
  Exclude<AnyAction, ClassifiedAction | ForbiddenCallableAction>
>;

/** Odwrotnie: nie da się zaklasyfikować akcji, której dispatcher nie zna. */
export type NO_PHANTOM_ACTIONS = AssertNever<Exclude<ClassifiedAction, AnyAction>>;

const PUBLIC_SET: ReadonlySet<string> = new Set(PUBLIC_ACTIONS);
const OWNED_SET: ReadonlySet<string> = new Set(OWNED_ACTIONS);

/** Czy akcja jest wołalna bez zalogowania. */
export function isPublicAction(action: string): boolean {
  return PUBLIC_SET.has(action);
}

/** Czy akcja musi brać tożsamość z tokena (a więc nie przyjmować `userId`). */
export function isOwnedAction(action: string): boolean {
  return OWNED_SET.has(action);
}

/** Wszystkie zadeklarowane akcje, spłaszczone - wygodne dla testów tabelarycznych. */
export const ALL_DECLARED_ACTIONS: readonly AnyAction[] = Object.values(
  DOMAIN_ACTIONS
).flat() as AnyAction[];
