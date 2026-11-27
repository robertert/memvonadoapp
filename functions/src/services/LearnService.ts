import type { DailyStats, DeckLearningData } from "memvocado-types";
import type { CardRepository } from "../repositories/interfaces/CardRepository";
import type { DeckRepository } from "../repositories/interfaces/DeckRepository";
import type { UserRepository } from "../repositories/interfaces/UserRepository";
import type { StatsRepository } from "../repositories/interfaces/StatsRepository";
import { formatYmdInTimeZone } from "../utils/dateUtils";
import { applySourceMetadata } from "../utils/deckMetadata";
import {
  allocateNewItemBudget,
  initialDailyStats,
  interleaveItems,
  remainingNewItemBudget,
  takeWithinLimit,
  DEFAULT_NEW_ITEM_LIMIT,
  type SessionItem,
} from "../domain/sessionAssembly";

export type { SessionItem };

export interface StartSessionResult {
  items: SessionItem[];
  dailyStats: DailyStats;
  deck: DeckLearningData;
}

/**
 * Business logic for startLearningSession.
 * Depends only on repository interfaces — no Firebase imports.
 */
export class LearnService {
  /**
   * @param {CardRepository} cardRepo - Card repository
   * @param {DeckRepository} deckRepo - Deck repository
   * @param {UserRepository} userRepo - User repository
   * @param {StatsRepository} statsRepo - Stats repository
   */
  constructor(
    protected readonly cardRepo: CardRepository,
    protected readonly deckRepo: DeckRepository,
    protected readonly userRepo: UserRepository,
    protected readonly statsRepo: StatsRepository
  ) {}

  /**
   * @param {object} input - Session input
   * @return {Promise<StartSessionResult>} Session result
   */
  async startSession(input: {
    userId: string;
    deckId: string;
  }): Promise<StartSessionResult> {
    const { userId, deckId } = input;

    const [deck, srcDeck] = await Promise.all([
      this.deckRepo.getUserDeck(userId, deckId),
      this.deckRepo.getSourceDeck(deckId),
    ]);
    if (!deck) throw new Error("Deck not found");

    const bidirectional = deck.settings.bidirectional ?? false;

    const [dueCards, userData] = await Promise.all([
      this.cardRepo.getDueCards(userId, deckId),
      this.userRepo.getUser(userId),
    ]);

    const timeZone = userData?.settings?.timeZone ?? "UTC";
    const todayStats = await this._getOrResetStats(userId, deckId, timeZone);

    // Two independent budgets. New material is capped by the deck's pace (or
    // the user's default); reviews are capped only if the deck asks for it, so
    // decks that never set a review limit keep serving their whole backlog.
    const newItemLimit =
      deck.settings.newCardsNumPerDay ??
      userData?.settings?.dailyNew ??
      DEFAULT_NEW_ITEM_LIMIT;
    const dueItemLimit = deck.settings.dueCardsNumPerDay;
    const newBudget = remainingNewItemBudget(todayStats, newItemLimit);

    // Fetch only as many new cards as the budget can actually serve. This used
    // to ask for 9999 and throw almost all of them away.
    const costPerNewCard = bidirectional ? 2 : 1;
    const newCards = await this.cardRepo.getNewCards(userId, deckId, {
      effectiveLimit: Math.floor(newBudget / costPerNewCard),
      shuffleNewCards: deck.settings.shuffleNewCards ?? false,
    });

    const currentStats = initialDailyStats(todayStats);

    let items: SessionItem[];

    if (bidirectional) {
      // Seeds firstLearnReverse on cards that lack it, mutating them in place -
      // which is what makes the dueCardsWithNewReverse filter below work.
      await this.cardRepo.initReverseFields(userId, deckId, [
        ...newCards,
        ...dueCards,
      ]);
      const dueReverseCards = await this.cardRepo.getDueReverseCards(
        userId,
        deckId
      );

      const dueCardsWithNewReverse = dueCards.filter(
        (c) => c.firstLearnReverse?.isNew
      );

      // The reverse side of a card already in review is new material too, so it
      // comes out of the same budget. Appending it afterwards, as this used to,
      // is what made enabling bidirectional dump the whole deck at once.
      const allocated = allocateNewItemBudget({
        newCards,
        dueCardsWithNewReverse,
        budget: newBudget,
        bidirectional: true,
      });

      const dueItems = takeWithinLimit(
        [
          ...dueCards.map((card) => ({ card, direction: "forward" as const })),
          ...dueReverseCards.map((card) => ({
            card,
            direction: "reverse" as const,
          })),
        ],
        dueItemLimit
      );

      const forwardItems: SessionItem[] = [
        ...dueItems.filter((i) => i.direction === "forward"),
        ...allocated.newCards.map((card) => ({
          card,
          direction: "forward" as const,
        })),
      ];
      const reverseItems: SessionItem[] = [
        ...dueItems.filter((i) => i.direction === "reverse"),
        ...allocated.newCards.map((card) => ({
          card,
          direction: "reverse" as const,
        })),
        ...allocated.reverseOfDue.map((card) => ({
          card,
          direction: "reverse" as const,
        })),
      ];

      items = interleaveItems(forwardItems, reverseItems);
    } else {
      const allocated = allocateNewItemBudget({
        newCards,
        dueCardsWithNewReverse: [],
        budget: newBudget,
        bidirectional: false,
      });

      const dueItems = takeWithinLimit(
        dueCards.map((card) => ({ card, direction: "forward" as const })),
        dueItemLimit
      );

      items = [
        ...dueItems,
        ...allocated.newCards.map((card) => ({
          card,
          direction: "forward" as const,
        })),
      ];
    }

    // Reconcile display counters against the actually-built queue so that
    // (newCardsRemaining + dueCardsRemaining + inProgressNewCards + inProgressDueCards)
    // === items.length. This drops orphaned in-progress counters on resume and fixes
    // the bidirectional new-card undercount.
    const reconciledStats = this._computeRemainingFromItems(items, currentStats);

    await this.statsRepo.setDeckDailyStats(userId, deckId, reconciledStats);
    await this.deckRepo.updateUserDeck(userId, deckId, { lastReviewDate: new Date() });

    return {
      items,
      dailyStats: reconciledStats,
      deck: applySourceMetadata(deck, srcDeck),
    };
  }

  /**
   * Pure function: derives the display counters (remaining / in-progress) directly
   * from the composition of the built session queue, guaranteeing that
   * newCardsRemaining + dueCardsRemaining + inProgressNewCards + inProgressDueCards
   * equals items.length. Preserves completed counters and lastUpdatedStats from currentStats.
   *
   * inProgressDueCards resets to 0 at session start: it only arises from answering a
   * due card "Wrong" mid-session, and any such card from a previous sitting whose
   * persisted due moved into the future is simply absent from `items` (correctly dropped).
   * @param {SessionItem[]} items - Built session queue
   * @param {DailyStats} currentStats - Stats carrying completed counters + lastUpdatedStats
   * @return {DailyStats} Reconciled stats
   */
  _computeRemainingFromItems(
    items: SessionItem[],
    currentStats: DailyStats
  ): DailyStats {
    let newCardsRemaining = 0;
    let inProgressNewCards = 0;
    let dueCardsRemaining = 0;

    for (const item of items) {
      const fl =
        item.direction === "reverse"
          ? item.card.firstLearnReverse
          : item.card.firstLearn;
      if (fl?.isNew ?? true) {
        newCardsRemaining += 1;
      } else if (fl?.isFirst) {
        inProgressNewCards += 1;
      } else {
        dueCardsRemaining += 1;
      }
    }

    return {
      ...currentStats,
      newCardsRemaining,
      dueCardsRemaining,
      inProgressNewCards,
      inProgressDueCards: 0,
    };
  }

  /**
   * @param {string} userId - User ID
   * @param {string} deckId - Deck ID
   * @param {string} timeZone - IANA timezone
   * @return {Promise<DailyStats | null>} Today's stats or null
   */
  private async _getOrResetStats(
    userId: string,
    deckId: string,
    timeZone: string
  ): Promise<DailyStats | null> {
    const dailyStats = await this.statsRepo.getDeckDailyStats(userId, deckId);
    if (!dailyStats?.lastUpdatedStats) return null;

    const todayYmd = formatYmdInTimeZone(new Date(), timeZone);
    const statsYmd = formatYmdInTimeZone(dailyStats.lastUpdatedStats, timeZone);
    return statsYmd === todayYmd ? dailyStats : null;
  }
}
