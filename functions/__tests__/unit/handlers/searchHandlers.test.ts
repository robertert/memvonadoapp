/**
 * Unit tests for searchHandlers - the thin layer around SearchService:
 *   - request validation beyond what the schema expresses
 *   - service-error mapping to HttpsError
 *
 * Pure schema rules live in __tests__/unit/schemas/search.test.ts.
 *
 * The service instance is captured through a `mock`-prefixed binding (the only
 * kind jest.mock factories may close over) instead of digging it out of
 * `mock.results[0]`, which depends on module-load ordering.
 */

const mockSearchService = {
  searchDecks: jest.fn(),
  getSearchLogs: jest.fn(),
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

jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));

jest.mock("firebase-admin/firestore", () => ({
  getFirestore: jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(), get: jest.fn() })),
  })),
  FieldValue: {
    serverTimestamp: () => ({}),
    increment: (n: number) => n,
  },
  Timestamp: {
    now: () => ({ seconds: 0, nanoseconds: 0, toDate: () => new Date() }),
  },
}));

jest.mock(
  "../../../src/repositories/firestore/FirestoreDeckRepository",
  () => ({ FirestoreDeckRepository: jest.fn().mockImplementation(() => ({})) })
);
jest.mock(
  "../../../src/repositories/firestore/FirestoreUserRepository",
  () => ({ FirestoreUserRepository: jest.fn().mockImplementation(() => ({})) })
);

jest.mock("../../../src/services/SearchService", () => ({
  SearchService: jest.fn().mockImplementation(() => mockSearchService),
}));

import { searchDecks, getSearchLogs } from "../../../src/handlers/searchHandlers";

type Handler = (request: unknown) => Promise<unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  mockSearchService.searchDecks.mockResolvedValue({ results: [], total: 0 });
  mockSearchService.getSearchLogs.mockResolvedValue([]);
});

const CALLER = { uid: "caller-uid" };

/** A signed-in request; every search action requires one. */
function req(data: unknown) {
  return { auth: CALLER, data };
}

describe("searchDecks handler", () => {
  it("rejects an anonymous caller before validating", async () => {
    await expect(
      (searchDecks as Handler)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
    expect(mockSearchService.searchDecks).not.toHaveBeenCalled();
  });

  it("rejects a request with neither searchText nor filters", async () => {
    await expect((searchDecks as Handler)(req({}))).rejects.toMatchObject({
      code: "invalid-argument",
    });
    expect(mockSearchService.searchDecks).not.toHaveBeenCalled();
  });

  it("explains why the request was rejected", async () => {
    await expect((searchDecks as Handler)(req({}))).rejects.toThrow(
      "Search text or filters required"
    );
  });

  it("rejects a schema-invalid request before touching the service", async () => {
    await expect(
      (searchDecks as Handler)(req({ searchText: "a", limit: 101 }))
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockSearchService.searchDecks).not.toHaveBeenCalled();
  });

  it("treats missing data as an empty request rather than crashing", async () => {
    await expect((searchDecks as Handler)(req(null))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("passes searchText through and defaults limit to 20", async () => {
    await (searchDecks as Handler)(req({ searchText: "history" }));

    expect(mockSearchService.searchDecks).toHaveBeenCalledWith(
      expect.objectContaining({ searchText: "history", limit: 20 })
    );
  });

  it("accepts filters without searchText", async () => {
    await (searchDecks as Handler)(req({ filters: { category: "science" } }));

    expect(mockSearchService.searchDecks).toHaveBeenCalledWith(
      expect.objectContaining({ filters: { category: "science" } })
    );
  });

  it("logs the search against the caller, not a payload field", async () => {
    // Searches are recorded per user. A client-supplied userId let anyone
    // write entries into someone else's search history.
    await (searchDecks as Handler)(req({ searchText: "history" }));

    expect(mockSearchService.searchDecks).toHaveBeenCalledWith(
      expect.objectContaining({ userId: CALLER.uid })
    );
  });

  it("rejects an injected userId", async () => {
    await expect(
      (searchDecks as Handler)(
        req({ searchText: "history", userId: "someone-else" })
      )
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockSearchService.searchDecks).not.toHaveBeenCalled();
  });

  it("maps an unexpected service failure to internal", async () => {
    mockSearchService.searchDecks.mockRejectedValueOnce(new Error("boom"));

    await expect(
      (searchDecks as Handler)(req({ searchText: "history" }))
    ).rejects.toMatchObject({ code: "internal" });
  });
});

describe("getSearchLogs handler", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (getSearchLogs as Handler)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
    expect(mockSearchService.getSearchLogs).not.toHaveBeenCalled();
  });

  it("reads the caller's own logs", async () => {
    await (getSearchLogs as Handler)(req({}));

    expect(mockSearchService.getSearchLogs).toHaveBeenCalledWith(CALLER.uid);
  });

  it("rejects an attempt to read another user's logs", async () => {
    await expect(
      (getSearchLogs as Handler)(req({ userId: "someone-else" }))
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockSearchService.getSearchLogs).not.toHaveBeenCalled();
  });
});
