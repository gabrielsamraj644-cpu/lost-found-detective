/**
 * Netlify Server entry.
 *
 * Netlify runs this file as a long-lived Node process, so the same Express app
 * that runs on Cloud Run also runs here with no adapter. The instance disk is
 * writable only at /tmp and is emptied when the instance stops, so state and
 * uploads live there and an empty store is seeded with the demo pair on boot.
 */
import { mkdirSync } from "node:fs";

const STATE_FILE = process.env.STATE_FILE ?? "/tmp/lfd/state.json";
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "/tmp/lfd/uploads";

// server/index.ts reads these at module load, so set them before the import.
process.env.STATE_FILE = STATE_FILE;
process.env.UPLOAD_DIR = UPLOAD_DIR;
// The entry starts the listener itself, after the store is ready.
process.env.NO_AUTO_LISTEN = "1";
// A live-demo instance must not depend on a model call: a configured but
// unreachable model makes the verifier fall back to "likely" and withholds the
// collection code, so the seeded demo can never reach the desk. Demo mode uses
// the deterministic question set and the local grader, so the whole loop works
// without billing. An explicit DEMO_MODE still wins if a working model is wired.
process.env.DEMO_MODE ??= "1";

mkdirSync(UPLOAD_DIR, { recursive: true });

const { createApp, store } = await import("../../server/index.ts");
const { seedDemo } = await import("../../server/demo.ts");

const app = createApp();

// Seed before listening so the very first page load already sees the demo pair
// instead of briefly rendering "0 matches". In demo mode the challenges are
// generated locally, so this completes in milliseconds.
try {
  await seedDemo(store);
} catch (error) {
  console.error("[netlify] demo seed failed:", error);
}

app.listen(Number(process.env.PORT ?? 3000));
