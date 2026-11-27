/**
 * Contract for UsageRepository.
 *
 * Backs the per-user daily caps on translation and AVO queries, so an
 * off-by-one or a lost increment here is a billing/abuse problem.
 */

import type { UsageRepository } from "../../src/repositories/interfaces/UsageRepository";
import { contractId, type MakeHarness } from "./harness";

export function describeUsageRepositoryContract(
  label: string,
  makeHarness: MakeHarness<UsageRepository>
): void {
  describe(`UsageRepository contract (${label})`, () => {
    let repo: UsageRepository;
    let cleanup: (() => Promise<void>) | undefined;

    beforeEach(async () => {
      ({ repo, cleanup } = await makeHarness());
    });

    afterEach(async () => {
      await cleanup?.();
    });

    const TODAY = "2026-03-04";

    it("reports zero usage for a user who has never been counted", async () => {
      await expect(repo.getUsage(contractId("user"), TODAY)).resolves.toBe(0);
    });

    it("returns 1 from the first increment", async () => {
      const userId = contractId("user");
      await expect(repo.incrementUsage(userId, TODAY)).resolves.toBe(1);
    });

    it("returns the running total from each increment", async () => {
      const userId = contractId("user");

      await expect(repo.incrementUsage(userId, TODAY)).resolves.toBe(1);
      await expect(repo.incrementUsage(userId, TODAY)).resolves.toBe(2);
      await expect(repo.incrementUsage(userId, TODAY)).resolves.toBe(3);
    });

    it("makes the increment visible to a subsequent read", async () => {
      const userId = contractId("user");

      await repo.incrementUsage(userId, TODAY);
      await repo.incrementUsage(userId, TODAY);

      await expect(repo.getUsage(userId, TODAY)).resolves.toBe(2);
    });

    it("counts each date separately", async () => {
      const userId = contractId("user");

      await repo.incrementUsage(userId, TODAY);
      await repo.incrementUsage(userId, "2026-03-05");

      await expect(repo.getUsage(userId, TODAY)).resolves.toBe(1);
      await expect(repo.getUsage(userId, "2026-03-05")).resolves.toBe(1);
    });

    it("counts each user separately", async () => {
      const a = contractId("user");
      const b = contractId("user");

      await repo.incrementUsage(a, TODAY);
      await repo.incrementUsage(a, TODAY);
      await repo.incrementUsage(b, TODAY);

      await expect(repo.getUsage(a, TODAY)).resolves.toBe(2);
      await expect(repo.getUsage(b, TODAY)).resolves.toBe(1);
    });

    it("does not leak a count from one date into another", async () => {
      const userId = contractId("user");
      await repo.incrementUsage(userId, TODAY);

      await expect(repo.getUsage(userId, "2026-01-01")).resolves.toBe(0);
    });

    it("returns 0 for an admin limit that was never configured", async () => {
      await expect(repo.getAdminLimit(contractId("key"))).resolves.toBe(0);
    });
  });
}
