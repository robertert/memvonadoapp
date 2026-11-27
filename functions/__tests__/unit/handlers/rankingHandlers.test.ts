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
  "../../../src/repositories/firestore/FirestoreRankingRepository",
  () => ({ FirestoreRankingRepository: jest.fn().mockImplementation(() => ({})) })
);

jest.mock("../../../src/services/RankingService", () => ({
  RankingService: jest.fn().mockImplementation(() => ({
    getLeaderboard: jest.fn().mockResolvedValue({
      entries: [],
      groupId: null,
      leagueNumber: null,
      seasonId: "season-1",
      totalMembers: 0,
    }),
    getUserRanking: jest.fn().mockResolvedValue({
      position: null,
      groupId: null,
      leagueNumber: null,
      points: 0,
      totalMembers: null,
    }),
    getFollowingRankings: jest.fn().mockResolvedValue({ rankings: [] }),
  })),
}));

import { RankingService } from "../../../src/services/RankingService";
import { getLeaderboard, getUserRanking } from "../../../src/handlers/rankingHandlers";

let rankingMock: Record<string, jest.Mock>;

beforeAll(() => {
  rankingMock = (RankingService as jest.Mock).mock.results[0]?.value;
});

beforeEach(() => {
  jest.resetAllMocks();
  rankingMock.getLeaderboard.mockResolvedValue({
    entries: [],
    groupId: null,
    leagueNumber: null,
    seasonId: "season-1",
    totalMembers: 0,
  });
  rankingMock.getUserRanking.mockResolvedValue({
    position: null,
    groupId: null,
    leagueNumber: null,
    points: 0,
    totalMembers: null,
  });
});

const CALLER = { uid: "caller-uid" };

/** A signed-in request; the ranking actions are per-user and require one. */
function req(data: unknown = {}) {
  return { auth: CALLER, data };
}

// ── getLeaderboard ────────────────────────────────────────────────────────────

describe("getLeaderboard handler", () => {
  it("rejects an anonymous caller", async () => {
    // Had no auth check at all, and read the ranking of whatever userId the
    // payload named.
    await expect(
      (getLeaderboard as Function)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("reads the caller's own leaderboard", async () => {
    const result = await (getLeaderboard as Function)(req());

    expect(rankingMock.getLeaderboard).toHaveBeenCalledWith(
      CALLER.uid,
      undefined
    );
    expect(result).toBeDefined();
  });

  it("forwards an explicit seasonId", async () => {
    await (getLeaderboard as Function)(req({ seasonId: "season-9" }));

    expect(rankingMock.getLeaderboard).toHaveBeenCalledWith(
      CALLER.uid,
      "season-9"
    );
  });

  it("rejects an injected userId", async () => {
    await expect(
      (getLeaderboard as Function)(req({ userId: "someone-else" }))
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(rankingMock.getLeaderboard).not.toHaveBeenCalled();
  });

  it("maps service error to internal HttpsError", async () => {
    rankingMock.getLeaderboard.mockRejectedValueOnce(new Error("DB error"));

    await expect((getLeaderboard as Function)(req())).rejects.toMatchObject({
      code: "internal",
    });
  });
});

// ── getUserRanking ────────────────────────────────────────────────────────────

describe("getUserRanking handler", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (getUserRanking as Function)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("returns the caller's own ranking", async () => {
    const result = await (getUserRanking as Function)(req());

    expect(rankingMock.getUserRanking).toHaveBeenCalledWith(
      CALLER.uid,
      undefined
    );
    expect(result).toBeDefined();
  });

  it("rejects an injected userId", async () => {
    await expect(
      (getUserRanking as Function)(req({ userId: "someone-else" }))
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(rankingMock.getUserRanking).not.toHaveBeenCalled();
  });
});
