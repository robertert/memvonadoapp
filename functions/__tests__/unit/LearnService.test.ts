import type { Card } from "memvocado-types";
import { LearnService } from "../../src/services/LearnService";
import {
  allocateNewItemBudget,
  initialDailyStats,
  interleaveItems,
  remainingNewItemBudget,
  takeWithinLimit,
} from "../../src/domain/sessionAssembly";
import {
  InMemoryCardRepository,
  InMemoryDeckRepository,
  InMemoryUserRepository,
  InMemoryStatsRepository,
} from "./helpers/inMemoryRepositories";
import {
  makeNewCard,
  makeDueCard,
  makeDeck,
  makeUser,
  makeDailyStats,
} from "./helpers/factories";

function makeService() {
  const cardRepo = new InMemoryCardRepository();
  const deckRepo = new InMemoryDeckRepository();
  const userRepo = new InMemoryUserRepository();
  const statsRepo = new InMemoryStatsRepository(deckRepo);
  const service = new LearnService(cardRepo, deckRepo, userRepo, statsRepo);
  return { service, cardRepo, deckRepo, userRepo, statsRepo };
}

// ---------------------------------------------------------------------------
// Budget helpers
// ---------------------------------------------------------------------------

/**
 * These replace the tests for `applyDailyLimit`, which clipped physical new
 * cards and also initialised `newCardsRemaining` / `dueCardsRemaining`. The
 * latter was dead: `_computeRemainingFromItems` recomputes both from the
 * assembled queue immediately afterwards, so the old assertions pinned a value
 * nothing ever read.
 */
describe("remainingNewItemBudget", () => {
  it("gives the whole limit when nothing has been started today", () => {
    expect(remainingNewItemBudget(null, 10)).toBe(10);
  });

  it("counts cards completed today against the budget", () => {
    const stats = makeDailyStats({ completedNewToday: 4 });
    expect(remainingNewItemBudget(stats, 10)).toBe(6);
  });

  it("counts cards still half-learned against the budget", () => {
    // Material taken on today is spent whether or not it was finished.
    const stats = makeDailyStats({ inProgressNewCards: 3 });
    expect(remainingNewItemBudget(stats, 10)).toBe(7);
  });

  it("counts both together", () => {
    const stats = makeDailyStats({
      completedNewToday: 4,
      inProgressNewCards: 3,
    });
    expect(remainingNewItemBudget(stats, 10)).toBe(3);
  });

  it("returns zero rather than a negative budget", () => {
    const stats = makeDailyStats({ completedNewToday: 12 });
    expect(remainingNewItemBudget(stats, 10)).toBe(0);
  });
});

describe("takeWithinLimit", () => {
  it("returns everything when no limit is set", () => {
    // An unset review limit must keep behaving as it always did.
    expect(takeWithinLimit([1, 2, 3], undefined)).toEqual([1, 2, 3]);
  });

  it("clips to the limit", () => {
    expect(takeWithinLimit([1, 2, 3], 2)).toEqual([1, 2]);
  });

  it("distinguishes a limit of zero from no limit", () => {
    expect(takeWithinLimit([1, 2, 3], 0)).toEqual([]);
  });

  it("returns everything when the limit exceeds the list", () => {
    expect(takeWithinLimit([1, 2], 9)).toEqual([1, 2]);
  });
});

describe("allocateNewItemBudget", () => {
  const cards = (n: number) =>
    Array.from({ length: n }, (_, i) => makeNewCard(`n${i}`));

  it("spends one item per card in a one-directional deck", () => {
    const got = allocateNewItemBudget({
      newCards: cards(5),
      dueCardsWithNewReverse: [],
      budget: 3,
      bidirectional: false,
    });
    expect(got.newCards).toHaveLength(3);
    expect(got.reverseOfDue).toEqual([]);
  });

  it("spends two items per card in a bidirectional deck", () => {
    const got = allocateNewItemBudget({
      newCards: cards(5),
      dueCardsWithNewReverse: [],
      budget: 4,
      bidirectional: true,
    });
    expect(got.newCards).toHaveLength(2);
  });

  it("serves new cards whole rather than splitting one across days", () => {
    // An odd budget leaves a slot unused instead of introducing a forward side
    // without its reverse.
    const got = allocateNewItemBudget({
      newCards: cards(5),
      dueCardsWithNewReverse: [],
      budget: 5,
      bidirectional: true,
    });
    expect(got.newCards).toHaveLength(2);
  });

  it("gives the leftover slots to reverse sides of due cards", () => {
    const got = allocateNewItemBudget({
      newCards: cards(1),
      dueCardsWithNewReverse: cards(4),
      budget: 5,
      bidirectional: true,
    });
    // 1 new card costs 2, leaving 3 slots for reverse sides.
    expect(got.newCards).toHaveLength(1);
    expect(got.reverseOfDue).toHaveLength(3);
  });

  it("prefers new cards over reverse sides of cards already known", () => {
    const got = allocateNewItemBudget({
      newCards: cards(3),
      dueCardsWithNewReverse: cards(10),
      budget: 4,
      bidirectional: true,
    });
    expect(got.newCards).toHaveLength(2);
    expect(got.reverseOfDue).toHaveLength(0);
  });

  it("ignores reverse sides entirely in a one-directional deck", () => {
    const got = allocateNewItemBudget({
      newCards: [],
      dueCardsWithNewReverse: cards(4),
      budget: 10,
      bidirectional: false,
    });
    expect(got.reverseOfDue).toEqual([]);
  });

  it("serves nothing on an exhausted budget", () => {
    const got = allocateNewItemBudget({
      newCards: cards(5),
      dueCardsWithNewReverse: cards(5),
      budget: 0,
      bidirectional: true,
    });
    expect(got.newCards).toEqual([]);
    expect(got.reverseOfDue).toEqual([]);
  });
});

describe("initialDailyStats", () => {
  it("carries today's completed counters forward", () => {
    const stats = makeDailyStats({
      completedNewToday: 3,
      completedDueToday: 7,
    });
    const got = initialDailyStats(stats);
    expect(got.completedNewToday).toBe(3);
    expect(got.completedDueToday).toBe(7);
  });

  it("starts a fresh day at zero", () => {
    const got = initialDailyStats(null);
    expect(got.completedNewToday).toBe(0);
    expect(got.completedDueToday).toBe(0);
  });

  it("copies rather than aliases the stats it was given", () => {
    const stats = makeDailyStats({ completedNewToday: 3 });
    const got = initialDailyStats(stats);
    got.completedNewToday = 99;
    expect(stats.completedNewToday).toBe(3);
  });
});


// ---------------------------------------------------------------------------
// _interleaveItems
// ---------------------------------------------------------------------------

describe("interleaveItems", () => {
  let service: LearnService;

  beforeEach(() => {
    ({ service } = makeService());
  });

  const fwd = (id: string) => ({
    card: makeNewCard(id),
    direction: "forward" as const,
  });
  const rev = (id: string) => ({
    card: makeNewCard(id),
    direction: "reverse" as const,
  });

  it("alternates forward and reverse", () => {
    const result = interleaveItems(
      [fwd("a"), fwd("b")],
      [rev("a"), rev("b")]
    );
    expect(result.map((i) => i.direction)).toEqual([
      "forward",
      "reverse",
      "forward",
      "reverse",
    ]);
  });

  it("handles unequal lengths (more forward)", () => {
    const result = interleaveItems(
      [fwd("a"), fwd("b"), fwd("c")],
      [rev("a")]
    );
    expect(result).toHaveLength(4);
    expect(result[0].direction).toBe("forward");
    expect(result[1].direction).toBe("reverse");
    expect(result[2].direction).toBe("forward");
    expect(result[3].direction).toBe("forward");
  });

  it("handles unequal lengths (more reverse)", () => {
    const result = interleaveItems(
      [fwd("a")],
      [rev("a"), rev("b"), rev("c")]
    );
    expect(result).toHaveLength(4);
    expect(result[0].direction).toBe("forward");
    expect(result[1].direction).toBe("reverse");
    expect(result[2].direction).toBe("reverse");
    expect(result[3].direction).toBe("reverse");
  });

  it("returns empty for two empty arrays", () => {
    const result = interleaveItems([], []);
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// startSession (in-memory repos)
// ---------------------------------------------------------------------------

describe("startSession (in-memory)", () => {
  const USER_ID = "user-1";
  const DECK_ID = "deck-1";

  it("returns forward-only items in non-bidirectional mode", async () => {
    const { service, cardRepo, deckRepo, userRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [
      makeNewCard("n1"),
      makeNewCard("n2"),
      makeDueCard("d1"),
    ]);

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(result.items.every((i) => i.direction === "forward")).toBe(true);
    expect(result.items).toHaveLength(3);
  });

  it("due cards appear before new cards in forward-only mode", async () => {
    const { service, cardRepo, deckRepo, userRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [
      makeNewCard("n1"),
      makeDueCard("d1"),
    ]);

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(result.items[0].card.id).toBe("d1");
    expect(result.items[1].card.id).toBe("n1");
  });

  it("returns interleaved forward and reverse items in bidirectional mode", async () => {
    const { service, cardRepo, deckRepo, userRepo } = makeService();
    deckRepo.seed(
      USER_ID,
      DECK_ID,
      makeDeck({
        id: DECK_ID,
        settings: { shuffleNewCards: false, bidirectional: true },
      })
    );
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [makeNewCard("n1"), makeNewCard("n2")]);

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    const directions = result.items.map((i) => i.direction);
    expect(directions).toContain("forward");
    expect(directions).toContain("reverse");
    // 2 new cards → 2 forward + 2 reverse = 4 items interleaved
    expect(result.items).toHaveLength(4);
  });

  it("throws when deck not found", async () => {
    const { service } = makeService();
    await expect(
      service.startSession({ userId: USER_ID, deckId: "no-such-deck" })
    ).rejects.toThrow("Deck not found");
  });

  it("resets stats when lastUpdatedStats is from a previous day", async () => {
    const { service, cardRepo, deckRepo, userRepo, statsRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [makeNewCard("n1")]);

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await statsRepo.setDeckDailyStats(
      USER_ID,
      DECK_ID,
      makeDailyStats({ completedNewToday: 5, completedDueToday: 3, lastUpdatedStats: yesterday })
    );

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(result.dailyStats.completedNewToday).toBe(0);
    expect(result.dailyStats.completedDueToday).toBe(0);
  });

  it("preserves stats when lastUpdatedStats is today", async () => {
    const { service, cardRepo, deckRepo, userRepo, statsRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [makeNewCard("n1")]);

    await statsRepo.setDeckDailyStats(
      USER_ID,
      DECK_ID,
      makeDailyStats({ completedNewToday: 3, completedDueToday: 2, lastUpdatedStats: new Date() })
    );

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(result.dailyStats.completedNewToday).toBe(3);
    expect(result.dailyStats.completedDueToday).toBe(2);
  });

  it("persists daily stats after session", async () => {
    const { service, cardRepo, deckRepo, userRepo, statsRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [makeNewCard("n1"), makeDueCard("d1")]);

    await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    const saved = await statsRepo.getDeckDailyStats(USER_ID, DECK_ID);
    expect(saved).not.toBeNull();
    expect(saved!.newCardsRemaining).toBe(1);
    expect(saved!.dueCardsRemaining).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// startSession — counter reconciliation (buckets must match the built queue)
// ---------------------------------------------------------------------------

describe("startSession — counter reconciliation", () => {
  const USER_ID = "user-1";
  const DECK_ID = "deck-1";

  const bucketSum = (s: {
    newCardsRemaining: number;
    dueCardsRemaining: number;
    inProgressNewCards: number;
    inProgressDueCards: number;
  }) =>
    s.newCardsRemaining +
    s.dueCardsRemaining +
    s.inProgressNewCards +
    s.inProgressDueCards;

  it("fresh session: remaining+inProgress buckets sum to items.length", async () => {
    const { service, cardRepo, deckRepo, userRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [
      makeNewCard("n1"),
      makeNewCard("n2"),
      makeDueCard("d1"),
      makeDueCard("d2"),
    ]);

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(bucketSum(result.dailyStats)).toBe(result.items.length);
    expect(result.dailyStats.newCardsRemaining).toBe(2);
    expect(result.dailyStats.dueCardsRemaining).toBe(2);
  });

  it("resume: drops orphaned inProgressDueCards and preserves completed", async () => {
    const { service, cardRepo, deckRepo, userRepo, statsRepo } = makeService();
    deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    // Queue holds only a new + a due card — no in-progress-due card is fetchable.
    cardRepo.seed(USER_ID, DECK_ID, [makeNewCard("n1"), makeDueCard("d1")]);

    // Stored stats from an earlier sitting today: 2 cards answered "Wrong" earlier were
    // rescheduled into the future and are no longer in the queue.
    await statsRepo.setDeckDailyStats(
      USER_ID,
      DECK_ID,
      makeDailyStats({
        inProgressDueCards: 2,
        completedNewToday: 1,
        completedDueToday: 3,
        lastUpdatedStats: new Date(),
      })
    );

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(result.dailyStats.inProgressDueCards).toBe(0);
    expect(bucketSum(result.dailyStats)).toBe(result.items.length);
    expect(result.dailyStats.completedNewToday).toBe(1);
    expect(result.dailyStats.completedDueToday).toBe(3);
  });

  it("bidirectional: counts the reverse-new side of due cards", async () => {
    const { service, cardRepo, deckRepo, userRepo } = makeService();
    deckRepo.seed(
      USER_ID,
      DECK_ID,
      makeDeck({
        id: DECK_ID,
        settings: { shuffleNewCards: false, bidirectional: true },
      })
    );
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    // A single due card → forward (due) + reverse (new) once reverse fields are inited.
    cardRepo.seed(USER_ID, DECK_ID, [makeDueCard("d1")]);

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    expect(result.items).toHaveLength(2);
    expect(bucketSum(result.dailyStats)).toBe(result.items.length);
    // Reverse-new item is counted (previously undercounted to 0).
    expect(result.dailyStats.newCardsRemaining).toBe(1);
    expect(result.dailyStats.dueCardsRemaining).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Daily budgets
// ---------------------------------------------------------------------------

/**
 * A session has two budgets: how many *new* items it may introduce and how many
 * *review* items it may serve. Neither was enforced correctly.
 *
 * `dueCardsNumPerDay` existed in the deck settings schema and was read by
 * nothing at all, so a user returning after a break got their whole backlog in
 * one sitting with no way to pace it.
 *
 * The new-item budget was applied to forward new cards only, before the
 * bidirectional branch ran. The reverse sides of due cards were appended
 * afterwards, uncapped - so enabling bidirectional on an established deck
 * injected one brand-new item per due card in a single session.
 */
describe("startSession — daily budgets", () => {
  const USER_ID = "user-1";
  const DECK_ID = "deck-1";

  /** Items in the built session that are still unseen in their direction. */
  function newItemCount(items: { card: Card; direction: string }[]): number {
    return items.filter((i) => {
      const fl = i.direction === "reverse" ? i.card.firstLearnReverse : i.card.firstLearn;
      return fl?.isNew ?? true;
    }).length;
  }

  /** Items in the built session that are reviews rather than new material. */
  function reviewItemCount(items: { card: Card; direction: string }[]): number {
    return items.length - newItemCount(items);
  }

  describe("review budget (dueCardsNumPerDay)", () => {
    it("clips due cards to the configured limit", async () => {
      const { service, cardRepo, deckRepo, userRepo } = makeService();
      deckRepo.seed(
        USER_ID,
        DECK_ID,
        makeDeck({
          id: DECK_ID,
          settings: {
            shuffleNewCards: false,
            bidirectional: false,
            dueCardsNumPerDay: 2,
          },
        })
      );
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [
        makeDueCard("d1"),
        makeDueCard("d2"),
        makeDueCard("d3"),
        makeDueCard("d4"),
        makeDueCard("d5"),
      ]);

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      expect(reviewItemCount(result.items)).toBe(2);
    });

    it("serves the whole backlog when no limit is configured", async () => {
      // Default stays unlimited so existing decks keep behaving as before.
      const { service, cardRepo, deckRepo, userRepo } = makeService();
      deckRepo.seed(USER_ID, DECK_ID, makeDeck({ id: DECK_ID }));
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [
        makeDueCard("d1"),
        makeDueCard("d2"),
        makeDueCard("d3"),
      ]);

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      expect(reviewItemCount(result.items)).toBe(3);
    });

    it("does not spend the review budget on new cards", async () => {
      const { service, cardRepo, deckRepo, userRepo } = makeService();
      deckRepo.seed(
        USER_ID,
        DECK_ID,
        makeDeck({
          id: DECK_ID,
          settings: {
            shuffleNewCards: false,
            bidirectional: false,
            dueCardsNumPerDay: 1,
            newCardsNumPerDay: 2,
          },
        })
      );
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [
        makeDueCard("d1"),
        makeDueCard("d2"),
        makeNewCard("n1"),
        makeNewCard("n2"),
        makeNewCard("n3"),
      ]);

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      expect(reviewItemCount(result.items)).toBe(1);
      expect(newItemCount(result.items)).toBe(2);
    });

    it("reports the clipped review count in dailyStats", async () => {
      const { service, cardRepo, deckRepo, userRepo } = makeService();
      deckRepo.seed(
        USER_ID,
        DECK_ID,
        makeDeck({
          id: DECK_ID,
          settings: {
            shuffleNewCards: false,
            bidirectional: false,
            dueCardsNumPerDay: 2,
          },
        })
      );
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [
        makeDueCard("d1"),
        makeDueCard("d2"),
        makeDueCard("d3"),
      ]);

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      // The counter invariant must still hold against the clipped queue.
      const { newCardsRemaining, dueCardsRemaining, inProgressNewCards, inProgressDueCards } =
        result.dailyStats;
      expect(
        newCardsRemaining + dueCardsRemaining + inProgressNewCards + inProgressDueCards
      ).toBe(result.items.length);
      expect(dueCardsRemaining).toBe(2);
    });
  });

  describe("new-item budget covers both directions", () => {
    it("caps the reverse sides of due cards", async () => {
      // The symptom users saw: turning bidirectional on for an established deck
      // produced one new reverse item per due card, all at once.
      const { service, cardRepo, deckRepo, userRepo } = makeService();
      deckRepo.seed(
        USER_ID,
        DECK_ID,
        makeDeck({
          id: DECK_ID,
          settings: {
            shuffleNewCards: false,
            bidirectional: true,
            newCardsNumPerDay: 2,
          },
        })
      );
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [
        makeDueCard("d1"),
        makeDueCard("d2"),
        makeDueCard("d3"),
        makeDueCard("d4"),
        makeDueCard("d5"),
      ]);

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      expect(newItemCount(result.items)).toBe(2);
    });

    it("shares one budget between forward and reverse new items", async () => {
      const { service, cardRepo, deckRepo, userRepo } = makeService();
      deckRepo.seed(
        USER_ID,
        DECK_ID,
        makeDeck({
          id: DECK_ID,
          settings: {
            shuffleNewCards: false,
            bidirectional: true,
            newCardsNumPerDay: 4,
          },
        })
      );
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [
        makeNewCard("n1"),
        makeNewCard("n2"),
        makeNewCard("n3"),
      ]);

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      // 4 item slots = 2 physical cards, each contributing forward + reverse.
      expect(newItemCount(result.items)).toBe(4);
    });

    it("leaves no new items when the day's budget is already spent", async () => {
      const { service, cardRepo, deckRepo, userRepo, statsRepo } = makeService();
      deckRepo.seed(
        USER_ID,
        DECK_ID,
        makeDeck({
          id: DECK_ID,
          settings: {
            shuffleNewCards: false,
            bidirectional: true,
            newCardsNumPerDay: 2,
          },
        })
      );
      userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
      cardRepo.seed(USER_ID, DECK_ID, [makeDueCard("d1"), makeDueCard("d2")]);
      await statsRepo.setDeckDailyStats(
        USER_ID,
        DECK_ID,
        makeDailyStats({ completedNewToday: 2, lastUpdatedStats: new Date() })
      );

      const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

      expect(newItemCount(result.items)).toBe(0);
    });
  });

  it("never serves the same card twice in one direction", async () => {
    const { service, cardRepo, deckRepo, userRepo } = makeService();
    deckRepo.seed(
      USER_ID,
      DECK_ID,
      makeDeck({
        id: DECK_ID,
        settings: { shuffleNewCards: false, bidirectional: true },
      })
    );
    userRepo.seed(USER_ID, makeUser({ id: USER_ID }));
    cardRepo.seed(USER_ID, DECK_ID, [makeDueCard("d1"), makeNewCard("n1")]);

    const result = await service.startSession({ userId: USER_ID, deckId: DECK_ID });

    const keys = result.items.map((i) => `${i.card.id}:${i.direction}`);
    expect([...new Set(keys)]).toHaveLength(keys.length);
  });
});
