/**
 * Kanoniczna mapa dispatcherów callable.
 *
 * Backend konsoliduje operacje callable w jedną funkcję na domenę (`deckApi`,
 * `userApi`, ...), która routuje po polu `action`. Zarówno backend, jak i klient
 * muszą zgadzać się co do tego, która akcja należy do którego dispatchera -
 * rozjazd oznacza runtime'owy błąd "Unknown action" dopiero na produkcji.
 *
 * Ten plik jest jedynym źródłem prawdy:
 * - klient (`services/cloudFunctions.ts`) routuje po nim wywołania,
 * - backend (`functions/src/utils/dispatch.ts`) wymusza typami, że
 *   `createDispatcher` rejestruje dokładnie te akcje i żadnych innych.
 *
 * Dodanie akcji: dopisz ją tutaj, a kompilator wskaże obie strony do uzupełnienia.
 */
export declare const DOMAIN_ACTIONS: {
    readonly authApi: readonly ["ensureUserDocument", "checkUsernameAvailability", "completeOnboarding"];
    readonly avoQueryApi: readonly ["avoQuery", "getAvoQueryLimit"];
    readonly avocadoApi: readonly ["getAvocadoStatus", "harvestAvocado", "getAvocadoConfig"];
    readonly deckApi: readonly ["createDeckWithCards", "getDeckDetails", "getDeckCards", "getPopularDecks", "getUserDeckDetails", "getUserDeckCards", "getUserDueDeckCards", "getDeckDailyStats", "getUserNewDeckCards", "startLearningSession", "getDailyUserStats", "resetDeck", "flipDeckCards", "updateDeckSettings", "updateUserDeckSettings", "startLearningDeck", "deleteDeck", "checkCardChanges", "syncDeckCards", "updateCardContent", "updateDeck", "importAnkiDeck", "recordDeckView", "toggleDeckLike", "checkIfLiked", "addCardToDeck", "searchUsers", "addDeckEditor", "removeDeckEditor", "getDeckEditors", "checkDuplicateCardFront", "getSourceDeckCard", "startAIOSession", "getCardsByIds"];
    readonly fileApi: readonly ["processFile", "scanDocument", "extractTextFromImage"];
    readonly leagueApi: readonly ["getLeagueInfo", "getAllLeaguesInfo", "getUserGroup", "updateUserLeague"];
    readonly notificationApi: readonly ["getNotifications", "markNotificationRead", "createNotification", "notifyStreakBroken", "notifySeasonEnd"];
    readonly rankingApi: readonly ["getLeaderboard", "getUserRanking", "getFollowingRankings", "assignUserToGroup"];
    readonly searchApi: readonly ["searchDecks", "getSearchLogs"];
    readonly translationApi: readonly ["translateText", "getTranslationLimit", "getTranslationSuggestions"];
    readonly userApi: readonly ["updateUserStreakOnLogin", "updateUserStreakIfQualified", "getUserDecks", "undoCard", "updateCardProgressAllInOne", "updateCardProgress", "getUserProgress", "getUserSettings", "serverNow", "getCurrentSeason", "submitPoints", "weeklyRollOver", "updateUserSettings", "getUserProfile", "getUserActivityHeatmap", "getUserAwards", "getPublicUserProfile", "toggleFollow", "isCurrentUserAdmin", "getUserByUsername"];
};
/** Nazwa wdrożonej funkcji-dispatchera, np. "deckApi". */
export type DispatcherName = keyof typeof DOMAIN_ACTIONS;
/** Akcje obsługiwane przez dany dispatcher. */
export type ActionOf<D extends DispatcherName> = (typeof DOMAIN_ACTIONS)[D][number];
/** Dowolna akcja z dowolnego dispatchera. */
export type AnyAction = {
    [D in DispatcherName]: ActionOf<D>;
}[DispatcherName];
/**
 * Zarezerwowana akcja rozgrzewająca instancję (patrz keepFunctionsWarm).
 * Obsługiwana przez samego dispatchera, nie przez handler.
 */
export declare const WARM_ACTION = "__warm";
/** Odwrotna mapa: akcja -> dispatcher, który ją obsługuje. */
export declare const ACTION_TO_DISPATCHER: Record<AnyAction, DispatcherName>;
