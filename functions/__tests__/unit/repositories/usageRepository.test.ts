import { describeUsageRepositoryContract } from "../../contracts/usageRepository.contract";
import { InMemoryUsageRepository } from "../helpers/inMemoryRepositories";

describeUsageRepositoryContract("in-memory", () => ({
  repo: new InMemoryUsageRepository(),
  extras: undefined,
}));
