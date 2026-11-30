/**
 * Request-schema tests for the deck API.
 *
 * Migrated out of __tests__/integration/deckFunctions.test.ts. These rules are
 * enforced before any Firestore access, so exercising them through the emulator
 * bought nothing but wall-clock time.
 */

import {
  CreateDeckWithCardsRequestSchema,
  GetDeckDetailsRequestSchema,
  GetDeckCardsRequestSchema,
  GetPopularDecksRequestSchema,
  UpdateDeckSettingsRequestSchema,
  UpdateUserDeckSettingsRequestSchema,
  SyncDeckCardsRequestSchema,
  UpdateCardContentRequestSchema,
  StoredDeckLearningDataSchema,
} from "memvocado-types";

const validDeckData = { title: "My Deck", isPublic: false };
const validCard = { cardData: { front: "Q", back: "A" } };

describe("CreateDeckWithCardsRequestSchema", () => {
  it("accepts a deck with cards", () => {
    expect(
      CreateDeckWithCardsRequestSchema.safeParse({
        deckData: validDeckData,
        cards: [validCard],
      }).success
    ).toBe(true);
  });

  it("accepts an empty cards array", () => {
    expect(
      CreateDeckWithCardsRequestSchema.safeParse({
        deckData: validDeckData,
        cards: [],
      }).success
    ).toBe(true);
  });

  it("defaults icon and tags", () => {
    const parsed = CreateDeckWithCardsRequestSchema.safeParse({
      deckData: validDeckData,
      cards: [],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.deckData.icon).toBe("cards");
    expect(parsed.success && parsed.data.deckData.tags).toEqual([]);
  });

  it.each([
    ["deckData is missing", { cards: [] }],
    ["cards is missing", { deckData: validDeckData }],
    ["there is an unknown top-level key", {
      deckData: validDeckData,
      cards: [],
      nope: 1,
    }],
  ])("rejects when %s", (_label, payload) => {
    expect(CreateDeckWithCardsRequestSchema.safeParse(payload).success).toBe(
      false
    );
  });

  it.each([
    ["title is empty", { title: "", isPublic: false }],
    ["title is missing", { isPublic: false }],
    ["isPublic is missing", { title: "My Deck" }],
    ["isPublic is not a boolean", { title: "My Deck", isPublic: "yes" }],
    ["there is an unknown key", { ...validDeckData, nope: 1 }],
  ])("rejects deckData where %s", (_label, deckData) => {
    expect(
      CreateDeckWithCardsRequestSchema.safeParse({ deckData, cards: [] })
        .success
    ).toBe(false);
  });

  it.each([
    ["the card structure is invalid", { invalid: "structure" }],
    ["cardData is missing", { tags: [] }],
    ["back is missing", { cardData: { front: "Q" } }],
  ])("rejects a card where %s", (_label, card) => {
    expect(
      CreateDeckWithCardsRequestSchema.safeParse({
        deckData: validDeckData,
        cards: [card],
      }).success
    ).toBe(false);
  });

  it("accepts cards with empty front/back strings", () => {
    // The schema deliberately allows these; emptiness is a product decision
    // made further down, not a request-validation error.
    expect(
      CreateDeckWithCardsRequestSchema.safeParse({
        deckData: validDeckData,
        cards: [{ cardData: { front: "", back: "" } }],
      }).success
    ).toBe(true);
  });
});

describe("deckId-only request schemas", () => {
  // Several actions take nothing but a deckId and share identical rules.
  const schemas = {
    GetDeckDetailsRequestSchema,
  };

  for (const [name, schema] of Object.entries(schemas)) {
    describe(name, () => {
      it("accepts a deckId", () => {
        expect(schema.safeParse({ deckId: "d1" }).success).toBe(true);
      });

      it("requires deckId", () => {
        expect(schema.safeParse({}).success).toBe(false);
      });

      it("rejects a non-string deckId", () => {
        expect(schema.safeParse({ deckId: 1 }).success).toBe(false);
      });

      it("rejects unknown keys", () => {
        expect(schema.safeParse({ deckId: "d1", nope: 1 }).success).toBe(false);
      });
    });
  }
});

describe("GetDeckCardsRequestSchema", () => {
  it("accepts a deckId alone", () => {
    expect(GetDeckCardsRequestSchema.safeParse({ deckId: "d1" }).success).toBe(
      true
    );
  });

  it("accepts a null startAfter cursor", () => {
    expect(
      GetDeckCardsRequestSchema.safeParse({ deckId: "d1", startAfter: null })
        .success
    ).toBe(true);
  });

  it.each([1, 500, 1000])("accepts limit %i", (limit) => {
    expect(
      GetDeckCardsRequestSchema.safeParse({ deckId: "d1", limit }).success
    ).toBe(true);
  });

  it.each([
    ["below the minimum", 0],
    ["above the maximum", 1001],
    ["negative", -1],
    ["a non-integer", 10.5],
    ["a string", "10"],
  ])("rejects a limit that is %s", (_label, limit) => {
    expect(
      GetDeckCardsRequestSchema.safeParse({ deckId: "d1", limit }).success
    ).toBe(false);
  });
});

describe("GetPopularDecksRequestSchema", () => {
  it("accepts an empty request", () => {
    expect(GetPopularDecksRequestSchema.safeParse({}).success).toBe(true);
  });

  it.each([
    ["above the maximum", 101],
    ["below the minimum", 0],
  ])("rejects a limit that is %s", (_label, limit) => {
    expect(GetPopularDecksRequestSchema.safeParse({ limit }).success).toBe(
      false
    );
  });
});

describe("UpdateDeckSettingsRequestSchema", () => {
  it("accepts a partial deck update", () => {
    expect(
      UpdateDeckSettingsRequestSchema.safeParse({
        deckId: "d1",
        deck: { title: "New title" },
      }).success
    ).toBe(true);
  });

  it.each([
    ["deckId is missing", { deck: { title: "t" } }],
    ["deck is missing", { deckId: "d1" }],
  ])("rejects when %s", (_label, payload) => {
    expect(UpdateDeckSettingsRequestSchema.safeParse(payload).success).toBe(
      false
    );
  });
});

describe("UpdateUserDeckSettingsRequestSchema", () => {
  it("accepts a partial settings update", () => {
    expect(
      UpdateUserDeckSettingsRequestSchema.safeParse({
        deckId: "d1",
        settings: { shuffleNewCards: true },
      }).success
    ).toBe(true);
  });

  it("rejects unknown settings keys", () => {
    expect(
      UpdateUserDeckSettingsRequestSchema.safeParse({
        deckId: "d1",
        settings: { nope: true },
      }).success
    ).toBe(false);
  });

  it("rejects when settings is missing", () => {
    expect(
      UpdateUserDeckSettingsRequestSchema.safeParse({ deckId: "d1" }).success
    ).toBe(false);
  });
});

describe("SyncDeckCardsRequestSchema", () => {
  it("accepts syncAll: true without cardIds", () => {
    expect(
      SyncDeckCardsRequestSchema.safeParse({ deckId: "d1", syncAll: true })
        .success
    ).toBe(true);
  });

  it("accepts explicit cardIds without syncAll", () => {
    expect(
      SyncDeckCardsRequestSchema.safeParse({ deckId: "d1", cardIds: ["c1"] })
        .success
    ).toBe(true);
  });

  it.each([
    ["neither syncAll nor cardIds are given", { deckId: "d1" }],
    ["syncAll is false and cardIds is empty", {
      deckId: "d1",
      syncAll: false,
      cardIds: [],
    }],
    ["syncAll is false and cardIds is absent", {
      deckId: "d1",
      syncAll: false,
    }],
  ])("rejects when %s", (_label, payload) => {
    expect(SyncDeckCardsRequestSchema.safeParse(payload).success).toBe(false);
  });

  it("points the issue at cardIds so the client can surface it", () => {
    const parsed = SyncDeckCardsRequestSchema.safeParse({ deckId: "d1" });
    expect(parsed.success).toBe(false);
    expect(!parsed.success && parsed.error.issues[0].path).toEqual(["cardIds"]);
  });
});

describe("UpdateCardContentRequestSchema", () => {
  it("accepts a full card update", () => {
    expect(
      UpdateCardContentRequestSchema.safeParse({
        deckId: "d1",
        cardId: "c1",
        cardData: validCard,
      }).success
    ).toBe(true);
  });

  it.each([
    ["deckId is missing", { cardId: "c1", cardData: validCard }],
    ["cardId is missing", { deckId: "d1", cardData: validCard }],
    ["cardData is missing", { deckId: "d1", cardId: "c1" }],
    ["cardData is malformed", {
      deckId: "d1",
      cardId: "c1",
      cardData: { nope: 1 },
    }],
  ])("rejects when %s", (_label, payload) => {
    expect(UpdateCardContentRequestSchema.safeParse(payload).success).toBe(
      false
    );
  });
});

describe("StoredDeckLearningDataSchema", () => {
  const storedDeck = {
    id: "deck-1",
    cardsNum: 3,
    settings: { shuffleNewCards: true },
    updatedAt: new Date("2026-11-29T10:00:00Z"),
  };

  it("accepts a stored deck whose settings carry zenMode", () => {
    // Production deck documents still have settings.zenMode. DeckSettingsSchema
    // is `.strict()`, so dropping the field from the schema made
    // FirestoreDeckRepository.getUserDeck throw on every such deck, and the app
    // could not open a deck at all. Keep this green until the data is migrated.
    expect(
      StoredDeckLearningDataSchema.safeParse({
        ...storedDeck,
        settings: { ...storedDeck.settings, zenMode: false },
      }).success
    ).toBe(true);
  });

  it("still rejects a genuinely unknown settings key", () => {
    expect(
      StoredDeckLearningDataSchema.safeParse({
        ...storedDeck,
        settings: { ...storedDeck.settings, nonsense: 1 },
      }).success
    ).toBe(false);
  });
});
