/**
 * Unit tests for parseNewUserCard in src/utils/cardUtils.ts
 *
 * Every card written into a user's deck copy has to carry `randomSort`: the
 * shuffled branch of getNewCards filters on it with an inequality, and
 * Firestore skips documents that lack the field, so a card created without it
 * never reaches a shuffled session. Five creation paths used to set it by hand
 * and two of them forgot, which is why this is now one function.
 */

import { parseNewUserCard } from "../../../src/utils/cardUtils";

const baseInput = {
  id: "c1",
  cardData: { front: "front", back: "back" },
  tags: [],
  createdAt: new Date("2026-03-01T10:00:00Z"),
  firstLearn: { isNew: true },
};

describe("parseNewUserCard", () => {
  it("assigns a randomSort when the input has none", () => {
    const card = parseNewUserCard({ ...baseInput });

    expect(typeof card.randomSort).toBe("number");
  });

  it("assigns a value inside the range the query walks", () => {
    for (let i = 0; i < 50; i++) {
      const card = parseNewUserCard({ ...baseInput });
      expect(card.randomSort).toBeGreaterThanOrEqual(0);
      expect(card.randomSort).toBeLessThan(1);
    }
  });

  it("spreads values rather than returning a constant", () => {
    const values = new Set(
      Array.from(
        { length: 20 },
        () => parseNewUserCard({ ...baseInput }).randomSort
      )
    );

    expect(values.size).toBeGreaterThan(1);
  });

  it("keeps a randomSort the caller supplied", () => {
    // Copying a card that already has a position must not move it.
    const card = parseNewUserCard({ ...baseInput, randomSort: 0.25 });

    expect(card.randomSort).toBe(0.25);
  });

  it("replaces a non-numeric randomSort", () => {
    const card = parseNewUserCard({ ...baseInput, randomSort: "0.25" });

    expect(typeof card.randomSort).toBe("number");
    expect(card.randomSort).not.toBe("0.25");
  });

  it("still validates the rest of the card", () => {
    expect(() =>
      parseNewUserCard({ ...baseInput, cardData: { front: "only-front" } })
    ).toThrow();
  });

  it("passes the other fields through untouched", () => {
    const card = parseNewUserCard({ ...baseInput, tags: ["a", "b"] });

    expect(card).toMatchObject({
      id: "c1",
      tags: ["a", "b"],
      firstLearn: { isNew: true },
    });
  });
});
