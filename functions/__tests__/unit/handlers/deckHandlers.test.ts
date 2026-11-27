/**
 * Unit tests for deckHandlers - the thin layer around DeckService:
 *   - auth enforcement (and its ordering relative to validation)
 *   - service-error mapping to HttpsError codes
 *
 * Pure schema rules live in __tests__/unit/schemas/deck.test.ts; business logic
 * lives in __tests__/unit/DeckService.test.ts. Neither is re-tested here.
 *
 * Service doubles are captured through `mock`-prefixed bindings - the only kind
 * a jest.mock factory may close over - rather than `mock.results[0]`, which
 * silently depends on module-load instantiation order.
 */

// ── Module mocks (hoisted before imports) ────────────────────────────────────

const mockDeckService = {
  createDeckWithCards: jest.fn(),
  copyDeck: jest.fn(),
  syncDeck: jest.fn(),
  resetDeck: jest.fn(),
  updateDeckSettings: jest.fn(),
  checkCardChanges: jest.fn(),
  syncCards: jest.fn(),
  updateDeck: jest.fn(),
  updateCardContent: jest.fn(),
  toggleLike: jest.fn(),
  addCard: jest.fn(),
  deleteDeck: jest.fn(),
  recordView: jest.fn(),
  addDeckEditor: jest.fn(),
  removeDeckEditor: jest.fn(),
};

const mockLearnService = { startLearningSession: jest.fn() };

const mockStatsService = {
  getDeckDailyStatsToday: jest.fn(),
  getUserDailyStatsToday: jest.fn(),
};

jest.mock("firebase-functions/v2/https", () => {
  class HttpsError extends Error {
    code: string;
    details?: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }
  return {
    onCall: (optsOrFn: unknown, fn?: unknown) =>
      typeof optsOrFn === "function" ? optsOrFn : fn,
    HttpsError,
  };
});

jest.mock("firebase-functions/v2/firestore", () => ({
  onDocumentWritten: jest.fn(() => jest.fn()),
}));

jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));

jest.mock("firebase-admin/firestore", () => ({
  getFirestore: jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(), get: jest.fn() })),
    batch: jest.fn(() => ({
      set: jest.fn(),
      update: jest.fn(),
      commit: jest.fn(),
    })),
  })),
  FieldValue: {
    serverTimestamp: () => ({}),
    increment: (n: number) => n,
    arrayUnion: (...a: unknown[]) => a,
    arrayRemove: (...a: unknown[]) => a,
  },
  Timestamp: {
    now: () => ({ seconds: 0, nanoseconds: 0, toDate: () => new Date() }),
  },
  WriteBatch: jest.fn(),
}));

jest.mock("firebase-admin/storage", () => ({
  getStorage: jest.fn(() => ({ bucket: jest.fn() })),
}));

jest.mock("../../../src/ankiConverter", () => ({
  convertAnkiApkg: jest.fn(),
}));

jest.mock(
  "../../../src/repositories/firestore/FirestoreCardRepository",
  () => ({ FirestoreCardRepository: jest.fn().mockImplementation(() => ({})) })
);
jest.mock(
  "../../../src/repositories/firestore/FirestoreDeckRepository",
  () => ({ FirestoreDeckRepository: jest.fn().mockImplementation(() => ({})) })
);
jest.mock(
  "../../../src/repositories/firestore/FirestoreUserRepository",
  () => ({ FirestoreUserRepository: jest.fn().mockImplementation(() => ({})) })
);
jest.mock(
  "../../../src/repositories/firestore/FirestoreStatsRepository",
  () => ({ FirestoreStatsRepository: jest.fn().mockImplementation(() => ({})) })
);

jest.mock("../../../src/services/DeckService", () => ({
  DeckService: jest.fn().mockImplementation(() => mockDeckService),
}));
jest.mock("../../../src/services/LearnService", () => ({
  LearnService: jest.fn().mockImplementation(() => mockLearnService),
}));
jest.mock("../../../src/services/StatsService", () => ({
  StatsService: jest.fn().mockImplementation(() => mockStatsService),
}));

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import * as deckHandlers from "../../../src/handlers/deckHandlers";
import { DOMAIN_ACTIONS } from "memvocado-types/schemas/api/dispatchers";

type Handler = (request: unknown) => Promise<unknown>;

const validDeck = { title: "My Deck", isPublic: false };

function makeAuth(uid = "user-1") {
  return { uid, token: { email: "u@test.com" } };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDeckService.createDeckWithCards.mockResolvedValue("deck-new-1");
  mockDeckService.resetDeck.mockResolvedValue(undefined);
  mockDeckService.deleteDeck.mockResolvedValue({ notifiedUsers: 0 });
  mockDeckService.checkCardChanges.mockResolvedValue([]);
  mockDeckService.syncCards.mockResolvedValue({ syncedCount: 0 });
  mockDeckService.updateDeck.mockResolvedValue({
    updatedCount: 0,
    createdCount: 0,
    deletedCount: 0,
  });
  mockDeckService.toggleLike.mockResolvedValue({
    liked: true,
    newLikeCount: 1,
  });
  mockDeckService.addCard.mockResolvedValue("card-new-1");
  mockStatsService.getDeckDailyStatsToday.mockResolvedValue(null);
  mockStatsService.getUserDailyStatsToday.mockResolvedValue(null);
});

// ── Auth enforcement ──────────────────────────────────────────────────────────

/**
 * Every deck action requires a signed-in caller, and the guard runs before the
 * payload is parsed: sending `data: {}` must answer unauthenticated, not
 * invalid-argument.
 *
 * This file used to carry two lists - AUTH_BEFORE_VALIDATION and
 * VALIDATION_BEFORE_AUTH - because roughly half the handlers parsed first and
 * only then checked auth. That ordering leaked the request shape to anonymous
 * callers and did work on their behalf, so the guard moved to the top of every
 * handler and the distinction disappeared. `getDeckDetails`, `getDeckCards` and
 * `getPopularDecks` were reachable with no auth at all and are in the list now.
 *
 * The cross-cutting version of this check lives in
 * __tests__/integration/authorization.test.ts, which drives every action in
 * DOMAIN_ACTIONS through its real dispatcher. This one keeps the fast feedback.
 */
const GUARDED_ACTIONS = [
  "createDeckWithCards",
  "resetDeck",
  "flipDeckCards",
  "updateDeckSettings",
  "deleteDeck",
  "checkCardChanges",
  "syncDeckCards",
  "updateCardContent",
  "updateDeck",
  "importAnkiDeck",
  "recordDeckView",
  "toggleDeckLike",
  "addCardToDeck",
  "searchUsers",
  "addDeckEditor",
  "removeDeckEditor",
  "getDeckEditors",
  "checkDuplicateCardFront",
  "startAIOSession",
  "getCardsByIds",
  "getUserDeckDetails",
  "getUserDeckCards",
  "getUserDueDeckCards",
  "getDeckDailyStats",
  "getUserNewDeckCards",
  "getDailyUserStats",
  "updateUserDeckSettings",
  "startLearningDeck",
  "checkIfLiked",
  "getDeckDetails",
  "getDeckCards",
  "getPopularDecks",
  "getSourceDeckCard",
  "startLearningSession",
] as const;

describe("auth enforcement", () => {
  it.each(GUARDED_ACTIONS)(
    "%s rejects an anonymous caller before validating",
    async (name) => {
      const handler = (deckHandlers as Record<string, unknown>)[
        name
      ] as Handler;
      await expect(handler({ auth: null, data: {} })).rejects.toMatchObject({
        code: "unauthenticated",
      });
    }
  );

  it("covers every action the deck dispatcher declares", () => {
    // Without this, adding an action to DOMAIN_ACTIONS and forgetting it here
    // leaves it untested and the suite still green.
    expect([...GUARDED_ACTIONS].sort()).toEqual([...DOMAIN_ACTIONS.deckApi].sort());
  });
});

// ── Validation reaches the handler ────────────────────────────────────────────

describe("request validation", () => {
  it("rejects createDeckWithCards with an empty payload", async () => {
    await expect(
      (deckHandlers.createDeckWithCards as Handler)({
        auth: makeAuth(),
        data: {},
      })
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockDeckService.createDeckWithCards).not.toHaveBeenCalled();
  });

  it("rejects createDeckWithCards when the title is empty", async () => {
    await expect(
      (deckHandlers.createDeckWithCards as Handler)({
        auth: makeAuth(),
        data: { deckData: { title: "", isPublic: false }, cards: [] },
      })
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("rejects resetDeck without a deckId", async () => {
    await expect(
      (deckHandlers.resetDeck as Handler)({ auth: makeAuth(), data: {} })
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

// ── Happy path plumbing ───────────────────────────────────────────────────────

describe("createDeckWithCards", () => {
  it("forwards the caller uid and returns the new deckId", async () => {
    const result = await (deckHandlers.createDeckWithCards as Handler)({
      auth: makeAuth("user-42"),
      data: { deckData: validDeck, cards: [{ cardData: { front: "Q", back: "A" } }] },
    });

    expect(mockDeckService.createDeckWithCards).toHaveBeenCalledWith(
      "user-42",
      expect.objectContaining({ title: "My Deck" }),
      expect.any(Array)
    );
    expect(result).toMatchObject({ deckId: "deck-new-1" });
  });
});

// ── Service-error mapping ─────────────────────────────────────────────────────

describe("service error mapping", () => {
  it("maps a permission-denied service error", async () => {
    mockDeckService.createDeckWithCards.mockRejectedValueOnce(
      new Error("permission-denied: Not allowed")
    );

    await expect(
      (deckHandlers.createDeckWithCards as Handler)({
        auth: makeAuth(),
        data: { deckData: validDeck, cards: [] },
      })
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("maps a not-found service error", async () => {
    mockDeckService.deleteDeck.mockRejectedValueOnce(new Error("not-found"));

    await expect(
      (deckHandlers.deleteDeck as Handler)({
        auth: makeAuth(),
        data: { deckId: "nonexistent" },
      })
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("does not leak an unrecognised service error as success", async () => {
    mockDeckService.deleteDeck.mockRejectedValueOnce(new Error("kaboom"));

    await expect(
      (deckHandlers.deleteDeck as Handler)({
        auth: makeAuth(),
        data: { deckId: "d1" },
      })
    ).rejects.toThrow();
  });
});
