/**
 * Unit tests for utils/deepLinks.ts
 *
 * Pure string logic. expo-linking is stubbed with a minimal parser so the
 * custom-scheme branch can run without a native module.
 */

jest.mock("expo-linking", () => ({
  parse: (url: string) => {
    const withoutScheme = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
    const [pathPart, queryPart] = withoutScheme.split("?");
    const segments = pathPart.split("/");
    const hostname = segments[0] || null;
    const path = segments.slice(1).join("/") || null;
    const queryParams: Record<string, string> = {};
    if (queryPart) {
      for (const pair of queryPart.split("&")) {
        const [k, v = ""] = pair.split("=");
        if (k) queryParams[k] = v;
      }
    }
    return { hostname, path, queryParams };
  },
}));

import {
  slugify,
  buildUserShareUrl,
  buildDeckShareUrl,
  buildLeaderboardShareUrl,
  buildUserShareMessage,
  buildDeckShareMessage,
  parseDeepLinkUrl,
} from "../../utils/deepLinks";

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("My First Deck")).toBe("my-first-deck");
  });

  it("transliterates Polish characters", () => {
    expect(slugify("Zażółć gęślą jaźń")).toBe("zazolc-gesla-jazn");
  });

  it("transliterates uppercase Polish characters", () => {
    expect(slugify("ŁÓDŹ")).toBe("lodz");
  });

  it("strips remaining diacritics", () => {
    expect(slugify("Café Naïve")).toBe("cafe-naive");
  });

  it("collapses runs of separators into a single hyphen", () => {
    expect(slugify("a   b___c!!!d")).toBe("a-b-c-d");
  });

  it("trims leading and trailing hyphens", () => {
    expect(slugify("  !hello!  ")).toBe("hello");
  });

  it("caps the result at 80 characters", () => {
    expect(slugify("a".repeat(200))).toHaveLength(80);
  });

  it("returns an empty string when nothing survives", () => {
    expect(slugify("!!!")).toBe("");
    expect(slugify("")).toBe("");
  });

  it("keeps digits", () => {
    expect(slugify("Top 100 Words")).toBe("top-100-words");
  });
});

describe("URL building", () => {
  it("builds a user URL", () => {
    expect(buildUserShareUrl("robert")).toBe(
      "https://memvocado.com/user/robert"
    );
  });

  it("percent-encodes a username", () => {
    expect(buildUserShareUrl("a b")).toBe("https://memvocado.com/user/a%20b");
  });

  it("builds a deck URL with a slug", () => {
    expect(buildDeckShareUrl("d1", "My Deck")).toBe(
      "https://memvocado.com/deck/d1/my-deck"
    );
  });

  it("builds a deck URL even when the title slugs to nothing", () => {
    expect(buildDeckShareUrl("d1", "!!!")).toBe(
      "https://memvocado.com/deck/d1/"
    );
  });

  it("builds the leaderboard URL", () => {
    expect(buildLeaderboardShareUrl()).toBe("https://memvocado.com/leaderboard");
  });
});

describe("share messages", () => {
  it("embeds the profile URL", () => {
    const msg = buildUserShareMessage("robert");
    expect(msg).toContain("@robert");
    expect(msg).toContain(buildUserShareUrl("robert"));
  });

  it("embeds the deck URL and the original (unslugged) title", () => {
    const msg = buildDeckShareMessage("Zażółć gęślą", "d1");
    expect(msg).toContain('"Zażółć gęślą"');
    expect(msg).toContain(buildDeckShareUrl("d1", "Zażółć gęślą"));
  });
});

describe("parseDeepLinkUrl - universal links", () => {
  it("parses a user link", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/user/robert")).toEqual({
      type: "user",
      params: { username: "robert" },
    });
  });

  it("decodes a percent-encoded username", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/user/a%20b")).toEqual({
      type: "user",
      params: { username: "a b" },
    });
  });

  it("parses a deck link and ignores the slug", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/deck/d1/my-deck")).toEqual({
      type: "deck",
      params: { deckId: "d1" },
    });
  });

  it("parses a deck link without a slug", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/deck/d1")).toEqual({
      type: "deck",
      params: { deckId: "d1" },
    });
  });

  it("parses the leaderboard link", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/leaderboard")).toEqual({
      type: "leaderboard",
      params: {},
    });
  });

  it("accepts http as well as https", () => {
    expect(parseDeepLinkUrl("http://memvocado.com/leaderboard").type).toBe(
      "leaderboard"
    );
  });

  it("returns unknown for an unrecognised path", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/nope").type).toBe("unknown");
  });

  it("returns unknown for a bare domain", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/").type).toBe("unknown");
  });

  it("returns unknown when the user segment has no username", () => {
    expect(parseDeepLinkUrl("https://memvocado.com/user").type).toBe("unknown");
  });

  it("round-trips a URL built by buildDeckShareUrl", () => {
    const url = buildDeckShareUrl("deck-123", "Zażółć gęślą jaźń");
    expect(parseDeepLinkUrl(url)).toEqual({
      type: "deck",
      params: { deckId: "deck-123" },
    });
  });

  it("round-trips a URL built by buildUserShareUrl", () => {
    const url = buildUserShareUrl("robert");
    expect(parseDeepLinkUrl(url)).toEqual({
      type: "user",
      params: { username: "robert" },
    });
  });
});

describe("parseDeepLinkUrl - custom scheme", () => {
  it("parses an add link with all params", () => {
    expect(
      parseDeepLinkUrl("memvocado://add?term=cat&deck=d1&source=share")
    ).toEqual({
      type: "add",
      params: { term: "cat", deck: "d1", source: "share" },
    });
  });

  it("omits params that were not supplied", () => {
    expect(parseDeepLinkUrl("memvocado://add?term=cat")).toEqual({
      type: "add",
      params: { term: "cat" },
    });
  });

  it("decodes a percent-encoded term", () => {
    const route = parseDeepLinkUrl("memvocado://add?term=hello%20world");
    expect(route.params.term).toBe("hello world");
  });

  it("parses a user link", () => {
    expect(parseDeepLinkUrl("memvocado://user/robert")).toEqual({
      type: "user",
      params: { username: "robert" },
    });
  });

  it("parses a deck link", () => {
    expect(parseDeepLinkUrl("memvocado://deck/d1")).toEqual({
      type: "deck",
      params: { deckId: "d1" },
    });
  });

  it("parses a deck link with a trailing slug", () => {
    expect(parseDeepLinkUrl("memvocado://deck/d1/my-deck")).toEqual({
      type: "deck",
      params: { deckId: "d1" },
    });
  });

  it("parses the leaderboard link", () => {
    expect(parseDeepLinkUrl("memvocado://leaderboard")).toEqual({
      type: "leaderboard",
      params: {},
    });
  });

  it("returns unknown for an unrecognised host", () => {
    expect(parseDeepLinkUrl("memvocado://nope").type).toBe("unknown");
  });
});
