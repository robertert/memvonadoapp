import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ALL_IN_ONE_SESSION_VERSION,
  type PersistedAllInOneSession,
} from "../reducers/allInOneReducer";

/**
 * Trwałe przechowywanie sesji trybu "All in One".
 *
 * Ten moduł zajmuje się wyłącznie AsyncStorage. Logika sesji - wybór kolejnej
 * karty, liczniki, warunek zakończenia - jest w `reducers/allInOneReducer.ts`,
 * bo wcześniej żyła w dwóch miejscach naraz (hook robił to inline, a tutaj
 * stały nieużywane `markCardWrong`/`markCardCompleted` z własnym
 * read-modify-write na AsyncStorage) i nic nie gwarantowało, że obie ścieżki
 * liczą tak samo.
 */

const ALL_IN_ONE_PREFIX = "@allInOne_";

/** Klucz w AsyncStorage dla sesji danej talii. */
function getStorageKey(deckId: string): string {
  return `${ALL_IN_ONE_PREFIX}${deckId}`;
}

/**
 * Czy zapisany obiekt ma kształt, któremu wolno zaufać.
 *
 * Starsze sesje trzymały własne liczniki `completedCards`/`totalCards`, które
 * mogły być już rozjechane z zawartością `cards` (undo przeliczał je inaczej
 * niż odpowiedź). Nie da się ich sensownie zmigrować, więc są odrzucane -
 * użytkownik zaczyna talię od nowa, zamiast kontynuować z licznikiem, który
 * nigdy nie dobije do końca.
 */
function isCurrentShape(value: unknown): value is PersistedAllInOneSession {
  if (typeof value !== "object" || value === null) return false;
  const session = value as Partial<PersistedAllInOneSession>;
  return (
    session.version === ALL_IN_ONE_SESSION_VERSION &&
    Array.isArray(session.cards) &&
    Array.isArray(session.shuffledCardIds) &&
    typeof session.cardFetchIndex === "number"
  );
}

/**
 * Wczytaj sesję danej talii.
 *
 * Zwraca `null` także dla sesji w nieaktualnym kształcie i dla uszkodzonego
 * JSON-a - w obu przypadkach wołający ma po prostu założyć nową sesję.
 */
export async function getSession(
  deckId: string
): Promise<PersistedAllInOneSession | null> {
  try {
    const value = await AsyncStorage.getItem(getStorageKey(deckId));
    if (!value) return null;

    const parsed: unknown = JSON.parse(value);
    if (!isCurrentShape(parsed)) {
      await clearSession(deckId);
      return null;
    }
    return parsed;
  } catch (error) {
    console.error("Error getting All in One session:", error);
    return null;
  }
}

/** Zapisz sesję. Błąd zapisu jest logowany, nie rzucany - nauka ma trwać. */
export async function saveSession(
  session: PersistedAllInOneSession
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      getStorageKey(session.deckId),
      JSON.stringify(session)
    );
  } catch (error) {
    console.error("Error saving All in One session:", error);
  }
}

/** Usuń sesję danej talii. */
export async function clearSession(deckId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(getStorageKey(deckId));
  } catch (error) {
    console.error("Error clearing All in One session:", error);
  }
}
