import { describe, expect, it } from "vitest";
import {
  findByClaimCode,
  firstName,
  generateClaimCode,
  normaliseClaimCode,
  toPublicMatch,
  toPublicReport,
  uniqueClaimCode,
} from "../server/claims.ts";
import type { ItemReport, MatchCandidate } from "../shared/types.ts";

function report(overrides: Partial<ItemReport> = {}): ItemReport {
  return {
    id: overrides.id ?? "report-1",
    kind: overrides.kind ?? "found",
    title: overrides.title ?? "Black backpack",
    description: overrides.description ?? "Navy canvas backpack with a broken zip",
    category: overrides.category ?? "bag",
    colors: overrides.colors ?? ["Navy"],
    brand: overrides.brand ?? null,
    distinctiveMarks: overrides.distinctiveMarks ?? ["broken zip"],
    location: overrides.location ?? "Library",
    occurredAt: overrides.occurredAt ?? "2026-12-09T10:00:00.000Z",
    photoUrl: overrides.photoUrl ?? null,
    vision: overrides.vision ?? null,
    reporterName: overrides.reporterName ?? "Meera Krishnan",
    reporterContact: overrides.reporterContact ?? "meera@college.edu",
    status: overrides.status ?? "open",
    createdAt: overrides.createdAt ?? "2026-12-09T10:05:00.000Z",
  };
}

function match(overrides: Partial<MatchCandidate> = {}): MatchCandidate {
  return {
    id: overrides.id ?? "match-1",
    lostId: overrides.lostId ?? "lost-1",
    foundId: overrides.foundId ?? "found-1",
    score: overrides.score ?? 0.9,
    reasons: overrides.reasons ?? [],
    createdAt: overrides.createdAt ?? "2026-12-09T10:10:00.000Z",
    challenges: overrides.challenges ?? [],
    verification: overrides.verification ?? null,
    handover: overrides.handover ?? null,
    claimCode: overrides.claimCode ?? null,
    attempts: overrides.attempts ?? 0,
  };
}

describe("generateClaimCode", () => {
  it("produces a short, spoken-friendly code", () => {
    const code = generateClaimCode();
    expect(code).toMatch(/^LF-[A-HJ-NP-Z2-9]{4}$/);
    // No 0/O or 1/I to avoid misreading at the desk.
    expect(code.slice(3)).not.toMatch(/[01OI]/);
  });

  it("never issues a code that is already taken", () => {
    const taken = generateClaimCode();
    for (let i = 0; i < 200; i += 1) {
      const code = uniqueClaimCode([taken]);
      expect(code).toMatch(/^LF-[A-HJ-NP-Z2-9]{4}$/);
      expect(normaliseClaimCode(code)).not.toBe(normaliseClaimCode(taken));
    }
  });
});

describe("normaliseClaimCode", () => {
  it("accepts the code however it was typed", () => {
    expect(normaliseClaimCode("lf 7k2q")).toBe("LF-7K2Q");
    expect(normaliseClaimCode("LF7K2Q")).toBe("LF-7K2Q");
    expect(normaliseClaimCode(" lf-7k2q ")).toBe("LF-7K2Q");
  });

  it("keeps partial input usable while typing", () => {
    expect(normaliseClaimCode("lf")).toBe("LF");
  });
});

describe("findByClaimCode", () => {
  it("finds the match regardless of formatting", () => {
    const found = findByClaimCode(
      [match({ id: "a", claimCode: null }), match({ id: "b", claimCode: "LF-9K2Q" })],
      "lf9k2q",
    );
    expect(found?.id).toBe("b");
  });

  it("returns nothing for an unknown or missing code", () => {
    expect(findByClaimCode([match({ claimCode: "LF-9K2Q" })], "LF-ZZZZ")).toBeUndefined();
    expect(findByClaimCode([match({ claimCode: null })], "LF-9K2Q")).toBeUndefined();
  });
});

describe("toPublicReport", () => {
  it("never exposes contact details", () => {
    const publicReport = toPublicReport(report());
    expect(publicReport).not.toHaveProperty("reporterContact");
    expect(publicReport).not.toHaveProperty("reporterName");
    expect(publicReport).not.toHaveProperty("distinctiveMarks");
    expect(JSON.stringify(publicReport)).not.toContain("meera@college.edu");
  });

  it("collapses a vision analysis into one line", () => {
    const publicReport = toPublicReport(
      report({
        vision: {
          category: "bag",
          colors: ["Navy"],
          brand: "Wildcraft",
          material: "canvas",
          distinctiveMarks: ["broken zip"],
          visibleText: [],
          summary: "A navy canvas backpack.",
          confidence: 0.9,
        },
      }),
    );
    expect(publicReport.visionSummary).toBe("A navy canvas backpack.");
  });
});

describe("toPublicMatch", () => {
  it("keeps the question but removes the grader's expected answer", () => {
    const publicMatch = toPublicMatch(
      match({
        challenges: [
          {
            id: "contents",
            question: "What was inside the front pocket?",
            expected: "A silver key and a folded bus ticket.",
          },
        ],
      }),
    );

    expect(publicMatch.challenges[0]?.question).toContain("front pocket");
    expect(publicMatch.challenges[0]?.expected).toBe("");
    expect(JSON.stringify(publicMatch)).not.toContain("silver key");
  });
});

describe("firstName", () => {
  it("returns only the first name", () => {
    expect(firstName("Meera Krishnan")).toBe("Meera");
    expect(firstName("  Aarav  ")).toBe("Aarav");
  });
});
