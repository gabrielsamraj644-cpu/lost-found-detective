/**
 * Matching latency benchmark.
 *
 * Usage: npm run bench
 *
 * Reports live in memory in this build, so the interesting question is how the
 * deterministic scorer behaves as a campus dataset grows. Each run ranks one
 * lost report against a pool of found reports and reports p50/p95 milliseconds.
 */
import { performance } from "node:perf_hooks";
import { rankMatches } from "../shared/matching.ts";
import type { ItemReport } from "../shared/types.ts";

const WORDS = [
  "navy", "black", "grey", "blue", "canvas", "leather", "backpack", "wallet",
  "bottle", "laptop", "umbrella", "keys", "library", "canteen", "gate", "lab",
  "broken", "zip", "tag", "strap", "scratch", "sticker", "dented", "handle",
];

const pick = (seed: number, offset: number) => WORDS[(seed * 31 + offset * 17) % WORDS.length]!;

function report(index: number, kind: ItemReport["kind"]): ItemReport {
  const words = Array.from({ length: 8 }, (_, offset) => pick(index + 1, offset));
  return {
    id: `r-${index}`,
    kind,
    title: `${words.slice(0, 3).join(" ")} item`,
    description: words.join(" "),
    category: "other",
    colors: [words[0]!],
    brand: null,
    distinctiveMarks: words.slice(4, 6),
    location: words[7]!,
    occurredAt: new Date(Date.UTC(2026, 11, 9, 8, 0, 0) + index * 60_000).toISOString(),
    photoUrl: null,
    vision: null,
    reporterName: "Bench",
    reporterContact: "bench@example.com",
    status: "open",
    createdAt: new Date(Date.UTC(2026, 11, 9, 8, 0, 0) + index * 60_000).toISOString(),
  };
}

function percentile(sorted: number[], p: number): number {
  const at = Math.min(sorted.length - 1, Math.round((p / 100) * (sorted.length - 1)));
  return sorted[at] ?? 0;
}

function measure(size: number): { p50: number; p95: number } {
  const subject = report(0, "lost");
  const pool = Array.from({ length: size }, (_, index) => report(index + 1, "found"));
  const runs: number[] = [];
  for (let run = 0; run < 60; run += 1) {
    const started = performance.now();
    rankMatches(subject, pool);
    runs.push(performance.now() - started);
  }
  runs.sort((a, b) => a - b);
  return { p50: percentile(runs, 50), p95: percentile(runs, 95) };
}

// Warm-up so the first JIT pass is not reported as a regression.
measure(500);

for (const size of [500, 2000, 5000, 10000]) {
  const { p50, p95 } = measure(size);
  console.log(`${String(size).padStart(5)} reports: p50 ${p50.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`);
}
