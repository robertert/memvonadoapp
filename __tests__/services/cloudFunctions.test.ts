/**
 * Unit tests for services/cloudFunctions.ts
 *
 * This is the app's only API layer, and the part most likely to break silently:
 * every method routes through a domain dispatcher (`{ action, ...payload }`) and
 * validates the response before returning it. A wrong action name or dispatcher
 * surfaces as a runtime "Unknown action" from the backend, not a type error.
 *
 * firebase/functions and the app's firebase module are mocked so nothing
 * network- or native-bound is loaded.
 */

const mockCallable = jest.fn();
const mockHttpsCallable = jest.fn(
  (_functions: unknown, _name: string) => mockCallable
);

jest.mock("firebase/functions", () => ({
  getFunctions: jest.fn(() => ({ __fake: "functions" })),
  httpsCallable: (functions: unknown, name: string) =>
    mockHttpsCallable(functions, name),
}));

jest.mock("../../firebase", () => ({
  app: { __fake: "app" },
}));

import { cloudFunctions } from "../../services/cloudFunctions";
import {
  DOMAIN_ACTIONS,
  ACTION_TO_DISPATCHER,
} from "@/types/schemas/api/dispatchers";

beforeEach(() => {
  jest.clearAllMocks();
  mockHttpsCallable.mockReturnValue(mockCallable);
});

/** Name of the deployed function the last call was routed to. */
function calledDispatcher(): string {
  expect(mockHttpsCallable).toHaveBeenCalled();
  return mockHttpsCallable.mock.calls[0][1] as string;
}

/** Payload the last call sent. */
function sentPayload(): Record<string, unknown> {
  expect(mockCallable).toHaveBeenCalled();
  return mockCallable.mock.calls[0][0] as Record<string, unknown>;
}

describe("dispatcher routing", () => {
  it("routes getDeckDetails to deckApi with the action in the payload", async () => {
    mockCallable.mockResolvedValue({
      data: { deck: null, username: "u", isEditor: false },
    });

    await cloudFunctions.getDeckDetails("d1").catch(() => undefined);

    expect(calledDispatcher()).toBe("deckApi");
    expect(sentPayload()).toMatchObject({
      action: "getDeckDetails",
      deckId: "d1",
    });
  });

  it("routes searchDecks to searchApi", async () => {
    mockCallable.mockResolvedValue({ data: { results: [], total: 0 } });

    await cloudFunctions.searchDecks("history");

    expect(calledDispatcher()).toBe("searchApi");
    expect(sentPayload()).toMatchObject({
      action: "searchDecks",
      searchText: "history",
    });
  });

  it("routes checkUsernameAvailability to authApi", async () => {
    mockCallable.mockResolvedValue({ data: { isAvailable: true } });

    await cloudFunctions.checkUsernameAvailability("robert");

    expect(calledDispatcher()).toBe("authApi");
    expect(sentPayload()).toMatchObject({
      action: "checkUsernameAvailability",
      username: "robert",
    });
  });

  it("applies the default limit for searchDecks", async () => {
    mockCallable.mockResolvedValue({ data: { results: [], total: 0 } });

    await cloudFunctions.searchDecks("history");

    expect(sentPayload()).toMatchObject({ limit: 20 });
  });

  it("forwards an explicit limit", async () => {
    mockCallable.mockResolvedValue({ data: { results: [], total: 0 } });

    await cloudFunctions.searchDecks("history", undefined, 50);

    expect(sentPayload()).toMatchObject({ limit: 50 });
  });

  it("does not send `action` twice or nest the payload", async () => {
    mockCallable.mockResolvedValue({ data: { results: [], total: 0 } });

    await cloudFunctions.searchDecks("history");
    const payload = sentPayload();

    expect(Object.keys(payload).filter((k) => k === "action")).toHaveLength(1);
    expect(payload).not.toHaveProperty("data");
  });
});

describe("response validation", () => {
  it("returns the validated payload on success", async () => {
    mockCallable.mockResolvedValue({ data: { isAvailable: false } });

    await expect(
      cloudFunctions.checkUsernameAvailability("taken")
    ).resolves.toEqual({ isAvailable: false });
  });

  it("throws when the response does not match the schema", async () => {
    mockCallable.mockResolvedValue({ data: { isAvailable: "nope" } });
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      cloudFunctions.checkUsernameAvailability("robert")
    ).rejects.toThrow("Invalid data returned from checkUsernameAvailability");

    spy.mockRestore();
  });

  it("throws when the response is missing entirely", async () => {
    mockCallable.mockResolvedValue({ data: undefined });
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      cloudFunctions.checkUsernameAvailability("robert")
    ).rejects.toThrow(/Invalid data returned/);

    spy.mockRestore();
  });

  it("propagates a transport failure unchanged", async () => {
    const boom = new Error("network down");
    mockCallable.mockRejectedValue(boom);

    await expect(
      cloudFunctions.checkUsernameAvailability("robert")
    ).rejects.toBe(boom);
  });
});

describe("action map integrity", () => {
  it("routes every declared action to a dispatcher that declares it", () => {
    for (const [dispatcher, actions] of Object.entries(DOMAIN_ACTIONS)) {
      for (const action of actions as readonly string[]) {
        expect(ACTION_TO_DISPATCHER[action as never]).toBe(dispatcher);
      }
    }
  });

  it("has no client wrapper that cannot reach a deployed function", () => {
    // Not every backend action needs a client wrapper, but every wrapper must
    // map to a declared action. A wrapper with no action falls through to
    // httpsCallable(<its own name>), which is not deployed - so calling it
    // fails at runtime with "function not found".
    const declared = new Set(Object.keys(ACTION_TO_DISPATCHER));
    const unroutable = Object.keys(cloudFunctions).filter(
      (name) => !declared.has(name)
    );

    expect(unroutable).toEqual([]);
  });
});

describe("omitted optional arguments", () => {
  // The callable SDK encodes `undefined` as an explicit `null`, and backend
  // request schemas use `.optional()`, which rejects null. That combination
  // shipped to TestFlight and broke getUserDecks, the activity heatmap, every
  // ranking call and search with `invalid-argument` in production.

  it("omits targetUserId entirely when getUserDecks is called without one", async () => {
    mockCallable.mockResolvedValue({ data: { decks: [] } });

    await cloudFunctions.getUserDecks().catch(() => undefined);

    expect(sentPayload()).not.toHaveProperty("targetUserId");
  });

  it("keeps targetUserId when one is given", async () => {
    mockCallable.mockResolvedValue({ data: { decks: [] } });

    await cloudFunctions.getUserDecks("u2").catch(() => undefined);

    expect(sentPayload()).toMatchObject({ targetUserId: "u2" });
  });

  it("drops an undefined value nested inside filters", async () => {
    // searchScreen builds `tags: selectedTags || undefined`, one level down, so
    // stripping only top-level keys would not have been enough.
    mockCallable.mockResolvedValue({ data: { results: [] } });

    await cloudFunctions
      .searchDecks("x", { category: "cat", tags: undefined })
      .catch(() => undefined);

    // toStrictEqual, not toEqual: toEqual treats a key whose value is
    // undefined as absent, so it cannot see the very thing being fixed.
    expect(sentPayload().filters).toStrictEqual({ category: "cat" });
  });
});
