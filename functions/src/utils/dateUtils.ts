/**
 * Date/time utilities shared across the codebase.
 *
 * Extracted from deckFunctions.ts and userFunctions.ts where the same
 * formatYmdInTimeZone implementation was duplicated.
 */

/**
 * Format a Date as a YYYY-MM-DD string in the given IANA timezone.
 *
 * @example
 *   formatYmdInTimeZone(new Date("2026-03-03T23:00:00Z"), "Europe/Warsaw")
 *   // → "2026-03-04"  (Warsaw is UTC+1 in winter)
 * @param {Date} date - Date to format
 * @param {string} timeZone - IANA timezone string
 * @return {string} YYYY-MM-DD string
 */
export function formatYmdInTimeZone(date: Date, timeZone: string): string {
  // en-CA locale produces the ISO-style yyyy-mm-dd format natively.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * The instant at which the given date's day began, in the given timezone.
 *
 * Used to decide whether stored daily stats still belong to "today" from the
 * user's point of view. Comparing instants keeps the date arithmetic in one
 * place: callers that only need the comparison do not have to know about
 * timezones at all.
 *
 * @param {Date} date - reference instant
 * @param {string} timeZone - IANA timezone string
 * @return {Date} midnight at the start of that date's day in that timezone
 */
export function startOfDayInTimeZone(date: Date, timeZone: string): Date {
  const ymd = formatYmdInTimeZone(date, timeZone);

  // Find the UTC instant whose local date is `ymd` and whose local time is
  // midnight. The offset is derived from the reference instant itself, so DST
  // is handled by Intl rather than by hand.
  const asUtcMidnight = new Date(`${ymd}T00:00:00Z`);
  const offsetMs =
    asUtcMidnight.getTime() -
    new Date(
      new Intl.DateTimeFormat("sv-SE", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .format(asUtcMidnight)
        .replace(" ", "T") + "Z"
    ).getTime();

  return new Date(asUtcMidnight.getTime() + offsetMs);
}
