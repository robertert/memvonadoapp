import type { Deck, StoredDeckLearningData, SearchFilters } from "memvocado-types";

export interface DeckRepository {
  /**
   * Get a user's learning copy of a deck, or null if not started yet.
   * Returns user-owned data only; deck metadata (title, category, ...) lives
   * on the source deck and is joined in at read time via applySourceMetadata.
   */
  getUserDeck(
    userId: string,
    deckId: string
  ): Promise<StoredDeckLearningData | null>;

  /** Create (set) a user's learning copy of a deck (user-owned fields only) */
  createUserDeck(
    userId: string,
    deckId: string,
    data: StoredDeckLearningData
  ): Promise<void>;

  /**
   * Partial update of a user's deck learning data.
   * Supports dot-notation keys (e.g. "dailyStats.newCardsRemaining").
   */
  updateUserDeck(
    userId: string,
    deckId: string,
    data: Record<string, unknown>
  ): Promise<void>;

  /** Get a source (public) deck by ID, or null if it does not exist */
  getSourceDeck(deckId: string): Promise<Deck | null>;

  /**
   * Batch-fetch source decks by ID in a single round-trip (getAll).
   * Returns a Map keyed by deckId; missing/non-existent decks are omitted.
   * Used to join metadata into user deck copies at read time.
   */
  getSourceDecksByIds(ids: string[]): Promise<Map<string, Deck>>;

  /**
   * Partial update of a source deck document.
   * Supports dot-notation keys.
   */
  updateDeck(deckId: string, data: Record<string, unknown>): Promise<void>;

  /** Get the IDs of every user who has a learning copy of this deck */
  getLearnerIds(deckId: string): Promise<string[]>;

  /** Get top N public decks ordered by views descending */
  getPopularDecks(limit: number): Promise<Deck[]>;

  // ── New methods added for deckHandlers refactor ──────────────────────────

  /** Create a source deck with auto-assigned ID; returns the new deck ID */
  createSourceDeck(deck: Deck): Promise<string>;

  /**
   * Bulk-create source cards inside a deck (batched in 499-op chunks).
   * Returns the generated card IDs in insertion order.
   */
  bulkCreateSourceCards(
    deckId: string,
    cards: Array<{ cardData: { front: string; back: string }; tags?: string[] }>
  ): Promise<string[]>;

  /** Soft-delete a source deck (sets is_deleted = true, deletedAt = serverTimestamp) */
  softDeleteDeck(deckId: string): Promise<void>;

  /**
   * Atomically record a unique view for userId on deckId
   * (sets decks/{deckId}/viewers/{userId} and increments views counter).
   */
  recordView(deckId: string, userId: string): Promise<void>;

  /**
   * Toggle the like state for userId on deckId inside a transaction.
   * Returns the new like state, the updated count, and the deck's creator/title
   * (needed for notification logic in the service layer).
   */
  toggleLike(
    userId: string,
    deckId: string
  ): Promise<{
    liked: boolean;
    newLikeCount: number;
    deckCreatorId: string | null;
    deckTitle: string | null;
  }>;

  /** Return true if userId has already triggered a like-notification for deckId */
  hasBeenNotifiedLiker(deckId: string, userId: string): Promise<boolean>;

  /** Mark that userId's like on deckId has been notified (so we don't notify again) */
  markLikerNotified(deckId: string, userId: string): Promise<void>;

  /**
   * Add a single card to a source deck and atomically increment its cardsNum.
   * Returns the generated card ID.
   */
  addSourceCard(
    deckId: string,
    cardData: { front: string; back: string },
    tags?: string[]
  ): Promise<string>;

  /**
   * Add a single card to a user's learning deck and atomically increment its cardsNum.
   * Returns the generated card ID.
   */
  addUserCard(
    userId: string,
    deckId: string,
    cardData: { front: string; back: string },
    tags?: string[]
  ): Promise<string>;

  /** Add an editor to a deck's editors array (arrayUnion, owner-only gate in service) */
  addEditor(deckId: string, editorId: string): Promise<void>;

  /** Remove an editor from a deck's editors array (arrayRemove) */
  removeEditor(deckId: string, editorId: string): Promise<void>;

  /** Return true if userId has liked deckId */
  isLikedByUser(userId: string, deckId: string): Promise<boolean>;

  /**
   * Search source decks by title_lower prefix + optional category/tag filters.
   * Excludes soft-deleted decks. Limit defaults to 20.
   */
  searchDecks(query: string, filters?: SearchFilters, limit?: number): Promise<Deck[]>;
}
