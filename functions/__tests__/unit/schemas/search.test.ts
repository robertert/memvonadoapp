/**
 * Request-schema tests for the search API.
 *
 * These used to run through the full callable stack against the Firestore
 * emulator, which is a very expensive way to assert that Zod rejects
 * `limit: 20.5`. Validation happens before any I/O, so it belongs here.
 */

import {
  SearchDecksRequestSchema,
  GetSearchLogsRequestSchema,
} from "memvocado-types";

describe("SearchDecksRequestSchema", () => {
  it("accepts a search text only", () => {
    expect(
      SearchDecksRequestSchema.safeParse({ searchText: "history" }).success
    ).toBe(true);
  });

  it("accepts filters only", () => {
    expect(
      SearchDecksRequestSchema.safeParse({
        filters: { category: "science", tags: ["biology"] },
      }).success
    ).toBe(true);
  });

  it("accepts an empty object (the handler enforces text-or-filters)", () => {
    expect(SearchDecksRequestSchema.safeParse({}).success).toBe(true);
  });

  it("rejects unknown keys", () => {
    expect(
      SearchDecksRequestSchema.safeParse({ searchText: "a", nope: 1 }).success
    ).toBe(false);
  });

  describe("searchText", () => {
    it("rejects a non-string", () => {
      expect(
        SearchDecksRequestSchema.safeParse({ searchText: 123 }).success
      ).toBe(false);
    });
  });

  describe("userId", () => {
    it("rejects a non-string", () => {
      expect(
        SearchDecksRequestSchema.safeParse({ searchText: "a", userId: 123 })
          .success
      ).toBe(false);
    });
  });

  describe("filters", () => {
    it("rejects a non-object", () => {
      expect(
        SearchDecksRequestSchema.safeParse({ filters: "invalid" }).success
      ).toBe(false);
    });

    it("rejects unknown filter keys", () => {
      expect(
        SearchDecksRequestSchema.safeParse({ filters: { nope: "x" } }).success
      ).toBe(false);
    });

    it("rejects non-string tags", () => {
      expect(
        SearchDecksRequestSchema.safeParse({ filters: { tags: [1, 2] } })
          .success
      ).toBe(false);
    });
  });

  describe("limit", () => {
    it.each([1, 20, 100])("accepts %i", (limit) => {
      expect(
        SearchDecksRequestSchema.safeParse({ searchText: "a", limit }).success
      ).toBe(true);
    });

    it.each([
      ["a string", "20"],
      ["an object", {}],
      ["below the minimum", 0],
      ["above the maximum", 101],
      ["a float", 20.5],
    ])("rejects %s", (_label, limit) => {
      expect(
        SearchDecksRequestSchema.safeParse({ searchText: "a", limit }).success
      ).toBe(false);
    });
  });
});

describe("GetSearchLogsRequestSchema", () => {
  // The schema carries no identity: the handler reads the caller from
  // request.auth.uid. It used to take `userId`, so anyone could read anyone
  // else's search history by naming them.
  it("accepts an empty payload", () => {
    expect(GetSearchLogsRequestSchema.safeParse({}).success).toBe(true);
  });

  it("rejects an injected userId", () => {
    expect(
      GetSearchLogsRequestSchema.safeParse({ userId: "someone-else" }).success
    ).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(GetSearchLogsRequestSchema.safeParse({ nope: true }).success).toBe(
      false
    );
  });
});
