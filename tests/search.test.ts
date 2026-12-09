import { describe, expect, it } from "vitest";
import { scoreQuery, searchReports } from "../shared/matching.ts";
import type { ItemReport } from "../shared/types.ts";

function report(overrides: Partial<ItemReport> = {}): ItemReport {
  return {
    id: overrides.id ?? "id-1",
    kind: overrides.kind ?? "found",
    title: overrides.title ?? "Crimson umbrella",
    description:
      overrides.description ?? "Crimson red umbrella with a wooden handle and a torn panel",
    category: overrides.category ?? "accessory",
    colors: overrides.colors ?? ["Red"],
    brand: overrides.brand ?? null,
    distinctiveMarks: overrides.distinctiveMarks ?? ["wooden handle"],
    location: overrides.location ?? "Library entrance",
    occurredAt: overrides.occurredAt ?? "2026-12-09T09:00:00.000Z",
    photoUrl: overrides.photoUrl ?? null,
    vision: overrides.vision ?? null,
    reporterName: overrides.reporterName ?? "Meera",
    reporterContact: overrides.reporterContact ?? "meera@college.edu",
    status: overrides.status ?? "open",
    createdAt: overrides.createdAt ?? "2026-12-09T09:05:00.000Z",
  };
}

describe("scoreQuery", () => {
  it("scores a matching description higher than an unrelated one", () => {
    const hit = scoreQuery("crimson umbrella", report());
    const miss = scoreQuery(
      "crimson umbrella",
      report({
        id: "book",
        title: "Physics textbook",
        description: "Hardcover physics textbook, third edition",
        category: "book",
        colors: ["Green"],
        distinctiveMarks: ["name inside"],
      }),
    );

    expect(hit.score).toBeGreaterThan(miss.score);
    expect(hit.score).toBeGreaterThan(0.4);
    expect(hit.reasons.length).toBeGreaterThan(0);
  });

  it("explains the overlap in plain words", () => {
    const { reasons } = scoreQuery("crimson umbrella", report());
    const text = reasons.map((reason) => `${reason.label} ${reason.detail}`).join(" ").toLowerCase();
    expect(text).toContain("crimson");
  });

  it("gives credit when the category filter matches", () => {
    const { reasons } = scoreQuery("", report({ category: "phone" }), { category: "phone" });
    expect(reasons.some((reason) => reason.label === "Right category")).toBe(true);
  });

  it("drops items outside the recency window", () => {
    const old = report({ id: "old", occurredAt: "2026-01-01T09:00:00.000Z" });
    const hit = scoreQuery("", old, { withinHours: 24 });
    expect(hit.score).toBe(0);
  });
});

describe("searchReports", () => {
  it("lists the newest item first when browsing with no filters", () => {
    const older = report({ id: "older", occurredAt: "2026-12-01T09:00:00.000Z" });
    const newer = report({ id: "newer", occurredAt: "2026-12-08T09:00:00.000Z" });

    const results = searchReports([older, newer], {});
    expect(results.map((result) => result.report.id)).toEqual(["newer", "older"]);
  });

  it("ranks the relevant item first", () => {
    const relevant = report({ id: "umbrella" });
    const unrelated = report({
      id: "book",
      title: "Physics textbook",
      description: "Hardcover physics textbook, third edition",
      category: "book",
      colors: ["Green"],
      distinctiveMarks: ["name inside"],
      location: "Cafeteria",
    });

    const results = searchReports([unrelated, relevant], { text: "crimson umbrella" });
    expect(results[0]?.report.id).toBe("umbrella");
  });

  it("honours the limit and the recency filter", () => {
    const items = Array.from({ length: 30 }, (_, index) => report({ id: `r-${index}` }));
    const old = report({ id: "old", occurredAt: "2025-01-01T09:00:00.000Z" });

    expect(searchReports(items, {}, 5)).toHaveLength(5);
    expect(searchReports([old, ...items], { withinHours: 48 }).some((r) => r.report.id === "old")).toBe(
      false,
    );
  });
});
