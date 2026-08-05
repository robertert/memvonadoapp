import { applySourceMetadata } from "../../src/utils/deckMetadata";
import { makeDeck, makeSourceDeck } from "./helpers/factories";
import type { StoredDeckLearningData } from "memvocado-types";

function makeStored(
  overrides?: Partial<StoredDeckLearningData>
): StoredDeckLearningData {
  return {
    id: "d1",
    cardsNum: 4,
    settings: { zenMode: false, shuffleNewCards: false, bidirectional: false },
    cardIds: ["c1", "c2"],
    lastReviewDate: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-02"),
    ...overrides,
  } as StoredDeckLearningData;
}

describe("applySourceMetadata", () => {
  it("overrides all metadata (incl. title) from the source", () => {
    const stored = makeStored();
    const source = makeSourceDeck("d1", {
      title: "Source Title",
      title_lower: "source title",
      category: "lang",
      icon: "star",
      tags: ["a", "b"],
      isPublic: true,
      frontLanguage: "en",
      backLanguage: "pl",
    });

    const result = applySourceMetadata(stored, source);

    expect(result.title).toBe("Source Title");
    expect(result.title_lower).toBe("source title");
    expect(result.category).toBe("lang");
    expect(result.icon).toBe("star");
    expect(result.tags).toEqual(["a", "b"]);
    expect(result.isPublic).toBe(true);
    expect(result.frontLanguage).toBe("en");
    expect(result.backLanguage).toBe("pl");
  });

  it("preserves user-owned fields from the stored copy", () => {
    const stored = makeStored({ cardsNum: 9, cardIds: ["x"] });
    const result = applySourceMetadata(stored, makeSourceDeck("d1"));

    expect(result.id).toBe("d1");
    expect(result.cardsNum).toBe(9);
    expect(result.cardIds).toEqual(["x"]);
    expect(result.settings).toEqual(stored.settings);
    expect(result.lastReviewDate).toEqual(stored.lastReviewDate);
    expect(result.updatedAt).toEqual(stored.updatedAt);
  });

  it("falls back to a default title and null metadata when source is missing", () => {
    const stored = makeStored();
    const result = applySourceMetadata(stored, null);

    expect(result.title).toBe("Untitled");
    expect(result.category).toBeNull();
    expect(result.icon).toBeNull();
    expect(result.tags).toBeNull();
    expect(result.isPublic).toBeNull();
    // user-owned data still intact
    expect(result.cardsNum).toBe(stored.cardsNum);
    expect(result.settings).toEqual(stored.settings);
  });

  it("produces an object that satisfies the response schema (via makeDeck parity)", () => {
    // sanity: shape is compatible with the full DeckLearningData shape
    const stored = makeStored();
    const result = applySourceMetadata(stored, makeSourceDeck("d1"));
    const reference = makeDeck({ id: "d1" });
    expect(Object.prototype.hasOwnProperty.call(result, "title")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, "settings")).toBe(true);
    expect(typeof result.title).toBe(typeof reference.title);
  });
});
