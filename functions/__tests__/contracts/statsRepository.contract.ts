/**
 * Contract for StatsRepository.
 *
 * Daily stats drive the new/due card limits and the streak, and
 * updateDailyStats touches two documents at once (the deck copy and the user
 * aggregate). The deck-level write is easy to get right and the user-level
 * increment is easy to forget - which is exactly what this pins down.
 */

import type { DailyStats } from "memvocado-types";
import type { StatsRepository } from "../../src/repositories/interfaces/StatsRepository";
import { contractId, type MakeHarness } from "./harness";

export interface StatsHarnessExtras {
  /** Create the user + deck documents the repository writes into. */
  seedDeck: (userId: string, deckId: string) => Promise<void>;
  /** Read back the user-level aggregate the repository maintains. */
  readUserStats: (
    userId: string
  ) => Promise<{ completedNewToday: number; completedDueToday: number } | null>;
}

export function makeStats(overrides: Partial<DailyStats> = {}): DailyStats {
  return {
    newCardsRemaining: 10,
    dueCardsRemaining: 5,
    inProgressNewCards: 0,
    inProgressDueCards: 0,
    completedNewToday: 0,
    completedDueToday: 0,
    lastUpdatedStats: new Date("2026-03-04T10:00:00Z"),
    ...overrides,
  };
}

/**
 * Start of "today" for the writes below.
 *
 * Dated far enough back that any stats written during a test run count as
 * today's; the cases that need staleness pass their own instant.
 */
const TODAY = { staleBefore: new Date("2000-01-01T00:00:00Z") };

export function describeStatsRepositoryContract(
  label: string,
  makeHarness: MakeHarness<StatsRepository, StatsHarnessExtras>
): void {
  describe(`StatsRepository contract (${label})`, () => {
    let repo: StatsRepository;
    let extras: StatsHarnessExtras;
    let cleanup: (() => Promise<void>) | undefined;

    let userId: string;
    let deckId: string;

    beforeEach(async () => {
      ({ repo, extras, cleanup } = await makeHarness());

      userId = contractId("user");
      deckId = contractId("deck");
      await extras.seedDeck(userId, deckId);
    });

    afterEach(async () => {
      await cleanup?.();
    });

    describe("getDeckDailyStats", () => {
      it("returns null before any stats have been written", async () => {
        await expect(repo.getDeckDailyStats(userId, deckId)).resolves.toBeNull();
      });

      it("returns null for a deck that does not exist", async () => {
        await expect(
          repo.getDeckDailyStats(userId, contractId("missing"))
        ).resolves.toBeNull();
      });
    });

    describe("setDeckDailyStats", () => {
      it("round-trips the stats it was given", async () => {
        const stats = makeStats({ completedNewToday: 3, newCardsRemaining: 7 });
        await repo.setDeckDailyStats(userId, deckId, stats);

        const read = await repo.getDeckDailyStats(userId, deckId);
        expect(read).toMatchObject({
          completedNewToday: 3,
          newCardsRemaining: 7,
        });
      });

      it("overwrites rather than merges", async () => {
        await repo.setDeckDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 5, completedDueToday: 5 })
        );
        await repo.setDeckDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 1 })
        );

        const read = await repo.getDeckDailyStats(userId, deckId);
        expect(read).toMatchObject({
          completedNewToday: 1,
          completedDueToday: 0,
        });
      });

      it("keeps each deck's stats separate", async () => {
        const other = contractId("deck");
        await extras.seedDeck(userId, other);

        await repo.setDeckDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 4 })
        );

        await expect(repo.getDeckDailyStats(userId, other)).resolves.toBeNull();
      });

      it("rejects writing stats for a deck that does not exist", async () => {
        // Firestore's update() fails on a missing document; a fake that
        // silently creates one would hide a real bug at the call site.
        await expect(
          repo.setDeckDailyStats(userId, contractId("missing"), makeStats())
        ).rejects.toThrow();
      });
    });

    describe("updateDailyStats", () => {
      it("stores the new deck-level stats", async () => {
        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 2, dueCardsRemaining: 1 }),
          TODAY
        );

        const read = await repo.getDeckDailyStats(userId, deckId);
        expect(read).toMatchObject({
          completedNewToday: 2,
          dueCardsRemaining: 1,
        });
      });

      it("stamps lastUpdatedStats at write time rather than trusting the caller", async () => {
        const stale = new Date("2020-01-01T00:00:00Z");
        const before = Date.now();

        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ lastUpdatedStats: stale }),
          TODAY
        );

        const read = await repo.getDeckDailyStats(userId, deckId);
        expect(read?.lastUpdatedStats).toBeDefined();
        expect(new Date(read!.lastUpdatedStats as unknown as string).getTime())
          .toBeGreaterThanOrEqual(before - 1000);
      });

      it("adds the full count to the user aggregate on the first write of the day", async () => {
        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 3, completedDueToday: 2 }),
          TODAY
        );

        await expect(extras.readUserStats(userId)).resolves.toMatchObject({
          completedNewToday: 3,
          completedDueToday: 2,
        });
      });

      it("adds only the delta over what is already stored", async () => {
        // The baseline is read from storage, not handed in by the caller - that
        // is what stops two concurrent writes applying the same delta twice.
        const first = makeStats({ completedNewToday: 3, completedDueToday: 2 });
        await repo.updateDailyStats(userId, deckId, first, TODAY);

        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 5, completedDueToday: 2 }),
          TODAY
        );

        // 3 then +2, not 3 then +5.
        await expect(extras.readUserStats(userId)).resolves.toMatchObject({
          completedNewToday: 5,
          completedDueToday: 2,
        });
      });

      it("accumulates the user aggregate across two decks", async () => {
        const second = contractId("deck");
        await extras.seedDeck(userId, second);

        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 2, completedDueToday: 0 }),
          TODAY
        );
        await repo.updateDailyStats(
          userId,
          second,
          makeStats({ completedNewToday: 4, completedDueToday: 1 }),
          TODAY
        );

        await expect(extras.readUserStats(userId)).resolves.toMatchObject({
          completedNewToday: 6,
          completedDueToday: 1,
        });
      });

      it("decrements the user aggregate when the deck count goes down (undo)", async () => {
        const first = makeStats({ completedNewToday: 3, completedDueToday: 3 });
        await repo.updateDailyStats(userId, deckId, first, TODAY);

        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 2, completedDueToday: 3 }),
          TODAY
        );

        await expect(extras.readUserStats(userId)).resolves.toMatchObject({
          completedNewToday: 2,
          completedDueToday: 3,
        });
      });

      describe("stats left over from a previous day", () => {
        it("writes only today's work to the deck when the stored stats are stale", async () => {
          // A session carried across midnight keeps sending counters that
          // include yesterday's work. Storing them verbatim told the next
          // session the daily budget was already spent, so it served no new
          // cards.
          await repo.setDeckDailyStats(
            userId,
            deckId,
            makeStats({
              completedNewToday: 3,
              completedDueToday: 1,
              lastUpdatedStats: new Date("2026-03-03T22:00:00Z"),
            })
          );

          await repo.updateDailyStats(
            userId,
            deckId,
            makeStats({ completedNewToday: 4, completedDueToday: 1 }),
            { staleBefore: new Date("2026-03-04T00:00:00Z") }
          );

          const read = await repo.getDeckDailyStats(userId, deckId);
          expect(read).toMatchObject({
            completedNewToday: 1,
            completedDueToday: 0,
          });
        });

        it("still moves the user aggregate by the work actually done", async () => {
          await repo.setDeckDailyStats(
            userId,
            deckId,
            makeStats({
              completedNewToday: 3,
              lastUpdatedStats: new Date("2026-03-03T22:00:00Z"),
            })
          );

          await repo.updateDailyStats(
            userId,
            deckId,
            makeStats({ completedNewToday: 4 }),
            { staleBefore: new Date("2026-03-04T00:00:00Z") }
          );

          await expect(extras.readUserStats(userId)).resolves.toMatchObject({
            completedNewToday: 1,
          });
        });

        it("leaves the queue counters alone - they describe the session", async () => {
          await repo.setDeckDailyStats(
            userId,
            deckId,
            makeStats({
              completedNewToday: 3,
              lastUpdatedStats: new Date("2026-03-03T22:00:00Z"),
            })
          );

          await repo.updateDailyStats(
            userId,
            deckId,
            makeStats({
              completedNewToday: 4,
              newCardsRemaining: 7,
              dueCardsRemaining: 2,
            }),
            { staleBefore: new Date("2026-03-04T00:00:00Z") }
          );

          const read = await repo.getDeckDailyStats(userId, deckId);
          expect(read).toMatchObject({
            newCardsRemaining: 7,
            dueCardsRemaining: 2,
          });
        });

        it("passes the counters through when the stored stats are from today", async () => {
          await repo.setDeckDailyStats(
            userId,
            deckId,
            makeStats({
              completedNewToday: 3,
              lastUpdatedStats: new Date("2026-03-04T08:00:00Z"),
            })
          );

          await repo.updateDailyStats(
            userId,
            deckId,
            makeStats({ completedNewToday: 4 }),
            { staleBefore: new Date("2026-03-04T00:00:00Z") }
          );

          const read = await repo.getDeckDailyStats(userId, deckId);
          expect(read).toMatchObject({ completedNewToday: 4 });
        });
      });

      it("keeps the user aggregate per user", async () => {
        const otherUser = contractId("user");
        const otherDeck = contractId("deck");
        await extras.seedDeck(otherUser, otherDeck);

        await repo.updateDailyStats(
          userId,
          deckId,
          makeStats({ completedNewToday: 3 }),
          TODAY
        );

        await expect(extras.readUserStats(otherUser)).resolves.toMatchObject({
          completedNewToday: 0,
        });
      });
    });
  });
}
