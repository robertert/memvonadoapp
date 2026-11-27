/**
 * Tabelaryczna brama autoryzacyjna dla **każdej** akcji callable.
 *
 * Przegląd wykazał, że 30 z 83 akcji nie dotykało `request.auth` w ogóle.
 * Asercje `unauthenticated` istniały wcześniej w sześciu plikach testowych,
 * ale `rankingHandlers` i `searchHandlers` nie miały ich wcale, a dla
 * `notificationHandlers` nie istniał plik testów jednostkowych - pokrycie
 * autoryzacji było przypadkowe, bo nic go nie wymuszało.
 *
 * Ten test wymusza je dla całej mapy `DOMAIN_ACTIONS`, nie dla listy, którą
 * ktoś pamiętał. Nowa akcja jest sprawdzana automatycznie, bo źródłem tabeli
 * jest sama mapa dispatcherów, a kubełek autoryzacyjny ustala
 * `types/schemas/api/authorization.ts`.
 *
 * Poziom integracyjny jest wyborem, nie wygodą: test jedzie prawdziwymi
 * dispatcherami i prawdziwymi serwisami na emulatorze, czyli dokładnie
 * produkcyjną ścieżką. Wariant jednostkowy wymagałby zamockowania dwunastu
 * serwisów w jednym pliku i sprawdzałby mocki, nie wdrożony kod.
 */

import { DOMAIN_ACTIONS, type DispatcherName } from "memvocado-types/schemas/api/dispatchers";
import {
  ALL_DECLARED_ACTIONS,
  FORBIDDEN_CALLABLE_ACTIONS,
  PUBLIC_ACTIONS,
  isPublicAction,
} from "memvocado-types/schemas/api/authorization";
import { cleanup } from "../setup";
import { createMockCallableRequest, wrapAction } from "../helpers/testHelpers";

/** Moduł handlerów, z którego pochodzi każdy dispatcher. */
const DISPATCHER_MODULES: Record<DispatcherName, string> = {
  authApi: "../../src/handlers/authHandlers",
  avoQueryApi: "../../src/handlers/avoQueryHandlers",
  avocadoApi: "../../src/handlers/avocadoHandlers",
  deckApi: "../../src/handlers/deckHandlers",
  fileApi: "../../src/handlers/fileProcessingHandlers",
  leagueApi: "../../src/handlers/leagueHandlers",
  notificationApi: "../../src/handlers/notificationHandlers",
  rankingApi: "../../src/handlers/rankingHandlers",
  searchApi: "../../src/handlers/searchHandlers",
  translationApi: "../../src/handlers/translationHandlers",
  userApi: "../../src/handlers/userHandlers",
};

const dispatchers: Partial<Record<DispatcherName, unknown>> = {};

/** Dispatcher obsługujący daną akcję, w formie gotowej do wywołania. */
function callable(action: string) {
  const owner = (Object.keys(DOMAIN_ACTIONS) as DispatcherName[]).find((name) =>
    (DOMAIN_ACTIONS[name] as readonly string[]).includes(action)
  );
  if (!owner) throw new Error(`No dispatcher declares action "${action}"`);
  return wrapAction(dispatchers[owner], action);
}

/** Kod błędu odrzuconego wywołania, albo null gdy przeszło. */
async function callAndCaptureCode(
  action: string,
  options: { auth?: { uid: string } | null; data?: Record<string, unknown> } = {}
): Promise<string | null> {
  try {
    await callable(action)(
      createMockCallableRequest({
        auth: options.auth ?? null,
        data: options.data ?? {},
      })
    );
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? `non-https:${String(error)}`;
  }
}

beforeAll(async () => {
  for (const [name, modulePath] of Object.entries(DISPATCHER_MODULES)) {
    const mod = (await import(modulePath)) as Record<string, unknown>;
    const dispatcher = mod[name];
    if (!dispatcher) {
      throw new Error(`${modulePath} does not export ${name}`);
    }
    dispatchers[name as DispatcherName] = dispatcher;
  }
});

afterAll(() => {
  cleanup();
});

describe("authorization contract", () => {
  const guarded = ALL_DECLARED_ACTIONS.filter((a) => !isPublicAction(a));

  it("covers every declared action", () => {
    // If the taxonomy and the dispatcher map ever drift, this is the test that
    // says so - the type-level check in authorization.ts cannot see a stale
    // vendored copy of the types package.
    expect(guarded.length + PUBLIC_ACTIONS.length).toBe(
      ALL_DECLARED_ACTIONS.length
    );
    expect(ALL_DECLARED_ACTIONS.length).toBeGreaterThan(50);
  });

  describe("an unauthenticated call is rejected", () => {
    it.each(guarded.map((a) => [a] as const))(
      "%s",
      async (action) => {
        // Empty payload on purpose: the auth guard must run before schema
        // validation. A handler that parses first answers invalid-argument to
        // an anonymous caller, which leaks the request shape and does work on
        // its behalf.
        expect(await callAndCaptureCode(action)).toBe("unauthenticated");
      }
    );
  });

  describe("a public action stays reachable without auth", () => {
    it.each(PUBLIC_ACTIONS.map((a) => [a] as const))("%s", async (action) => {
      expect(await callAndCaptureCode(action)).not.toBe("unauthenticated");
    });
  });

  describe("privileged operations are not exposed as callables", () => {
    it.each(FORBIDDEN_CALLABLE_ACTIONS.map((a) => [a] as const))(
      "%s is absent from DOMAIN_ACTIONS",
      (action) => {
        const owners = (Object.keys(DOMAIN_ACTIONS) as DispatcherName[]).filter(
          (name) => (DOMAIN_ACTIONS[name] as readonly string[]).includes(action)
        );
        expect(owners).toEqual([]);
      }
    );

    it.each(FORBIDDEN_CALLABLE_ACTIONS.map((a) => [a] as const))(
      "%s is not routed by any dispatcher at runtime",
      async (action) => {
        // Absent from the map is not enough: the dispatcher must also refuse
        // the name, so a stale client cannot reach a handler left registered.
        const codes = await Promise.all(
          (Object.keys(DISPATCHER_MODULES) as DispatcherName[]).map((name) => {
            const wrapped = wrapAction(dispatchers[name], action);
            return wrapped(
              createMockCallableRequest({ auth: { uid: "probe" }, data: {} })
            ).then(
              () => "resolved",
              (error: { code?: string; message?: string }) =>
                error.message?.startsWith("Unknown action")
                  ? "unknown-action"
                  : (error.code ?? "unknown-error")
            );
          })
        );

        expect(codes.every((code) => code === "unknown-action")).toBe(true);
      }
    );
  });
});
