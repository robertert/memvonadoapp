/**
 * Unit tests for schedulerHandlers (keepFunctionsWarm).
 *
 * The warm pinger depends on a contract it does not own: every target must be a
 * real deployed dispatcher, and the reserved `__warm` action must short-circuit
 * inside createDispatcher before auth. If either drifts the schedule keeps
 * running and silently warms nothing.
 */

const mockOnSchedule = jest.fn(
  (_opts: unknown, handler: () => Promise<void>) => handler
);

jest.mock("firebase-functions/v2/scheduler", () => ({
  onSchedule: (opts: unknown, handler: () => Promise<void>) =>
    mockOnSchedule(opts, handler),
}));

jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// This module also exports weeklyRollOver, whose repositories call
// getFirestore() at import time. Same stub the other handler suites use.
jest.mock("firebase-admin/firestore", () => ({
  getFirestore: jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(), get: jest.fn() })),
    doc: jest.fn(() => ({ get: jest.fn(), set: jest.fn() })),
    runTransaction: jest.fn(),
  })),
  FieldValue: {
    serverTimestamp: () => ({}),
    increment: (n: number) => n,
  },
  Timestamp: {
    now: () => ({ seconds: 0, nanoseconds: 0, toDate: () => new Date() }),
    fromDate: (d: Date) => ({ toDate: () => d }),
  },
}));

const mockRollOverSeason = jest.fn();
jest.mock("../../../src/services/SeasonService", () => ({
  SeasonService: jest.fn().mockImplementation(() => ({
    rollOverSeason: mockRollOverSeason,
  })),
}));

import {
  keepFunctionsWarm,
  weeklyRollOver,
} from "../../../src/handlers/schedulerHandlers";
import { logger } from "firebase-functions";
import { createDispatcher } from "../../../src/utils/dispatch";
import { DOMAIN_ACTIONS } from "memvocado-types/schemas/api/dispatchers";
import type { CallableRequest } from "firebase-functions/v2/https";

type Warmer = () => Promise<void>;

const originalFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = originalFetch;
});

/** Bodies of every warm request the last run issued. */
function sentBodies(): Array<Record<string, unknown>> {
  return fetchMock.mock.calls.map(
    ([, init]) => JSON.parse((init as RequestInit).body as string)
  );
}

/** Dispatcher names derived from the URLs the last run pinged. */
function pingedTargets(): string[] {
  return fetchMock.mock.calls.map(([url]) =>
    (url as string).split("/").pop() as string
  );
}

describe("keepFunctionsWarm", () => {
  it("pings every warm target once", async () => {
    await (keepFunctionsWarm as unknown as Warmer)();
    const targets = pingedTargets();

    expect(targets.length).toBeGreaterThan(0);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it("only targets dispatchers that actually exist", () => {
    // A typo here would ping a URL that 404s forever without failing anything.
    const declared = Object.keys(DOMAIN_ACTIONS);
    return (keepFunctionsWarm as unknown as Warmer)().then(() => {
      for (const target of pingedTargets()) {
        expect(declared).toContain(target);
      }
    });
  });

  it("POSTs JSON", async () => {
    await (keepFunctionsWarm as unknown as Warmer)();
    const [, init] = fetchMock.mock.calls[0];

    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toMatchObject({
      "Content-Type": "application/json",
    });
  });

  it("sends the reserved __warm action in the callable envelope", async () => {
    await (keepFunctionsWarm as unknown as Warmer)();

    for (const body of sentBodies()) {
      expect(body).toEqual({ data: { action: "__warm" } });
    }
  });

  it("sends a payload that a real dispatcher answers without auth", async () => {
    // Ties the pinger to the dispatcher it depends on: the body it sends must
    // short-circuit rather than fall through to a handler or the auth gate.
    await (keepFunctionsWarm as unknown as Warmer)();
    const body = sentBodies()[0] as { data: Record<string, unknown> };

    const handlerSpy = jest.fn();
    const dispatch = createDispatcher("searchApi", {
      searchDecks: handlerSpy,
      getSearchLogs: handlerSpy,
    });

    await expect(
      dispatch({ data: body.data, auth: undefined } as CallableRequest)
    ).resolves.toEqual({ ok: true });
    expect(handlerSpy).not.toHaveBeenCalled();
  });

  it("keeps warming the remaining targets when one ping rejects", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValue({ ok: true, status: 200 });

    await expect(
      (keepFunctionsWarm as unknown as Warmer)()
    ).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
  });

  it("does not throw when a ping returns a non-OK status", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });

    await expect(
      (keepFunctionsWarm as unknown as Warmer)()
    ).resolves.toBeUndefined();
  });
});

describe("schedule registration", () => {
  it("runs on a fixed interval in the deployment region", () => {
    const [opts] = mockOnSchedule.mock.calls[0];

    expect(opts).toMatchObject({
      schedule: expect.stringContaining("minutes"),
      region: "europe-west1",
    });
  });
});

// ── weeklyRollOver ───────────────────────────────────────────────────────────

/**
 * Closing a season is destructive and irreversible: it publishes the
 * leaderboard snapshot and opens the next window for every user at once.
 *
 * It used to be the callable `userApi`/`weeklyRollOver` with no auth check of
 * any kind, so any client could trigger it. It is a scheduled trigger now, and
 * these tests pin the behaviour that makes the schedule safe to leave running.
 */
describe("weeklyRollOver", () => {
  type Scheduled = () => Promise<void>;

  beforeEach(() => {
    mockRollOverSeason.mockReset();
    (logger.info as jest.Mock).mockClear();
    (logger.error as jest.Mock).mockClear();
  });

  it("runs just past the week boundary, in UTC", () => {
    // A season ending at midnight Monday must be closed by the first run after
    // it expires, not the one before.
    const opts = mockOnSchedule.mock.calls.at(-1)?.[0] as {
      schedule: string;
      timeZone: string;
    };
    expect(opts.schedule).toBe("5 0 * * 1");
    expect(opts.timeZone).toBe("Etc/UTC");
  });

  it("logs the new season id on success", async () => {
    mockRollOverSeason.mockResolvedValue({ nextSeasonId: "2026-W05" });

    await (weeklyRollOver as unknown as Scheduled)();

    expect(mockRollOverSeason).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith("Season rolled over", {
      nextSeasonId: "2026-W05",
    });
  });

  it("treats a missing season as nothing to do, not an incident", async () => {
    // Otherwise every run before the first season exists would page someone.
    mockRollOverSeason.mockRejectedValue(
      Object.assign(new Error("No current season"), {
        code: "failed-precondition",
      })
    );

    await expect(
      (weeklyRollOver as unknown as Scheduled)()
    ).resolves.toBeUndefined();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("rethrows a real failure so the schedule retries and reports", async () => {
    mockRollOverSeason.mockRejectedValue(new Error("firestore unavailable"));

    await expect((weeklyRollOver as unknown as Scheduled)()).rejects.toThrow(
      "firestore unavailable"
    );
    expect(logger.error).toHaveBeenCalled();
  });
});
