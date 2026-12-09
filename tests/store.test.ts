import { describe, expect, it } from "vitest";
import { Store } from "../server/store.ts";

describe("Store", () => {
  it("starts empty", () => {
    const store = new Store({ file: null });
    expect(store.listReports()).toEqual([]);
    expect(store.listMatches()).toEqual([]);
  });

  it("adds a report with an id, timestamp and open status", () => {
    const store = new Store({ file: null });
    const report = store.addReport({
      kind: "lost",
      title: "Black backpack",
      description: "Navy canvas backpack with a broken zip",
      category: "bag",
      colors: ["Navy"],
      brand: null,
      distinctiveMarks: ["broken zip"],
      location: "Library",
      occurredAt: "2026-12-09T10:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Aarav",
      reporterContact: "aarav@college.edu",
    });

    expect(report.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(report.status).toBe("open");
    expect(Number.isNaN(Date.parse(report.createdAt))).toBe(false);
    expect(store.listReports()).toHaveLength(1);
  });

  it("puts the newest report first", () => {
    const store = new Store({ file: null });
    const base = {
      kind: "lost" as const,
      title: "Item",
      description: "A described item",
      category: "other" as const,
      colors: [],
      brand: null,
      distinctiveMarks: [],
      location: "Hall",
      occurredAt: "2026-12-09T10:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "A",
      reporterContact: "a@b.co",
    };
    store.addReport({ ...base, title: "First" });
    store.addReport({ ...base, title: "Second" });
    expect(store.listReports()[0]?.title).toBe("Second");
  });

  it("filters reports by kind", () => {
    const store = new Store({ file: null });
    const base = {
      title: "Item",
      description: "A described item",
      category: "other" as const,
      colors: [],
      brand: null,
      distinctiveMarks: [],
      location: "Hall",
      occurredAt: "2026-12-09T10:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "A",
      reporterContact: "a@b.co",
    };
    store.addReport({ ...base, kind: "lost" });
    store.addReport({ ...base, kind: "found" });
    expect(store.listReports("lost")).toHaveLength(1);
    expect(store.listReports("found")).toHaveLength(1);
  });

  it("updates a report status", () => {
    const store = new Store({ file: null });
    const report = store.addReport({
      kind: "found",
      title: "Wallet",
      description: "Brown leather wallet found near the gate",
      category: "wallet",
      colors: ["Brown"],
      brand: null,
      distinctiveMarks: [],
      location: "Main gate",
      occurredAt: "2026-12-09T10:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Meera",
      reporterContact: "meera@college.edu",
    });
    expect(store.setStatus(report.id, "resolved")?.status).toBe("resolved");
    expect(store.getReport(report.id)?.status).toBe("resolved");
  });

  it("returns undefined for an unknown report", () => {
    const store = new Store({ file: null });
    expect(store.getReport("missing")).toBeUndefined();
    expect(store.setStatus("missing", "resolved")).toBeUndefined();
  });

  it("stores and finds a match by pair", () => {
    const store = new Store({ file: null });
    const match = store.addMatch({
      lostId: "l",
      foundId: "f",
      score: 0.8,
      reasons: [],
      challenges: [],
      verification: null,
      handover: null,
    });
    expect(store.getMatch(match.id)?.score).toBe(0.8);
    expect(store.findMatchForPair("l", "f")?.id).toBe(match.id);
    expect(store.findMatchForPair("f", "l")).toBeUndefined();
  });

  it("updates match verification data", () => {
    const store = new Store({ file: null });
    const match = store.addMatch({
      lostId: "l",
      foundId: "f",
      score: 0.8,
      reasons: [],
      challenges: [],
      verification: null,
      handover: null,
    });
    store.updateMatch(match.id, {
      verification: { verdict: "confirmed", confidence: 0.9, rationale: "Matched details." },
      handover: "Collect at the desk.",
    });
    expect(store.getMatch(match.id)?.verification?.verdict).toBe("confirmed");
    expect(store.getMatch(match.id)?.handover).toBe("Collect at the desk.");
  });

  it("sorts matches by score", () => {
    const store = new Store({ file: null });
    const base = { lostId: "l", foundId: "f", reasons: [], challenges: [], verification: null, handover: null };
    store.addMatch({ ...base, score: 0.5 });
    store.addMatch({ ...base, score: 0.9 });
    expect(store.listMatches()[0]?.score).toBe(0.9);
  });

  it("reports counts for the health endpoint", () => {
    const store = new Store({ file: null });
    expect(store.counts()).toEqual({ reports: 0, matches: 0 });
  });
});
