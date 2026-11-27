import * as admin from "firebase-admin";
import { describeCardRepositoryContract } from "../../contracts/cardRepository.contract";
import { FirestoreCardRepository } from "../../../src/repositories/firestore/FirestoreCardRepository";

const db = admin.firestore();

async function deleteCollection(path: string): Promise<void> {
  const snap = await db.collection(path).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
}

describeCardRepositoryContract("firestore", () => {
  const userDecks: Array<{ userId: string; deckId: string }> = [];
  const sourceDecks: string[] = [];

  return {
    repo: new FirestoreCardRepository(),
    extras: {
      seedUserDeck: async (userId: string, deckId: string) => {
        userDecks.push({ userId, deckId });
        await db.doc(`users/${userId}/decks/${deckId}`).set({
          id: deckId,
          cardsNum: 0,
          settings: { shuffleNewCards: false },
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      },
      seedSourceDeck: async (deckId, cards) => {
        sourceDecks.push(deckId);
        await db.doc(`decks/${deckId}`).set({
          title: "Contract deck",
          title_lower: "contract deck",
          cardsNum: cards.length,
          createdBy: "contract",
          isPublic: false,
          views: 0,
          likes: 0,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await Promise.all(
          cards.map((c) => {
            const { id, ...rest } = c;
            return db.doc(`decks/${deckId}/cards/${id}`).set(rest);
          })
        );
      },
    },
    cleanup: async () => {
      for (const { userId, deckId } of userDecks.splice(0)) {
        await deleteCollection(`users/${userId}/decks/${deckId}/cards`);
        await db.doc(`users/${userId}/decks/${deckId}`).delete();
        await db.doc(`users/${userId}`).delete();
      }
      for (const deckId of sourceDecks.splice(0)) {
        await deleteCollection(`decks/${deckId}/cards`);
        await db.doc(`decks/${deckId}`).delete();
      }
    },
  };
});
