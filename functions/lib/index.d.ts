/**
 * Import function triggers from their respective submodules:
 *
 * import {onCall} from "firebase-functions/v2/https";
 * import {onDocumentWritten} from "firebase-functions/v2/firestore";
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */
export { deckApi, updateUserStats } from "./handlers/deckHandlers";
export { userApi } from "./handlers/userHandlers";
export { authApi } from "./handlers/authHandlers";
export { avocadoApi } from "./handlers/avocadoHandlers";
export { avoQueryApi } from "./handlers/avoQueryHandlers";
export { fileApi } from "./handlers/fileProcessingHandlers";
export { leagueApi } from "./handlers/leagueHandlers";
export { notificationApi, onLeagueAdvance } from "./handlers/notificationHandlers";
export { rankingApi } from "./handlers/rankingHandlers";
export { searchApi } from "./handlers/searchHandlers";
export { translationApi } from "./handlers/translationHandlers";
export { keepFunctionsWarm, weeklyRollOver } from "./handlers/schedulerHandlers";
