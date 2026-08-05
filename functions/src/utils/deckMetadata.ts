import type { Deck, DeckLearningData, StoredDeckLearningData } from "memvocado-types";

/**
 * Join deck metadata from the source deck onto a user's stored copy at read time.
 *
 * User copies (`users/{uid}/decks/{deckId}`) hold only user-owned data; the
 * authoritative metadata (title, category, icon, tags, isPublic, languages,
 * title_lower) lives on the source deck `decks/{deckId}`. This produces the
 * full `DeckLearningData` shape the client responses expect, always reflecting
 * the current source.
 *
 * When the source is missing (hard-deleted), metadata falls back to safe
 * defaults so reads never throw and the required `title` stays a string.
 *
 * @param {StoredDeckLearningData} stored - User-owned copy read from Firestore
 * @param {Deck | null} source - Source deck, or null if it no longer exists
 * @return {DeckLearningData} Full deck learning data with metadata merged in
 */
export function applySourceMetadata(
  stored: StoredDeckLearningData,
  source: Deck | null
): DeckLearningData {
  return {
    ...stored,
    title: source?.title ?? "Untitled",
    title_lower: source?.title_lower ?? null,
    category: source?.category ?? null,
    icon: source?.icon ?? null,
    tags: source?.tags ?? null,
    isPublic: source?.isPublic ?? null,
    frontLanguage: source?.frontLanguage ?? null,
    backLanguage: source?.backLanguage ?? null,
  };
}
