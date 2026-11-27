import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { createDispatcher } from "../utils/dispatch";
import { requireAuth } from "../utils/auth";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import { UserSchema } from "memvocado-types";
import {
  GetNotificationsRequestSchema,
  MarkNotificationReadRequestSchema,
  GetNotificationsResponseSchema,
  MarkNotificationReadResponseSchema,
} from "memvocado-types/schemas/api/notification";
import { serializeTimestamps } from "../utils/serialization";
import { FirestoreNotificationRepository } from "../repositories/firestore/FirestoreNotificationRepository";
import { NotificationService } from "../services/NotificationService";

const notifRepo = new FirestoreNotificationRepository();
const notifService = new NotificationService(notifRepo);

const handleZodError = (error: unknown, context: string) => {
  if (error instanceof z.ZodError) {
    logger.error(`${context}: response validation failed`, error.errors);
    throw new HttpsError("internal", "Invalid response format");
  }
};

export const getNotifications = async (request: CallableRequest) => {
  const userId = requireAuth(request);

  const parsed = GetNotificationsRequestSchema.safeParse(request.data || {});
  if (!parsed.success) {
    throw new HttpsError("invalid-argument", "Invalid request data", { issues: parsed.error.issues });
  }

  const { limit = 50 } = parsed.data;

  try {
    const notifications = await notifService.getNotifications(userId, limit);
    const rawResponse = { notifications };
    GetNotificationsResponseSchema.parse(rawResponse);
    return serializeTimestamps(rawResponse);
  } catch (error) {
    logger.error("Error getting notifications", error);
    handleZodError(error, "getNotifications");
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Failed to get notifications");
  }
};

export const markNotificationRead = async (request: CallableRequest) => {
  const userId = requireAuth(request);

  const parsed = MarkNotificationReadRequestSchema.safeParse(request.data || {});
  if (!parsed.success) {
    throw new HttpsError("invalid-argument", "Invalid request data", { issues: parsed.error.issues });
  }

  const { notificationId } = parsed.data;

  try {
    await notifService.markRead(userId, notificationId);
    const rawResponse = { success: true };
    MarkNotificationReadResponseSchema.parse(rawResponse);
    return serializeTimestamps(rawResponse);
  } catch (error) {
    logger.error("Error marking notification as read", error);
    handleZodError(error, "markNotificationRead");
    if (error instanceof HttpsError) throw error;
    if ((error as { code?: string }).code === "not-found") {
      throw new HttpsError("not-found", "Notification not found");
    }
    throw new HttpsError("internal", "Failed to mark notification as read");
  }
};

export const onLeagueAdvance = onDocumentWritten("users/{userId}", async (event) => {
  const beforeDataRaw = event.data?.before.data();
  const afterDataRaw = event.data?.after.data();

  if (!beforeDataRaw || !afterDataRaw) return;

  try {
    const beforeData = UserSchema.parse(beforeDataRaw);
    const afterData = UserSchema.parse(afterDataRaw);

    const beforeLeague = beforeData.league ?? 1;
    const afterLeague = afterData.league ?? 1;

    if (afterLeague > beforeLeague && afterLeague <= 15) {
      const userId = event.params.userId;
      await notifService.notifyLeagueAdvance(userId, beforeLeague, afterLeague);
      logger.info("League advance notification created", { userId, fromLeague: beforeLeague, toLeague: afterLeague });
    }
  } catch (error) {
    logger.error("Error in onLeagueAdvance", error);
    if (error instanceof z.ZodError) {
      logger.error("User data validation failed", error.errors);
    }
  }
});

export const notificationApi = onCall(createDispatcher("notificationApi", { getNotifications, markNotificationRead }));
