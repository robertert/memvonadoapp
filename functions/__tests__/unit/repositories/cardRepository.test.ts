import { describeCardRepositoryContract } from "../../contracts/cardRepository.contract";
import { InMemoryCardRepository } from "../helpers/inMemoryRepositories";

describeCardRepositoryContract("in-memory", () => {
  const repo = new InMemoryCardRepository();
  return {
    repo,
    extras: {
      seedUserDeck: async () => {
        // The fake keys cards by `${userId}/${deckId}`; no deck document needed.
      },
      seedSourceDeck: async (deckId, cards) => {
        repo.seedSourceCards(deckId, cards);
      },
    },
  };
});
