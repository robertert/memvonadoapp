import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import {
  GetSearchLogsRequestSchema,
  GetSearchLogsResponseSchema,
  SearchDecksRequestSchema,
  SearchDecksResponseSchema,
} from "memvocado-types";
import { serializeTimestamps } from "../utils/serialization";
import { FirestoreDeckRepository } from "../repositories/firestore/FirestoreDeckRepository";
import { FirestoreUserRepository } from "../repositories/firestore/FirestoreUserRepository";
import { SearchService } from "../services/SearchService";
import { createDispatcher } from "../utils/dispatch";
import { requireAuth } from "../utils/auth";

const deckRepo = new FirestoreDeckRepository();
const userRepo = new FirestoreUserRepository();
const searchService = new SearchService(deckRepo, userRepo);

const handleZodError = (error: unknown, context: string) => {
  if (error instanceof z.ZodError) {
    logger.error(`${context}: response validation failed`, error.errors);
    throw new HttpsError("internal", "Invalid response format");
  }
};

export const searchDecks = async (request: CallableRequest) => {
  // The search is logged against the caller, so a client-supplied userId let
  // anyone write entries into another user's search history.
  const userId = requireAuth(request);

  const parsed = SearchDecksRequestSchema.safeParse(request.data || {});
  if (!parsed.success) {
    throw new HttpsError("invalid-argument", "Invalid request data", { issues: parsed.error.issues });
  }

  const { searchText, filters, limit = 20 } = parsed.data;

  if (!searchText && !filters) {
    throw new HttpsError("invalid-argument", "Search text or filters required");
  }

  try {
    const { results, total } = await searchService.searchDecks({ searchText, filters, userId, limit });
    const rawResponse = { results, total };
    SearchDecksResponseSchema.parse(rawResponse);
    return serializeTimestamps(rawResponse);
  } catch (error) {
    logger.error("Error searching decks", error);
    handleZodError(error, "searchDecks");
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Search failed");
  }
};

export const getSearchLogs = async (request: CallableRequest) => {
  const userId = requireAuth(request);

  const parsed = GetSearchLogsRequestSchema.safeParse(request.data || {});
  if (!parsed.success) {
    throw new HttpsError("invalid-argument", "Invalid request data", { issues: parsed.error.issues });
  }

  try {
    const logs = await searchService.getSearchLogs(userId);
    const rawResponse = { logs };
    GetSearchLogsResponseSchema.parse(rawResponse);
    return serializeTimestamps(rawResponse);
  } catch (error) {
    logger.error("Error getting search logs", error);
    handleZodError(error, "getSearchLogs");
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Failed to get search logs");
  }
};

export const searchApi = onCall(createDispatcher("searchApi", { searchDecks, getSearchLogs }));
