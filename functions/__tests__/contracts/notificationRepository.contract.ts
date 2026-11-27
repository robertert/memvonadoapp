/**
 * Contract for NotificationRepository.
 *
 * The two things a fake tends to get wrong here are ordering (the client shows
 * the list as-returned) and the missing-document case (the handler maps a
 * thrown not-found onto an HttpsError the client relies on).
 */

import type { NotificationRepository } from "../../src/repositories/interfaces/NotificationRepository";
import { contractId, type MakeHarness } from "./harness";

const notif = (title: string, read = false) => ({
  title,
  body: `body of ${title}`,
  type: "info" as const,
  read,
});

export function describeNotificationRepositoryContract(
  label: string,
  makeHarness: MakeHarness<NotificationRepository>
): void {
  describe(`NotificationRepository contract (${label})`, () => {
    let repo: NotificationRepository;
    let cleanup: (() => Promise<void>) | undefined;
    let userId: string;

    beforeEach(async () => {
      ({ repo, cleanup } = await makeHarness());
      userId = contractId("user");
    });

    afterEach(async () => {
      await cleanup?.();
    });

    describe("create", () => {
      it("returns a non-empty id", async () => {
        const id = await repo.create(userId, notif("hello"));
        expect(typeof id).toBe("string");
        expect(id.length).toBeGreaterThan(0);
      });

      it("gives each notification a distinct id", async () => {
        const a = await repo.create(userId, notif("a"));
        const b = await repo.create(userId, notif("b"));
        expect(a).not.toBe(b);
      });

      it("makes the notification readable as unread", async () => {
        await repo.create(userId, notif("hello"));

        const unread = await repo.getUnread(userId);
        expect(unread).toHaveLength(1);
        expect(unread[0]).toMatchObject({ title: "hello", read: false });
      });

      it("stamps createdAt", async () => {
        await repo.create(userId, notif("hello"));

        const [created] = await repo.getUnread(userId);
        expect(created.createdAt).toBeDefined();
      });
    });

    describe("getUnread", () => {
      it("returns an empty array for a user with no notifications", async () => {
        await expect(repo.getUnread(userId)).resolves.toEqual([]);
      });

      it("excludes notifications that are already read", async () => {
        await repo.create(userId, notif("unread"));
        await repo.create(userId, notif("already-read", true));

        const unread = await repo.getUnread(userId);
        expect(unread.map((n) => n.title)).toEqual(["unread"]);
      });

      it("returns the newest notification first", async () => {
        // The client renders this list in order; insertion order would show
        // the oldest alert at the top.
        await repo.create(userId, notif("oldest"));
        await new Promise((r) => setTimeout(r, 15));
        await repo.create(userId, notif("newest"));

        const unread = await repo.getUnread(userId);
        expect(unread.map((n) => n.title)).toEqual(["newest", "oldest"]);
      });

      it("honours the limit", async () => {
        await repo.create(userId, notif("a"));
        await repo.create(userId, notif("b"));
        await repo.create(userId, notif("c"));

        await expect(repo.getUnread(userId, 2)).resolves.toHaveLength(2);
      });

      it("keeps notifications per user", async () => {
        const other = contractId("user");
        await repo.create(userId, notif("mine"));

        await expect(repo.getUnread(other)).resolves.toEqual([]);
      });
    });

    describe("markRead", () => {
      it("removes the notification from the unread list", async () => {
        const id = await repo.create(userId, notif("hello"));

        await repo.markRead(userId, id);

        await expect(repo.getUnread(userId)).resolves.toEqual([]);
      });

      it("leaves the other notifications unread", async () => {
        const id = await repo.create(userId, notif("first"));
        await repo.create(userId, notif("second"));

        await repo.markRead(userId, id);

        const unread = await repo.getUnread(userId);
        expect(unread.map((n) => n.title)).toEqual(["second"]);
      });

      it("rejects an id that does not exist", async () => {
        // The handler turns this into a not-found HttpsError; a fake that
        // resolves would let a broken call look successful.
        await expect(
          repo.markRead(userId, "does-not-exist")
        ).rejects.toThrow();
      });

      it("rejects a notification belonging to another user", async () => {
        const other = contractId("user");
        const id = await repo.create(other, notif("theirs"));

        await expect(repo.markRead(userId, id)).rejects.toThrow();
      });
    });
  });
}
