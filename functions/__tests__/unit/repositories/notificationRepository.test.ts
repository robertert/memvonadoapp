import { describeNotificationRepositoryContract } from "../../contracts/notificationRepository.contract";
import { InMemoryNotificationRepository } from "../helpers/inMemoryRepositories";

describeNotificationRepositoryContract("in-memory", () => ({
  repo: new InMemoryNotificationRepository(),
  extras: undefined,
}));
