import { describe, expect, it } from "vitest";
import { buildHandover } from "../server/pipeline.ts";
import type { ItemReport, VerificationResult } from "../shared/types.ts";

const lost: ItemReport = {
  id: "l",
  kind: "lost",
  title: "Black backpack",
  description: "Navy canvas backpack with a broken zip",
  category: "bag",
  colors: ["Navy"],
  brand: null,
  distinctiveMarks: ["broken zip"],
  location: "Library, 2nd floor",
  occurredAt: "2026-12-09T10:00:00.000Z",
  photoUrl: null,
  vision: null,
  reporterName: "Aarav",
  reporterContact: "aarav@college.edu",
  status: "matched",
  createdAt: "2026-12-09T10:05:00.000Z",
};

const found: ItemReport = {
  ...lost,
  id: "f",
  kind: "found",
  reporterName: "Meera",
  reporterContact: "meera@college.edu",
};

const confirmed: VerificationResult = {
  verdict: "confirmed",
  confidence: 0.92,
  rationale: "Two hidden details matched.",
};

const likely: VerificationResult = {
  verdict: "likely",
  confidence: 0.6,
  rationale: "One detail matched.",
};

describe("buildHandover", () => {
  it("names where and when the item was handed in", () => {
    const text = buildHandover(lost, found, confirmed);
    expect(text).toContain("Library, 2nd floor");
    expect(text).toContain("Meera");
  });

  it("asks for ID when ownership is confirmed", () => {
    const text = buildHandover(lost, found, confirmed);
    expect(text.toLowerCase()).toContain("photo id");
  });

  it("asks for a private detail when the match is only likely", () => {
    const text = buildHandover(lost, found, likely);
    expect(text.toLowerCase()).toContain("not in the public report");
  });

  it("always describes a fallback", () => {
    for (const result of [confirmed, likely]) {
      expect(buildHandover(lost, found, result)).toContain("seven days");
    }
  });

  it("never includes the reporter contact details", () => {
    const text = buildHandover(lost, found, confirmed);
    expect(text).not.toContain("aarav@college.edu");
    expect(text).not.toContain("meera@college.edu");
  });
});
