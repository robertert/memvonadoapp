import { createDispatcher } from "../../src/utils/dispatch";
import type { CallableRequest } from "firebase-functions/v2/https";

function req(data: unknown, auth?: { uid: string }): CallableRequest {
  return { data, auth } as CallableRequest;
}

describe("createDispatcher", () => {
  it("routes to the handler named by `action`", async () => {
    const dispatch = createDispatcher({
      foo: async () => "foo-result",
      bar: async () => "bar-result",
    });
    expect(await dispatch(req({ action: "bar" }))).toBe("bar-result");
  });

  it("strips `action` before the handler sees the payload", async () => {
    let seen: unknown;
    const dispatch = createDispatcher({
      foo: async (r) => {
        seen = r.data;
        return null;
      },
    });
    await dispatch(req({ action: "foo", deckId: "d1", limit: 20 }));
    expect(seen).toEqual({ deckId: "d1", limit: 20 });
  });

  it("passes through request.auth unchanged", async () => {
    let seenAuth: unknown;
    const dispatch = createDispatcher({
      foo: async (r) => {
        seenAuth = r.auth;
        return null;
      },
    });
    await dispatch(req({ action: "foo" }, { uid: "u1" }));
    expect(seenAuth).toEqual({ uid: "u1" });
  });

  it("answers the reserved __warm action without a handler", async () => {
    const dispatch = createDispatcher({});
    expect(await dispatch(req({ action: "__warm" }))).toEqual({ ok: true });
  });

  it("throws invalid-argument for an unknown action", async () => {
    const dispatch = createDispatcher({ foo: async () => null });
    await expect(dispatch(req({ action: "nope" }))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("throws invalid-argument when action is missing", async () => {
    const dispatch = createDispatcher({ foo: async () => null });
    await expect(dispatch(req({}))).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });
});
