/**
 * Daily-limit controls for the deck settings screen.
 *
 * Two questions the screen has to answer about a stored limit - "is this one of
 * the presets?" and "what does this typed text mean?" - used to be answered
 * inline in JSX, which is how two bugs survived:
 *
 *  - the custom input wrote `num > 0 ? num : -1`, while `DeckSettingsSchema`
 *    requires a non-negative number. Clearing the field produced -1, the save
 *    was rejected, and the user saw "Nie udało się zapisać ustawień" with no
 *    hint as to why.
 *  - the "Własne" chip was highlighted by comparing the stored value to its own
 *    `numPerDay: -1` sentinel. Since -1 could never be stored, the chip never
 *    lit up, so reopening the settings of a deck set to a hand-typed pace showed
 *    no selection at all and hid the input.
 *
 * There is no sentinel here. "Custom" is a state of the screen, not a value of
 * the setting: a limit is either one of the presets, a number the user typed, or
 * absent.
 */

/** One-tap choices for how many new cards to introduce per day. */
export const NEW_CARDS_PACE_PRESETS = [5, 15, 30] as const;

/**
 * One-tap choices for how many reviews to serve per day.
 *
 * Higher than the new-card presets on purpose: reviews accumulate from cards
 * already learned, so a backlog needs a bigger daily bite to drain.
 */
export const DUE_CARDS_PACE_PRESETS = [20, 50, 100] as const;

/**
 * Whether a stored limit is one of the offered presets.
 *
 * `false` for an unset limit too: nothing is selected, and the screen should
 * not pretend otherwise.
 *
 * @param {number | null | undefined} value - stored limit
 * @param {readonly number[]} presets - presets offered for this limit
 * @return {boolean} true when a preset chip should appear selected
 */
export function isPresetDailyLimit(
  value: number | null | undefined,
  presets: readonly number[]
): boolean {
  if (typeof value !== "number") return false;
  return presets.includes(value);
}

/**
 * Read a daily limit out of a text input.
 *
 * Returns `null` for anything that is not a non-negative integer, including an
 * empty field - which is the case that produced the invalid -1. A `null` means
 * "the user has not given a limit", never "zero".
 *
 * @param {string} text - raw input value
 * @return {number | null} the limit, or null when the field holds no usable one
 */
export function parseDailyLimitInput(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;

  // Number() accepts "1e3", " 12 " and "0x10"; a daily limit is a plain
  // sequence of digits and nothing else.
  if (!/^\d+$/.test(trimmed)) return null;

  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
