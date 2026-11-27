/**
 * Unit tests for src/utils/dateUtils.ts and src/utils/cardUtils.ts
 *
 * formatYmdInTimeZone decides which day a review counts towards, so an
 * off-by-one here silently corrupts streaks and daily limits.
 */

import {
  formatYmdInTimeZone,
  startOfDayInTimeZone,
} from "../../../src/utils/dateUtils";
import { normalizeCardData } from "../../../src/utils/cardUtils";

describe("formatYmdInTimeZone", () => {
  it("formats as YYYY-MM-DD", () => {
    expect(
      formatYmdInTimeZone(new Date("2026-03-04T12:00:00Z"), "UTC")
    ).toBe("2026-03-04");
  });

  it("zero-pads single-digit months and days", () => {
    expect(formatYmdInTimeZone(new Date("2026-01-05T12:00:00Z"), "UTC")).toBe(
      "2026-01-05"
    );
  });

  it("rolls forward past midnight in a positive-offset zone", () => {
    // 23:00 UTC is already the next day in Warsaw (UTC+1 in winter).
    expect(
      formatYmdInTimeZone(new Date("2026-03-03T23:00:00Z"), "Europe/Warsaw")
    ).toBe("2026-03-04");
  });

  it("stays on the previous day in a negative-offset zone", () => {
    // 02:00 UTC is still the previous day in New York (UTC-5 in winter).
    expect(
      formatYmdInTimeZone(new Date("2026-03-04T02:00:00Z"), "America/New_York")
    ).toBe("2026-03-03");
  });

  it("gives different days for the same instant in different zones", () => {
    const instant = new Date("2026-03-04T02:00:00Z");
    expect(formatYmdInTimeZone(instant, "Europe/Warsaw")).toBe("2026-03-04");
    expect(formatYmdInTimeZone(instant, "America/New_York")).toBe("2026-03-03");
  });

  it("handles a DST spring-forward boundary", () => {
    // Warsaw switches to UTC+2 at 01:00 UTC on 2026-03-29.
    expect(
      formatYmdInTimeZone(new Date("2026-03-29T01:30:00Z"), "Europe/Warsaw")
    ).toBe("2026-03-29");
  });

  it("handles a year boundary", () => {
    expect(
      formatYmdInTimeZone(new Date("2025-12-31T23:30:00Z"), "Europe/Warsaw")
    ).toBe("2026-01-01");
  });

  it("handles a leap day", () => {
    expect(formatYmdInTimeZone(new Date("2028-02-29T12:00:00Z"), "UTC")).toBe(
      "2028-02-29"
    );
  });

  it("is stable across repeated calls for the same input", () => {
    const instant = new Date("2026-03-04T12:00:00Z");
    expect(formatYmdInTimeZone(instant, "UTC")).toBe(
      formatYmdInTimeZone(instant, "UTC")
    );
  });
});

describe("normalizeCardData", () => {
  it("adds lowercase search keys", () => {
    expect(normalizeCardData({ front: "Hello", back: "Cześć" })).toEqual({
      front: "Hello",
      back: "Cześć",
      frontLower: "hello",
      backLower: "cześć",
    });
  });

  it("trims surrounding whitespace in the lowercase keys only", () => {
    const result = normalizeCardData({ front: "  Cat  ", back: "\tDog\n" });
    expect(result.frontLower).toBe("cat");
    expect(result.backLower).toBe("dog");
    expect(result.front).toBe("  Cat  ");
    expect(result.back).toBe("\tDog\n");
  });

  it("handles empty strings", () => {
    expect(normalizeCardData({ front: "", back: "" })).toMatchObject({
      frontLower: "",
      backLower: "",
    });
  });

  it("handles whitespace-only input", () => {
    expect(normalizeCardData({ front: "   ", back: "   " })).toMatchObject({
      frontLower: "",
      backLower: "",
    });
  });

  it("does not mutate the input", () => {
    const input = { front: "Cat", back: "Dog" };
    normalizeCardData(input);
    expect(input).toEqual({ front: "Cat", back: "Dog" });
  });
});

describe("startOfDayInTimeZone", () => {
  const ymd = (d: Date, tz: string) => formatYmdInTimeZone(d, tz);

  it.each([
    ["2026-11-23T10:00:00Z", "Europe/Warsaw", "2026-11-22T23:00:00.000Z"],
    ["2026-11-23T00:30:00Z", "Europe/Warsaw", "2026-11-22T23:00:00.000Z"],
    ["2026-11-23T10:00:00Z", "UTC", "2026-11-23T00:00:00.000Z"],
    ["2026-11-23T10:00:00Z", "America/Los_Angeles", "2026-11-23T08:00:00.000Z"],
  ])("resolves %s in %s", (instant, tz, expected) => {
    expect(startOfDayInTimeZone(new Date(instant), tz).toISOString()).toBe(
      expected
    );
  });

  it("follows the day the user is in, not the server's", () => {
    // 23:30 UTC is already tomorrow in Warsaw, so that day started 30 minutes
    // ago - not 23.5 hours ago. Using the server clock would treat stats
    // written moments earlier as belonging to a different day.
    expect(
      startOfDayInTimeZone(
        new Date("2026-11-23T23:30:00Z"),
        "Europe/Warsaw"
      ).toISOString()
    ).toBe("2026-11-23T23:00:00.000Z");
  });

  it("accounts for daylight saving time", () => {
    // Warsaw is UTC+1 in November and UTC+2 in July; a fixed offset would be an
    // hour out for half the year.
    expect(
      startOfDayInTimeZone(
        new Date("2026-11-23T12:00:00Z"),
        "Europe/Warsaw"
      ).toISOString()
    ).toBe("2026-11-22T23:00:00.000Z");
    expect(
      startOfDayInTimeZone(
        new Date("2026-07-15T12:00:00Z"),
        "Europe/Warsaw"
      ).toISOString()
    ).toBe("2026-07-14T22:00:00.000Z");
  });

  it("handles a zone offset that is not a whole hour", () => {
    // Kathmandu is UTC+5:45.
    expect(
      startOfDayInTimeZone(
        new Date("2026-11-23T10:00:00Z"),
        "Asia/Kathmandu"
      ).toISOString()
    ).toBe("2026-11-22T18:15:00.000Z");
  });

  it.each([
    "UTC",
    "Europe/Warsaw",
    "America/Los_Angeles",
    "Pacific/Kiritimati",
    "Pacific/Niue",
    "Asia/Kathmandu",
  ])("lands on the same local date and never in the future (%s)", (tz) => {
    const instant = new Date("2026-11-23T10:00:00Z");
    const start = startOfDayInTimeZone(instant, tz);

    expect(ymd(start, tz)).toBe(ymd(instant, tz));
    expect(start.getTime()).toBeLessThanOrEqual(instant.getTime());
  });
});
