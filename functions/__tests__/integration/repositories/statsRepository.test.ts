import * as admin from "firebase-admin";
import { describeStatsRepositoryContract } from "../../contracts/statsRepository.contract";
import { FirestoreStatsRepository } from "../../../src/repositories/firestore/FirestoreStatsRepository";

const db = admin.firestore();

describeStatsRepositoryContract("firestore", () => {
  const users = new Set<string>();

  return {
    repo: new FirestoreStatsRepository(),
    extras: {
      seedDeck: async (userId: string, deckId: string) => {
        users.add(userId);
        // The user aggregate is incremented with FieldValue.increment, which
        // needs the user document to exist.
        await db.doc(`users/${userId}`).set(
          {
            id: userId,
            dailyStats: { completedNewToday: 0, completedDueToday: 0 },
          },
          { merge: true }
        );
        await db.doc(`users/${userId}/decks/${deckId}`).set({
          id: deckId,
          cardsNum: 0,
          settings: { shuffleNewCards: false },
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      },
      readUserStats: async (userId: string) => {
        const snap = await db.doc(`users/${userId}`).get();
        const stats = snap.data()?.dailyStats;
        if (!stats) return null;
        return {
          completedNewToday: stats.completedNewToday ?? 0,
          completedDueToday: stats.completedDueToday ?? 0,
        };
      },
    },
    cleanup: async () => {
      for (const userId of users) {
        const decks = await db.collection(`users/${userId}/decks`).get();
        await Promise.all(decks.docs.map((d) => d.ref.delete()));
        await db.doc(`users/${userId}`).delete();
      }
      users.clear();
    },
  };
});

// ---------------------------------------------------------------------------
// Concurrent writes (Firestore only)
// ---------------------------------------------------------------------------

/**
 * Not part of the shared contract: the in-memory fake runs on one thread and
 * cannot interleave, so this can only be observed against Firestore.
 *
 * updateDailyStats keeps a user-level aggregate alongside the deck copy, moving
 * it by the difference between the incoming counters and the stored ones. The
 * baseline used to come from a read the *caller* had performed earlier
 * (CardProgressService read the deck stats, then wrote), leaving a window for a
 * second write to land in between: both callers measured their delta against
 * the same stale value and both applied it, so the aggregate ran ahead of the
 * deck. Answering and immediately undoing is the easy way to hit that from the
 * app, because neither call waited for the other.
 *
 * What is asserted here is the invariant that survives any ordering: **the user
 * aggregate equals the deck's own count**. Which of two concurrent writes wins
 * is deliberately not asserted, and cannot be: the client sends absolute
 * counters, so the state that lands last is the state that sticks. Pinning a
 * particular number would be pinning a race. The client serialises its own
 * writes (see hooks/learnScreen/useCardLogic.ts) so a single device does not
 * produce this interleaving; the transaction is what keeps the two documents
 * consistent when it happens anyway - a retry, or a second device.
 */
/** Far enough back that anything written during the test counts as today. */
const TODAY = { staleBefore: new Date("2000-01-01T00:00:00Z") };

describe("StatsRepository (firestore) — concurrent writes", () => {
  const userId = `ct-race-${Date.now()}`;
  const deckId = "deck-race";

  beforeEach(async () => {
    await db.doc(`users/${userId}`).set({
      id: userId,
      dailyStats: { completedNewToday: 0, completedDueToday: 0 },
    });
    await db.doc(`users/${userId}/decks/${deckId}`).set({
      id: deckId,
      cardsNum: 0,
      settings: { shuffleNewCards: false },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  afterEach(async () => {
    const decks = await db.collection(`users/${userId}/decks`).get();
    await Promise.all(decks.docs.map((d) => d.ref.delete()));
    await db.doc(`users/${userId}`).delete();
  });

  function stats(completedNewToday: number) {
    return {
      newCardsRemaining: 0,
      dueCardsRemaining: 0,
      inProgressNewCards: 0,
      inProgressDueCards: 0,
      completedNewToday,
      completedDueToday: 0,
      lastUpdatedStats: new Date(),
    };
  }

  async function userAggregate(): Promise<number> {
    const snap = await db.doc(`users/${userId}`).get();
    return snap.data()?.dailyStats?.completedNewToday ?? 0;
  }

  async function deckCount(): Promise<number> {
    const snap = await db.doc(`users/${userId}/decks/${deckId}`).get();
    return snap.data()?.dailyStats?.completedNewToday ?? 0;
  }

  it("does not let the aggregate run ahead of the deck", async () => {
    const repo = new FirestoreStatsRepository();
    await repo.setDeckDailyStats(userId, deckId, stats(0));

    // Both calls were prepared against completedNewToday: 0 - the situation the
    // app used to create by firing the progress write without awaiting it.
    // Un-transacted, both measured a delta against 0 and both applied it, so
    // the aggregate reached 3 for two cards' worth of work.
    await Promise.all([
      repo.updateDailyStats(userId, deckId, stats(1), TODAY),
      repo.updateDailyStats(userId, deckId, stats(2), TODAY),
    ]);

    expect(await userAggregate()).toBe(await deckCount());
    expect(await userAggregate()).toBeLessThanOrEqual(2);
  });

  it("keeps the aggregate in step under a burst of writes", async () => {
    const repo = new FirestoreStatsRepository();
    await repo.setDeckDailyStats(userId, deckId, stats(0));

    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        repo.updateDailyStats(userId, deckId, stats(n), TODAY)
      )
    );

    expect(await userAggregate()).toBe(await deckCount());
  });

  it("stays consistent across an answer and an immediate undo", async () => {
    const repo = new FirestoreStatsRepository();
    await repo.setDeckDailyStats(userId, deckId, stats(0));

    // The answer takes the day from 0 to 1, the undo puts it back to 0. Which
    // lands last decides the final count; what must hold either way is that
    // both documents agree on it.
    await Promise.all([
      repo.updateDailyStats(userId, deckId, stats(1), TODAY),
      repo.updateDailyStats(userId, deckId, stats(0), TODAY),
    ]);

    expect(await userAggregate()).toBe(await deckCount());
    expect(await userAggregate()).toBeLessThanOrEqual(1);
  });

  it("applies a sequence of awaited writes exactly", async () => {
    // The ordering the client now guarantees: each write sees the previous
    // one's result, so answer-undo-answer leaves exactly one card counted.
    const repo = new FirestoreStatsRepository();
    await repo.setDeckDailyStats(userId, deckId, stats(0));

    await repo.updateDailyStats(userId, deckId, stats(1), TODAY);
    await repo.updateDailyStats(userId, deckId, stats(0), TODAY);
    await repo.updateDailyStats(userId, deckId, stats(1), TODAY);

    expect(await deckCount()).toBe(1);
    expect(await userAggregate()).toBe(1);
  });
});
