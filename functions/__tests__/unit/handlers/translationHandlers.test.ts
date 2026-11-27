/**
 * Unit tests for translationHandlers and avoQueryHandlers.
 *
 * Both were previously untested at any level. They are thin wrappers, so the
 * risk is entirely in the plumbing: auth gate, request validation, forwarding
 * the caller uid (these endpoints are metered per user), and error mapping.
 */

const mockTranslationService = {
  translate: jest.fn(),
  getLimit: jest.fn(),
  getSuggestions: jest.fn(),
};

const mockAvoQueryService = {
  query: jest.fn(),
  getLimit: jest.fn(),
};

jest.mock("firebase-functions/v2/https", () => {
  class HttpsError extends Error {
    code: string;
    details?: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }
  return {
    onCall: (optsOrFn: unknown, fn?: unknown) =>
      typeof optsOrFn === "function" ? optsOrFn : fn,
    HttpsError,
  };
});

jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));

jest.mock("firebase-admin/firestore", () => ({
  getFirestore: jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(), get: jest.fn() })),
  })),
  FieldValue: { serverTimestamp: () => ({}), increment: (n: number) => n },
  Timestamp: { now: () => ({ toDate: () => new Date() }) },
}));

jest.mock(
  "../../../src/repositories/firestore/FirestoreUsageRepository",
  () => ({ FirestoreUsageRepository: jest.fn().mockImplementation(() => ({})) })
);

jest.mock("../../../src/services/TranslationService", () => ({
  TranslationService: jest.fn().mockImplementation(() => mockTranslationService),
}));

jest.mock("../../../src/services/AvoQueryService", () => ({
  AvoQueryService: jest.fn().mockImplementation(() => mockAvoQueryService),
}));

import {
  translateText,
  getTranslationLimit,
  getTranslationSuggestions,
} from "../../../src/handlers/translationHandlers";
import {
  avoQuery,
  getAvoQueryLimit,
} from "../../../src/handlers/avoQueryHandlers";

type Handler = (request: unknown) => Promise<unknown>;

const auth = { uid: "user-1", token: { email: "u@test.com" } };

const validTranslate = {
  text: "hello",
  fromLanguage: "en",
  toLanguage: "pl",
};

const translateResult = {
  success: true,
  translatedText: "cześć",
  fromLanguage: "en",
  toLanguage: "pl",
  remainingToday: 9,
  isLimitReached: false,
};

const limitResult = {
  usedToday: 1,
  remainingToday: 9,
  dailyLimit: 10,
  isLimitReached: false,
  resetsAt: new Date("2026-03-05T00:00:00Z").toISOString(),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTranslationService.translate.mockResolvedValue(translateResult);
  mockTranslationService.getLimit.mockResolvedValue(limitResult);
  mockTranslationService.getSuggestions.mockResolvedValue(["cześć", "witaj"]);
  mockAvoQueryService.getLimit.mockResolvedValue(limitResult);
});

describe("translateText", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (translateText as Handler)({ auth: null, data: validTranslate })
    ).rejects.toMatchObject({ code: "unauthenticated" });
    expect(mockTranslationService.translate).not.toHaveBeenCalled();
  });

  it("rejects an invalid request", async () => {
    await expect(
      (translateText as Handler)({ auth, data: {} })
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockTranslationService.translate).not.toHaveBeenCalled();
  });

  it("forwards the caller uid so usage is metered per user", async () => {
    await (translateText as Handler)({ auth, data: validTranslate });

    expect(mockTranslationService.translate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", text: "hello" })
    );
  });

  it("returns the service result", async () => {
    await expect(
      (translateText as Handler)({ auth, data: validTranslate })
    ).resolves.toMatchObject({ translatedText: "cześć" });
  });

  it("surfaces a limit-reached result rather than throwing", async () => {
    mockTranslationService.translate.mockResolvedValueOnce({
      ...translateResult,
      success: false,
      translatedText: null,
      remainingToday: 0,
      isLimitReached: true,
    });

    await expect(
      (translateText as Handler)({ auth, data: validTranslate })
    ).resolves.toMatchObject({ isLimitReached: true, success: false });
  });

  it("maps an unexpected service failure to internal", async () => {
    mockTranslationService.translate.mockRejectedValueOnce(new Error("boom"));

    await expect(
      (translateText as Handler)({ auth, data: validTranslate })
    ).rejects.toMatchObject({ code: "internal" });
  });
});

describe("getTranslationLimit", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (getTranslationLimit as Handler)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("queries the limit for the caller", async () => {
    await (getTranslationLimit as Handler)({ auth, data: {} });
    expect(mockTranslationService.getLimit).toHaveBeenCalledWith("user-1");
  });

  it("maps a service failure to internal", async () => {
    mockTranslationService.getLimit.mockRejectedValueOnce(new Error("boom"));

    await expect(
      (getTranslationLimit as Handler)({ auth, data: {} })
    ).rejects.toMatchObject({ code: "internal" });
  });
});

describe("getTranslationSuggestions", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (getTranslationSuggestions as Handler)({
        auth: null,
        data: validTranslate,
      })
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects an invalid request", async () => {
    await expect(
      (getTranslationSuggestions as Handler)({ auth, data: {} })
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("returns suggestions marked as uncached", async () => {
    await expect(
      (getTranslationSuggestions as Handler)({ auth, data: validTranslate })
    ).resolves.toEqual({ suggestions: ["cześć", "witaj"], cached: false });
  });

  it("maps a service failure to internal", async () => {
    mockTranslationService.getSuggestions.mockRejectedValueOnce(
      new Error("boom")
    );

    await expect(
      (getTranslationSuggestions as Handler)({ auth, data: validTranslate })
    ).rejects.toMatchObject({ code: "internal" });
  });
});

describe("avoQuery", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (avoQuery as Handler)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
    expect(mockAvoQueryService.query).not.toHaveBeenCalled();
  });

  it("rejects an invalid request", async () => {
    await expect(
      (avoQuery as Handler)({ auth, data: {} })
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockAvoQueryService.query).not.toHaveBeenCalled();
  });
});

describe("getAvoQueryLimit", () => {
  it("rejects an anonymous caller", async () => {
    await expect(
      (getAvoQueryLimit as Handler)({ auth: null, data: {} })
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("queries the limit for the caller", async () => {
    await (getAvoQueryLimit as Handler)({ auth, data: {} });
    expect(mockAvoQueryService.getLimit).toHaveBeenCalledWith("user-1");
  });

  it("maps a service failure to internal", async () => {
    mockAvoQueryService.getLimit.mockRejectedValueOnce(new Error("boom"));

    await expect(
      (getAvoQueryLimit as Handler)({ auth, data: {} })
    ).rejects.toMatchObject({ code: "internal" });
  });
});
