/**
 * @jest-environment node
 *
 * Tests for scripts/backfill-random-sort.js, the one-shot repair for cards
 * stored before `randomSort` existed.
 *
 * The script is scoped to the users it is given. Unscoped it walks every user,
 * which is what it does in production but would race with the other suites
 * sharing this emulator - several of them assert that a card has no
 * `randomSort` yet.
 */

import * as admin from "firebase-admin";
import { cleanup } from "../setup";
import {
  createTestUser,
  createTestDeck,
  createTestCard,
  createTestUserDeck,
  createTestUserCard,
  waitForFirestore,
  generateTestId,
  clearDeckData,
  clearUserData,
} from "../helpers/testHelpers";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { backfillRandomSort } = require("../../scripts/backfill-random-sort");

const db = admin.firestore();

describe("backfillRandomSort", () => {
  let userA: string;
  let userB: string;
  let deck1: string;
  let deck2: string;
  let sourceDeck: string;

  const randomSortOf = async (path: string): Promise<unknown> =>
    (await db.doc(path).get()).data()?.randomSort;

  beforeEach(async () => {
    userA = generateTestId("user");
    userB = generateTestId("user");
    deck1 = generateTestId("deck");
    deck2 = generateTestId("deck");
    sourceDeck = generateTestId("deck");

    await createTestUser(userA);
    await createTestUser(userB);

    // userA has two decks: one card already carries the field, three do not.
    await createTestUserDeck(userA, deck1);
    await createTestUserCard(userA, deck1, "has-field");
    await db
      .doc(`users/${userA}/decks/${deck1}/cards/has-field`)
      .update({ randomSort: 0.25 });
    await createTestUserCard(userA, deck1, "needs-field");
    await createTestUserDeck(userA, deck2);
    await createTestUserCard(userA, deck2, "needs-field");

    // userB has one deck, to prove the walk is not limited to a single user.
    await createTestUserDeck(userB, deck1);
    await createTestUserCard(userB, deck1, "needs-field");

    // A source deck card, which must be left alone: getNewCards never reads
    // the source collection, and copying into a user deck sets the field.
    await createTestDeck(sourceDeck, userA);
    await createTestCard(sourceDeck, "source-card");

    await waitForFirestore();
  });

  afterEach(async () => {
    await clearDeckData(sourceDeck);
    await clearUserData(userA);
    await clearUserData(userB);
  });

  afterAll(() => {
    cleanup();
  });

  it("gives every card in a user's deck copy a numeric randomSort", async () => {
    await backfillRandomSort(db, { userIds: [userA, userB] });

    expect(
      typeof (await randomSortOf(
        `users/${userA}/decks/${deck1}/cards/needs-field`
      ))
    ).toBe("number");
    expect(
      typeof (await randomSortOf(
        `users/${userA}/decks/${deck2}/cards/needs-field`
      ))
    ).toBe("number");
    expect(
      typeof (await randomSortOf(
        `users/${userB}/decks/${deck1}/cards/needs-field`
      ))
    ).toBe("number");
  });

  it("leaves an existing value alone", async () => {
    await backfillRandomSort(db, { userIds: [userA, userB] });

    await expect(
      randomSortOf(`users/${userA}/decks/${deck1}/cards/has-field`)
    ).resolves.toBe(0.25);
  });

  it("does not touch source deck cards", async () => {
    await backfillRandomSort(db, { userIds: [userA, userB] });

    await expect(
      randomSortOf(`decks/${sourceDeck}/cards/source-card`)
    ).resolves.toBeUndefined();
  });

  it("reports what it scanned and wrote", async () => {
    const result = await backfillRandomSort(db, { userIds: [userA, userB] });

    expect(result).toEqual({ scanned: 4, written: 3 });
  });

  it("writes nothing on a dry run but still counts", async () => {
    const result = await backfillRandomSort(db, {
      userIds: [userA, userB],
      dryRun: true,
    });

    expect(result).toEqual({ scanned: 4, written: 3 });
    await expect(
      randomSortOf(`users/${userA}/decks/${deck1}/cards/needs-field`)
    ).resolves.toBeUndefined();
  });

  it("is idempotent - a second run has nothing left to write", async () => {
    await backfillRandomSort(db, { userIds: [userA, userB] });
    const second = await backfillRandomSort(db, { userIds: [userA, userB] });

    expect(second).toEqual({ scanned: 4, written: 0 });
  });
});
