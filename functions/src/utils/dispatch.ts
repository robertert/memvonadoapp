import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

/**
 * A single per-action handler: the unwrapped body of what used to be an
 * individual onCall function. Reads request.data (payload without `action`)
 * and request.auth, exactly as before.
 */
export type ActionHandler = (
  request: CallableRequest
) => unknown | Promise<unknown>;

/**
 * Build an onCall handler that routes by a top-level `action` field to one of
 * the given per-action handlers. Lets many callable operations share a single
 * deployed Cloud Function (one service per domain) instead of one per action.
 *
 * - Reserved action `__warm` returns immediately (used by keepFunctionsWarm to
 *   warm the instance without auth or a real payload).
 * - `action` is stripped before the payload reaches the handler, because the
 *   request schemas are `.strict()` and would reject the extra key.
 *
 * @param {Record<string, ActionHandler>} handlers - action name -> handler
 * @return {(request: CallableRequest) => Promise<unknown>} onCall handler
 */
export function createDispatcher(
  handlers: Record<string, ActionHandler>
): (request: CallableRequest) => Promise<unknown> {
  return async (request: CallableRequest): Promise<unknown> => {
    const data = (request.data ?? {}) as Record<string, unknown>;
    const action = typeof data.action === "string" ? data.action : undefined;

    if (action === "__warm") return { ok: true };

    const handler = action ? handlers[action] : undefined;
    if (!handler) {
      throw new HttpsError(
        "invalid-argument",
        `Unknown action: ${String(action)}`
      );
    }

    const payload = { ...data };
    delete payload.action;
    return handler({ ...request, data: payload } as CallableRequest);
  };
}
