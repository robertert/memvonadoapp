import { CardSchema, type Card } from "memvocado-types";

/**
 * Parse a card that is being created in a user's deck copy.
 *
 * Use this instead of CardSchema.parse on every path that writes a new card
 * under users/{uid}/decks/{deckId}/cards, because such a card must carry
 * `randomSort`. The shuffled branch of CardRepository.getNewCards filters on
 * that field with an inequality, and Firestore skips documents that do not have
 * it at all - so a card created without it never reaches a shuffled session,
 * silently and for good. Scattering `randomSort: Math.random()` across the
 * creation paths is what let two of them forget it; this is the one definition.
 *
 * Existing data is repaired separately by scripts/backfill-random-sort.js.
 *
 * @param {Record<string, unknown>} input - Card fields, without randomSort
 * @return {Card} Parsed card carrying randomSort
 */
export function parseNewUserCard(input: Record<string, unknown>): Card {
  return CardSchema.parse({
    ...input,
    randomSort:
      typeof input.randomSort === "number" ? input.randomSort : Math.random(),
  });
}

/**
 * @param {object} cardData - Card data
 * @return {object} Normalized card data
 */
export function normalizeCardData(cardData: { front: string; back: string }) {
  return {
    ...cardData,
    frontLower: cardData.front.trim().toLowerCase(),
    backLower: cardData.back.trim().toLowerCase(),
  };
}
