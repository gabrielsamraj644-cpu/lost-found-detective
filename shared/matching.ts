/**
 * Deterministic matching engine.
 *
 * The vision agent tells us *what* the object looks like; this module decides
 * *how similar* two reports are and explains why. Keeping the scoring visible
 * (and testable) is deliberate: an ownership claim should never rest on an
 * opaque number.
 */
import type { ItemReport, MatchReason, VisionAttributes } from "./types.ts";
import {
  canonicalSet,
  colorFamilies,
  dice,
  jaccard,
  locationSimilarity,
  readableToken,
  stringSimilarity,
  timeSimilarity,
  tokenize,
} from "./text.ts";

/** Weights sum to 1 so the final score is always 0..1. */
export const WEIGHTS = {
  category: 0.2,
  description: 0.28,
  color: 0.14,
  marks: 0.16,
  location: 0.14,
  time: 0.08,
} as const;

/** Categories where a mismatch should almost certainly rule a pair out. */
const HARD_CATEGORIES = new Set(["id-card", "phone", "laptop", "wallet", "keys"]);

export interface ScoreBreakdown {
  score: number;
  reasons: MatchReason[];
}

const pct = (value: number): string => `${Math.round(value * 100)}%`;

/** Combine the vision summary with the human-written fields for one report. */
function descriptiveText(report: ItemReport): string {
  const parts = [
    report.title,
    report.description,
    report.brand ?? "",
    report.category,
    ...report.distinctiveMarks,
    report.vision?.summary ?? "",
    report.vision?.brand ?? "",
    report.vision?.material ?? "",
    ...(report.vision?.distinctiveMarks ?? []),
  ];
  return parts.filter(Boolean).join(" ");
}

/**
 * Scoring builds the same token sets for a report many times: once as the
 * subject and again for every candidate in the pool. Reports are immutable
 * apart from status, so a WeakMap cache keeps ranking linear without stale
 * results or unbounded memory.
 */
const descriptionSets = new WeakMap<ItemReport, Set<string>>();
const colorSets = new WeakMap<ItemReport, Set<string>>();
const markSets = new WeakMap<ItemReport, Set<string>>();

function descriptionSet(report: ItemReport): Set<string> {
  let set = descriptionSets.get(report);
  if (!set) {
    set = canonicalSet([descriptiveText(report)]);
    descriptionSets.set(report, set);
  }
  return set;
}

function colorSet(report: ItemReport): Set<string> {
  let set = colorSets.get(report);
  if (!set) {
    set = colorFamilies([...report.colors, ...(report.vision?.colors ?? [])]);
    colorSets.set(report, set);
  }
  return set;
}

function markSet(report: ItemReport): Set<string> {
  let set = markSets.get(report);
  if (!set) {
    set = canonicalSet([...report.distinctiveMarks, ...(report.vision?.distinctiveMarks ?? [])]);
    markSets.set(report, set);
  }
  return set;
}

function categoryScore(a: ItemReport, b: ItemReport): number {
  const left = a.category;
  const right = b.category;
  if (left === right) return 1;
  const related: Record<string, string[]> = {
    bag: ["accessory", "laptop"],
    accessory: ["bag", "clothing"],
    clothing: ["accessory"],
    "id-card": ["wallet", "accessory"],
    wallet: ["bag", "accessory", "id-card"],
    keys: ["accessory"],
    phone: ["laptop"],
    laptop: ["phone", "bag"],
    book: ["other"],
  };
  if (related[left]?.includes(right) || related[right]?.includes(left)) return 0.4;
  return 0;
}

/** Brand agreement: both known and equal wins, one unknown is neutral. */
function brandScore(a: ItemReport, b: ItemReport): number | null {
  const left = (a.brand ?? a.vision?.brand ?? "").toLowerCase().trim();
  const right = (b.brand ?? b.vision?.brand ?? "").toLowerCase().trim();
  if (!left || !right) return null;
  return stringSimilarity(left, right) >= 0.85 ? 1 : 0.2;
}

/** Visible text on the item (names, roll numbers) is strong evidence. */
function visibleTextScore(a: ItemReport, b: ItemReport): number | null {
  const leftText = (a.vision?.visibleText ?? []).join(" ");
  const rightText = (b.vision?.visibleText ?? []).join(" ");
  if (!leftText || !rightText) return null;
  const left = canonicalSet([leftText]);
  const right = canonicalSet([rightText]);
  if (left.size === 0 || right.size === 0) return null;
  return dice(left, right);
}

/**
 * Score a lost report against a found report.
 *
 * Returns a 0..1 score plus human-readable reasons. Reasons only include the
 * signals that contributed meaningfully, so the UI can explain a match in the
 * reporter's own terms.
 */
export function scorePair(lost: ItemReport, found: ItemReport): ScoreBreakdown {
  const reasons: MatchReason[] = [];

  const complete = (a: ItemReport, b: ItemReport): [ItemReport, ItemReport] =>
    a.kind === "lost" ? [a, b] : [b, a];
  const [lostReport, foundReport] = complete(lost, found);

  // --- category -----------------------------------------------------------
  const category = categoryScore(lostReport, foundReport);
  let score = category * WEIGHTS.category;
  if (category === 1) {
    reasons.push({
      label: "Same category",
      detail: `Both reports are about ${lostReport.category.replace("-", " ")}.`,
      weight: WEIGHTS.category,
    });
  } else if (category > 0) {
    reasons.push({
      label: "Related category",
      detail: `${lostReport.category.replace("-", " ")} and ${foundReport.category.replace("-", " ")} are often the same item.`,
      weight: category * WEIGHTS.category,
    });
  }

  // --- description text ---------------------------------------------------
  const lostSet = descriptionSet(lostReport);
  const foundSet = descriptionSet(foundReport);
  const description = Math.max(
    jaccard(lostSet, foundSet),
    dice(lostSet, foundSet) * 0.8,
  );
  score += description * WEIGHTS.description;
  if (description > 0.12) {
    const shared = [...lostSet].filter((t) => foundSet.has(t)).slice(0, 4).map(readableToken);
    reasons.push({
      label: "Similar description",
      detail: shared.length
        ? `Shared terms: ${shared.join(", ")}.`
        : "The descriptions overlap in wording.",
      weight: description * WEIGHTS.description,
    });
  }

  // --- colour -------------------------------------------------------------
  const lostColors = colorSet(lostReport);
  const foundColors = colorSet(foundReport);
  let color = 0;
  if (lostColors.size && foundColors.size) {
    color = jaccard(lostColors, foundColors);
    if (color === 0) color = 0.1; // both describe a colour, but differently
  } else {
    color = 0.5; // unknown, do not punish
  }
  score += color * WEIGHTS.color;
  if (lostColors.size && foundColors.size && color > 0.3) {
    const shared = [...lostColors].filter((c) => foundColors.has(c));
    reasons.push({
      label: "Colour agrees",
      detail: `Both describe a ${shared.join(" / ")} item.`,
      weight: color * WEIGHTS.color,
    });
  }

  // --- distinctive marks --------------------------------------------------
  const lostMarks = markSet(lostReport);
  const foundMarks = markSet(foundReport);
  let marks = 0;
  if (lostMarks.size && foundMarks.size) {
    marks = dice(lostMarks, foundMarks);
  } else {
    marks = 0.4; // one side has no notes, stay neutral
  }
  const brand = brandScore(lostReport, foundReport);
  const textOnItem = visibleTextScore(lostReport, foundReport);
  const extraEvidence = Math.max(brand ?? 0, textOnItem ?? 0);
  const combinedMarks = Math.max(marks, extraEvidence);
  score += combinedMarks * WEIGHTS.marks;
  if (combinedMarks > 0.3) {
    const shared = [...lostMarks].filter((m) => foundMarks.has(m)).slice(0, 3).map(readableToken);
    reasons.push({
      label: textOnItem !== null && textOnItem > 0.5 ? "Text on the item matches" : "Distinguishing details match",
      detail: shared.length
        ? `Shared: ${shared.join(", ")}.`
        : "Both reports mention the same identifying details.",
      weight: combinedMarks * WEIGHTS.marks,
    });
  }

  // --- location -----------------------------------------------------------
  const location = locationSimilarity(lostReport.location, foundReport.location);
  score += location * WEIGHTS.location;
  if (location > 0.5) {
    reasons.push({
      label: location === 1 ? "Same location" : "Nearby location",
      detail: `Lost: ${lostReport.location}. Found: ${foundReport.location}.`,
      weight: location * WEIGHTS.location,
    });
  }

  // --- time ---------------------------------------------------------------
  const time = timeSimilarity(lostReport.occurredAt, foundReport.occurredAt);
  score += time * WEIGHTS.time;
  if (time > 0.6) {
    reasons.push({
      label: "Timeline fits",
      detail: "The found report was filed close to the lost report.",
      weight: time * WEIGHTS.time,
    });
  }

  // --- hard rules ---------------------------------------------------------
  const oneIsHard = HARD_CATEGORIES.has(lostReport.category) || HARD_CATEGORIES.has(foundReport.category);
  if (oneIsHard && category === 0) {
    score *= 0.35;
    reasons.push({
      label: "Category conflict",
      detail: "These are different kinds of item, so the match is unlikely.",
      weight: 0,
    });
  }

  const clamped = Math.min(1, Math.max(0, score));
  reasons.sort((a, b) => b.weight - a.weight);
  return { score: Math.round(clamped * 1000) / 1000, reasons };
}

/** Minimum score before a pair is worth showing to a human. */
export const MATCH_THRESHOLD = 0.42;

/** Rank every opposite-kind report against a new one. */
export function rankMatches(
  subject: ItemReport,
  pool: ItemReport[],
  threshold = MATCH_THRESHOLD,
): Array<{ report: ItemReport; score: number; reasons: MatchReason[] }> {
  const opposite = subject.kind === "lost" ? "found" : "lost";
  return pool
    .filter((candidate) => candidate.kind === opposite && candidate.id !== subject.id)
    .map((candidate) => {
      const { score, reasons } = scorePair(subject, candidate);
      return { report: candidate, score, reasons };
    })
    .filter((entry) => entry.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

/** Coarse bucket used for UI copy, so a number is never shown alone. */
export function confidenceLabel(score: number): string {
  if (score >= 0.8) return "Very strong match";
  if (score >= 0.65) return "Strong match";
  if (score >= 0.5) return "Possible match";
  return "Weak match";
}

/** Summarise a vision result in one sentence for the report card. */
export function visionSummary(vision: VisionAttributes | null): string {
  if (!vision) return "No photo analysed.";
  const bits = [vision.colors.join(" / "), vision.brand, vision.category.replace("-", " ")]
    .filter(Boolean)
    .join(" ");
  return bits ? `${bits} — ${vision.summary}` : vision.summary;
}

/** Filters accepted by the public found-item search. */
export interface SearchFilters {
  text?: string;
  category?: string | null;
  location?: string | null;
  /** Only include items found within this many hours. */
  withinHours?: number | null;
}

export interface SearchResult {
  report: ItemReport;
  score: number;
  reasons: MatchReason[];
}

/**
 * Score one free-text query against one report.
 *
 * Search is deliberately different from pair matching: there is no second
 * structured report to compare against, so the query is treated as a short
 * description and scored on the signals a person actually types — words,
 * category, place, and how recently the item turned up.
 */
export function scoreQuery(query: string, report: ItemReport, filters: SearchFilters = {}): SearchResult {
  const reasons: MatchReason[] = [];
  const trimmed = query.trim();

  // --- text ---------------------------------------------------------------
  let text = 0;
  if (trimmed) {
    const querySet = canonicalSet([trimmed]);
    const reportSet = descriptionSet(report);
    text = Math.max(jaccard(querySet, reportSet), dice(querySet, reportSet) * 0.85);
    // A direct substring hit on a distinctive word is worth more than overlap.
    const lowered = descriptiveText(report).toLowerCase();
    if (trimmed.length >= 4 && lowered.includes(trimmed.toLowerCase())) {
      text = Math.max(text, 0.85);
    }
    if (text > 0.05) {
      const shared = [...querySet].filter((t) => reportSet.has(t)).slice(0, 4).map(readableToken);
      reasons.push({
        label: shared.length ? "Matches your words" : "Related wording",
        detail: shared.length ? `Shared terms: ${shared.join(", ")}.` : "The wording overlaps.",
        weight: text * 0.55,
      });
    }
  }

  // --- category -----------------------------------------------------------
  let category = 0;
  if (filters.category && filters.category === report.category) {
    category = 1;
    reasons.push({
      label: "Right category",
      detail: `This is a ${report.category.replace("-", " ")}.`,
      weight: 0.18,
    });
  }

  // --- location -----------------------------------------------------------
  let location = 0;
  if (filters.location) {
    location = locationSimilarity(filters.location, report.location);
    if (location > 0.5) {
      reasons.push({
        label: "Near where you lost it",
        detail: `Found at ${report.location}.`,
        weight: location * 0.14,
      });
    }
  }

  // --- recency ------------------------------------------------------------
  const ageHours = Math.max(0, (Date.now() - Date.parse(report.occurredAt)) / 3_600_000);
  const recency = Number.isFinite(ageHours) ? Math.max(0.2, 1 - ageHours / (24 * 30)) : 0.2;

  // --- filters ------------------------------------------------------------
  if (filters.withinHours && Number.isFinite(ageHours) && ageHours > filters.withinHours) {
    return { report, score: 0, reasons: [] };
  }

  // Text carries most of the weight when the user typed something; otherwise
  // the score is mostly recency, so browsing still returns sensible order.
  const score = trimmed
    ? Math.min(1, text * 0.62 + category * 0.18 + location * 0.14 + recency * 0.06)
    : Math.min(1, category * 0.4 + location * 0.25 + recency * 0.35);

  if (!reasons.length && score > 0.2) {
    reasons.push({
      label: "Recently logged",
      detail: "This item was handed in recently.",
      weight: recency * 0.2,
    });
  }

  return { report, score: Math.round(score * 1000) / 1000, reasons };
}

/** Rank a pool of found reports against a free-text query and filters. */
export function searchReports(
  reports: ItemReport[],
  filters: SearchFilters,
  limit = 20,
): SearchResult[] {
  const text = filters.text?.trim() ?? "";
  if (!text && !filters.category && !filters.location && !filters.withinHours) {
    // Browsing with no filters: newest first.
    return [...reports]
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
      .slice(0, limit)
      .map((report) => ({ report, score: 0, reasons: [] }));
  }

  return reports
    .map((report) => scoreQuery(text, report, filters))
    .filter((hit) => hit.score > 0.08)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export { tokenize, pct };
