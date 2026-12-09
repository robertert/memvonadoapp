import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { router } from "expo-router";
import { cloudFunctions } from "../../services/cloudFunctions";
import { consumeEditedCard } from "../../utils/editedCardStore";
import {
  clearSession,
  getSession,
  saveSession,
} from "../../utils/allInOneProgress";
import {
  allInOneReducer,
  initialAllInOneState,
  selectCardsToRepeatCount,
  selectCompletedCount,
  selectCurrentCard,
  selectNeedsMoreCards,
  selectProgress,
  selectTotalCards,
  toPersisted,
  ALL_IN_ONE_SESSION_VERSION,
  type AllInOneCard,
  type PersistedAllInOneSession,
} from "../../reducers/allInOneReducer";
import type { Card, DeckLearningData } from "@/types/schemas";
import { playSound } from "@/utils/soundTrigger";

/** Ile ID kart pobieramy w jednej paczce. */
const FETCH_PAGE_SIZE = 100;

export interface AllInOneSessionStats {
  completed: number;
  total: number;
  /** Karty pomylone i jeszcze niezrobione dobrze; patrz selektor w reduktorze. */
  toRepeat: number;
}

/**
 * Logika trybu "All in One".
 *
 * Hook jest cienki z wyboru: cały stan sesji trzyma `allInOneReducer`, a tutaj
 * zostaje tylko I/O (sieć, AsyncStorage, nawigacja). Poprzednia wersja trzymała
 * ten stan w ośmiu `useState` i mutowała go z wnętrza `await`-ów, co dawało
 * błąd nie do zauważenia: `fetchMoreCards` czytało `session` ze starego
 * domknięcia i nadpisywało właśnie udzieloną odpowiedź - łącznie z zapisem do
 * AsyncStorage. Reduktor dostaje najnowszy stan przy każdej akcji, więc
 * kolejność "odpowiedz, potem dociągnij" przestała być groźna.
 */
export function useAllInOneCardLogic(deckId: string) {
  const [state, dispatch] = useReducer(allInOneReducer, initialAllInOneState);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBack, setIsBack] = useState<boolean>(false);
  const [deck, setDeck] = useState<DeckLearningData | null>(null);

  /** Blokada przed dwoma równoległymi dociągnięciami tej samej paczki. */
  const isFetchingRef = useRef(false);
  /** Nawigacja na ekran zwycięstwa ma się wykonać dokładnie raz. */
  const hasNavigatedRef = useRef(false);

  const currentCard = selectCurrentCard(state);
  const isFinished = state.status === "finished";

  /** Rozbij kartę z backendu na jedną lub dwie strony do nauki. */
  const toSessionCards = useCallback(
    (cards: Card[], bidirectional: boolean): AllInOneCard[] =>
      cards.flatMap((card) => {
        const forward: AllInOneCard = {
          cardId: card.id,
          front: card.cardData.front,
          back: card.cardData.back,
          direction: "forward",
          wrongCount: 0,
          lastWrongAt: null,
          isCompleted: false,
        };
        if (!bidirectional) return [forward];
        return [
          forward,
          {
            ...forward,
            front: card.cardData.back,
            back: card.cardData.front,
            direction: "reverse",
          },
        ];
      }),
    []
  );

  // Założenie albo wznowienie sesji.
  useEffect(() => {
    let cancelled = false;

    async function initSession(): Promise<void> {
      setIsLoading(true);
      hasNavigatedRef.current = false;

      try {
        const { deck: deckData } = await cloudFunctions.getUserDeckDetails(deckId);
        if (cancelled) return;
        setDeck(deckData);

        const bidirectional = deckData?.settings?.bidirectional ?? false;

        // getSession odrzuca sesje w nieaktualnym kształcie samo, więc tutaj
        // "null" znaczy po prostu "zacznij od nowa".
        let session = await getSession(deckId);
        if (cancelled) return;

        if (!session) {
          const { shuffledCardIds, cards } =
            await cloudFunctions.startAIOSession(deckId);
          if (cancelled) return;

          session = {
            version: ALL_IN_ONE_SESSION_VERSION,
            deckId,
            cards: toSessionCards(cards, bidirectional),
            shuffledCardIds,
            cardFetchIndex: cards.length,
            bidirectional,
            startedAt: Date.now(),
            wrongAttempts: 0,
          } satisfies PersistedAllInOneSession;

          await saveSession(session);
          if (cancelled) return;
        }

        dispatch({
          type: "SESSION_LOADED",
          payload: { session, now: Date.now() },
        });
      } catch (error) {
        if (cancelled) return;
        console.error("Error initializing All in One session:", error);
        dispatch({ type: "SET_ERROR", payload: "Failed to start learning session" });
      } finally {
        // The cancelled guard matters here too: a resolved request from a deck
        // the user already navigated away from must not clear the spinner of
        // the one now loading.
        if (!cancelled) setIsLoading(false);
      }
    }

    void initSession();

    return () => {
      cancelled = true;
    };
  }, [deckId, toSessionCards]);

  // Utrwalenie stanu. Jedno miejsce zapisu, zamiast zapisu w każdej akcji -
  // wcześniej ścieżki zapisu były trzy i mogły się nadpisywać.
  useEffect(() => {
    if (state.status === "loading" || !state.deckId) return;
    void saveSession(toPersisted(state));
  }, [state]);

  // Dociąganie kolejnej paczki kart.
  useEffect(() => {
    if (state.status !== "active") return;
    if (!selectNeedsMoreCards(state) || isFetchingRef.current) return;

    let cancelled = false;
    isFetchingRef.current = true;

    const nextIds = state.shuffledCardIds.slice(
      state.cardFetchIndex,
      state.cardFetchIndex + FETCH_PAGE_SIZE
    );

    void (async () => {
      try {
        const { cards } = await cloudFunctions.getCardsByIds(deckId, nextIds);
        if (cancelled) return;
        dispatch({
          type: "CARDS_FETCHED",
          payload: {
            cards: toSessionCards(cards, state.bidirectional),
            fetchedIdCount: nextIds.length,
            now: Date.now(),
          },
        });
      } catch (error) {
        // Deliberately not surfaced: the queue still holds cards, so learning
        // continues and the next answer retries the fetch.
        console.error("Error fetching more cards:", error);
      } finally {
        isFetchingRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [state, deckId, toSessionCards]);

  // Koniec sesji: wyczyść zapis i przejdź na ekran zwycięstwa.
  // Zależność tylko od `status`, nie od całego stanu - wcześniej efekt zależał
  // od `session` i wołał router.replace przy każdej jego zmianie.
  useEffect(() => {
    if (!isFinished || hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;

    const completed = selectCompletedCount(state);
    const sessionTimeMs = state.startedAt > 0 ? Date.now() - state.startedAt : 0;

    void clearSession(deckId);
    router.replace({
      pathname: "./victoryScreen",
      params: {
        mode: "all_in_one",
        totalCards: completed.toString(),
        wrongAttempts: state.wrongAttempts.toString(),
        // victoryScreen renders this but nothing ever sent it, so the session
        // timer always read 0:00.
        sessionTimeMs: sessionTimeMs.toString(),
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinished, deckId]);

  /**
   * Odpowiedz na pokazaną kartę.
   *
   * Licznik dziennego postępu rośnie **tutaj**, raz na odpowiedź. Wcześniej
   * stał w `advanceToNextCard`, które leciało też z inicjalizacji sesji, więc
   * samo otwarcie ekranu zwiększało statystyki użytkownika.
   */
  const respondToCard = useCallback(
    async (isCorrect: boolean): Promise<void> => {
      if (!currentCard || state.status !== "active") return;

      // Fire and forget on purpose: a failed sound must not delay the card.
      void playSound(isCorrect ? "good" : "wrong");
      dispatch({ type: "ANSWER", payload: { correct: isCorrect, now: Date.now() } });
      setIsBack(false);

      try {
        await cloudFunctions.updateCardProgressAllInOne(true);
      } catch (error) {
        // The answer is already recorded locally and persisted; a failed stats
        // bump must not block the session or surface as an error to the user.
        console.error("Error reporting All in One progress:", error);
      }
    },
    [currentCard, state.status]
  );

  /** Cofnij ostatnią odpowiedź. */
  const undoLastCard = useCallback(async (): Promise<void> => {
    if (state.history.length === 0) return;

    dispatch({ type: "UNDO", payload: { now: Date.now() } });
    setIsBack(false);

    try {
      await cloudFunctions.updateCardProgressAllInOne(false);
    } catch (error) {
      console.error("Error reverting All in One progress:", error);
    }
  }, [state.history.length]);

  /** Wczytaj treść karty zmienioną na ekranie edycji. */
  const applyEditedCard = useCallback(() => {
    const edited = consumeEditedCard();
    if (!edited) return;
    dispatch({
      type: "APPLY_EDIT",
      payload: { cardId: edited.cardId, front: edited.front, back: edited.back },
    });
  }, []);

  const clearError = useCallback(() => dispatch({ type: "CLEAR_ERROR" }), []);

  const sessionStats: AllInOneSessionStats = useMemo(
    () => ({
      completed: selectCompletedCount(state),
      total: selectTotalCards(state),
      toRepeat: selectCardsToRepeatCount(state),
    }),
    [state]
  );

  return {
    currentCard,
    deck,
    isLoading,
    isBack,
    setIsBack,
    respondToCard,
    undoLastCard,
    canUndo: state.history.length > 0,
    isFinished,
    progress: selectProgress(state),
    // Both sides of a bidirectional card count towards `completed`, so the
    // denominator must count them too - otherwise the screen shows "40 / 20".
    totalCardsInDeck: selectTotalCards(state),
    sessionStats,
    error: state.error,
    clearError,
    applyEditedCard,
  };
}
