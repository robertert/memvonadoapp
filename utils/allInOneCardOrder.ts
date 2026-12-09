import type { Card } from "@/types/schemas";
import type { AllInOneCard } from "../reducers/allInOneReducer";

/**
 * Zamiana kart z backendu na strony do nauki w trybie "All in One".
 *
 * Rozbicie karty na dwie strony dawało je **obok siebie**: `flatMap` produkuje
 * `[c1:przód, c1:tył, c2:przód, c2:tył, ...]`, a `selectNextCardKey` dla kart
 * jeszcze niewidzianych bierze pierwszą z tej kolejności. Tył wypadał więc
 * natychmiast po przodzie tej samej karty, czyli odpowiedź była na ekranie
 * sekundę wcześniej - to nie powtórka, to podpowiedź. Tasowanie po stronie
 * serwera (`startAIOSession`) tego nie rozwiązuje, bo ustala kolejność **kart**,
 * a strony powstają dopiero tutaj, już po tasowaniu.
 */

/**
 * Rozbij karty na strony i, dla talii dwukierunkowej, potasuj je.
 *
 * Tasowanie obejmuje tylko talie dwukierunkowe: w jednokierunkowej nie ma czego
 * rozdzielać, a przetasowanie wyrzuciłoby kolejność, którą backend już wylosował
 * i zapisał w `shuffledCardIds`.
 *
 * Dwie rzeczy, których ta funkcja **nie** gwarantuje, i to jest świadome:
 * tasowanie idzie wewnątrz jednej dociągniętej paczki (100 kart), nie przez całą
 * talię, a losowość może i tak postawić dwie strony obok siebie - rzadko, ale
 * może. Kolejność jest utrwalana razem z sesją, więc wznowienie jej nie zmienia.
 *
 * `random` jest parametrem wyłącznie dla testów; produkcja używa `Math.random`.
 */
export function buildSessionCards(
  cards: Card[],
  bidirectional: boolean,
  random: () => number = Math.random
): AllInOneCard[] {
  const sides = cards.flatMap((card) => {
    const forward: AllInOneCard = {
      cardId: card.id,
      front: card.cardData.front,
      back: card.cardData.back,
      direction: "forward",
      wrongCount: 0,
      lastWrongAt: null,
      isCompleted: false,
    };
    if (!bidirectional) return [forward];
    return [
      forward,
      {
        ...forward,
        front: card.cardData.back,
        back: card.cardData.front,
        direction: "reverse" as const,
      },
    ];
  });

  if (!bidirectional) return sides;

  // Fisher-Yates, ten sam kształt co w `startAIOSession` po stronie backendu.
  const shuffled = [...sides];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
