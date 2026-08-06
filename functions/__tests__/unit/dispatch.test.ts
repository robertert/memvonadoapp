import { createDispatcher } from "../../src/utils/dispatch";
import {
  DOMAIN_ACTIONS,
  ACTION_TO_DISPATCHER,
} from "memvocado-types/schemas/api/dispatchers";
import type { CallableRequest } from "firebase-functions/v2/https";

function req(data: unknown, auth?: { uid: string }): CallableRequest {
  return { data, auth } as CallableRequest;
}

/** A dispatcher with a small, stable action set, used as the test subject. */
function makeSearchDispatcher(overrides: {
  searchDecks?: (r: CallableRequest) => unknown;
  getSearchLogs?: (r: CallableRequest) => unknown;
} = {}) {
  return createDispatcher("searchApi", {
    searchDecks: overrides.searchDecks ?? (async () => "search-result"),
    getSearchLogs: overrides.getSearchLogs ?? (async () => "logs-result"),
  });
}

describe("createDispatcher", () => {
  it("routes to the handler named by `action`", async () => {
    const dispatch = makeSearchDispatcher();
    expect(await dispatch(req({ action: "getSearchLogs" }))).toBe(
      "logs-result"
    );
  });

  it("strips `action` before the handler sees the payload", async () => {
    let seen: unknown;
    const dispatch = makeSearchDispatcher({
      searchDecks: (r) => {
        seen = r.data;
        return null;
      },
    });
    await dispatch(req({ action: "searchDecks", searchText: "abc", limit: 20 }));
    expect(seen).toEqual({ searchText: "abc", limit: 20 });
  });

  it("does not mutate the incoming request data", async () => {
    const original = { action: "searchDecks", searchText: "abc" };
    const dispatch = makeSearchDispatcher();
    await dispatch(req(original));
    expect(original).toEqual({ action: "searchDecks", searchText: "abc" });
  });

  it("passes through request.auth unchanged", async () => {
    let seenAuth: unknown;
    const dispatch = makeSearchDispatcher({
      searchDecks: (r) => {
        seenAuth = r.auth;
        return null;
      },
    });
    await dispatch(req({ action: "searchDecks" }, { uid: "u1" }));
    expect(seenAuth).toEqual({ uid: "u1" });
  });

  it("preserves getters and non-enumerable properties of the request", async () => {
    // A real CallableRequest exposes rawRequest/app/instanceIdToken; a shallow
    // `{ ...request }` spread would drop them and the handler would see
    // undefined instead of the caller's HTTP request.
    const rawRequest = { headers: { origin: "https://example.com" } };
    const incoming = Object.defineProperties({} as CallableRequest, {
      data: { value: { action: "searchDecks" }, enumerable: true },
      auth: { value: { uid: "u1" }, enumerable: true },
      rawRequest: { value: rawRequest, enumerable: false },
      acceptsStreaming: { get: () => true, enumerable: false },
    });

    let seen: CallableRequest | undefined;
    const dispatch = makeSearchDispatcher({
      searchDecks: (r) => {
        seen = r;
        return null;
      },
    });
    await dispatch(incoming);

    expect(seen?.rawRequest).toBe(rawRequest);
    expect(seen?.acceptsStreaming).toBe(true);
  });

  it("answers the reserved __warm action without invoking a handler", async () => {
    const searchDecks = jest.fn();
    const dispatch = makeSearchDispatcher({ searchDecks });
    expect(await dispatch(req({ action: "__warm" }))).toEqual({ ok: true });
    expect(searchDecks).not.toHaveBeenCalled();
  });

  it("throws invalid-argument for an unknown action", async () => {
    const dispatch = makeSearchDispatcher();
    await expect(dispatch(req({ action: "nope" }))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("names the dispatcher in the unknown-action error", async () => {
    const dispatch = makeSearchDispatcher();
    await expect(dispatch(req({ action: "nope" }))).rejects.toThrow(
      /searchApi/
    );
  });

  it("throws invalid-argument when action is missing", async () => {
    const dispatch = makeSearchDispatcher();
    await expect(dispatch(req({}))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("throws invalid-argument when action is not a string", async () => {
    const dispatch = makeSearchDispatcher();
    await expect(dispatch(req({ action: 123 }))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("throws invalid-argument when data is null or undefined", async () => {
    const dispatch = makeSearchDispatcher();
    await expect(dispatch(req(null))).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(dispatch(req(undefined))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("propagates the handler's rejection unchanged", async () => {
    const boom = new Error("handler blew up");
    const dispatch = makeSearchDispatcher({
      searchDecks: () => Promise.reject(boom),
    });
    await expect(dispatch(req({ action: "searchDecks" }))).rejects.toBe(boom);
  });
});

describe("DOMAIN_ACTIONS", () => {
  it("maps every action to exactly one dispatcher", () => {
    const seen = new Map<string, string>();
    for (const [dispatcher, actions] of Object.entries(DOMAIN_ACTIONS)) {
      for (const action of actions as readonly string[]) {
        expect(seen.has(action)).toBe(false);
        seen.set(action, dispatcher);
      }
    }
    expect(Object.keys(ACTION_TO_DISPATCHER).sort()).toEqual(
      [...seen.keys()].sort()
    );
  });

  it("does not declare the reserved __warm action as a handler", () => {
    expect(Object.keys(ACTION_TO_DISPATCHER)).not.toContain("__warm");
  });
});
