import { describe, expect, it } from "vitest";
import {
  MATCH_THRESHOLD,
  confidenceLabel,
  rankMatches,
  scorePair,
} from "../shared/matching.ts";
import type { ItemReport } from "../shared/types.ts";

function report(overrides: Partial<ItemReport> = {}): ItemReport {
  return {
    id: overrides.id ?? "id-1",
    kind: overrides.kind ?? "lost",
    title: overrides.title ?? "Black backpack",
    description: overrides.description ?? "Navy canvas backpack with a broken front zip",
    category: overrides.category ?? "bag",
    colors: overrides.colors ?? ["Navy"],
    brand: overrides.brand ?? null,
    distinctiveMarks: overrides.distinctiveMarks ?? ["broken zip"],
    location: overrides.location ?? "Library, 2nd floor",
    occurredAt: overrides.occurredAt ?? "2026-12-09T10:00:00.000Z",
    photoUrl: overrides.photoUrl ?? null,
    vision: overrides.vision ?? null,
    reporterName: overrides.reporterName ?? "Aarav",
    reporterContact: overrides.reporterContact ?? "aarav@college.edu",
    status: overrides.status ?? "open",
    createdAt: overrides.createdAt ?? "2026-12-09T10:05:00.000Z",
  };
}

describe("scorePair", () => {
  it("scores an identical pair very high", () => {
    const lost = report({ id: "lost", kind: "lost" });
    const found = report({ id: "found", kind: "found" });
    const { score, reasons } = scorePair(lost, found);
    expect(score).toBeGreaterThan(0.85);
    expect(reasons.length).toBeGreaterThan(3);
  });

  it("keeps the score inside 0..1", () => {
    const { score } = scorePair(report(), report({ id: "b", kind: "found" }));
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(1);
  });

  it("scores unrelated items low", () => {
    const lost = report({ id: "l", kind: "lost", category: "phone", title: "iPhone 13", description: "Cracked screen, blue case", colors: ["Blue"], distinctiveMarks: ["cracked screen"] });
    const found = report({
      id: "f",
      kind: "found",
      category: "book",
      title: "Physics textbook",
      description: "Hardcover physics textbook, third edition",
      colors: ["Green"],
      distinctiveMarks: ["name written inside"],
      location: "Cafeteria",
      occurredAt: "2026-12-01T10:00:00.000Z",
    });
    const { score } = scorePair(lost, found);
    expect(score).toBeLessThan(MATCH_THRESHOLD);
  });

  it("penalises a hard category conflict", () => {
    const lost = report({ id: "l", kind: "lost", category: "id-card", title: "Student ID card", description: "College ID card with photo" });
    const found = report({ id: "f", kind: "found", category: "book", title: "Student ID card", description: "College ID card found on a bench" });
    const { score } = scorePair(lost, found);
    expect(score).toBeLessThan(0.5);
  });

  it("rewards a matching location", () => {
    const near = scorePair(
      report({ id: "l", kind: "lost", location: "Library, 2nd floor" }),
      report({ id: "f", kind: "found", location: "Library, 2nd floor" }),
    );
    const far = scorePair(
      report({ id: "l", kind: "lost", location: "Library, 2nd floor" }),
      report({ id: "f", kind: "found", location: "Sports complex" }),
    );
    expect(near.score).toBeGreaterThan(far.score);
  });

  it("explains why a pair matched", () => {
    const { reasons } = scorePair(report(), report({ id: "b", kind: "found" }));
    const labels = reasons.map((r) => r.label);
    expect(labels).toContain("Same category");
    expect(labels).toContain("Same location");
  });

  it("works regardless of argument order", () => {
    const lost = report({ id: "l", kind: "lost" });
    const found = report({ id: "f", kind: "found" });
    expect(scorePair(lost, found).score).toBeCloseTo(scorePair(found, lost).score, 5);
  });
});

describe("rankMatches", () => {
  it("only returns opposite-kind reports", () => {
    const subject = report({ id: "s", kind: "lost" });
    const pool = [
      report({ id: "f1", kind: "found" }),
      report({ id: "l2", kind: "lost" }),
    ];
    const ranked = rankMatches(subject, pool, 0);
    expect(ranked.map((r) => r.report.id)).toEqual(["f1"]);
  });

  it("sorts by score descending", () => {
    const subject = report({ id: "s", kind: "lost" });
    const pool = [
      report({ id: "weak", kind: "found", category: "book", title: "Book", description: "A book", colors: [], distinctiveMarks: [], location: "Sports complex" }),
      report({ id: "strong", kind: "found" }),
    ];
    const ranked = rankMatches(subject, pool, 0);
    expect(ranked[0]?.report.id).toBe("strong");
  });

  it("drops results below the threshold", () => {
    const subject = report({ id: "s", kind: "lost", category: "phone" });
    const pool = [report({ id: "book", kind: "found", category: "book", title: "Novel", description: "A paperback novel", colors: [], distinctiveMarks: [], location: "Hostel" })];
    expect(rankMatches(subject, pool)).toHaveLength(0);
  });

  it("returns an empty list for an empty pool", () => {
    expect(rankMatches(report(), [])).toEqual([]);
  });
});

describe("confidenceLabel", () => {
  it("maps scores to plain language", () => {
    expect(confidenceLabel(0.9)).toBe("Very strong match");
    expect(confidenceLabel(0.7)).toBe("Strong match");
    expect(confidenceLabel(0.55)).toBe("Possible match");
    expect(confidenceLabel(0.2)).toBe("Weak match");
  });
});
