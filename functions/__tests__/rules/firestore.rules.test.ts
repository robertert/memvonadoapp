/**
 * Reguły Firestore widziane oczami klienta.
 *
 * Przegląd zastał `firestore.rules` w stanie
 * `match /{document=**} { allow read, write: if true; }` - czyli pełny odczyt
 * i zapis całej bazy dla każdego, kto wydobędzie klucz API z IPA (klucz jest
 * wbudowany w aplikację, `firebase.ts`). Reguły nie miały żadnego testu, więc
 * nic nie odnotowało, że są otwarte.
 *
 * Testy czytają plik `firestore.rules` z repo i puszczają go przez emulator,
 * więc sprawdzają wdrażany artefakt, a nie jego opis.
 *
 * Model dostępu, który utrwalają: klient czyta **wyłącznie** swój dokument
 * użytkownika (tego potrzebuje `store/auth.tsx`), a cała reszta ruchu idzie
 * przez callable'e z autoryzacją po stronie serwera. Zapis z klienta nie jest
 * dozwolony nigdzie - nawet do własnego dokumentu - bo każdy zapis
 * w aplikacji przechodzi dziś przez Cloud Functions.
 */

import * as fs from "fs";
import * as path from "path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, getDocs, collection, query, where } from "firebase/firestore";
import { TEST_PROJECT_ID } from "./setup";

const ALICE = "alice-uid";
const BOB = "bob-uid";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST as string).split(":");

  testEnv = await initializeTestEnvironment({
    projectId: TEST_PROJECT_ID,
    firestore: {
      host,
      port: Number(port),
      rules: fs.readFileSync(
        path.join(__dirname, "../../../firestore.rules"),
        "utf8"
      ),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();

  // Seed through withSecurityRulesDisabled: fixtures are not what is under
  // test, and seeding them through the rules would make setup depend on the
  // very thing being asserted.
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", ALICE), {
      username: "alice",
      email: "alice@example.com",
      profileCompleted: true,
    });
    await setDoc(doc(db, "users", BOB), {
      username: "bob",
      email: "bob@example.com",
      profileCompleted: true,
    });
    await setDoc(doc(db, "decks", "deck-1"), { title: "Deck", createdBy: ALICE });
    await setDoc(doc(db, "decks", "deck-1", "cards", "card-1"), {
      cardData: { front: "f", back: "b" },
    });
  });
});

describe("users collection", () => {
  it("lets a signed-in user read their own document", async () => {
    // store/auth.tsx reads users/{uid} directly to decide onboarding state.
    // This is the one client-side read the app still depends on.
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertSucceeds(getDoc(doc(db, "users", ALICE)));
  });

  it("denies reading another user's document", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(getDoc(doc(db, "users", BOB)));
  });

  it("denies an anonymous read of a user document", async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "users", ALICE)));
  });

  it("denies enumerating the collection by email", async () => {
    // This is the query app/(auth)/resetPassword.tsx used to run while signed
    // out. It turned the whole user table into an email-existence oracle.
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      getDocs(
        query(collection(db, "users"), where("email", "==", "alice@example.com"))
      )
    );
  });

  it("denies a signed-in user enumerating the collection", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(getDocs(collection(db, "users")));
  });

  it("denies writing even to one's own document", async () => {
    // Every write in the app goes through a callable; a client write path
    // would bypass the server-side validation those callables perform.
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(setDoc(doc(db, "users", ALICE), { username: "hacked" }));
  });

  it("denies writing to another user's document", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(setDoc(doc(db, "users", BOB), { username: "hacked" }));
  });
});

describe("decks and cards", () => {
  it("denies a client read of a deck", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(getDoc(doc(db, "decks", "deck-1")));
  });

  it("denies a client read of a card", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(getDoc(doc(db, "decks", "deck-1", "cards", "card-1")));
  });

  it("denies a client write to a deck", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(setDoc(doc(db, "decks", "deck-1"), { title: "hacked" }));
  });

  it("denies a client write to a user's card progress", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(
      setDoc(doc(db, "users", ALICE, "decks", "deck-1", "cards", "card-1"), {
        grade: 3,
      })
    );
  });
});

describe("ranking and league data", () => {
  it("denies a client read of the current season", async () => {
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(getDoc(doc(db, "ranking", "currentSeason")));
  });

  it("denies a client write of season points", async () => {
    // Points are the leaderboard's currency. A client write path here would
    // make the ranking unfalsifiable regardless of what the callables check.
    const db = testEnv.authenticatedContext(ALICE).firestore();
    await assertFails(
      setDoc(doc(db, "seasonUserPoints", "season-1", "users", ALICE), {
        points: 999999,
      })
    );
  });
});
