import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions";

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
