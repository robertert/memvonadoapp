import { CardSchema, type Card, type CardAlgo } from "memvocado-types";

/** Seed FSRS state for a card branch that has never been scheduled. */
export const DEFAULT_CARD_ALGO: CardAlgo = {
  difficulty: 2.5,
  scheduled_days: 1,
  due: new Date(),
  reps: 0,
  state: 0,
  stability: 0,
  elapsed_days: 0,
  lapses: 0,
};

/**
 * Apply a new due date to the branch of the card that is actually being
 * reviewed.
 *
 * A card carries four independent scheduling states: first-learn and FSRS,
 * each in a forward and a reverse direction. Which one advances depends on the
 * review direction and on whether that direction is still in its first-learn
 * phase.
 *
 * @param {Card} card - Current card state
 * @param {number} scheduledTime - Milliseconds until the next review
 * @param {"forward" | "reverse"} direction - Review direction
 * @param {number} [now] - Current epoch ms; injectable for deterministic tests
 * @param {CardAlgo} [defaultCardAlgo] - Seed FSRS state for an unscheduled branch
 * @return {Card} Updated card
 */
export function computeUpdatedCard(
  card: Card,
  scheduledTime: number,
  direction: "forward" | "reverse",
  now: number = Date.now(),
  defaultCardAlgo: CardAlgo = DEFAULT_CARD_ALGO
): Card {
  const due = new Date(now + scheduledTime);

  if (direction === "reverse") {
    if (card.firstLearnReverse?.isFirst) {
      return CardSchema.parse({
        ...card,
        firstLearnReverse: { ...card.firstLearnReverse, due },
      });
    }
    return CardSchema.parse({
      ...card,
      cardAlgoReverse: { ...(card.cardAlgoReverse ?? defaultCardAlgo), due },
    });
  }

  if (card.firstLearn?.isFirst) {
    return CardSchema.parse({
      ...card,
      firstLearn: { ...card.firstLearn, due },
    });
  }
  return CardSchema.parse({
    ...card,
    cardAlgo: { ...(card.cardAlgo ?? defaultCardAlgo), due },
  });
}
