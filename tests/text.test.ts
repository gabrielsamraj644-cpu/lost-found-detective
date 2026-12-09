import { describe, expect, it } from "vitest";
import {
  canonicalToken,
  colorFamilies,
  dice,
  jaccard,
  locationSimilarity,
  stringSimilarity,
  timeSimilarity,
  tokenize,
} from "../shared/text.ts";

describe("tokenize", () => {
  it("lowercases and drops stopwords", () => {
    expect(tokenize("I lost my BLACK backpack near the library")).toEqual([
      "lost",
      "black",
      "backpack",
      "library",
    ]);
  });

  it("returns an empty array for empty input", () => {
    expect(tokenize("")).toEqual([]);
  });

  it("strips punctuation", () => {
    expect(tokenize("wallet, keys; phone!")).toEqual(["wallet", "keys", "phone"]);
  });
});

describe("canonicalToken", () => {
  it("maps synonyms to one group", () => {
    expect(canonicalToken("mobile")).toBe(canonicalToken("phone"));
    expect(canonicalToken("backpack")).toBe(canonicalToken("bag"));
  });

  it("handles simple plurals", () => {
    expect(canonicalToken("wallets")).toBe(canonicalToken("wallet"));
    expect(canonicalToken("phones")).toBe(canonicalToken("phone"));
  });
});

describe("colorFamilies", () => {
  it("merges shades into families", () => {
    const families = colorFamilies(["Maroon", "dark red"]);
    expect([...families]).toEqual(["red"]);
  });

  it("recognises grey and black", () => {
    const families = colorFamilies(["Charcoal", "gray"]);
    expect(families.has("black")).toBe(true);
    expect(families.has("grey")).toBe(true);
  });

  it("ignores non-colour words", () => {
    expect(colorFamilies(["leather"]).size).toBe(0);
  });
});

describe("set similarity", () => {
  it("scores identical sets as 1", () => {
    const a = new Set(["x", "y"]);
    expect(jaccard(a, new Set(["x", "y"]))).toBe(1);
    expect(dice(a, new Set(["x", "y"]))).toBe(1);
  });

  it("scores disjoint sets as 0", () => {
    expect(jaccard(new Set(["x"]), new Set(["y"]))).toBe(0);
  });

  it("never divides by zero", () => {
    expect(jaccard(new Set(), new Set())).toBe(0);
    expect(dice(new Set(), new Set(["x"]))).toBe(0);
  });

  it("scores partial overlap between 0 and 1", () => {
    const score = jaccard(new Set(["a", "b"]), new Set(["b", "c"]));
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });
});

describe("stringSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(stringSimilarity("library", "library")).toBe(1);
  });

  it("is case insensitive", () => {
    expect(stringSimilarity("Library", "library")).toBe(1);
  });

  it("gives a high score for a typo", () => {
    expect(stringSimilarity("library", "libary")).toBeGreaterThan(0.8);
  });

  it("gives a low score for unrelated strings", () => {
    expect(stringSimilarity("library", "cafeteria")).toBeLessThan(0.5);
  });

  it("returns 0 when either side is empty", () => {
    expect(stringSimilarity("", "library")).toBe(0);
  });
});

describe("locationSimilarity", () => {
  it("returns 1 for an exact match", () => {
    expect(locationSimilarity("Library, 2nd floor", "Library, 2nd floor")).toBe(1);
  });

  it("returns 0.7 for a shared building", () => {
    expect(locationSimilarity("Library, 2nd floor", "Library, ground floor")).toBe(0.7);
  });

  it("tolerates typos", () => {
    expect(locationSimilarity("Cafeteria", "Cafetaria")).toBeGreaterThan(0.4);
  });

  it("returns 0 for empty input", () => {
    expect(locationSimilarity("", "Library")).toBe(0);
  });
});

describe("timeSimilarity", () => {
  const base = "2026-12-09T10:00:00.000Z";

  it("treats a few hours apart as a perfect fit", () => {
    expect(timeSimilarity(base, "2026-12-09T13:00:00.000Z")).toBe(1);
  });

  it("decays across days", () => {
    const day = timeSimilarity(base, "2026-12-10T10:00:00.000Z");
    const week = timeSimilarity(base, "2026-12-16T10:00:00.000Z");
    expect(day).toBeGreaterThan(week);
    expect(week).toBeGreaterThan(0);
  });

  it("is symmetric", () => {
    expect(timeSimilarity(base, "2026-12-11T10:00:00.000Z")).toBe(
      timeSimilarity("2026-12-11T10:00:00.000Z", base),
    );
  });

  it("returns 0 for an unparseable date", () => {
    expect(timeSimilarity("not-a-date", base)).toBe(0);
  });
});
