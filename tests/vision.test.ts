import { describe, expect, it } from "vitest";
import { visionSchema } from "../shared/types.ts";
import { defaultChallenges } from "../server/verification.ts";
import type { ItemReport } from "../shared/types.ts";

describe("visionSchema", () => {
  it("accepts the ideal shape", () => {
    const parsed = visionSchema.safeParse({
      category: "bag",
      colors: ["navy", "grey"],
      brand: "Wildcraft",
      material: "canvas",
      distinctiveMarks: ["broken zip"],
      visibleText: [],
      summary: "A navy canvas backpack.",
      confidence: 0.9,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.colors).toEqual(["navy", "grey"]);
  });

  it("coerces a string where a list is expected", () => {
    const parsed = visionSchema.safeParse({
      category: "phone",
      colors: "black",
      distinctiveMarks: "cracked screen, blue case",
      visibleText: "Aarav",
      summary: "A black phone.",
      confidence: 0.7,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.colors).toEqual(["black"]);
      expect(parsed.data.distinctiveMarks).toEqual(["cracked screen", "blue case"]);
      expect(parsed.data.visibleText).toEqual(["Aarav"]);
    }
  });

  it("tolerates missing optional keys", () => {
    const parsed = visionSchema.safeParse({ summary: "Something." });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.category).toBe("other");
      expect(parsed.data.colors).toEqual([]);
      expect(parsed.data.brand).toBeNull();
      expect(parsed.data.distinctiveMarks).toEqual([]);
    }
  });

  it("treats blank text as null rather than an empty string", () => {
    const parsed = visionSchema.safeParse({ summary: "x", brand: "   ", material: null });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.brand).toBeNull();
      expect(parsed.data.material).toBeNull();
    }
  });

  it("falls back to a safe confidence instead of discarding the analysis", () => {
    const parsed = visionSchema.safeParse({ summary: "x", confidence: 7 });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.confidence).toBeGreaterThanOrEqual(0);
      expect(parsed.data.confidence).toBeLessThanOrEqual(1);
    }
  });
});

function report(overrides: Partial<ItemReport> = {}): ItemReport {
  return {
    id: "id",
    kind: "lost",
    title: "Wallet",
    description: "Brown leather wallet",
    category: "wallet",
    colors: ["Brown"],
    brand: null,
    distinctiveMarks: [],
    location: "Main gate",
    occurredAt: "2026-12-09T10:00:00.000Z",
    photoUrl: null,
    vision: null,
    reporterName: "A",
    reporterContact: "a@b.co",
    status: "open",
    createdAt: "2026-12-09T10:00:00.000Z",
    ...overrides,
  };
}

describe("defaultChallenges", () => {
  it("always returns questions that a stranger could not answer from the report", () => {
    const challenges = defaultChallenges({ lost: report(), found: report({ kind: "found" }) });
    expect(challenges.length).toBeGreaterThanOrEqual(2);
    for (const challenge of challenges) {
      expect(challenge.question.length).toBeGreaterThan(10);
      expect(challenge.expected.length).toBeGreaterThan(0);
      expect(challenge.id).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it("asks about hidden contents for a wallet or bag", () => {
    const wallet = defaultChallenges({ lost: report(), found: report({ kind: "found" }) });
    expect(wallet.some((c) => /inside/i.test(c.question))).toBe(true);
  });

  it("uses visible text as a challenge when the finder recorded any", () => {
    const found = report({
      kind: "found",
      vision: {
        category: "wallet",
        colors: ["Brown"],
        brand: null,
        material: "leather",
        distinctiveMarks: [],
        visibleText: ["AARAV MENON"],
        summary: "A brown wallet.",
        confidence: 0.8,
      },
    });
    const challenges = defaultChallenges({ lost: report(), found });
    expect(challenges[0]?.question.toLowerCase()).toContain("text");
    expect(challenges[0]?.expected).toContain("AARAV MENON");
  });
});
