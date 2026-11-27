import * as admin from "firebase-admin";
import { describeUsageRepositoryContract } from "../../contracts/usageRepository.contract";
import { FirestoreUsageRepository } from "../../../src/repositories/firestore/FirestoreUsageRepository";

const COLLECTION = "contractUsage";
const db = admin.firestore();
const touched: string[] = [];

describeUsageRepositoryContract("firestore", () => ({
  repo: new ContractUsageRepository(),
  extras: undefined,
  cleanup: async () => {
    while (touched.length) {
      const userId = touched.pop() as string;
      const snap = await db.collection(`users/${userId}/${COLLECTION}`).get();
      await Promise.all(snap.docs.map((d) => d.ref.delete()));
    }
  },
}));

/**
 * The real repository, instrumented to record which users it wrote so the
 * contract's cleanup can delete exactly those documents.
 */
class ContractUsageRepository extends FirestoreUsageRepository {
  constructor() {
    super(COLLECTION);
  }

  async incrementUsage(userId: string, date: string): Promise<number> {
    touched.push(userId);
    return super.incrementUsage(userId, date);
  }
}
