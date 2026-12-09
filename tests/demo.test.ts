import { describe, expect, it } from "vitest";
import { seedDemo } from "../server/demo.ts";
import { Store } from "../server/store.ts";

/**
 * The Netlify Server entry seeds the demo pair on boot because /tmp is emptied
 * when an instance stops. These tests pin the two properties that make that
 * safe: the seed produces a reviewable match, and re-running it changes nothing.
 */
describe("seedDemo", () => {
  it("plants the demo pair and flags a match", async () => {
    const store = new Store({ file: null });
    await seedDemo(store);

    const { reports, matches } = store.counts();
    expect(reports).toBe(2);
    expect(matches).toBeGreaterThanOrEqual(1);

    // The match must be real: both reports exist and the pair is linked.
    const [match] = store.snapshot().matches;
    expect(match).toBeDefined();
    expect(store.getReport(match!.lostId)).toBeDefined();
    expect(store.getReport(match!.foundId)).toBeDefined();
    expect(match!.challenges.length).toBeGreaterThan(0);
  });

  it("is idempotent, so a restarted instance never duplicates the pair", async () => {
    const store = new Store({ file: null });
    await seedDemo(store);
    const afterFirst = store.counts();

    await seedDemo(store);
    expect(store.counts()).toEqual(afterFirst);
  });

  it("leaves a store that already has reports alone", async () => {
    const store = new Store({ file: null });
    store.addReport({
      kind: "found",
      title: "A single real report",
      description: "Someone handed this in before the demo seed ran.",
      category: "other",
      colors: [],
      brand: null,
      distinctiveMarks: [],
      location: "Front desk",
      occurredAt: new Date().toISOString(),
      photoUrl: null,
      vision: null,
      reporterName: "Desk",
      reporterContact: "desk@college.edu",
    });

    await seedDemo(store);
    expect(store.counts().reports).toBe(1);
  });
});
