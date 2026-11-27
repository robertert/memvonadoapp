/**
 * Unit tests for src/utils/dailyStats.ts
 *
 * Deck stats are stored on the deck document and only reset when a learning
 * session starts. Every other read used to hand them back verbatim, so the deck
 * screen, the library and the dashboard all showed yesterday's "completed
 * today" until the user opened a session. This is the one place that decides
 * whether stored stats still count as today's, so it is worth pinning down.
 */

import { statsForToday } from "../../../src/utils/dailyStats";
import { makeDailyStats } from "../helpers/factories";

const DAY_START = new Date("2026-03-04T00:00:00Z");

describe("statsForToday", () => {
  it("returns stats written after the day began", () => {
    const stats = makeDailyStats({
      completedNewToday: 5,
      lastUpdatedStats: new Date("2026-03-04T09:00:00Z"),
    });

    expect(statsForToday(stats, DAY_START)).toBe(stats);
  });

  it("returns stats written exactly at the day boundary", () => {
    const stats = makeDailyStats({ lastUpdatedStats: DAY_START });

    expect(statsForToday(stats, DAY_START)).toBe(stats);
  });

  it("drops stats written before the day began", () => {
    const stats = makeDailyStats({
      completedNewToday: 25,
      lastUpdatedStats: new Date("2026-03-03T22:00:00Z"),
    });

    expect(statsForToday(stats, DAY_START)).toBeNull();
  });

  it("treats absent stats as nothing studied today", () => {
    expect(statsForToday(null, DAY_START)).toBeNull();
    expect(statsForToday(undefined, DAY_START)).toBeNull();
  });

  it("drops stats that carry no timestamp", () => {
    // Without lastUpdatedStats there is no way to tell which day they describe,
    // so they cannot be presented as today's.
    const stats = {
      ...makeDailyStats(),
      lastUpdatedStats: undefined,
    } as unknown as Parameters<typeof statsForToday>[0];

    expect(statsForToday(stats, DAY_START)).toBeNull();
  });

  it("does not modify the stats it passes through", () => {
    const stats = makeDailyStats({
      completedNewToday: 5,
      lastUpdatedStats: new Date("2026-03-04T09:00:00Z"),
    });
    const before = { ...stats };

    statsForToday(stats, DAY_START);

    expect(stats).toEqual(before);
  });
});
