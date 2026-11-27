/**
 * Unit tests for reducers/sessionReducer.ts
 *
 * A pure reducer with no I/O. The only dependency is compDueDate, which pulls
 * in learnScreen.constants (and through it react-native), so that module is
 * stubbed the same way __tests__/utils/cardSchedulingHelper.test.ts does.
 */

jest.mock("../../app/stack/learnScreen.constants", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { generatorParameters } = require("ts-fsrs");
  return {
    FSRS_PARAMS: generatorParameters({ enable_fuzz: false }),
    X_THRESHOLD: 0.16,
    Y_THRESHOLD: 0.12,
    DIMENSIONS: {
      CARD_MARGIN_TOP: -200,
      CARD_MARGIN_LEFT: -150,
      HEADER_MARGIN_BOTTOM: 30,
      PROGRESS_MARGIN_BOTTOM: 30,
    },
  };
});

import { CardGrade } from "@/types/schemas";
import {
  sessionReducer,
  initialSessionState,
  type SessionState,
} from "../../reducers/sessionReducer";

// The reducer only ever reads `card.id`, `card.cardData`, `card.tags` and the
// scheduling fields compDueDate looks at, so a structurally-typed stub is
// enough and avoids dragging in the full Card schema.
type AnyItem = SessionState["cards"][number];

const HOUR = 60 * 60 * 1000;

function makeItem(id: string, dueOffsetMs = 0): AnyItem {
  return {
    card: {
      id,
      cardData: { front: `front-${id}`, back: `back-${id}` },
      tags: [],
      cardAlgo: { due: new Date(Date.now() + dueOffsetMs) },
    },
    direction: "forward",
  } as unknown as AnyItem;
}

function makeStats(overrides: Record<string, unknown> = {}) {
  return {
    newCardsRemaining: 5,
    dueCardsRemaining: 3,
    inProgressDueCards: 0,
    inProgressNewCards: 0,
    completedNewToday: 0,
    completedDueToday: 0,
    lastUpdatedStats: new Date(),
    ...overrides,
  } as SessionState["dailyStats"];
}

function activeState(overrides: Partial<SessionState> = {}): SessionState {
  return {
    ...initialSessionState,
    status: "active",
    cards: [makeItem("a"), makeItem("b", HOUR), makeItem("c", 2 * HOUR)],
    progress: { easy: 0, hard: 0, good: 0, wrong: 0, todo: 3, all: 3 },
    ...overrides,
  };
}

describe("initialSessionState", () => {
  it("starts in the loading state with no cards", () => {
    expect(initialSessionState.status).toBe("loading");
    expect(initialSessionState.cards).toEqual([]);
    expect(initialSessionState.history).toEqual([]);
    expect(initialSessionState.error).toBeNull();
  });
});

describe("unknown actions", () => {
  it("returns the same state object", () => {
    const state = activeState();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(sessionReducer(state, { type: "NOPE" } as any)).toBe(state);
  });
});

describe("START_SESSION", () => {
  it("moves to loading and clears a previous error", () => {
    const next = sessionReducer(
      activeState({ error: "boom" }),
      { type: "START_SESSION" }
    );
    expect(next.status).toBe("loading");
    expect(next.error).toBeNull();
  });

  it("keeps the existing cards until the new ones arrive", () => {
    const state = activeState();
    const next = sessionReducer(state, { type: "START_SESSION" });
    expect(next.cards).toBe(state.cards);
  });
});

describe("START_SESSION_SUCCESS", () => {
  const payload = (cards: AnyItem[]) => ({
    cards,
    dailyStats: makeStats(),
    deck: undefined,
  });

  it("becomes active and seeds progress from the card count", () => {
    const next = sessionReducer(initialSessionState, {
      type: "START_SESSION_SUCCESS",
      payload: payload([makeItem("a"), makeItem("b")]),
    });

    expect(next.status).toBe("active");
    expect(next.progress).toEqual({
      easy: 0,
      hard: 0,
      good: 0,
      wrong: 0,
      todo: 2,
      all: 2,
    });
  });

  it("finishes immediately when there are no cards", () => {
    const next = sessionReducer(initialSessionState, {
      type: "START_SESSION_SUCCESS",
      payload: payload([]),
    });

    expect(next.status).toBe("finished");
    expect(next.progress.all).toBe(0);
  });

  it("sorts the cards by due date", () => {
    const next = sessionReducer(initialSessionState, {
      type: "START_SESSION_SUCCESS",
      payload: payload([
        makeItem("late", 2 * HOUR),
        makeItem("now"),
        makeItem("soon", HOUR),
      ]),
    });

    expect(next.cards.map((c) => c.card.id)).toEqual(["now", "soon", "late"]);
  });

  it("does not mutate the incoming cards array", () => {
    const cards = [makeItem("late", HOUR), makeItem("now")];
    const snapshot = cards.map((c) => c.card.id);
    sessionReducer(initialSessionState, {
      type: "START_SESSION_SUCCESS",
      payload: payload(cards),
    });
    expect(cards.map((c) => c.card.id)).toEqual(snapshot);
  });

  it("resets history, lastGrade and error from a previous session", () => {
    const dirty = activeState({
      history: [{}] as SessionState["history"],
      lastGrade: CardGrade.Easy,
      error: "stale",
    });

    const next = sessionReducer(dirty, {
      type: "START_SESSION_SUCCESS",
      payload: payload([makeItem("a")]),
    });

    expect(next.history).toEqual([]);
    expect(next.lastGrade).toBeNull();
    expect(next.error).toBeNull();
  });
});

describe("ANSWER_CARD", () => {
  const answer = (
    grade: CardGrade,
    sessionItem: AnyItem | null,
    newStats: SessionState["dailyStats"] = null
  ) =>
    ({
      type: "ANSWER_CARD" as const,
      payload: {
        grade,
        updatedItem: makeItem("a"),
        sessionItem,
        newStats,
        scheduledTimeDelta: 0,
      },
    });

  it("is a no-op when there are no cards left", () => {
    const empty = activeState({ cards: [] });
    expect(sessionReducer(empty, answer(CardGrade.Good, null))).toBe(empty);
  });

  it("drops the answered card when it is not requeued", () => {
    const next = sessionReducer(activeState(), answer(CardGrade.Good, null));
    expect(next.cards.map((c) => c.card.id)).toEqual(["b", "c"]);
  });

  it("requeues the card in due order when sessionItem is returned", () => {
    const requeued = makeItem("a", 90 * 60 * 1000); // between b and c
    const next = sessionReducer(
      activeState(),
      answer(CardGrade.Wrong, requeued)
    );
    expect(next.cards.map((c) => c.card.id)).toEqual(["b", "a", "c"]);
  });

  it("records the answered card in history with the pre-answer progress", () => {
    const state = activeState();
    const next = sessionReducer(state, answer(CardGrade.Hard, null));

    expect(next.history).toHaveLength(1);
    expect(next.history[0].item.card.id).toBe("a");
    expect(next.history[0].grade).toBe(CardGrade.Hard);
    expect(next.history[0].progress).toBe(state.progress);
  });

  it.each([
    [CardGrade.Easy, "easy"],
    [CardGrade.Good, "good"],
    [CardGrade.Hard, "hard"],
    [CardGrade.Wrong, "wrong"],
  ] as const)("increments the %s counter", (grade, key) => {
    const next = sessionReducer(activeState(), answer(grade, null));
    expect(next.progress[key]).toBe(1);
  });

  it("increments only the counter for the grade given", () => {
    const next = sessionReducer(activeState(), answer(CardGrade.Easy, null));
    expect(next.progress).toMatchObject({
      easy: 1,
      good: 0,
      hard: 0,
      wrong: 0,
    });
  });

  it("keeps todo in step with the remaining card count", () => {
    const next = sessionReducer(activeState(), answer(CardGrade.Good, null));
    expect(next.progress.todo).toBe(next.cards.length);
  });

  it("leaves `all` untouched so the denominator stays stable", () => {
    const next = sessionReducer(activeState(), answer(CardGrade.Good, null));
    expect(next.progress.all).toBe(3);
  });

  it("finishes once the last card is answered and not requeued", () => {
    const last = activeState({
      cards: [makeItem("a")],
      progress: { easy: 0, hard: 0, good: 0, wrong: 0, todo: 1, all: 1 },
    });
    const next = sessionReducer(last, answer(CardGrade.Good, null));

    expect(next.status).toBe("finished");
    expect(next.progress.todo).toBe(0);
  });

  it("stays active when the last card is requeued", () => {
    const last = activeState({ cards: [makeItem("a")] });
    const next = sessionReducer(
      last,
      answer(CardGrade.Wrong, makeItem("a", HOUR))
    );
    expect(next.status).toBe("active");
  });

  it("adopts newStats when supplied", () => {
    const stats = makeStats({ completedNewToday: 7 });
    const next = sessionReducer(activeState(), answer(CardGrade.Good, null, stats));
    expect(next.dailyStats).toBe(stats);
  });

  it("keeps the previous stats when newStats is null", () => {
    const existing = makeStats({ completedNewToday: 2 });
    const next = sessionReducer(
      activeState({ dailyStats: existing }),
      answer(CardGrade.Good, null, null)
    );
    expect(next.dailyStats).toBe(existing);
  });

  it("records lastGrade", () => {
    const next = sessionReducer(activeState(), answer(CardGrade.Easy, null));
    expect(next.lastGrade).toBe(CardGrade.Easy);
  });
});

describe("UNDO_CARD", () => {
  it("is a no-op when there is nothing to undo", () => {
    const state = activeState();
    expect(sessionReducer(state, { type: "UNDO_CARD" })).toBe(state);
  });

  it("restores the card, stats and progress captured at answer time", () => {
    const before = activeState({ dailyStats: makeStats({ completedNewToday: 1 }) });
    const answered = sessionReducer(before, {
      type: "ANSWER_CARD",
      payload: {
        grade: CardGrade.Good,
        updatedItem: makeItem("a"),
        sessionItem: null,
        newStats: makeStats({ completedNewToday: 2 }),
        scheduledTimeDelta: 0,
      },
    });

    const undone = sessionReducer(answered, { type: "UNDO_CARD" });

    expect(undone.cards.map((c) => c.card.id)).toEqual(["a", "b", "c"]);
    expect(undone.progress).toEqual(before.progress);
    expect(undone.dailyStats).toBe(before.dailyStats);
    expect(undone.history).toEqual([]);
  });

  it("reactivates a finished session", () => {
    const last = activeState({
      cards: [makeItem("a")],
      progress: { easy: 0, hard: 0, good: 0, wrong: 0, todo: 1, all: 1 },
    });
    const finished = sessionReducer(last, {
      type: "ANSWER_CARD",
      payload: {
        grade: CardGrade.Good,
        updatedItem: makeItem("a"),
        sessionItem: null,
        newStats: null,
        scheduledTimeDelta: 0,
      },
    });
    expect(finished.status).toBe("finished");

    expect(sessionReducer(finished, { type: "UNDO_CARD" }).status).toBe(
      "active"
    );
  });

  it("undoes one answer at a time", () => {
    let state = activeState();
    for (let i = 0; i < 2; i++) {
      state = sessionReducer(state, {
        type: "ANSWER_CARD",
        payload: {
          grade: CardGrade.Good,
          updatedItem: makeItem("x"),
          sessionItem: null,
          newStats: null,
          scheduledTimeDelta: 0,
        },
      });
    }
    expect(state.history).toHaveLength(2);

    const undone = sessionReducer(state, { type: "UNDO_CARD" });
    expect(undone.history).toHaveLength(1);
    expect(undone.cards).toHaveLength(2);
  });
});

describe("UPDATE_EDITED_CARD", () => {
  const edit = (cardId: string) => ({
    type: "UPDATE_EDITED_CARD" as const,
    payload: { cardId, front: "new front", back: "new back", tags: ["t1"] },
  });

  it("replaces content and tags on the matching card", () => {
    const next = sessionReducer(activeState(), edit("b"));
    const edited = next.cards.find((c) => c.card.id === "b");

    expect(edited?.card.cardData).toEqual({
      front: "new front",
      back: "new back",
    });
    expect(edited?.card.tags).toEqual(["t1"]);
  });

  it("leaves the other cards untouched", () => {
    const state = activeState();
    const next = sessionReducer(state, edit("b"));

    expect(next.cards[0]).toBe(state.cards[0]);
    expect(next.cards[2]).toBe(state.cards[2]);
  });

  it("does not reorder the queue", () => {
    const next = sessionReducer(activeState(), edit("c"));
    expect(next.cards.map((c) => c.card.id)).toEqual(["a", "b", "c"]);
  });

  it("is harmless when the card is not in the session", () => {
    const state = activeState();
    const next = sessionReducer(state, edit("missing"));
    expect(next.cards.map((c) => c.card.id)).toEqual(["a", "b", "c"]);
  });
});

describe("error and grade flags", () => {
  it("SET_ERROR stores the message and leaves the session idle", () => {
    const next = sessionReducer(activeState(), {
      type: "SET_ERROR",
      payload: "network down",
    });
    expect(next.error).toBe("network down");
    expect(next.status).toBe("idle");
  });

  it("CLEAR_ERROR clears the message without changing status", () => {
    const errored = sessionReducer(activeState(), {
      type: "SET_ERROR",
      payload: "network down",
    });
    const cleared = sessionReducer(errored, { type: "CLEAR_ERROR" });

    expect(cleared.error).toBeNull();
    expect(cleared.status).toBe("idle");
  });

  it("CLEAR_LAST_GRADE resets only lastGrade", () => {
    const graded = activeState({ lastGrade: CardGrade.Easy });
    const next = sessionReducer(graded, { type: "CLEAR_LAST_GRADE" });

    expect(next.lastGrade).toBeNull();
    expect(next.cards).toBe(graded.cards);
    expect(next.progress).toBe(graded.progress);
  });
});

describe("immutability", () => {
  it("never mutates the state it is given", () => {
    const state = activeState();
    const frozen = JSON.stringify(state);

    sessionReducer(state, {
      type: "ANSWER_CARD",
      payload: {
        grade: CardGrade.Good,
        updatedItem: makeItem("a"),
        sessionItem: null,
        newStats: makeStats({ completedNewToday: 9 }),
        scheduledTimeDelta: 0,
      },
    });
    sessionReducer(state, { type: "SET_ERROR", payload: "x" });
    sessionReducer(state, {
      type: "UPDATE_EDITED_CARD",
      payload: { cardId: "a", front: "f", back: "b", tags: [] },
    });

    expect(JSON.stringify(state)).toBe(frozen);
  });
});
