/**
 * Unit tests for src/utils/serialization.ts
 *
 * Every callable response passes through serializeTimestamps. If it drops or
 * mangles a field the client's Zod validation rejects the whole response, so
 * this is load-bearing despite being small.
 */

import { serializeTimestamps } from "../../../src/utils/serialization";

const ISO = "2026-03-04T12:30:00.000Z";
const EPOCH_SECONDS = Math.floor(new Date(ISO).getTime() / 1000);

describe("serializeTimestamps", () => {
  describe("Date values", () => {
    it("converts a top-level Date to an ISO string", () => {
      expect(serializeTimestamps(new Date(ISO))).toBe(ISO);
    });

    it("converts a nested Date", () => {
      expect(serializeTimestamps({ due: new Date(ISO) })).toEqual({ due: ISO });
    });

    it("converts Dates inside arrays", () => {
      expect(serializeTimestamps([new Date(ISO), new Date(ISO)])).toEqual([
        ISO,
        ISO,
      ]);
    });

    it("converts Dates at arbitrary depth", () => {
      expect(
        serializeTimestamps({ a: { b: [{ c: new Date(ISO) }] } })
      ).toEqual({ a: { b: [{ c: ISO }] } });
    });
  });

  describe("Firestore Timestamp shapes", () => {
    it("uses toDate() when present", () => {
      const stamp = { toDate: () => new Date(ISO) };
      expect(serializeTimestamps({ createdAt: stamp })).toEqual({
        createdAt: ISO,
      });
    });

    it("converts the admin-SDK { seconds, nanoseconds } shape", () => {
      expect(
        serializeTimestamps({
          createdAt: { seconds: EPOCH_SECONDS, nanoseconds: 0 },
        })
      ).toEqual({ createdAt: ISO });
    });

    it("converts the serialized { _seconds, _nanoseconds } shape", () => {
      expect(
        serializeTimestamps({
          createdAt: { _seconds: EPOCH_SECONDS, _nanoseconds: 0 },
        })
      ).toEqual({ createdAt: ISO });
    });

    it("includes sub-second precision from nanoseconds", () => {
      expect(
        serializeTimestamps({
          at: { seconds: EPOCH_SECONDS, nanoseconds: 500_000_000 },
        })
      ).toEqual({ at: "2026-03-04T12:30:00.500Z" });
    });
  });

  describe("non-timestamp values", () => {
    it.each([
      ["a string", "hello"],
      ["a number", 42],
      ["zero", 0],
      ["true", true],
      ["false", false],
      ["null", null],
      ["undefined", undefined],
    ])("passes through %s unchanged", (_label, value) => {
      expect(serializeTimestamps(value)).toBe(value);
    });

    it("preserves a plain object's shape", () => {
      const input = { id: "d1", title: "Deck", views: 3, isPublic: false };
      expect(serializeTimestamps(input)).toEqual(input);
    });

    it("preserves an empty object and an empty array", () => {
      expect(serializeTimestamps({})).toEqual({});
      expect(serializeTimestamps([])).toEqual([]);
    });

    it("keeps a nested null instead of dropping the key", () => {
      expect(serializeTimestamps({ category: null })).toEqual({
        category: null,
      });
    });

    it("leaves an object that only partially looks like a Timestamp alone", () => {
      // seconds without nanoseconds is not convertible; it must survive as-is
      // rather than becoming null.
      expect(serializeTimestamps({ odd: { seconds: 5 } })).toEqual({
        odd: { seconds: 5 },
      });
    });
  });

  describe("purity", () => {
    it("does not mutate the input", () => {
      const date = new Date(ISO);
      const input = { due: date, nested: { at: date } };
      serializeTimestamps(input);

      expect(input.due).toBe(date);
      expect(input.nested.at).toBe(date);
    });

    it("returns a new object rather than the same reference", () => {
      const input = { a: 1 };
      expect(serializeTimestamps(input)).not.toBe(input);
    });
  });

  describe("realistic response payload", () => {
    it("serializes a deck-with-cards response end to end", () => {
      const result = serializeTimestamps({
        deck: {
          id: "d1",
          title: "Deck",
          createdAt: { seconds: EPOCH_SECONDS, nanoseconds: 0 },
          updatedAt: new Date(ISO),
          tags: ["a", "b"],
          category: null,
        },
        cards: [
          { id: "c1", cardAlgo: { due: new Date(ISO) } },
          { id: "c2", cardAlgo: { due: { toDate: () => new Date(ISO) } } },
        ],
        total: 2,
      });

      expect(result).toEqual({
        deck: {
          id: "d1",
          title: "Deck",
          createdAt: ISO,
          updatedAt: ISO,
          tags: ["a", "b"],
          category: null,
        },
        cards: [
          { id: "c1", cardAlgo: { due: ISO } },
          { id: "c2", cardAlgo: { due: ISO } },
        ],
        total: 2,
      });
    });
  });
});
