/**
 * Contract for CardRepository - the core read/write surface of the learning
 * flow. Covers the semantics a hand-written fake is most likely to get wrong:
 * requested-vs-storage ordering, merge-vs-replace writes, missing-document
 * handling, and whether bulk mutations actually mutate anything.
 */

import type { Card } from "memvocado-types";
import type { CardRepository } from "../../src/repositories/interfaces/CardRepository";
import { contractId, type MakeHarness } from "./harness";

export interface CardHarnessExtras {
  /** Create the user deck document the cards hang off. */
  seedUserDeck: (userId: string, deckId: string) => Promise<void>;
  /** Create a source deck with the given cards. */
  seedSourceDeck: (deckId: string, cards: Card[]) => Promise<void>;
}

/** FSRS state with an explicit due date; the rest is seed-level and irrelevant. */
export function makeContractAlgo(due: Date) {
  return {
    difficulty: 2.5,
    scheduled_days: 1,
    due,
    reps: 0,
    state: 0,
    stability: 0,
    elapsed_days: 0,
    lapses: 0,
  };
}

const PAST = new Date("2026-03-01T10:00:00Z");
const FUTURE = new Date("2099-01-01T10:00:00Z");

export function makeContractCard(id: string, over: Partial<Card> = {}): Card {
  return {
    id,
    cardData: { front: `front-${id}`, back: `back-${id}` },
    tags: [],
    firstLearn: {
      isNew: true,
      isFirst: true,
      due: new Date("2026-03-04T10:00:00Z"),
    },
    createdAt: new Date("2026-03-01T10:00:00Z"),
    // Every card in a user's deck copy must carry this: the shuffled branch of
    // getNewCards filters on it with an inequality, and Firestore skips
    // documents that lack the field. A fixed value keeps the shuffled cases
    // deterministic; pass your own through `over` when order matters.
    randomSort: 0.5,
    ...over,
  } as Card;
}

/**
 * A card as it is stored by the paths that predate `randomSort`, or by any path
 * that forgets to set it. Deleting the key matters: leaving it `undefined` is
 * rejected by firebase-admin instead of being stored as absent.
 */
export function makeCardWithoutRandomSort(
  id: string,
  over: Partial<Card> = {}
): Card {
  const card = makeContractCard(id, over);
  delete (card as { randomSort?: number }).randomSort;
  return card;
}

export function describeCardRepositoryContract(
  label: string,
  makeHarness: MakeHarness<CardRepository, CardHarnessExtras>
): void {
  describe(`CardRepository contract (${label})`, () => {
    let repo: CardRepository;
    let extras: CardHarnessExtras;
    let cleanup: (() => Promise<void>) | undefined;

    let userId: string;
    let deckId: string;

    beforeEach(async () => {
      ({ repo, extras, cleanup } = await makeHarness());
      userId = contractId("user");
      deckId = contractId("deck");
      await extras.seedUserDeck(userId, deckId);
    });

    afterEach(async () => {
      await cleanup?.();
    });

    const write = (...cards: Card[]) =>
      Promise.all(cards.map((c) => repo.setCard(userId, deckId, c)));

    describe("setCard / getCard", () => {
      it("round-trips a card", async () => {
        await write(makeContractCard("c1"));

        const read = await repo.getCard(userId, deckId, "c1");
        expect(read).toMatchObject({
          id: "c1",
          cardData: { front: "front-c1", back: "back-c1" },
        });
      });

      it("returns null for a card that was never written", async () => {
        await expect(
          repo.getCard(userId, deckId, "nope")
        ).resolves.toBeNull();
      });

      it("returns null for a card in another user's deck", async () => {
        await write(makeContractCard("c1"));
        const other = contractId("user");
        await extras.seedUserDeck(other, deckId);

        await expect(repo.getCard(other, deckId, "c1")).resolves.toBeNull();
      });

      it("overwrites the fields it is given on a second write", async () => {
        await write(makeContractCard("c1"));
        await write(
          makeContractCard("c1", {
            cardData: { front: "updated", back: "updated-back" },
          })
        );

        const read = await repo.getCard(userId, deckId, "c1");
        expect(read?.cardData).toEqual({
          front: "updated",
          back: "updated-back",
        });
      });

      it("does not create duplicates when the same id is written twice", async () => {
        await write(makeContractCard("c1"));
        await write(makeContractCard("c1", { tags: ["x"] }));

        const all = await repo.getAllUserCards(userId, deckId);
        expect(all.filter((c) => c.id === "c1")).toHaveLength(1);
      });
    });

    describe("getAllUserCards", () => {
      it("returns an empty array for a deck with no cards", async () => {
        await expect(repo.getAllUserCards(userId, deckId)).resolves.toEqual([]);
      });

      it("returns every card written to the deck", async () => {
        await write(
          makeContractCard("c1"),
          makeContractCard("c2"),
          makeContractCard("c3")
        );

        const all = await repo.getAllUserCards(userId, deckId);
        expect(all.map((c) => c.id).sort()).toEqual(["c1", "c2", "c3"]);
      });

      it("does not return cards from a different deck", async () => {
        const other = contractId("deck");
        await extras.seedUserDeck(userId, other);
        await write(makeContractCard("c1"));
        await repo.setCard(userId, other, makeContractCard("c9"));

        const all = await repo.getAllUserCards(userId, deckId);
        expect(all.map((c) => c.id)).toEqual(["c1"]);
      });
    });

    describe("getCardsByIds", () => {
      it("returns an empty array for an empty id list", async () => {
        await write(makeContractCard("c1"));
        await expect(repo.getCardsByIds(userId, deckId, [])).resolves.toEqual(
          []
        );
      });

      it("returns the cards in the order they were requested", async () => {
        // The interface promises request order; returning storage order would
        // silently reshuffle a study session.
        await write(
          makeContractCard("c1"),
          makeContractCard("c2"),
          makeContractCard("c3")
        );

        const got = await repo.getCardsByIds(userId, deckId, [
          "c3",
          "c1",
          "c2",
        ]);
        expect(got.map((c) => c.id)).toEqual(["c3", "c1", "c2"]);
      });

      it("skips ids that do not exist rather than returning holes", async () => {
        await write(makeContractCard("c1"), makeContractCard("c2"));

        const got = await repo.getCardsByIds(userId, deckId, [
          "c1",
          "missing",
          "c2",
        ]);
        expect(got.map((c) => c.id)).toEqual(["c1", "c2"]);
      });

      it("returns an empty array when none of the ids exist", async () => {
        await write(makeContractCard("c1"));
        await expect(
          repo.getCardsByIds(userId, deckId, ["x", "y"])
        ).resolves.toEqual([]);
      });
    });

    describe("getNewCards", () => {
      it("returns only cards still marked new", async () => {
        await write(
          makeContractCard("new1"),
          makeContractCard("seen", {
            firstLearn: {
              isNew: false,
              isFirst: true,
              due: new Date("2026-03-04T10:00:00Z"),
            },
          })
        );

        const got = await repo.getNewCards(userId, deckId, {
          effectiveLimit: 10,
          shuffleNewCards: false,
        });
        expect(got.map((c) => c.id)).toEqual(["new1"]);
      });

      it("respects effectiveLimit", async () => {
        await write(
          makeContractCard("c1"),
          makeContractCard("c2"),
          makeContractCard("c3")
        );

        const got = await repo.getNewCards(userId, deckId, {
          effectiveLimit: 2,
          shuffleNewCards: false,
        });
        expect(got).toHaveLength(2);
      });

      it("returns nothing when the limit is zero", async () => {
        await write(makeContractCard("c1"));

        const got = await repo.getNewCards(userId, deckId, {
          effectiveLimit: 0,
          shuffleNewCards: false,
        });
        expect(got).toEqual([]);
      });

      it("serves the oldest cards first", async () => {
        // The unshuffled branch promises createdAt order, and the limit makes
        // that promise load-bearing: storage order would serve an arbitrary
        // slice of the deck instead of the oldest cards.
        await write(
          makeContractCard("third", { createdAt: new Date("2026-03-03") }),
          makeContractCard("first", { createdAt: new Date("2026-03-01") }),
          makeContractCard("second", { createdAt: new Date("2026-03-02") })
        );

        const got = await repo.getNewCards(userId, deckId, {
          effectiveLimit: 2,
          shuffleNewCards: false,
        });
        expect(got.map((c) => c.id)).toEqual(["first", "second"]);
      });
    });

    // ── The shuffled branch ──────────────────────────────────────────────
    //
    // getNewCards picks a random seed and walks `randomSort` from there,
    // wrapping around. That makes the field load-bearing for *visibility*, not
    // just for order: Firestore's inequality filter and orderBy both skip a
    // document that has no `randomSort` at all, so such a card never reaches a
    // shuffled session. Nothing exercised this branch before, and the in-memory
    // fake ignored `shuffleNewCards` outright, which is why a creation path
    // that forgot the field could stay broken without a single red test.

    describe("getNewCards (shuffled)", () => {
      const shuffled = (effectiveLimit: number) =>
        repo.getNewCards(userId, deckId, {
          effectiveLimit,
          shuffleNewCards: true,
        });

      it("can serve every new card in the deck", async () => {
        // Compares sets, not order: the order is random by design, and
        // asserting one would make this test flaky.
        await write(
          makeContractCard("a", { randomSort: 0.1 }),
          makeContractCard("b", { randomSort: 0.5 }),
          makeContractCard("c", { randomSort: 0.9 })
        );

        const got = await shuffled(10);
        expect(got.map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
      });

      it("respects effectiveLimit", async () => {
        await write(
          makeContractCard("a", { randomSort: 0.1 }),
          makeContractCard("b", { randomSort: 0.5 }),
          makeContractCard("c", { randomSort: 0.9 })
        );

        await expect(shuffled(2)).resolves.toHaveLength(2);
      });

      it("returns nothing when the limit is zero", async () => {
        await write(makeContractCard("a", { randomSort: 0.1 }));

        await expect(shuffled(0)).resolves.toEqual([]);
      });

      it("returns only cards still marked new", async () => {
        await write(
          makeContractCard("new1", { randomSort: 0.1 }),
          makeContractCard("seen", {
            randomSort: 0.9,
            firstLearn: { isNew: false, isFirst: true, due: PAST },
          })
        );

        const got = await shuffled(10);
        expect(got.map((c) => c.id)).toEqual(["new1"]);
      });

      it("wraps around the seed to fill the limit", async () => {
        // Two queries back this branch: one from the seed upwards, one from
        // zero up to the seed. Dropping the second would make the expected
        // count depend on where the seed happened to land, so running the whole
        // pool repeatedly is what pins the wrap-around down.
        await write(
          ...Array.from({ length: 6 }, (_, i) =>
            makeContractCard(`c${i}`, { randomSort: i / 6 })
          )
        );

        for (let attempt = 0; attempt < 10; attempt++) {
          await expect(shuffled(6)).resolves.toHaveLength(6);
        }
      });

      it("does not serve a card stored without randomSort", async () => {
        // Documents the hazard rather than hiding it. Every write path into a
        // user's deck copy has to set the field (see parseNewUserCard), and
        // existing data is repaired by scripts/backfill-random-sort.js. If this
        // branch is ever made self-healing, change this case deliberately.
        await write(
          makeContractCard("visible", { randomSort: 0.5 }),
          makeCardWithoutRandomSort("invisible")
        );

        const got = await shuffled(10);
        expect(got.map((c) => c.id)).toEqual(["visible"]);
      });
    });

    // ── Which cards a study session is served ────────────────────────────
    //
    // getDueCards, getDueReverseCards and initReverseFields decide the entire
    // content of a learning session, and none of them was covered here before.
    // That gap let the in-memory fake and Firestore drift apart: the fake
    // deduplicated getDueReverseCards and the real implementation did not, so
    // every LearnService test passed while bidirectional sessions served the
    // same card twice in production.

    describe("getDueCards", () => {
      it("does not return a card that has never been seen", async () => {
        // A new card has no cardAlgo at all; it belongs to getNewCards.
        await write(
          makeContractCard("fresh", { firstLearn: { isNew: true } })
        );

        await expect(repo.getDueCards(userId, deckId)).resolves.toEqual([]);
      });

      it("returns a card still in its first-learn phase", async () => {
        await write(
          makeContractCard("learning", {
            firstLearn: { isNew: false, isFirst: true, due: PAST },
          })
        );

        const got = await repo.getDueCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["learning"]);
      });

      it("returns a first-learn card even when its step has not elapsed", async () => {
        // Documents current, intended behaviour: the 2/5/10-minute learning
        // steps are not enforced across sessions, so re-entering lets the user
        // finish a card they already started. Change this only deliberately.
        await write(
          makeContractCard("waiting", {
            firstLearn: { isNew: false, isFirst: true, due: FUTURE },
          })
        );

        const got = await repo.getDueCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["waiting"]);
      });

      it("returns a graduated card whose review date has passed", async () => {
        await write(
          makeContractCard("ripe", {
            firstLearn: { isNew: false, isFirst: false },
            cardAlgo: makeContractAlgo(PAST),
          })
        );

        const got = await repo.getDueCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["ripe"]);
      });

      it("does not return a graduated card scheduled for the future", async () => {
        await write(
          makeContractCard("later", {
            firstLearn: { isNew: false, isFirst: false },
            cardAlgo: makeContractAlgo(FUTURE),
          })
        );

        await expect(repo.getDueCards(userId, deckId)).resolves.toEqual([]);
      });

      it("returns a card matching both due rules exactly once", async () => {
        // In the first-learn phase only firstLearn.due advances, so cardAlgo.due
        // can sit in the past at the same time. Such a card satisfies the
        // first-learn rule and the FSRS rule simultaneously.
        await write(
          makeContractCard("both", {
            firstLearn: { isNew: false, isFirst: true, due: FUTURE },
            cardAlgo: makeContractAlgo(PAST),
          })
        );

        const got = await repo.getDueCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["both"]);
      });
    });

    describe("getDueReverseCards", () => {
      it("does not return a reverse side that has never been seen", async () => {
        await write(
          makeContractCard("fresh", {
            firstLearn: { isNew: false, isFirst: false },
            cardAlgo: makeContractAlgo(PAST),
            firstLearnReverse: { isNew: true },
            cardAlgoReverse: makeContractAlgo(PAST),
          })
        );

        await expect(repo.getDueReverseCards(userId, deckId)).resolves.toEqual(
          []
        );
      });

      it("returns a reverse side still in its first-learn phase", async () => {
        await write(
          makeContractCard("learning", {
            firstLearnReverse: { isNew: false, isFirst: true, due: PAST },
          })
        );

        const got = await repo.getDueReverseCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["learning"]);
      });

      it("returns a graduated reverse side whose review date has passed", async () => {
        await write(
          makeContractCard("ripe", {
            firstLearnReverse: { isNew: false, isFirst: false },
            cardAlgoReverse: makeContractAlgo(PAST),
          })
        );

        const got = await repo.getDueReverseCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["ripe"]);
      });

      it("does not return a graduated reverse side scheduled for the future", async () => {
        await write(
          makeContractCard("later", {
            firstLearnReverse: { isNew: false, isFirst: false },
            cardAlgoReverse: makeContractAlgo(FUTURE),
          })
        );

        await expect(repo.getDueReverseCards(userId, deckId)).resolves.toEqual(
          []
        );
      });

      it("returns a reverse side matching both due rules exactly once", async () => {
        // This is the shape every reverse card takes after its first answer.
        // initReverseFields seeds cardAlgoReverse.due to "now", and answering a
        // reverse card in the first-learn phase advances only
        // firstLearnReverse.due - so the seeded date is already in the past
        // while the card is also a first-learn card. Without deduplication the
        // session serves it twice and the on-screen counter double-counts it.
        await write(
          makeContractCard("both", {
            firstLearnReverse: { isNew: false, isFirst: true, due: FUTURE },
            cardAlgoReverse: makeContractAlgo(PAST),
          })
        );

        const got = await repo.getDueReverseCards(userId, deckId);
        expect(got.map((c) => c.id)).toEqual(["both"]);
      });

      it("never returns the same card twice across a mixed deck", async () => {
        await write(
          makeContractCard("plain-first", {
            firstLearnReverse: { isNew: false, isFirst: true, due: PAST },
          }),
          makeContractCard("plain-fsrs", {
            firstLearnReverse: { isNew: false, isFirst: false },
            cardAlgoReverse: makeContractAlgo(PAST),
          }),
          makeContractCard("overlapping", {
            firstLearnReverse: { isNew: false, isFirst: true, due: FUTURE },
            cardAlgoReverse: makeContractAlgo(PAST),
          })
        );

        const ids = (await repo.getDueReverseCards(userId, deckId)).map(
          (c) => c.id
        );
        expect([...new Set(ids)]).toHaveLength(ids.length);
      });
    });

    describe("initReverseFields", () => {
      it("seeds both reverse fields on a card that lacks them", async () => {
        await write(makeContractCard("c1"));
        const cards = await repo.getAllUserCards(userId, deckId);

        await repo.initReverseFields(userId, deckId, cards);

        const stored = await repo.getCard(userId, deckId, "c1");
        expect(stored?.firstLearnReverse).toMatchObject({ isNew: true });
        expect(stored?.cardAlgoReverse).toBeDefined();
      });

      it("leaves an existing reverse learning state untouched", async () => {
        // Re-running this on an in-progress card must not reset the user's
        // progress on the reverse side.
        await write(
          makeContractCard("c1", {
            firstLearnReverse: { isNew: false, isFirst: true, due: PAST },
            cardAlgoReverse: makeContractAlgo(FUTURE),
          })
        );
        const cards = await repo.getAllUserCards(userId, deckId);

        await repo.initReverseFields(userId, deckId, cards);

        const stored = await repo.getCard(userId, deckId, "c1");
        expect(stored?.firstLearnReverse).toMatchObject({
          isNew: false,
          isFirst: true,
        });
        expect(stored?.cardAlgoReverse?.due).toEqual(FUTURE);
      });

      it("is idempotent", async () => {
        await write(makeContractCard("c1"));

        const first = await repo.getAllUserCards(userId, deckId);
        await repo.initReverseFields(userId, deckId, first);
        const afterOnce = await repo.getCard(userId, deckId, "c1");

        const second = await repo.getAllUserCards(userId, deckId);
        await repo.initReverseFields(userId, deckId, second);
        const afterTwice = await repo.getCard(userId, deckId, "c1");

        expect(afterTwice?.firstLearnReverse).toEqual(
          afterOnce?.firstLearnReverse
        );
      });

      it("accepts an empty card list", async () => {
        await expect(
          repo.initReverseFields(userId, deckId, [])
        ).resolves.toBeUndefined();
      });
    });

    describe("updateUserCardIfExists", () => {
      it("rewrites content and tags of an existing card", async () => {
        await write(makeContractCard("c1"));

        await repo.updateUserCardIfExists(userId, deckId, "c1", {
          cardData: { front: "new", back: "newer" },
          tags: ["t"],
        });

        const read = await repo.getCard(userId, deckId, "c1");
        expect(read?.cardData).toMatchObject({ front: "new", back: "newer" });
        expect(read?.tags).toEqual(["t"]);
      });

      it("keeps the lowercase search keys in step with the content", async () => {
        // Duplicate detection and front/back search read these, so a write
        // path that forgets to refresh them silently breaks both.
        await write(makeContractCard("c1"));

        await repo.updateUserCardIfExists(userId, deckId, "c1", {
          cardData: { front: "  MiXeD  ", back: "CaSe" },
          tags: [],
        });

        const read = await repo.getCard(userId, deckId, "c1");
        expect(read?.cardData).toMatchObject({
          frontLower: "mixed",
          backLower: "case",
        });
      });

      it("is a silent no-op when the card does not exist", async () => {
        await expect(
          repo.updateUserCardIfExists(userId, deckId, "missing", {
            cardData: { front: "a", back: "b" },
            tags: [],
          })
        ).resolves.toBeUndefined();

        await expect(
          repo.getCard(userId, deckId, "missing")
        ).resolves.toBeNull();
      });
    });

    describe("bulkFlipCards", () => {
      it("swaps front and back for every card in the deck", async () => {
        await write(makeContractCard("c1"), makeContractCard("c2"));

        await repo.bulkFlipCards(userId, deckId);

        const all = await repo.getAllUserCards(userId, deckId);
        for (const card of all) {
          expect(card.cardData.front).toBe(`back-${card.id}`);
          expect(card.cardData.back).toBe(`front-${card.id}`);
        }
      });

      it("is reversible - flipping twice restores the original", async () => {
        await write(makeContractCard("c1"));

        await repo.bulkFlipCards(userId, deckId);
        await repo.bulkFlipCards(userId, deckId);

        const read = await repo.getCard(userId, deckId, "c1");
        expect(read?.cardData).toMatchObject({
          front: "front-c1",
          back: "back-c1",
        });
      });

      it("does nothing to an empty deck", async () => {
        await expect(
          repo.bulkFlipCards(userId, deckId)
        ).resolves.toBeUndefined();
      });
    });

    describe("source decks", () => {
      it("reads a single source card", async () => {
        const sourceId = contractId("src");
        await extras.seedSourceDeck(sourceId, [makeContractCard("s1")]);

        const read = await repo.getSourceDeckCard(sourceId, "s1");
        expect(read?.id).toBe("s1");
      });

      it("returns null for a source card that does not exist", async () => {
        const sourceId = contractId("src");
        await extras.seedSourceDeck(sourceId, [makeContractCard("s1")]);

        await expect(
          repo.getSourceDeckCard(sourceId, "nope")
        ).resolves.toBeNull();
      });

      it("returns an empty array for a source deck with no cards", async () => {
        const sourceId = contractId("src");
        await extras.seedSourceDeck(sourceId, []);

        await expect(repo.getAllSourceCards(sourceId)).resolves.toEqual([]);
      });

      it("reads every card in a source deck", async () => {
        const sourceId = contractId("src");
        await extras.seedSourceDeck(sourceId, [
          makeContractCard("s1"),
          makeContractCard("s2"),
        ]);

        const all = await repo.getAllSourceCards(sourceId);
        expect(all.map((c) => c.id).sort()).toEqual(["s1", "s2"]);
      });
    });
  });
}
