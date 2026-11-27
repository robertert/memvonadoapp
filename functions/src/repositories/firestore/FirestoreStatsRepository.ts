import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { DailyStatsSchema, type DailyStats } from "memvocado-types";
import type { StatsRepository } from "../interfaces/StatsRepository";

const db = getFirestore();

/**
 * Firestore-backed implementation of StatsRepository.
 */
export class FirestoreStatsRepository implements StatsRepository {
  /**
   * @param {string} userId - User ID
   * @param {string} deckId - Deck ID
   * @return {Promise<DailyStats | null>} Daily stats or null
   */
  async getDeckDailyStats(
    userId: string,
    deckId: string
  ): Promise<DailyStats | null> {
    const snap = await db.doc(`users/${userId}/decks/${deckId}`).get();
    if (!snap.exists) {
      return null;
    }
    const dailyStats = snap.data()?.dailyStats;
    if (!dailyStats) {
      return null;
    }
    return DailyStatsSchema.parse(dailyStats);
  }

  /**
   * @param {string} userId - User ID
   * @param {string} deckId - Deck ID
   * @param {DailyStats} stats - Stats to write
   * @return {Promise<void>}
   */
  async setDeckDailyStats(
    userId: string,
    deckId: string,
    stats: DailyStats
  ): Promise<void> {
    const validatedStats = DailyStatsSchema.parse(stats);
    await db.doc(`users/${userId}/decks/${deckId}`).update({ dailyStats: validatedStats });
  }

  /**
   * Move the deck stats and the user aggregate forward in one transaction.
   *
   * The baseline is read here rather than supplied by the caller, so two
   * concurrent reviews cannot both measure their delta against the same stale
   * value and both apply it. Firestore retries the transaction on contention,
   * which serialises them.
   *
   * @param {string} userId - User ID
   * @param {string} deckId - Deck ID
   * @param {DailyStats} newDeckStats - stats the caller wants to be true
   * @param {object} options - day-boundary context
   * @param {Date} options.staleBefore - start of the caller's current day
   * @return {Promise<void>}
   */
  async updateDailyStats(
    userId: string,
    deckId: string,
    newDeckStats: DailyStats,
    options: { staleBefore: Date }
  ): Promise<void> {
    const deckRef = db.doc(`users/${userId}/decks/${deckId}`);
    const userRef = db.doc(`users/${userId}`);
    const validated = DailyStatsSchema.parse(newDeckStats);

    await db.runTransaction(async (tx) => {
      const deckSnap = await tx.get(deckRef);
      const storedRaw = deckSnap.data()?.dailyStats;
      const stored = storedRaw ? DailyStatsSchema.parse(storedRaw) : null;

      const storedNew = stored?.completedNewToday ?? 0;
      const storedDue = stored?.completedDueToday ?? 0;

      // What this review actually added, measured against what is on disk now.
      const newDiff = validated.completedNewToday - storedNew;
      const dueDiff = validated.completedDueToday - storedDue;

      // Stats stamped before the caller's day began describe yesterday. The
      // caller's absolute counters still include yesterday's work, so today's
      // true total is just the difference.
      const isStale =
        stored?.lastUpdatedStats != null &&
        stored.lastUpdatedStats.getTime() < options.staleBefore.getTime();

      tx.update(deckRef, {
        dailyStats: {
          ...validated,
          completedNewToday: isStale ? newDiff : validated.completedNewToday,
          completedDueToday: isStale ? dueDiff : validated.completedDueToday,
          lastUpdatedStats: new Date(),
        },
      });
      tx.update(userRef, {
        "dailyStats.completedNewToday": FieldValue.increment(newDiff),
        "dailyStats.completedDueToday": FieldValue.increment(dueDiff),
        "dailyStats.lastUpdatedStats": new Date(),
      });
    });
  }
}
