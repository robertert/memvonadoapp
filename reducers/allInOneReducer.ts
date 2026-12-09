/**
 * Czysta logika sesji trybu "All in One".
 *
 * Powstało, bo stan tej sesji był rozsmarowany po ośmiu `useState`,
 * AsyncStorage i wywołaniach sieciowych w `useAllInOneCardLogic`, co dawało
 * błędy nie do przetestowania i nie do zauważenia:
 *
 *  - `fetchMoreCards` czytało `session` ze starego domknięcia i nadpisywało
 *    właśnie udzieloną odpowiedź, utrwalając regres w AsyncStorage (karty
 *    "wracały" pod koniec sesji). Reduktor zawsze dostaje najnowszy stan, więc
 *    ten błąd nie ma gdzie zaistnieć.
 *  - licznik ukończonych rósł przez `completedCards + 1`, a undo przeliczał go
 *    przez `filter(isCompleted).length` - dwa źródła prawdy dla tej samej
 *    liczby. Tutaj jest jedno: `cards`, a liczniki są z niego **pochodne**
 *    (patrz selektory niżej). Nie da się ich rozjechać.
 *  - koniec sesji porównywał licznik z `deckData.cardsNum`, czyli
 *    z denormalizowanym polem talii. Za duże - sesja nie kończyła się nigdy,
 *    za małe - kończyła się za wcześnie. Teraz autorytetem jest
 *    `shuffledCardIds` z backendu, ta sama lista, z której karty są dociągane.
 *
 * Reduktor nie wykonuje I/O i nie czyta zegara: `now` przychodzi w akcji, tak
 * jak w `reducers/sessionReducer.ts`. Dzięki temu cooldown da się przetestować
 * bez czekania trzech minut.
 */

/** Ile czasu karta oznaczona jako błędna nie wraca do kolejki. */
export const WRONG_CARD_COOLDOWN_MS = 3 * 60 * 1000;

/** Poniżej tylu nieukończonych kart w pamięci dociągamy kolejną paczkę. */
export const PREFETCH_THRESHOLD = 10;

/**
 * Wersja utrwalanego stanu.
 *
 * Sesje zapisane starszym kształtem (z własnymi licznikami `completedCards`
 * i `totalCards`, które mogły być już rozjechane) są odrzucane przy wznawianiu
 * zamiast migrowane - nie ma sensu przenosić zepsutego licznika.
 */
export const ALL_IN_ONE_SESSION_VERSION = 2;

export type CardDirection = "forward" | "reverse";

/** Jedna strona jednej karty w sesji. */
export interface AllInOneCard {
  cardId: string;
  front: string;
  back: string;
  direction: CardDirection;
  wrongCount: number;
  lastWrongAt: number | null;
  isCompleted: boolean;
}

/**
 * Stan karty przed odpowiedzią, odkładany na potrzeby undo.
 *
 * `wrongAttempts` jest tu celowo: poprzednia implementacja deklarowała
 * `let wrongAttempts = session.wrongAttempts`, zostawiała dwie puste gałęzie
 * `if` z komentarzem "might be tricky to restore accurately" i nigdy tej
 * zmiennej nie używała - więc undo nie przywracał licznika i statystyki na
 * ekranie zwycięstwa były po cofnięciu błędne.
 */
export interface AllInOneHistoryEntry {
  cardKey: string;
  wrongCount: number;
  lastWrongAt: number | null;
  isCompleted: boolean;
  wrongAttempts: number;
}

export interface AllInOneState {
  version: number;
  deckId: string;
  /** Karty wczytane do pamięci; kolejność dodawania = kolejność z backendu. */
  cards: AllInOneCard[];
  /** Pełna, potasowana po stronie serwera lista ID kart talii. */
  shuffledCardIds: string[];
  /** Ile ID z `shuffledCardIds` już pobrano. */
  cardFetchIndex: number;
  bidirectional: boolean;
  startedAt: number;
  wrongAttempts: number;
  /** Klucz pokazywanej karty; sama karta jest pochodna (patrz selektory). */
  currentKey: string | null;
  history: AllInOneHistoryEntry[];
  status: "loading" | "active" | "finished";
  error: string | null;
}

export const initialAllInOneState: AllInOneState = {
  version: ALL_IN_ONE_SESSION_VERSION,
  deckId: "",
  cards: [],
  shuffledCardIds: [],
  cardFetchIndex: 0,
  bidirectional: false,
  startedAt: 0,
  wrongAttempts: 0,
  currentKey: null,
  history: [],
  status: "loading",
  error: null,
};

/** Część stanu, która trafia do AsyncStorage. */
export type PersistedAllInOneSession = Pick<
  AllInOneState,
  | "version"
  | "deckId"
  | "cards"
  | "shuffledCardIds"
  | "cardFetchIndex"
  | "bidirectional"
  | "startedAt"
  | "wrongAttempts"
>;

export type AllInOneAction =
  | {
      type: "SESSION_LOADED";
      payload: { session: PersistedAllInOneSession; now: number };
    }
  | { type: "ANSWER"; payload: { correct: boolean; now: number } }
  | { type: "UNDO"; payload: { now: number } }
  | {
      type: "CARDS_FETCHED";
      payload: { cards: AllInOneCard[]; fetchedIdCount: number; now: number };
    }
  | {
      type: "APPLY_EDIT";
      payload: { cardId: string; front: string; back: string };
    }
  | { type: "SET_ERROR"; payload: string }
  | { type: "CLEAR_ERROR" };

/** Stabilny identyfikator strony karty. Jedna karta daje dwa wpisy. */
export function cardKey(card: Pick<AllInOneCard, "cardId" | "direction">): string {
  return `${card.cardId}:${card.direction}`;
}

/**
 * Wybierz kartę do pokazania.
 *
 * Poprzedni komparator zwracał `1` dla **obu** kolejności, gdy obie karty
 * miały `lastWrongAt === null` - czyli dla całej świeżej sesji. To łamie
 * kontrakt `Array.prototype.sort` (wynik zależny od implementacji) i niszczyło
 * tasowanie, które backend policzył w `shuffledCardIds`.
 *
 * Tutaj nie ma sortowania całej kolekcji, tylko jawna kolejność priorytetów:
 *  1. karta po wygasłym cooldownie, najdawniej pomylona - powtórka ma wrócić,
 *  2. karta jeszcze niewidziana, w kolejności tasowania,
 *  3. gdy wszystko jest na cooldownie - najdawniej pomylona, cooldown pomijamy,
 *     bo lepiej pokazać kartę za wcześnie niż nie pokazać żadnej.
 */
export function selectNextCardKey(
  state: AllInOneState,
  now: number
): string | null {
  const remaining = state.cards.filter((card) => !card.isCompleted);
  if (remaining.length === 0) return null;

  const offCooldown = remaining.filter(
    (card) =>
      card.lastWrongAt === null || now - card.lastWrongAt >= WRONG_CARD_COOLDOWN_MS
  );

  const dueAgain = offCooldown.filter((card) => card.lastWrongAt !== null);
  if (dueAgain.length > 0) {
    const oldest = dueAgain.reduce((a, b) =>
      (a.lastWrongAt as number) <= (b.lastWrongAt as number) ? a : b
    );
    return cardKey(oldest);
  }

  const fresh = offCooldown.find((card) => card.lastWrongAt === null);
  if (fresh) return cardKey(fresh);

  const oldestOnCooldown = remaining.reduce((a, b) =>
    (a.lastWrongAt ?? 0) <= (b.lastWrongAt ?? 0) ? a : b
  );
  return cardKey(oldestOnCooldown);
}

/** Czy zostały jeszcze ID do dociągnięcia z backendu. */
export function selectHasMoreToFetch(state: AllInOneState): boolean {
  return state.cardFetchIndex < state.shuffledCardIds.length;
}

/** Liczba ukończonych stron kart. Pochodna `cards`, nigdy licznik własny. */
export function selectCompletedCount(state: AllInOneState): number {
  return state.cards.filter((card) => card.isCompleted).length;
}

/**
 * Ile kart czeka na powtórkę: pomylonych co najmniej raz i jeszcze
 * nieukończonych.
 *
 * To nie jest licznik błędów. `wrongAttempts` sumuje wszystkie błędne
 * odpowiedzi i nigdy nie spada, więc nie odpowiada na pytanie "ile mam jeszcze
 * do nadrobienia". Ta liczba rośnie przy pomyłce i spada, gdy karta w końcu
 * zostanie zrobiona dobrze, więc na koniec sesji jest zawsze 0. Karta zrobiona
 * dobrze od pierwszego razu nigdy tu nie wchodzi.
 *
 * Pochodna `cards`, jak pozostałe liczniki, więc undo jest poprawne bez
 * dodatkowego kodu: `UNDO` przywraca `wrongCount` i `isCompleted` karty.
 */
export function selectCardsToRepeatCount(state: AllInOneState): number {
  return state.cards.filter((card) => !card.isCompleted && card.wrongCount > 0)
    .length;
}

/**
 * Ile stron kart liczy cała sesja.
 *
 * Autorytetem jest `shuffledCardIds` - lista, z której karty są naprawdę
 * dociągane - a nie `cardsNum` talii, które jest polem denormalizowanym i może
 * być nieaktualne.
 */
export function selectTotalCards(state: AllInOneState): number {
  return state.shuffledCardIds.length * (state.bidirectional ? 2 : 1);
}

/**
 * Postęp w przedziale [0, 1].
 *
 * Poprzednio dzielone przez `cardsNum` bez podwojenia, więc dla talii
 * dwukierunkowej dochodziło do 2.0 i pasek postępu przekraczał 100%.
 */
export function selectProgress(state: AllInOneState): number {
  const total = selectTotalCards(state);
  if (total <= 0) return 0;
  return Math.min(1, selectCompletedCount(state) / total);
}

/** Pokazywana karta, wyprowadzona z `cards`, żeby edycja treści ją odświeżała. */
export function selectCurrentCard(state: AllInOneState): AllInOneCard | null {
  if (!state.currentKey) return null;
  return state.cards.find((card) => cardKey(card) === state.currentKey) ?? null;
}

/** Czy warto dociągnąć kolejną paczkę kart. */
export function selectNeedsMoreCards(state: AllInOneState): boolean {
  const remaining = state.cards.filter((card) => !card.isCompleted).length;
  return remaining < PREFETCH_THRESHOLD && selectHasMoreToFetch(state);
}

/** Część stanu do utrwalenia w AsyncStorage. */
export function toPersisted(state: AllInOneState): PersistedAllInOneSession {
  return {
    version: state.version,
    deckId: state.deckId,
    cards: state.cards,
    shuffledCardIds: state.shuffledCardIds,
    cardFetchIndex: state.cardFetchIndex,
    bidirectional: state.bidirectional,
    startedAt: state.startedAt,
    wrongAttempts: state.wrongAttempts,
  };
}

/**
 * Czy sesja jest skończona.
 *
 * Oba warunki są konieczne. Sam brak nieukończonych kart w pamięci nie
 * wystarczy: poprzednia implementacja kończyła wtedy sesję, mimo że
 * w `shuffledCardIds` zostawały jeszcze ID do dociągnięcia.
 */
function isComplete(state: AllInOneState): boolean {
  return (
    !selectHasMoreToFetch(state) &&
    state.cards.length > 0 &&
    state.cards.every((card) => card.isCompleted)
  );
}

/** Ustaw `status` i `currentKey` spójnie ze zbiorem kart. */
function settle(state: AllInOneState, now: number): AllInOneState {
  if (isComplete(state)) {
    return { ...state, currentKey: null, status: "finished" };
  }
  return {
    ...state,
    currentKey: selectNextCardKey(state, now),
    status: "active",
  };
}

export function allInOneReducer(
  state: AllInOneState,
  action: AllInOneAction
): AllInOneState {
  switch (action.type) {
    case "SESSION_LOADED": {
      const { session, now } = action.payload;
      return settle(
        {
          ...initialAllInOneState,
          ...session,
          history: [],
          error: null,
          status: "active",
        },
        now
      );
    }

    case "ANSWER": {
      const { correct, now } = action.payload;
      const current = selectCurrentCard(state);
      if (!current || state.status !== "active") return state;

      const key = cardKey(current);
      const historyEntry: AllInOneHistoryEntry = {
        cardKey: key,
        wrongCount: current.wrongCount,
        lastWrongAt: current.lastWrongAt,
        isCompleted: current.isCompleted,
        wrongAttempts: state.wrongAttempts,
      };

      const cards = state.cards.map((card) =>
        cardKey(card) === key
          ? correct
            ? { ...card, isCompleted: true }
            : { ...card, wrongCount: card.wrongCount + 1, lastWrongAt: now }
          : card
      );

      return settle(
        {
          ...state,
          cards,
          wrongAttempts: correct ? state.wrongAttempts : state.wrongAttempts + 1,
          history: [...state.history, historyEntry],
        },
        now
      );
    }

    case "UNDO": {
      const { now } = action.payload;
      if (state.history.length === 0) return state;

      const entry = state.history[state.history.length - 1];
      const cards = state.cards.map((card) =>
        cardKey(card) === entry.cardKey
          ? {
              ...card,
              wrongCount: entry.wrongCount,
              lastWrongAt: entry.lastWrongAt,
              isCompleted: entry.isCompleted,
            }
          : card
      );

      // Show the card that was just undone, not whatever the scheduler would
      // pick next: undo means "let me answer that one again".
      return {
        ...settle(
          {
            ...state,
            cards,
            wrongAttempts: entry.wrongAttempts,
            history: state.history.slice(0, -1),
          },
          now
        ),
        currentKey: entry.cardKey,
        status: "active",
      };
    }

    case "CARDS_FETCHED": {
      const { cards, fetchedIdCount, now } = action.payload;

      // Drop anything already in memory: a retried or double-fired fetch must
      // not duplicate a card, and must never reset the progress of one.
      const known = new Set(state.cards.map(cardKey));
      const added = cards.filter((card) => !known.has(cardKey(card)));

      return settle(
        {
          ...state,
          cards: [...state.cards, ...added],
          cardFetchIndex: Math.min(
            state.cardFetchIndex + fetchedIdCount,
            state.shuffledCardIds.length
          ),
        },
        now
      );
    }

    case "APPLY_EDIT": {
      const { cardId, front, back } = action.payload;
      return {
        ...state,
        cards: state.cards.map((card) => {
          if (card.cardId !== cardId) return card;
          return card.direction === "reverse"
            ? { ...card, front: back, back: front }
            : { ...card, front, back };
        }),
      };
    }

    case "SET_ERROR":
      return { ...state, error: action.payload };

    case "CLEAR_ERROR":
      return { ...state, error: null };

    default:
      return state;
  }
}
