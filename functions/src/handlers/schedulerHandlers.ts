import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions";
import { FirestoreSeasonRepository } from "../repositories/firestore/FirestoreSeasonRepository";
import { FirestoreUserRepository } from "../repositories/firestore/FirestoreUserRepository";
import { SeasonService } from "../services/SeasonService";

// Domain dispatchers to keep warm. Each is one Cloud Run service; warming a
// handful of these replaces the old per-function pinging. Edit this list to
// change which domains stay warm (cost = periodic invocations, no minInstances).
const WARM_TARGETS = ["deckApi", "userApi", "authApi"];

const PROJECT = "memvocado-69c67";
const REGION = "europe-west1";

// Reserved no-op action handled by createDispatcher: returns immediately
// without auth or a real payload, but forces the container to start.
const WARM_BODY = JSON.stringify({ data: { action: "__warm" } });

export const keepFunctionsWarm = onSchedule(
  { schedule: "every 5 minutes", region: REGION },
  async () => {
    logger.info(`Warming ${WARM_TARGETS.length} dispatchers...`);

    await Promise.all(
      WARM_TARGETS.map(async (name) => {
        const url = `https://${REGION}-${PROJECT}.cloudfunctions.net/${name}`;
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: WARM_BODY,
          });
          if (!res.ok) {
            logger.warn(`Warm ping non-OK for ${name}`, { status: res.status });
          }
        } catch (err) {
          logger.warn(`Warm ping failed for ${name}`, { error: String(err) });
        }
      })
    );

    logger.info("Warm complete.");
  }
);

const seasonService = new SeasonService(
  new FirestoreSeasonRepository(),
  new FirestoreUserRepository()
);

/**
 * Close the current season and open the next one.
 *
 * This was a callable action (`userApi` / `weeklyRollOver`) with no auth check
 * of any kind: any client could end the season for every user, publish the
 * leaderboard snapshot and start a new one. It had no caller in the app, and
 * rolling a season over is a clock-driven operation, not a user action - so it
 * belongs here, where only Cloud Scheduler can trigger it.
 *
 * Monday 00:05 UTC: just past the week boundary, so a season that ends at
 * midnight is closed by the first run after it expires.
 */
export const weeklyRollOver = onSchedule(
  { schedule: "5 0 * * 1", timeZone: "Etc/UTC", region: REGION },
  async () => {
    try {
      const { nextSeasonId } = await seasonService.rollOverSeason();
      logger.info("Season rolled over", { nextSeasonId });
    } catch (error) {
      // failed-precondition simply means there was no season to close; that is
      // not an incident, so it must not page anyone.
      if ((error as { code?: string }).code === "failed-precondition") {
        logger.info("No current season to roll over; nothing to do.");
        return;
      }
      logger.error("Weekly season roll-over failed", error);
      throw error;
    }
  }
);
