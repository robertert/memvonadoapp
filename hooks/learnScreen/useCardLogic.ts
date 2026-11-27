import { useEffect, useReducer, useRef, useState, useCallback } from "react";
import { router } from "expo-router";
import { useAuth } from "../../store/auth";
import { cloudFunctions } from "../../services/cloudFunctions";
import { consumeEditedCard } from "../../utils/editedCardStore";
import {
  TooltipState,
  SessionItem,
} from "../../app/stack/learnScreen.types";
import { Card, CardGrade, DeckLearningData } from "@/types/schemas";
import { evaluateCardAnswer } from "../../utils/cardSchedulingHelper";
import { TOOLTIP_DURATION_MS } from "../../constants/learningConstants";
import {
  sessionReducer,
  initialSessionState,
} from "../../reducers/sessionReducer";
import { useStreakTracking } from "./useStreakTracking";

export function useCardLogic(id: string) {
  const { userId } = useAuth();
  const [state, dispatch] = useReducer(sessionReducer, initialSessionState);
  const [isBack, setIsBack] = useState(false);
  const [tooltip, setTooltip] = useState<TooltipState>({ shown: false });
  const streak = useStreakTracking();

  /**
   * Serialises the progress writes.
   *
   * An answer and an undo were both fired without awaiting anything, so they
   * could reach the backend in either order or overlap. Chaining them here
   * means the second write always sees the first one's result, which is what
   * keeps the day's counters in step with the cards.
   */
  const pendingWrite = useRef<Promise<unknown>>(Promise.resolve());

  /** Queue a progress write behind whatever is already in flight. */
  const enqueueWrite = useCallback(
    (write: () => Promise<unknown>, failureMessage: string): void => {
      pendingWrite.current = pendingWrite.current
        .catch(() => undefined)
        .then(write)
        .catch((error) => {
          // The local session has already moved on, so this cannot block the
          // user - but it must not vanish into a console line either: the card
          // and the day's counters were not persisted, and the next session
          // will serve that card again.
          console.error(failureMessage, error);
          dispatch({ type: "SET_ERROR", payload: failureMessage });
        });
    },
    []
  );

  // Initial fetch. Depends on the deck id: the queue and the daily limits are
  // read once per deck, and switching decks has to rebuild them.
  useEffect(() => {
    void fetchCards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Routing effect — fires when session finishes
  useEffect(() => {
    if (state.status !== "finished") return;
    const isEmpty = state.progress.all === 0;
    router.replace({
      pathname: "./victoryScreen",
      params: {
        // Sent in both branches. An empty session is usually the daily budget
        // being spent rather than an empty deck, and dropping the counters
        // there - as this used to - meant finishing your quota and coming back
        // showed "nothing to learn" with no sign of the work done.
        completedNewToday: state.dailyStats?.completedNewToday ?? 0,
        completedDueToday: state.dailyStats?.completedDueToday ?? 0,
        empty: isEmpty ? "true" : "false",
        finished: isEmpty ? "false" : "true",
      },
    });
  }, [state.status]);

  // Tooltip auto-dismiss
  useEffect(() => {
    if (!tooltip.shown) return;
    const timerId = setTimeout(
      () => setTooltip((prev) => ({ ...prev, shown: false })),
      TOOLTIP_DURATION_MS
    );
    return () => clearTimeout(timerId);
  }, [tooltip.shown]);

  async function fetchCards(): Promise<void> {
    dispatch({ type: "START_SESSION" });
    try {
      const { items, dailyStats, deck } =
        await cloudFunctions.startLearningSession(id);

      const sessionItems: SessionItem[] = items.map((item) => ({
        card: item.card,
        direction: item.direction as "forward" | "reverse",
      }));

      dispatch({
        type: "START_SESSION_SUCCESS",
        payload: { cards: sessionItems, dailyStats, deck },
      });
    } catch (e) {
      console.log("Error fetching cards:", e);
      dispatch({ type: "SET_ERROR", payload: "Failed to fetch cards" });
    }
  }

  function handleCardAnswer(grade: CardGrade): void {
    if (state.cards.length === 0) return;
    const currentItem = state.cards[0];

    streak.handleAnswer(grade);
    const result = evaluateCardAnswer(currentItem, grade, state.dailyStats);
    dispatch({ type: "ANSWER_CARD", payload: { grade, ...result } });
    setIsBack(false);

    if (!userId || !currentItem.card.id) return;

    const card = structuredClone(result.updatedItem.card);
    enqueueWrite(
      () =>
        cloudFunctions.updateCardProgress(
          id,
          card,
          result.scheduledTimeDelta,
          result.newStats ?? undefined,
          currentItem.direction
        ),
      "Nie udało się zapisać postępu nauki"
    );
  }

  function goBackInHistory(): void {
    const lastEntry = state.history[state.history.length - 1];
    if (!lastEntry) return;

    dispatch({ type: "UNDO_CARD" });

    const { dailyStats } = lastEntry;
    if (!dailyStats) return;

    const card = structuredClone(lastEntry.item.card);
    enqueueWrite(
      () => cloudFunctions.undoCard(id, card, dailyStats),
      "Nie udało się cofnąć odpowiedzi"
    );
  }

  const applyEditedCard = useCallback(() => {
    const edited = consumeEditedCard();
    if (!edited) return;
    dispatch({
      type: "UPDATE_EDITED_CARD",
      payload: {
        cardId: edited.cardId,
        front: edited.front,
        back: edited.back,
        tags: edited.tags,
      },
    });
  }, []);

  // Compat shim — learnScreen.tsx expects string | null
  const lastAnswerType =
    state.lastGrade !== null ? state.lastGrade.toString() : null;
  const clearLastAnswerType = () => dispatch({ type: "CLEAR_LAST_GRADE" });

  return {
    cardLogicState: {
      cards: state.status === "loading" ? undefined : state.cards,
      isLoading: state.status === "loading",
      isBack,
      tooltip,
      deck: state.deck,
      progress: state.progress,
      dailyStats: state.dailyStats,
    },
    error: state.error,
    setIsBack,
    goBackInHistory,
    history: state.history,
    setTooltip,
    newCard: handleCardAnswer,
    clearError: () => dispatch({ type: "CLEAR_ERROR" }),
    lastAnswerType,
    clearLastAnswerType,
    currentStreak: streak.currentStreak,
    streakAchieved: streak.streakAchieved,
    clearStreakAchieved: streak.clearStreakAchieved,
    streakLost: streak.streakLost,
    applyEditedCard,
  };
}
