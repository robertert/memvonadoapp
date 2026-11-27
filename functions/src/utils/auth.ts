import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

/**
 * Identity of the caller, taken from the verified ID token.
 *
 * Every callable that acts on user-owned data must get the user id from here
 * and nowhere else. The review this was written for found 30 of 83 actions
 * that never looked at `request.auth`, 18 of which read `userId` straight out
 * of `request.data` - so any signed-in client could read and write any other
 * user's data by passing their id (`submitPoints` granted league points,
 * `updateUserSettings` rewrote another account's settings, `getUserProfile`
 * returned someone else's profile).
 *
 * Call this **before** parsing the request body: an anonymous caller should not
 * learn the request shape from a validation error, and should not cause the
 * work that parsing a large payload implies.
 *
 * @param {CallableRequest} request - the callable request
 * @return {string} uid of the authenticated caller
 */
export function requireAuth(request: CallableRequest): string {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }
  return uid;
}
