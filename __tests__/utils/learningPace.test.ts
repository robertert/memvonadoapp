/**
 * Tests for the daily-limit controls in the deck settings screen.
 *
 * The logic used to live inline in JSX, which is why two bugs survived there:
 *
 *  - the custom input wrote `num > 0 ? num : -1`, and the settings schema
 *    requires `min(0)`. Clearing the field produced -1, the save was rejected
 *    and the user got "Nie udało się zapisać ustawień" with no explanation.
 *  - the "Własne" chip was highlighted by comparing the stored value to its own
 *    `numPerDay: -1` sentinel. Since -1 can never be stored, the chip never lit
 *    up: reopening the settings of a deck set to, say, 10 cards a day showed no
 *    pace selected at all, with the custom field hidden.
 *
 * Both reduce to two questions the screen has to answer, so they are pure
 * functions now and tested as such rather than through a renderer.
 */

import {
  isPresetDailyLimit,
  parseDailyLimitInput,
  NEW_CARDS_PACE_PRESETS,
  DUE_CARDS_PACE_PRESETS,
} from "../../utils/learningPace";

describe("parseDailyLimitInput", () => {
  it.each([
    ["10", 10],
    ["5", 5],
    ["1", 1],
    ["0", 0],
    ["999", 999],
  ])("accepts %s", (text, expected) => {
    expect(parseDailyLimitInput(text)).toBe(expected);
  });

  it("treats an empty field as no value rather than as a number", () => {
    // This is the case that produced -1 and broke saving.
    expect(parseDailyLimitInput("")).toBeNull();
  });

  it.each(["   ", "abc", "1.5", "-3", "1e3", "12x"])(
    "rejects %p",
    (text) => {
      expect(parseDailyLimitInput(text)).toBeNull();
    }
  );

  it("never returns a value the settings schema would reject", () => {
    // DeckSettingsSchema requires a non-negative integer.
    const samples = ["", "0", "-1", "-99", "7", "abc", "3.2"];
    for (const text of samples) {
      const parsed = parseDailyLimitInput(text);
      if (parsed === null) continue;
      expect(Number.isInteger(parsed)).toBe(true);
      expect(parsed).toBeGreaterThanOrEqual(0);
    }
  });

  it("ignores surrounding whitespace", () => {
    expect(parseDailyLimitInput("  12  ")).toBe(12);
  });
});

describe("isPresetDailyLimit", () => {
  it("recognises each new-card preset", () => {
    for (const preset of NEW_CARDS_PACE_PRESETS) {
      expect(isPresetDailyLimit(preset, NEW_CARDS_PACE_PRESETS)).toBe(true);
    }
  });

  it("recognises each review preset", () => {
    for (const preset of DUE_CARDS_PACE_PRESETS) {
      expect(isPresetDailyLimit(preset, DUE_CARDS_PACE_PRESETS)).toBe(true);
    }
  });

  it("reports a hand-typed value as not a preset, so the custom field shows", () => {
    expect(isPresetDailyLimit(10, NEW_CARDS_PACE_PRESETS)).toBe(false);
  });

  it("treats an unset limit as not a preset", () => {
    expect(isPresetDailyLimit(undefined, NEW_CARDS_PACE_PRESETS)).toBe(false);
    expect(isPresetDailyLimit(null, NEW_CARDS_PACE_PRESETS)).toBe(false);
  });

  it("has no sentinel among the presets", () => {
    // The -1 sentinel is what made the custom chip unselectable.
    for (const presets of [NEW_CARDS_PACE_PRESETS, DUE_CARDS_PACE_PRESETS]) {
      for (const preset of presets) {
        expect(preset).toBeGreaterThan(0);
      }
    }
  });

  it("offers distinct presets", () => {
    for (const presets of [NEW_CARDS_PACE_PRESETS, DUE_CARDS_PACE_PRESETS]) {
      expect([...new Set(presets)]).toHaveLength(presets.length);
    }
  });
});

describe("round trip through the settings screen", () => {
  it("a typed value is reported as custom and survives unchanged", () => {
    const parsed = parseDailyLimitInput("12");
    expect(parsed).toBe(12);
    expect(isPresetDailyLimit(parsed, NEW_CARDS_PACE_PRESETS)).toBe(false);
  });

  it("a preset chosen by tapping is reported as a preset", () => {
    const preset = NEW_CARDS_PACE_PRESETS[0];
    expect(isPresetDailyLimit(preset, NEW_CARDS_PACE_PRESETS)).toBe(true);
  });
});
