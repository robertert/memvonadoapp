/**
 * Testy trwałości sesji "All in One".
 *
 * Najważniejszy przypadek to odrzucanie sesji w nieaktualnym kształcie.
 * Zapisy sprzed poprawki trzymały własne liczniki `completedCards`/`totalCards`
 * obok tablicy `cards`, a te dwa źródła mogły się rozjechać (odpowiedź robiła
 * `completedCards + 1`, undo przeliczał przez `filter`). Wznowienie takiej
 * sesji oznacza naukę z licznikiem, który może nigdy nie dobić do końca, więc
 * lepiej ją porzucić niż migrować.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearSession,
  getSession,
  saveSession,
} from "../../utils/allInOneProgress";

// jest.config.js maps the native AsyncStorage module to __mocks__/async-storage.js.
const storage = require("../../__mocks__/async-storage.js");
const store: Map<string, string> = storage.__store;
import {
  ALL_IN_ONE_SESSION_VERSION,
  type PersistedAllInOneSession,
} from "../../reducers/allInOneReducer";

const KEY = "@allInOne_deck-1";

function session(
  overrides: Partial<PersistedAllInOneSession> = {}
): PersistedAllInOneSession {
  return {
    version: ALL_IN_ONE_SESSION_VERSION,
    deckId: "deck-1",
    cards: [
      {
        cardId: "c1",
        front: "f",
        back: "b",
        direction: "forward",
        wrongCount: 0,
        lastWrongAt: null,
        isCompleted: false,
      },
    ],
    shuffledCardIds: ["c1"],
    cardFetchIndex: 1,
    bidirectional: false,
    startedAt: 1_700_000_000_000,
    wrongAttempts: 0,
    ...overrides,
  };
}

beforeEach(() => {
  storage.__resetStore();
  jest.restoreAllMocks();
  // getSession/saveSession log and swallow storage failures by design; keep the
  // expected noise out of the test output so a real error still stands out.
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("saveSession / getSession", () => {
  it("round-trips a session", async () => {
    await saveSession(session());
    await expect(getSession("deck-1")).resolves.toEqual(session());
  });

  it("keys sessions per deck", async () => {
    await saveSession(session());
    await expect(getSession("deck-2")).resolves.toBeNull();
  });

  it("returns null when nothing is stored", async () => {
    await expect(getSession("deck-1")).resolves.toBeNull();
  });

  it("survives a write failure instead of breaking the session", async () => {
    jest
      .spyOn(AsyncStorage, "setItem")
      .mockRejectedValueOnce(new Error("quota exceeded"));
    await expect(saveSession(session())).resolves.toBeUndefined();
  });

  it("returns null when the read itself fails", async () => {
    jest
      .spyOn(AsyncStorage, "getItem")
      .mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(getSession("deck-1")).resolves.toBeNull();
  });
});

describe("rejecting sessions it cannot trust", () => {
  it("drops a session written by an older shape", async () => {
    // The pre-fix shape: its own completedCards/totalCards counters.
    store.set(
      KEY,
      JSON.stringify({
        deckId: "deck-1",
        cards: [],
        startedAt: 1,
        completedCards: 3,
        totalCards: 20,
        wrongAttempts: 1,
        shuffledCardIds: ["c1"],
        cardFetchIndex: 1,
      })
    );

    await expect(getSession("deck-1")).resolves.toBeNull();
  });

  it("erases the untrusted session rather than leaving it to be re-read", async () => {
    store.set(KEY, JSON.stringify({ deckId: "deck-1", cards: [] }));
    await getSession("deck-1");
    expect(store.has(KEY)).toBe(false);
  });

  it("drops a session from a future version", async () => {
    store.set(
      KEY,
      JSON.stringify(session({ version: ALL_IN_ONE_SESSION_VERSION + 1 }))
    );
    await expect(getSession("deck-1")).resolves.toBeNull();
  });

  it("drops a session with a corrupted cards field", async () => {
    store.set(KEY, JSON.stringify({ ...session(), cards: "not-an-array" }));
    await expect(getSession("deck-1")).resolves.toBeNull();
  });

  it("drops a session missing the fetch cursor", async () => {
    const { cardFetchIndex: _dropped, ...withoutCursor } = session();
    store.set(KEY, JSON.stringify(withoutCursor));
    await expect(getSession("deck-1")).resolves.toBeNull();
  });

  it("returns null on malformed JSON", async () => {
    store.set(KEY, "{ not json");
    await expect(getSession("deck-1")).resolves.toBeNull();
  });
});

describe("clearSession", () => {
  it("removes a stored session", async () => {
    await saveSession(session());
    await clearSession("deck-1");
    await expect(getSession("deck-1")).resolves.toBeNull();
  });

  it("is a no-op for a deck with no session", async () => {
    await expect(clearSession("deck-9")).resolves.toBeUndefined();
  });

  it("swallows a storage failure", async () => {
    jest
      .spyOn(AsyncStorage, "removeItem")
      .mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(clearSession("deck-1")).resolves.toBeUndefined();
  });
});
