import { describeStatsRepositoryContract } from "../../contracts/statsRepository.contract";
import { InMemoryStatsRepository } from "../helpers/inMemoryRepositories";

describeStatsRepositoryContract("in-memory", () => {
  const repo = new InMemoryStatsRepository();
  return {
    repo,
    extras: {
      seedDeck: async (userId: string, deckId: string) => {
        repo.seedDeck(userId, deckId);
      },
      readUserStats: async (userId: string) => repo.getUserAggregate(userId),
    },
  };
});
