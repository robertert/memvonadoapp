/**
 * Request-schema tests for the auth API.
 *
 * Migrated out of __tests__/integration/authHandlers.test.ts. Username rules
 * (length, charset) are pure schema concerns; uniqueness is not, and stays in
 * the integration suite because it needs a real Firestore query.
 */

import {
  CompleteOnboardingRequestSchema,
  CheckUsernameAvailabilityRequestSchema,
  EnsureUserDocumentRequestSchema,
} from "memvocado-types";

describe("EnsureUserDocumentRequestSchema", () => {
  it("accepts an empty request", () => {
    expect(EnsureUserDocumentRequestSchema.safeParse({}).success).toBe(true);
  });

  it("rejects unknown keys", () => {
    expect(
      EnsureUserDocumentRequestSchema.safeParse({ userId: "u1" }).success
    ).toBe(false);
  });
});

describe("username rules", () => {
  // completeOnboarding and checkUsernameAvailability share the same constraint.
  const cases: Array<[string, (u: string) => boolean]> = [
    [
      "CompleteOnboardingRequestSchema",
      (username) =>
        CompleteOnboardingRequestSchema.safeParse({
          username,
          interests: ["programming"],
        }).success,
    ],
    [
      "CheckUsernameAvailabilityRequestSchema",
      (username) =>
        CheckUsernameAvailabilityRequestSchema.safeParse({ username }).success,
    ],
  ];

  for (const [name, parse] of cases) {
    describe(name, () => {
      it.each(["abc", "user_123", "A".repeat(32)])(
        "accepts %s",
        (username) => {
          expect(parse(username)).toBe(true);
        }
      );

      it("rejects a username shorter than 3 characters", () => {
        expect(parse("ab")).toBe(false);
      });

      it("rejects a username longer than 32 characters", () => {
        expect(parse("a".repeat(33))).toBe(false);
      });

      it.each([
        ["a space", "user name"],
        ["a hyphen", "user-name"],
        ["a dot", "user.name"],
        ["an at sign", "user@name"],
        ["an emoji", "user😀"],
      ])("rejects a username containing %s", (_label, username) => {
        expect(parse(username)).toBe(false);
      });
    });
  }
});

describe("CompleteOnboardingRequestSchema", () => {
  it("accepts a username with interests", () => {
    expect(
      CompleteOnboardingRequestSchema.safeParse({
        username: "testuser",
        interests: ["programming", "music"],
      }).success
    ).toBe(true);
  });

  it.each([
    ["username is missing", { interests: ["a"] }],
    ["interests is missing", { username: "testuser" }],
    ["interests is empty", { username: "testuser", interests: [] }],
    ["interests is not an array", { username: "testuser", interests: "a" }],
    [
      "interests holds non-strings",
      { username: "testuser", interests: [1, 2] },
    ],
    [
      "there is an unknown key",
      { username: "testuser", interests: ["a"], nope: 1 },
    ],
  ])("rejects when %s", (_label, payload) => {
    expect(CompleteOnboardingRequestSchema.safeParse(payload).success).toBe(
      false
    );
  });
});

describe("CheckUsernameAvailabilityRequestSchema", () => {
  it("requires username", () => {
    expect(CheckUsernameAvailabilityRequestSchema.safeParse({}).success).toBe(
      false
    );
  });

  it("rejects a non-string username", () => {
    expect(
      CheckUsernameAvailabilityRequestSchema.safeParse({ username: 1 }).success
    ).toBe(false);
  });
});
