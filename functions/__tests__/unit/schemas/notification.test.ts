/**
 * Request-schema tests for the notification API.
 *
 * Migrated out of __tests__/integration/notificationFunctions.test.ts, where
 * each of these booted the Firestore emulator to assert that Zod rejects a
 * missing field.
 *
 * `userId` is deliberately absent from both schemas: the caller's identity
 * comes from `request.auth.uid`, never from the payload. The schemas are
 * `.strict()`, so an injected `userId` is rejected here rather than reaching
 * the service - that is what the last case in each block checks.
 *
 * `createNotification`, `notifyStreakBroken` and `notifySeasonEnd` used to have
 * schemas tested in this file. Those callables are gone (see
 * FORBIDDEN_CALLABLE_ACTIONS in types/schemas/api/authorization.ts): they let
 * any client write an arbitrary notification, with an arbitrary deep link, to
 * any user's inbox, and had no caller in the app or the backend.
 */

import {
  GetNotificationsRequestSchema,
  MarkNotificationReadRequestSchema,
} from "memvocado-types";

describe("GetNotificationsRequestSchema", () => {
  it("accepts an empty payload", () => {
    expect(GetNotificationsRequestSchema.safeParse({}).success).toBe(true);
  });

  it("rejects an injected userId", () => {
    expect(
      GetNotificationsRequestSchema.safeParse({ userId: "someone-else" }).success
    ).toBe(false);
  });

  describe("limit", () => {
    it.each([1, 50, 200])("accepts %i", (limit) => {
      expect(GetNotificationsRequestSchema.safeParse({ limit }).success).toBe(
        true
      );
    });

    it.each([
      ["below the minimum", 0],
      ["above the maximum", 201],
      ["a non-integer", 1.5],
      ["a string", "10"],
    ])("rejects %s", (_label, limit) => {
      expect(GetNotificationsRequestSchema.safeParse({ limit }).success).toBe(
        false
      );
    });
  });
});

describe("MarkNotificationReadRequestSchema", () => {
  it("accepts a notificationId", () => {
    expect(
      MarkNotificationReadRequestSchema.safeParse({ notificationId: "n1" })
        .success
    ).toBe(true);
  });

  it.each([
    ["notificationId is missing", {}],
    ["notificationId is not a string", { notificationId: 1 }],
    ["a userId is injected", { notificationId: "n1", userId: "someone-else" }],
  ])("rejects when %s", (_label, payload) => {
    expect(MarkNotificationReadRequestSchema.safeParse(payload).success).toBe(
      false
    );
  });
});
