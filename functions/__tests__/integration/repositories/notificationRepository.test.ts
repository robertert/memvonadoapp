import * as admin from "firebase-admin";
import { describeNotificationRepositoryContract } from "../../contracts/notificationRepository.contract";
import { FirestoreNotificationRepository } from "../../../src/repositories/firestore/FirestoreNotificationRepository";

const db = admin.firestore();

describeNotificationRepositoryContract("firestore", () => {
  const users = new Set<string>();

  return {
    repo: new ContractNotificationRepository(users),
    extras: undefined,
    cleanup: async () => {
      for (const userId of users) {
        const snap = await db.collection(`users/${userId}/notifications`).get();
        await Promise.all(snap.docs.map((d) => d.ref.delete()));
        await db.doc(`users/${userId}`).delete();
      }
      users.clear();
    },
  };
});

/** Records which users were written so cleanup can target them. */
class ContractNotificationRepository extends FirestoreNotificationRepository {
  constructor(private readonly users: Set<string>) {
    super();
  }

  async create(
    userId: string,
    notification: Parameters<FirestoreNotificationRepository["create"]>[1]
  ): Promise<string> {
    this.users.add(userId);
    return super.create(userId, notification);
  }
}
