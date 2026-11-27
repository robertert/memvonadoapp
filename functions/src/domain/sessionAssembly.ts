import type { Card, DailyStats } from "memvocado-types";

/** One card scheduled in one direction within a study session. */
export type SessionItem = { card: Card; direction: "forward" | "reverse" };

/**
 * Daily budgets are counted in **items**, not cards.
 *
 * A session introduces new material and serves reviews, and each is capped
 * separately. The unit is one card in one direction, because that is what the
 * user actually answers: in a bidirectional deck a single card costs two items.
 *
 * This used to clip physical new cards only, and did so before the
 * bidirectional branch of startSession ran - so the reverse sides of due cards
 * were appended afterwards with no cap at all. Turning bidirectional on for an
 * established deck then produced one brand-new item per due card in a single
 * sitting. Reviews had no cap of any kind: `dueCardsNumPerDay` sat in the deck
 * settings schema and was read by nothing, so a user returning from a break got
 * their whole backlog at once.
 */

/** Default new-item budget when neither the deck nor the user sets one. */
export const DEFAULT_NEW_ITEM_LIMIT = 50;

/**
 * Today's stats, carried forward or started fresh.
 *
 * Only the `completed*` counters and the timestamp matter here: the remaining
 * and in-progress counters are derived from the assembled queue afterwards
 * (see LearnService._computeRemainingFromItems), so seeding them is pointless.
 *
 * @param {DailyStats | null} todayStats - stats already written today, if any
 * @return {DailyStats} stats to build this session's counters on
 */
export function initialDailyStats(todayStats: DailyStats | null): DailyStats {
  if (todayStats) return { ...todayStats };
  return {
    newCardsRemaining: 0,
    dueCardsRemaining: 0,
    inProgressDueCards: 0,
    inProgressNewCards: 0,
    completedNewToday: 0,
    completedDueToday: 0,
    lastUpdatedStats: new Date(),
  };
}

/**
 * How many new items today's budget still allows.
 *
 * New material already started counts against the budget whether or not it was
 * finished: a card left half-learned is material the user has taken on today.
 *
 * @param {DailyStats | null} todayStats - stats already written today, if any
 * @param {number} newItemLimit - the deck's new-item budget for a day
 * @return {number} items still allowed, never negative
 */
export function remainingNewItemBudget(
  todayStats: DailyStats | null,
  newItemLimit: number
): number {
  const spent =
    (todayStats?.inProgressNewCards ?? 0) + (todayStats?.completedNewToday ?? 0);
  return Math.max(0, newItemLimit - spent);
}

/**
 * Take at most `limit` entries, where `undefined` means no limit.
 *
 * `undefined` and `0` are deliberately different: a deck with no review budget
 * configured serves its whole backlog, which keeps existing decks behaving as
 * they did, while a budget of 0 serves none.
 *
 * @param {T[]} items - candidate items in the order they should be served
 * @param {number} [limit] - maximum to take, or undefined for all of them
 * @return {T[]} the allowed prefix
 */
export function takeWithinLimit<T>(items: T[], limit?: number): T[] {
  if (limit === undefined) return items;
  return items.slice(0, Math.max(0, limit));
}

/**
 * Split a new-item budget between whole new cards and the reverse sides of
 * cards already in review.
 *
 * New cards are served whole - a forward side without its reverse would leave
 * the card half-introduced - so in a bidirectional deck each costs two items.
 * Whatever the new cards leave over goes to the reverse sides of due cards,
 * which cost one item each. That order matters: introducing new vocabulary is
 * the point of the daily budget, and the reverse direction of a card the user
 * already knows is the cheaper thing to postpone.
 *
 * @param {object} params - allocation inputs
 * @param {Card[]} params.newCards - candidate unseen cards, in serving order
 * @param {Card[]} params.dueCardsWithNewReverse - due cards whose reverse is unseen
 * @param {number} params.budget - new items allowed today
 * @param {boolean} params.bidirectional - whether a card costs two items
 * @return {{newCards: Card[], reverseOfDue: Card[]}} the cards to serve
 */
export function allocateNewItemBudget(params: {
  newCards: Card[];
  dueCardsWithNewReverse: Card[];
  budget: number;
  bidirectional: boolean;
}): { newCards: Card[]; reverseOfDue: Card[] } {
  const { newCards, dueCardsWithNewReverse, budget, bidirectional } = params;

  const costPerNewCard = bidirectional ? 2 : 1;
  const affordableNewCards = Math.floor(
    Math.max(0, budget) / costPerNewCard
  );
  const servedNewCards = newCards.slice(0, affordableNewCards);

  const leftover = Math.max(
    0,
    budget - servedNewCards.length * costPerNewCard
  );
  const reverseOfDue = bidirectional
    ? dueCardsWithNewReverse.slice(0, leftover)
    : [];

  return { newCards: servedNewCards, reverseOfDue };
}

/**
 * Interleave forward and reverse items so one forward alternates with one
 * reverse. The longer array's tail is appended once the shorter runs out.
 *
 * @param {SessionItem[]} forward - Forward items
 * @param {SessionItem[]} reverse - Reverse items
 * @return {SessionItem[]} Interleaved items
 */
export function interleaveItems(
  forward: SessionItem[],
  reverse: SessionItem[]
): SessionItem[] {
  const result: SessionItem[] = [];
  const maxLen = Math.max(forward.length, reverse.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < forward.length) result.push(forward[i]);
    if (i < reverse.length) result.push(reverse[i]);
  }
  return result;
}
