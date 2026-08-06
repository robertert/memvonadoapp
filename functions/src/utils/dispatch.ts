import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import {
  WARM_ACTION,
  type ActionOf,
  type DispatcherName,
} from "memvocado-types/schemas/api/dispatchers";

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
 * The set of actions is fixed by the shared DOMAIN_ACTIONS map, which the
 * client routes by too. Registering a handler the map does not declare, or
 * forgetting one it does, is a compile error - not a runtime "Unknown action"
 * discovered in production.
 *
 * - Reserved action `__warm` returns immediately (used by keepFunctionsWarm to
 *   warm the instance without auth or a real payload).
 * - `action` is stripped before the payload reaches the handler, because the
 *   request schemas are `.strict()` and would reject the extra key.
 *
 * @param {DispatcherName} domain - dispatcher this handler map implements
 * @param {Record<string, ActionHandler>} handlers - action name -> handler
 * @return {(request: CallableRequest) => Promise<unknown>} onCall handler
 */
export function createDispatcher<D extends DispatcherName>(
  domain: D,
  handlers: Record<ActionOf<D>, ActionHandler>
): (request: CallableRequest) => Promise<unknown> {
  const registry = handlers as Record<string, ActionHandler | undefined>;

  return async (request: CallableRequest): Promise<unknown> => {
    const data = (request.data ?? {}) as Record<string, unknown>;
    const action = typeof data.action === "string" ? data.action : undefined;

    if (action === WARM_ACTION) return { ok: true };

    const handler = action ? registry[action] : undefined;
    if (!handler) {
      throw new HttpsError(
        "invalid-argument",
        `Unknown action: ${String(action)} (${domain})`
      );
    }

    const payload = { ...data };
    delete payload.action;

    // Rebuild the request preserving its prototype and property descriptors:
    // a real CallableRequest carries getters and non-enumerable fields
    // (rawRequest, app, instanceIdToken, acceptsStreaming) that a plain
    // `{ ...request }` spread would silently drop.
    const descriptors = Object.getOwnPropertyDescriptors(request);
    descriptors.data = {
      value: payload,
      writable: true,
      enumerable: true,
      configurable: true,
    };
    const forwarded = Object.create(
      Object.getPrototypeOf(request),
      descriptors
    ) as CallableRequest;

    return handler(forwarded);
  };
}
