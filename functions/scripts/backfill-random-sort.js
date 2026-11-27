/**
 * One-shot migration: give every card in a user's deck copy a `randomSort`.
 *
 * The shuffled branch of CardRepository.getNewCards picks a random seed and
 * walks `randomSort` from there. Firestore's inequality filter and orderBy both
 * skip a document that does not have the field at all, so a card stored without
 * it never reaches a shuffled session - permanently, and without anything
 * looking wrong: the card simply never enters the queue.
 *
 * The field was introduced in a018b2e (2026-03-31) with no backfill, and two
 * creation paths kept omitting it until this migration landed. Creation is now
 * funnelled through parseNewUserCard (functions/src/utils/cardUtils.ts); this
 * repairs the cards written before that.
 *
 * It walks the `users` collection and each user's `decks` subcollection, and
 * deliberately does NOT use collectionGroup("cards"), which would also match
 * the source decks' `decks/{deckId}/cards`. Source cards do not need the field:
 * getNewCards only ever reads a user's copy, and copying source -> user assigns
 * the field on the way.
 *
 * Run with application-default / service-account credentials, e.g.:
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/key.json \
 *     node functions/scripts/backfill-random-sort.js --dry-run
 *
 * Flags:
 *   --dry-run        count what would change, write nothing
 *   --user <uid>     limit the walk to one user (repeatable); spot-check first
 */

/*
 * CommonJS, unlike its ESM neighbours in this directory: the integration test
 * requires this module to run the walk against the emulator, and the default
 * for this package is CommonJS.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
/* eslint-enable @typescript-eslint/no-var-requires */

const BATCH_LIMIT = 450;

/**
 * Backfill `randomSort` on every card in the given users' deck copies.
 *
 * @param {import("firebase-admin/firestore").Firestore} db - Firestore handle
 * @param {{dryRun?: boolean, userIds?: string[]}} [options] - Run options
 * @return {Promise<{scanned: number, written: number}>} Totals
 */
async function backfillRandomSort(db, options = {}) {
  const { dryRun = false, userIds } = options;

  const userRefs = userIds
    ? userIds.map((uid) => db.collection("users").doc(uid))
    : (await db.collection("users").get()).docs.map((doc) => doc.ref);

  let scanned = 0;
  let written = 0;

  for (const userRef of userRefs) {
    const decks = await userRef.collection("decks").get();
    if (decks.empty) continue;

    let userWritten = 0;
    let batch = db.batch();
    let count = 0;

    for (const deckDoc of decks.docs) {
      const cards = await deckDoc.ref.collection("cards").get();
      for (const cardDoc of cards.docs) {
        scanned++;
        if (typeof cardDoc.data().randomSort === "number") continue;

        written++;
        userWritten++;
        if (dryRun) continue;

        batch.update(cardDoc.ref, { randomSort: Math.random() });
        count++;
        if (count >= BATCH_LIMIT) {
          await batch.commit();
          batch = db.batch();
          count = 0;
        }
      }
    }

    if (count > 0) await batch.commit();
    if (userWritten > 0) {
      console.log(
        `user ${userRef.id}: ${dryRun ? "would fill" : "filled"} ${userWritten} cards`
      );
    }
  }

  return { scanned, written };
}

/**
 * Parse argv into run options.
 *
 * @param {string[]} argv - Arguments after the script name
 * @return {{dryRun: boolean, userIds?: string[]}} Run options
 */
function parseArgs(argv) {
  const dryRun = argv.includes("--dry-run");
  const userIds = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--user" && argv[i + 1]) userIds.push(argv[i + 1]);
  }
  return userIds.length > 0 ? { dryRun, userIds } : { dryRun };
}

/**
 * CLI entry point.
 *
 * @return {Promise<void>} Resolves once the walk is done
 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  initializeApp({ credential: applicationDefault() });

  const { scanned, written } = await backfillRandomSort(
    getFirestore(),
    options
  );
  console.log(
    `Done. ${written} of ${scanned} cards ${
      options.dryRun ? "need" : "got"
    } a randomSort.`
  );
}

module.exports = { backfillRandomSort };

// Importing this module in a test must not start a migration.
if (require.main === module) {
  main().catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
}
