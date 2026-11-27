import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import {
  GetLeaderboardRequestSchema,
  GetUserRankingRequestSchema,
  GetFollowingRankingsRequestSchema,
  GetLeaderboardResponseSchema,
  GetUserRankingResponseSchema,
  GetFollowingRankingsResponseSchema,
} from "memvocado-types";
import { FirestoreRankingRepository } from "../repositories/firestore/FirestoreRankingRepository";
import { RankingService } from "../services/RankingService";
import { serializeTimestamps } from "../utils/serialization";
import { createDispatcher } from "../utils/dispatch";
import { requireAuth } from "../utils/auth";

const rankingRepo = new FirestoreRankingRepository();
const rankingService = new RankingService(rankingRepo);

export const getLeaderboard = async (request: CallableRequest) => {
    // Had no auth check at all and read the ranking of whatever userId the
    // payload named.
    const userId = requireAuth(request);

    const parsed = GetLeaderboardRequestSchema.safeParse(request.data || {});
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "Invalid request data", {
        issues: parsed.error.issues,
      });
    }

    const { seasonId } = parsed.data;

    try {
      const result = await rankingService.getLeaderboard(userId, seasonId);
      GetLeaderboardResponseSchema.parse(result);
      return serializeTimestamps(result);
    } catch (error) {
      logger.error("Error getting leaderboard", error);
      if (error instanceof z.ZodError) {
        throw new HttpsError("internal", "Invalid response format");
      }
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Failed to get leaderboard");
    }
  };

export const getUserRanking = async (request: CallableRequest) => {
    const userId = requireAuth(request);

    const parsed = GetUserRankingRequestSchema.safeParse(request.data || {});
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "Invalid request data", {
        issues: parsed.error.issues,
      });
    }

    const { seasonId } = parsed.data;

    try {
      const result = await rankingService.getUserRanking(userId, seasonId);
      GetUserRankingResponseSchema.parse(result);
      return serializeTimestamps(result);
    } catch (error) {
      logger.error("Error getting user ranking", error);
      if (error instanceof z.ZodError) {
        throw new HttpsError("internal", "Invalid response format");
      }
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Failed to get user ranking");
    }
  };

export const getFollowingRankings = async (request: CallableRequest) => {
    const userId = requireAuth(request);

    const parsed = GetFollowingRankingsRequestSchema.safeParse(
      request.data || {}
    );
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "Invalid request data", {
        issues: parsed.error.issues,
      });
    }

    const { seasonId } = parsed.data;

    try {
      const result = await rankingService.getFollowingRankings(
        userId,
        seasonId
      );
      GetFollowingRankingsResponseSchema.parse(result);
      return serializeTimestamps(result);
    } catch (error) {
      logger.error("Error getting following rankings", error);
      if (error instanceof z.ZodError) {
        throw new HttpsError("internal", "Invalid response format");
      }
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Failed to get following rankings");
    }
  };

export const rankingApi = onCall(createDispatcher("rankingApi", { getLeaderboard, getUserRanking, getFollowingRankings }));
