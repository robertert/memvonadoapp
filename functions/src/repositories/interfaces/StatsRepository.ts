import type { DailyStats } from "memvocado-types";

export interface StatsRepository {
  /** Get the deck-level daily stats embedded in the user's deck document, or null */
  getDeckDailyStats(userId: string, deckId: string): Promise<DailyStats | null>;

  /** Overwrite the deck-level daily stats */
  setDeckDailyStats(
    userId: string,
    deckId: string,
    stats: DailyStats
  ): Promise<void>;

  /**
   * Move both the deck-level dailyStats and the user-level aggregate forward by
   * one review, atomically.
   *
   * The previously stored stats are read **inside the transaction**, not passed
   * in by the caller. They used to be read by the caller beforehand, which left
   * a window for a second write to land in between: both writes then measured
   * their delta against the same stale baseline and both applied it, so the user
   * aggregate counted the same card twice. Answering and immediately undoing is
   * the easy way to hit that from the app.
   *
   * `staleBefore` is the instant the caller's current day began. When the stored
   * stats predate it they belong to a previous day, so the `completed*` counters
   * written to the deck start from the difference rather than from the absolute
   * values the caller supplied - a session carried across midnight otherwise
   * reported yesterday's totals as today's and exhausted the daily budget.
   *
   * @param {string} userId - User ID
   * @param {string} deckId - Deck ID
   * @param {DailyStats} newDeckStats - stats the caller wants to be true
   * @param {object} options - day-boundary context
   * @param {Date} options.staleBefore - start of the caller's current day
   * @return {Promise<void>}
   */
  updateDailyStats(
    userId: string,
    deckId: string,
    newDeckStats: DailyStats,
    options: { staleBefore: Date }
  ): Promise<void>;
}
