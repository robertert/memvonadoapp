import type { DailyStats } from "memvocado-types";

/**
 * Daily stats, or null when they belong to a previous day.
 *
 * Deck stats are stored on the deck document and only ever reset when a
 * learning session starts (LearnService._getOrResetStats). Every other read
 * returned them verbatim, so the deck screen, the library and the dashboard all
 * showed yesterday's "completed today" and yesterday's remaining counts until
 * the user actually opened a session - which is the "counters are wrong"
 * symptom this exists to prevent.
 *
 * Null rather than a zeroed object on purpose: the screens already branch on
 * absent stats, and "nothing studied yet today" is exactly what null means.
 *
 * @param {DailyStats | null | undefined} stats - stored deck stats
 * @param {Date} staleBefore - instant the viewer's current day began
 * @return {DailyStats | null} the stats if they are today's, else null
 */
export function statsForToday(
  stats: DailyStats | null | undefined,
  staleBefore: Date
): DailyStats | null {
  if (!stats?.lastUpdatedStats) return null;
  return stats.lastUpdatedStats.getTime() < staleBefore.getTime()
    ? null
    : stats;
}
