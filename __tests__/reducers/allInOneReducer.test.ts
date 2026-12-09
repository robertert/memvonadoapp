/**
 * Testy czystej logiki sesji "All in One".
 *
 * Każdy blok odpowiada konkretnemu błędowi znalezionemu w przeglądzie
 * `hooks/learnScreen/useAllInOneCardLogic.ts`. Nazwy przypadków mówią, co było
 * zepsute, a nie tylko co jest sprawdzane - inaczej za pół roku nikt nie będzie
 * wiedział, dlaczego któryś z nich istnieje i czy wolno go usunąć.
 */

import {
  ALL_IN_ONE_SESSION_VERSION,
  PREFETCH_THRESHOLD,
  WRONG_CARD_COOLDOWN_MS,
  allInOneReducer,
  cardKey,
  selectCardsToRepeatCount,
  selectCompletedCount,
  selectCurrentCard,
  selectHasMoreToFetch,
  selectNeedsMoreCards,
  selectProgress,
  selectTotalCards,
  toPersisted,
  type AllInOneCard,
  type AllInOneState,
  type PersistedAllInOneSession,
} from "../../reducers/allInOneReducer";

const T0 = 1_700_000_000_000;

function card(
  cardId: string,
  overrides: Partial<AllInOneCard> = {}
): AllInOneCard {
  return {
    cardId,
    front: `${cardId}-front`,
    back: `${cardId}-back`,
    direction: "forward",
    wrongCount: 0,
    lastWrongAt: null,
    isCompleted: false,
    ...overrides,
  };
}

function session(
  overrides: Partial<PersistedAllInOneSession> = {}
): PersistedAllInOneSession {
  const cards = overrides.cards ?? [card("c1"), card("c2"), card("c3")];
  return {
    version: ALL_IN_ONE_SESSION_VERSION,
    deckId: "deck-1",
    cards,
    shuffledCardIds: overrides.shuffledCardIds ?? cards.map((c) => c.cardId),
    cardFetchIndex: overrides.cardFetchIndex ?? cards.length,
    bidirectional: false,
    startedAt: T0,
    wrongAttempts: 0,
    ...overrides,
  };
}

function load(
  overrides: Partial<PersistedAllInOneSession> = {},
  now = T0
): AllInOneState {
  return allInOneReducer(
    {} as AllInOneState,
    { type: "SESSION_LOADED", payload: { session: session(overrides), now } }
  );
}

function answer(state: AllInOneState, correct: boolean, now: number) {
  return allInOneReducer(state, { type: "ANSWER", payload: { correct, now } });
}

describe("SESSION_LOADED", () => {
  it("shows a card and becomes active", () => {
    const state = load();
    expect(state.status).toBe("active");
    expect(selectCurrentCard(state)).not.toBeNull();
  });

  it("starts with no undo history even when resuming a stored session", () => {
    // History is in-memory only: undoing an answer given before the app was
    // killed would have to un-report progress already sent to the backend.
    const state = load({ cards: [card("c1", { isCompleted: true }), card("c2")] });
    expect(state.history).toEqual([]);
  });

  it("resumes mid-session progress from storage", () => {
    const state = load({
      cards: [card("c1", { isCompleted: true }), card("c2"), card("c3")],
    });
    expect(selectCompletedCount(state)).toBe(1);
    expect(selectCurrentCard(state)?.cardId).toBe("c2");
  });
});

describe("card selection (was: a comparator that broke Array.sort's contract)", () => {
  // The old getNextCard returned 1 for both cmp(a,b) and cmp(b,a) whenever both
  // cards had lastWrongAt === null, i.e. for an entire fresh session. That is an
  // inconsistent comparator, so the resulting order was implementation-defined
  // and the backend's shuffle was discarded.
  it("follows the server's shuffled order for unseen cards", () => {
    let state = load({
      cards: [card("c1"), card("c2"), card("c3")],
    });

    const shown: string[] = [];
    for (let i = 0; i < 3; i++) {
      shown.push(selectCurrentCard(state)!.cardId);
      state = answer(state, true, T0 + i);
    }

    expect(shown).toEqual(["c1", "c2", "c3"]);
  });

  it("is deterministic across repeated calls on identical state", () => {
    const a = load();
    const b = load();
    expect(a.currentKey).toBe(b.currentKey);
  });

  it("keeps a wrong card out of the queue until its cooldown expires", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    expect(selectCurrentCard(state)!.cardId).toBe("c1");

    state = answer(state, false, T0);
    expect(selectCurrentCard(state)!.cardId).toBe("c2");
  });

  it("brings the wrong card back once the cooldown has passed", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, false, T0);
    state = answer(state, true, T0 + 1);

    // c2 done, c1 still on cooldown and nothing else to show.
    const later = allInOneReducer(state, {
      type: "ANSWER",
      payload: { correct: true, now: T0 + WRONG_CARD_COOLDOWN_MS + 1 },
    });
    expect(later.status).toBe("finished");
  });

  it("prefers the card wrong longest ago over a more recent mistake", () => {
    const state = load({
      cards: [
        card("recent", { lastWrongAt: T0 - WRONG_CARD_COOLDOWN_MS - 10, wrongCount: 1 }),
        card("older", { lastWrongAt: T0 - WRONG_CARD_COOLDOWN_MS - 5000, wrongCount: 1 }),
      ],
    });
    expect(selectCurrentCard(state)!.cardId).toBe("older");
  });

  it("shows a card even when every remaining one is on cooldown", () => {
    // Showing a card slightly early beats showing a blank screen.
    const state = load({
      cards: [
        card("c1", { lastWrongAt: T0 - 1000, wrongCount: 1 }),
        card("c2", { lastWrongAt: T0 - 2000, wrongCount: 1 }),
      ],
    });
    expect(selectCurrentCard(state)!.cardId).toBe("c2");
    expect(state.status).toBe("active");
  });
});

describe("ANSWER", () => {
  it("completes the card on a correct answer", () => {
    const state = answer(load(), true, T0);
    expect(state.cards[0].isCompleted).toBe(true);
    expect(selectCompletedCount(state)).toBe(1);
  });

  it("counts a wrong answer without completing the card", () => {
    const state = answer(load(), false, T0);
    expect(state.cards[0].isCompleted).toBe(false);
    expect(state.cards[0].wrongCount).toBe(1);
    expect(state.wrongAttempts).toBe(1);
  });

  it("does not count a correct answer as a wrong attempt", () => {
    expect(answer(load(), true, T0).wrongAttempts).toBe(0);
  });

  it("is a no-op once the session is finished", () => {
    let state = load({ cards: [card("c1")] });
    state = answer(state, true, T0);
    expect(state.status).toBe("finished");

    const after = answer(state, true, T0 + 1);
    expect(after).toBe(state);
  });
});

describe("cards waiting for a repeat", () => {
  // Licznik na ekranie sesji pokazywał `wrongAttempts`, czyli sumę błędnych
  // odpowiedzi, która nigdy nie spada. Pytanie, na które ma odpowiadać, jest
  // inne: ile kart zostało do nadrobienia. Stąd osobny selektor, a nie zmiana
  // `wrongAttempts` - ten nadal jedzie na ekran zwycięstwa jako "Błędne próby".

  it("is zero for a fresh session", () => {
    expect(selectCardsToRepeatCount(load())).toBe(0);
  });

  it("counts a card answered wrong", () => {
    expect(selectCardsToRepeatCount(answer(load(), false, T0))).toBe(1);
  });

  it("does not count a card answered correctly the first time", () => {
    expect(selectCardsToRepeatCount(answer(load(), true, T0))).toBe(0);
  });

  it("drops the card once it is finally answered correctly", () => {
    const now = T0 + WRONG_CARD_COOLDOWN_MS;
    const state = load(
      { cards: [card("c1", { wrongCount: 1, lastWrongAt: T0 })] },
      now
    );
    expect(selectCardsToRepeatCount(state)).toBe(1);
    expect(selectCurrentCard(state)?.cardId).toBe("c1");

    const after = answer(state, true, now);
    expect(selectCardsToRepeatCount(after)).toBe(0);
    expect(after.status).toBe("finished");
  });

  it("counts a card once, however many times it was wrong", () => {
    const state = load({
      cards: [card("c1", { wrongCount: 3, lastWrongAt: T0 }), card("c2")],
    });
    expect(state.cards[0].wrongCount).toBe(3);
    expect(selectCardsToRepeatCount(state)).toBe(1);
  });

  it("follows an undo, because it is derived from cards", () => {
    const wrong = answer(load(), false, T0);
    expect(selectCardsToRepeatCount(wrong)).toBe(1);

    const undone = allInOneReducer(wrong, {
      type: "UNDO",
      payload: { now: T0 + 1 },
    });
    expect(selectCardsToRepeatCount(undone)).toBe(0);
  });
});

describe("session completion (was: compared a hand-rolled counter to deck.cardsNum)", () => {
  it("finishes only when every card is done and nothing is left to fetch", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, true, T0);
    expect(state.status).toBe("active");
    state = answer(state, true, T0 + 1);
    expect(state.status).toBe("finished");
  });

  it("stays active while ids remain unfetched, even with nothing left in memory", () => {
    // The old code set isFinished as soon as the loaded cards ran out, so a
    // deck longer than one page could end after the first 100 cards.
    let state = load({
      cards: [card("c1")],
      shuffledCardIds: ["c1", "c2", "c3"],
      cardFetchIndex: 1,
    });
    state = answer(state, true, T0);

    expect(state.status).not.toBe("finished");
    expect(selectHasMoreToFetch(state)).toBe(true);
  });

  it("does not depend on the deck's denormalised card count", () => {
    // shuffledCardIds is the same list the cards are fetched from, so the total
    // cannot disagree with reality the way cardsNum could.
    const state = load({
      cards: [card("c1"), card("c2")],
      shuffledCardIds: ["c1", "c2"],
    });
    expect(selectTotalCards(state)).toBe(2);
  });
});

describe("a fetch cannot undo an answer (was: a stale closure overwrote it)", () => {
  // respondToCard called setSession(updated) and then awaited fetchMoreCards,
  // whose useCallback still closed over the previous session. It rebuilt the
  // session from that stale value and persisted it, silently reverting the
  // answer the user had just given. It fired on every prefetch.
  it("keeps the completed card completed after new cards arrive", () => {
    let state = load({
      cards: [card("c1"), card("c2")],
      shuffledCardIds: ["c1", "c2", "c3"],
      cardFetchIndex: 2,
    });

    state = answer(state, true, T0);
    expect(selectCompletedCount(state)).toBe(1);

    state = allInOneReducer(state, {
      type: "CARDS_FETCHED",
      payload: { cards: [card("c3")], fetchedIdCount: 1, now: T0 + 1 },
    });

    expect(selectCompletedCount(state)).toBe(1);
    expect(state.cards.find((c) => c.cardId === "c1")!.isCompleted).toBe(true);
  });

  it("keeps the wrong-answer cooldown after new cards arrive", () => {
    let state = load({
      cards: [card("c1"), card("c2")],
      shuffledCardIds: ["c1", "c2", "c3"],
      cardFetchIndex: 2,
    });

    state = answer(state, false, T0);
    state = allInOneReducer(state, {
      type: "CARDS_FETCHED",
      payload: { cards: [card("c3")], fetchedIdCount: 1, now: T0 + 1 },
    });

    const c1 = state.cards.find((c) => c.cardId === "c1")!;
    expect(c1.wrongCount).toBe(1);
    expect(c1.lastWrongAt).toBe(T0);
    expect(state.wrongAttempts).toBe(1);
  });

  it("ignores a card it already holds rather than resetting its progress", () => {
    let state = load({
      cards: [card("c1")],
      shuffledCardIds: ["c1", "c2"],
      cardFetchIndex: 1,
    });
    state = answer(state, true, T0);

    state = allInOneReducer(state, {
      type: "CARDS_FETCHED",
      payload: { cards: [card("c1"), card("c2")], fetchedIdCount: 1, now: T0 + 1 },
    });

    expect(state.cards.filter((c) => c.cardId === "c1")).toHaveLength(1);
    expect(state.cards.find((c) => c.cardId === "c1")!.isCompleted).toBe(true);
  });

  it("never advances cardFetchIndex past the id list", () => {
    const state = allInOneReducer(
      load({ cards: [card("c1")], shuffledCardIds: ["c1", "c2"], cardFetchIndex: 1 }),
      {
        type: "CARDS_FETCHED",
        payload: { cards: [card("c2")], fetchedIdCount: 99, now: T0 },
      }
    );
    expect(state.cardFetchIndex).toBe(2);
    expect(selectHasMoreToFetch(state)).toBe(false);
  });
});

describe("UNDO", () => {
  it("restores wrongAttempts (was: silently dropped, so victory stats lied)", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, false, T0);
    expect(state.wrongAttempts).toBe(1);

    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 1 } });
    expect(state.wrongAttempts).toBe(0);
  });

  it("restores the card's wrongCount and cooldown", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, false, T0);
    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 1 } });

    const c1 = state.cards.find((c) => c.cardId === "c1")!;
    expect(c1.wrongCount).toBe(0);
    expect(c1.lastWrongAt).toBeNull();
  });

  it("un-completes a card answered correctly", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, true, T0);
    expect(selectCompletedCount(state)).toBe(1);

    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 1 } });
    expect(selectCompletedCount(state)).toBe(0);
  });

  it("shows the card that was undone", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, true, T0);
    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 1 } });
    expect(selectCurrentCard(state)!.cardId).toBe("c1");
  });

  it("reopens a session that had just finished", () => {
    let state = load({ cards: [card("c1")] });
    state = answer(state, true, T0);
    expect(state.status).toBe("finished");

    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 1 } });
    expect(state.status).toBe("active");
    expect(selectCurrentCard(state)!.cardId).toBe("c1");
  });

  it("is a no-op with no history", () => {
    const state = load();
    expect(allInOneReducer(state, { type: "UNDO", payload: { now: T0 } })).toBe(
      state
    );
  });

  it("walks back through several answers in order", () => {
    let state = load({ cards: [card("c1"), card("c2"), card("c3")] });
    state = answer(state, true, T0);
    state = answer(state, false, T0 + 1);
    expect(selectCompletedCount(state)).toBe(1);
    expect(state.wrongAttempts).toBe(1);

    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 2 } });
    expect(state.wrongAttempts).toBe(0);
    expect(selectCompletedCount(state)).toBe(1);

    state = allInOneReducer(state, { type: "UNDO", payload: { now: T0 + 3 } });
    expect(selectCompletedCount(state)).toBe(0);
    expect(state.history).toEqual([]);
  });
});

describe("progress (was: could reach 2.0 on a bidirectional deck)", () => {
  // completedCards counted forward and reverse separately while the divisor was
  // deck.cardsNum, which is not doubled.
  it("counts both directions in the total for a bidirectional deck", () => {
    const state = load({
      bidirectional: true,
      cards: [
        card("c1", { direction: "forward" }),
        card("c1", { direction: "reverse" }),
      ],
      shuffledCardIds: ["c1"],
    });
    expect(selectTotalCards(state)).toBe(2);
  });

  it("never exceeds 1 after completing every side of every card", () => {
    let state = load({
      bidirectional: true,
      cards: [
        card("c1", { direction: "forward" }),
        card("c1", { direction: "reverse" }),
      ],
      shuffledCardIds: ["c1"],
    });

    state = answer(state, true, T0);
    state = answer(state, true, T0 + 1);

    expect(selectProgress(state)).toBe(1);
    expect(state.status).toBe("finished");
  });

  it("reports 0 rather than NaN for an empty deck", () => {
    const state = load({ cards: [], shuffledCardIds: [], cardFetchIndex: 0 });
    expect(selectProgress(state)).toBe(0);
  });

  it("tracks the two sides of one card independently", () => {
    let state = load({
      bidirectional: true,
      cards: [
        card("c1", { direction: "forward" }),
        card("c1", { direction: "reverse" }),
      ],
      shuffledCardIds: ["c1"],
    });

    state = answer(state, true, T0);

    const forward = state.cards.find((c) => c.direction === "forward")!;
    const reverse = state.cards.find((c) => c.direction === "reverse")!;
    expect(forward.isCompleted).toBe(true);
    expect(reverse.isCompleted).toBe(false);
  });
});

describe("APPLY_EDIT", () => {
  it("updates both sides of an edited card", () => {
    const state = allInOneReducer(
      load({
        bidirectional: true,
        cards: [
          card("c1", { direction: "forward" }),
          card("c1", { direction: "reverse" }),
        ],
        shuffledCardIds: ["c1"],
      }),
      { type: "APPLY_EDIT", payload: { cardId: "c1", front: "F", back: "B" } }
    );

    const forward = state.cards.find((c) => c.direction === "forward")!;
    const reverse = state.cards.find((c) => c.direction === "reverse")!;
    expect([forward.front, forward.back]).toEqual(["F", "B"]);
    expect([reverse.front, reverse.back]).toEqual(["B", "F"]);
  });

  it("refreshes the card on screen, because it is derived from cards", () => {
    const state = allInOneReducer(load(), {
      type: "APPLY_EDIT",
      payload: { cardId: "c1", front: "edited", back: "edited-back" },
    });
    expect(selectCurrentCard(state)!.front).toBe("edited");
  });

  it("leaves other cards alone", () => {
    const state = allInOneReducer(load(), {
      type: "APPLY_EDIT",
      payload: { cardId: "c1", front: "edited", back: "edited-back" },
    });
    expect(state.cards.find((c) => c.cardId === "c2")!.front).toBe("c2-front");
  });
});

describe("prefetch signalling", () => {
  it("asks for more cards once the in-memory queue runs low", () => {
    const ids = Array.from({ length: 50 }, (_, i) => `c${i}`);
    const state = load({
      cards: [card("c0")],
      shuffledCardIds: ids,
      cardFetchIndex: 1,
    });
    expect(selectNeedsMoreCards(state)).toBe(true);
  });

  it("does not ask when the queue is deep enough", () => {
    const cards = Array.from({ length: PREFETCH_THRESHOLD + 1 }, (_, i) =>
      card(`c${i}`)
    );
    const state = load({
      cards,
      shuffledCardIds: [...cards.map((c) => c.cardId), "extra"],
      cardFetchIndex: cards.length,
    });
    expect(selectNeedsMoreCards(state)).toBe(false);
  });

  it("does not ask when every id has been fetched", () => {
    const state = load({ cards: [card("c1")], shuffledCardIds: ["c1"], cardFetchIndex: 1 });
    expect(selectNeedsMoreCards(state)).toBe(false);
  });
});

describe("persistence", () => {
  it("round-trips through the persisted shape without losing progress", () => {
    let state = load({ cards: [card("c1"), card("c2")] });
    state = answer(state, false, T0);

    const reloaded = allInOneReducer({} as AllInOneState, {
      type: "SESSION_LOADED",
      payload: { session: toPersisted(state), now: T0 + 1 },
    });

    expect(reloaded.wrongAttempts).toBe(1);
    expect(reloaded.cards.find((c) => c.cardId === "c1")!.wrongCount).toBe(1);
    expect(reloaded.cardFetchIndex).toBe(state.cardFetchIndex);
  });

  it("does not persist transient fields", () => {
    const persisted = toPersisted(answer(load(), true, T0)) as Record<
      string,
      unknown
    >;
    expect(persisted).not.toHaveProperty("history");
    expect(persisted).not.toHaveProperty("status");
    expect(persisted).not.toHaveProperty("currentKey");
    expect(persisted).not.toHaveProperty("error");
  });

  it("stamps the version so stale shapes can be rejected on resume", () => {
    expect(toPersisted(load()).version).toBe(ALL_IN_ONE_SESSION_VERSION);
  });
});

describe("errors", () => {
  it("records and clears an error without touching the queue", () => {
    const base = load();
    const failed = allInOneReducer(base, { type: "SET_ERROR", payload: "boom" });
    expect(failed.error).toBe("boom");
    expect(failed.cards).toBe(base.cards);

    expect(allInOneReducer(failed, { type: "CLEAR_ERROR" }).error).toBeNull();
  });
});

describe("cardKey", () => {
  it("distinguishes the two directions of one card", () => {
    expect(cardKey({ cardId: "c1", direction: "forward" })).not.toBe(
      cardKey({ cardId: "c1", direction: "reverse" })
    );
  });
});
