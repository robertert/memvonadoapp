/**
 * Testy kolejności stron kart w trybie "All in One".
 *
 * Powstały, bo tył karty wypadał natychmiast po jej przodzie: `flatMap` kładł
 * oba wpisy obok siebie, a selektor kart niewidzianych bierze pierwszy z tej
 * kolejności. Odpowiedź była więc na ekranie sekundę wcześniej.
 */

import { buildSessionCards } from "../../utils/allInOneCardOrder";
import { cardKey } from "../../reducers/allInOneReducer";
import type { Card } from "@/types/schemas";

function card(id: string): Card {
  return {
    id,
    cardData: { front: `${id}-przod`, back: `${id}-tyl` },
    tags: [],
    firstLearn: { isNew: true },
    createdAt: new Date("2026-03-01T10:00:00Z"),
  };
}

function deck(n: number): Card[] {
  return Array.from({ length: n }, (_, i) => card(`c${i + 1}`));
}

/** Ile kart ma obie swoje strony tuż obok siebie w podanej kolejności. */
function adjacentSiblings(sides: ReturnType<typeof buildSessionCards>): number {
  let count = 0;
  for (let i = 1; i < sides.length; i++) {
    if (sides[i].cardId === sides[i - 1].cardId) count++;
  }
  return count;
}

describe("buildSessionCards", () => {
  describe("talia jednokierunkowa", () => {
    it("daje jedną stronę na kartę", () => {
      const sides = buildSessionCards(deck(3), false);

      expect(sides).toHaveLength(3);
      expect(sides.every((s) => s.direction === "forward")).toBe(true);
    });

    it("zachowuje kolejność z backendu, bo to on już potasował karty", () => {
      const sides = buildSessionCards(deck(5), false);

      expect(sides.map((s) => s.cardId)).toEqual(["c1", "c2", "c3", "c4", "c5"]);
    });
  });

  describe("talia dwukierunkowa", () => {
    it("daje dwie strony na kartę, z zamienionymi stronami na odwrotnej", () => {
      const sides = buildSessionCards(deck(1), false);
      expect(sides).toHaveLength(1);

      const both = buildSessionCards(deck(1), true);
      expect(both).toHaveLength(2);

      const forward = both.find((s) => s.direction === "forward");
      const reverse = both.find((s) => s.direction === "reverse");
      expect(forward).toMatchObject({ front: "c1-przod", back: "c1-tyl" });
      expect(reverse).toMatchObject({ front: "c1-tyl", back: "c1-przod" });
    });

    it("nie gubi ani nie dubluje żadnej strony", () => {
      // Tasowanie jest permutacją: `CARDS_FETCHED` deduplikuje po kluczu,
      // a `cardFetchIndex` liczy ID, więc zgubiona strona to karta, której
      // sesja nigdy nie poda, i zakończenie, które nigdy nie nadejdzie.
      const sides = buildSessionCards(deck(20), true);

      expect(sides).toHaveLength(40);
      expect(new Set(sides.map(cardKey)).size).toBe(40);
    });

    it("rozdziela obie strony tej samej karty", () => {
      // Przed zmianą każda karta miała strony obok siebie: 24 z 24 par.
      // Przy 25 kartach i losowej kolejności oczekiwana liczba takich par to
      // ~2/49 wszystkich sąsiedztw, czyli około dwóch. Próg jest luźny z
      // rozmysłem - to ma łapać powrót sąsiadowania, nie szumieć na losowości.
      const runs = 50;
      const cards = deck(25);

      const total = Array.from({ length: runs }, () =>
        adjacentSiblings(buildSessionCards(cards, true))
      ).reduce((a, b) => a + b, 0);

      expect(total / runs).toBeLessThan(cards.length * 0.2);
    });

    it("tasuje, czyli nie zwraca ciągle tej samej kolejności", () => {
      const cards = deck(20);
      const orders = new Set(
        Array.from({ length: 10 }, () =>
          buildSessionCards(cards, true).map(cardKey).join("|")
        )
      );

      expect(orders.size).toBeGreaterThan(1);
    });

    it("używa podanego generatora, nie Math.random", () => {
      // Jedyny powód, dla którego `random` jest parametrem.
      const calls: number[] = [];
      buildSessionCards(deck(4), true, () => {
        calls.push(0);
        return 0;
      });

      // Fisher-Yates robi jedno losowanie na każdy element poza pierwszym.
      expect(calls).toHaveLength(7);
    });
  });

  it("radzi sobie z pustą paczką", () => {
    expect(buildSessionCards([], true)).toEqual([]);
    expect(buildSessionCards([], false)).toEqual([]);
  });
});
