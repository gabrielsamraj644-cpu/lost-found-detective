/**
 * Demo seeding.
 *
 * Used by `npm run seed` (against a running API) and by the Netlify Server
 * entry, which has no CLI step: when an instance starts with an empty store,
 * the pair is inserted through the same pipeline a real submission uses, so
 * the first visitor sees the full report → match → verify → collect loop.
 *
 * It is idempotent: a store that already has reports is left untouched.
 */
import { DEMO_FOUND, DEMO_LOST } from "../shared/demo.ts";
import { ingestReport } from "./pipeline.ts";
import type { Store } from "./store.ts";

export async function seedDemo(store: Store): Promise<void> {
  if (store.counts().reports > 0) return;

  // Found first, then lost: the lost submission performs the comparison and
  // creates the match, exactly as a visitor's second report would.
  await ingestReport(store, { report: { ...DEMO_FOUND }, photo: null });
  await ingestReport(store, { report: { ...DEMO_LOST }, photo: null });
}
