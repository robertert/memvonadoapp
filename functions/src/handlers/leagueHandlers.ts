import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import {
  GetLeagueInfoRequestSchema,
  GetUserGroupRequestSchema,
} from "memvocado-types/schemas/api/league";
import {
  GetLeagueInfoResponseSchema,
  GetUserGroupResponseSchema,
  GetAllLeaguesInfoResponseSchema,
} from "../types/common";
import { FirestoreLeagueRepository } from "../repositories/firestore/FirestoreLeagueRepository";
import { LeagueService } from "../services/LeagueService";
import { serializeTimestamps } from "../utils/serialization";
import { createDispatcher } from "../utils/dispatch";
import { requireAuth } from "../utils/auth";

const leagueRepo = new FirestoreLeagueRepository();
const leagueService = new LeagueService(leagueRepo);

export const getLeagueInfo = async (request: CallableRequest) => {
    requireAuth(request);

    const parsed = GetLeagueInfoRequestSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "Invalid request data", {
        issues: parsed.error.issues,
      });
    }

    const { leagueNumber } = parsed.data;

    try {
      const result = leagueService.getLeagueInfo(leagueNumber);
      GetLeagueInfoResponseSchema.parse(result);
      return serializeTimestamps(result);
    } catch (error) {
      logger.error("Error getting league info", error);
      if (error instanceof z.ZodError) {
        throw new HttpsError("internal", "Invalid response format");
      }
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Failed to get league info");
    }
  };

export const getAllLeaguesInfo = async (request: CallableRequest) => {
    requireAuth(request);

    try {
      const result = leagueService.getAllLeaguesInfo();
      GetAllLeaguesInfoResponseSchema.parse(result);
      return serializeTimestamps(result);
    } catch (error) {
      logger.error("Error getting all leagues info", error);
      if (error instanceof z.ZodError) {
        throw new HttpsError("internal", "Invalid response format");
      }
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Failed to get all leagues info");
    }
  };

export const getUserGroup = async (request: CallableRequest) => {
    // Was: authenticated but not authorized - it checked that *somebody* was
    // signed in and then read the group of whatever userId the payload named.
    const userId = requireAuth(request);

    const parsed = GetUserGroupRequestSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "Invalid request data", {
        issues: parsed.error.issues,
      });
    }

    const { seasonId } = parsed.data;

    try {
      const result = await leagueService.getUserGroup(userId, seasonId);
      GetUserGroupResponseSchema.parse(result);
      return serializeTimestamps(result);
    } catch (error) {
      logger.error("Error getting user group", error);
      if (error instanceof z.ZodError) {
        throw new HttpsError("internal", "Invalid response format");
      }
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Failed to get user group");
    }
  };

export const leagueApi = onCall(createDispatcher("leagueApi", { getLeagueInfo, getAllLeaguesInfo, getUserGroup }));
