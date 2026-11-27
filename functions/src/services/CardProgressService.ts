import {
  StudySessionCreateSchema,
  CardGrade,
  type Card,
  type DailyStats,
} from "memvocado-types";
import type { CardRepository } from "../repositories/interfaces/CardRepository";
import type { UserRepository } from "../repositories/interfaces/UserRepository";
import type { StatsRepository } from "../repositories/interfaces/StatsRepository";
import { computeUpdatedCard } from "../domain/cardScheduling";
import { startOfDayInTimeZone } from "../utils/dateUtils";

export interface UpdateProgressInput {
  userId: string;
  deckId: string;
  card: Card;
  scheduledTime: number;
  direction?: "forward" | "reverse";
  dailyStats?: DailyStats;
}

export interface UndoCardInput {
  userId: string;
  deckId: string;
  /**
   * The card as it was before the answer being undone.
   *
   * There used to be a second `previousCard` field, but the only caller passed
   * the same object for both: the client sends one card - the pre-answer state -
   * and that is what gets restored and whose study session is deleted.
   */
  card: Card;
  dailyStats?: DailyStats;
}

/**
 * Business logic for updateCardProgress and undoCard.
 * Depends only on repository interfaces — no Firebase imports.
 */
export class CardProgressService {
  /**
   * @param {CardRepository} cardRepo - Card repository
   * @param {UserRepository} userRepo - User repository
   * @param {StatsRepository} statsRepo - Stats repository
   */
  constructor(
    protected readonly cardRepo: CardRepository,
    protected readonly userRepo: UserRepository,
    protected readonly statsRepo: StatsRepository
  ) {}

  /**
   * @param {UpdateProgressInput} input - Progress update input
   * @return {Promise<void>}
   */
  async updateProgress(input: UpdateProgressInput): Promise<void> {
    const { userId, deckId, card, scheduledTime, direction, dailyStats } =
      input;

    const updated = computeUpdatedCard(
      card,
      scheduledTime,
      direction ?? "forward"
    );
    await this.cardRepo.setCard(userId, deckId, updated);

    const session = StudySessionCreateSchema.parse({
      deckId,
      cardId: card.id,
      grade: card.grade ?? CardGrade.NotGraded,
      reviewTime: new Date(),
    });
    await this.userRepo.addStudySession(userId, session);

    if (dailyStats) {
      await this.statsRepo.updateDailyStats(userId, deckId, dailyStats, {
        staleBefore: await this._startOfUserDay(userId),
      });
    }

    await this.userRepo.incrementField(userId, "stats.totalReviews", 1);
  }

  /**
   * @param {UndoCardInput} input - Undo card input
   * @return {Promise<void>}
   */
  async undoCard(input: UndoCardInput): Promise<void> {
    const { userId, deckId, card, dailyStats } = input;

    await this.cardRepo.setCard(userId, deckId, card);

    if (dailyStats) {
      await this.statsRepo.updateDailyStats(userId, deckId, dailyStats, {
        staleBefore: await this._startOfUserDay(userId),
      });
    }

    await this.userRepo.deleteLatestStudySession(userId, card.id);
  }

  /**
   * The instant the user's current day began, in their own timezone.
   *
   * The stats write needs it to tell today's counters from yesterday's. Reading
   * the previously stored stats here instead - which is what this used to do -
   * left a window for a concurrent write to land in between, so both writes
   * measured their delta against the same stale baseline and both applied it.
   * The baseline is read inside the repository's transaction now.
   *
   * @param {string} userId - User ID
   * @return {Promise<Date>} start of the user's current day
   */
  private async _startOfUserDay(userId: string): Promise<Date> {
    const user = await this.userRepo.getUser(userId);
    const timeZone = user?.settings?.timeZone ?? "UTC";
    return startOfDayInTimeZone(new Date(), timeZone);
  }
}
