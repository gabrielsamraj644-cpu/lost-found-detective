/**
 * Collection codes.
 *
 * A confirmed match produces a short code that the owner shows at the
 * lost-and-found desk. It is the only thing the desk needs, which keeps the
 * handover simple and stops contact details travelling any further than they
 * have to.
 */
import { randomInt } from "node:crypto";
import type { ItemReport, PublicReport, MatchCandidate } from "../shared/types.ts";
import { redactContactDetails } from "./hardening.ts";

/** No O/0 or I/1 — codes get read out loud and written on a form. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GROUP = 4;

/** A code like `LF-7K2Q`. Cryptographically random, 32^4 ≈ 1.05M combinations. */
export function generateClaimCode(): string {
  let out = "";
  for (let i = 0; i < GROUP; i += 1) {
    out += ALPHABET[randomInt(0, ALPHABET.length)];
  }
  return `LF-${out}`;
}

/**
 * A code that is not already in use.
 *
 * Codes are short enough to read aloud, so a collision is possible in
 * principle. The store hands in every code it has already issued and this
 * retries until the new code is free, which keeps the desk lookup pointing at
 * exactly one match even as the dataset grows.
 */
export function uniqueClaimCode(taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (code) => normaliseClaimCode(code)));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = generateClaimCode();
    if (!used.has(code)) return code;
  }
  return generateClaimCode();
}

/** Normalise user input: "lf 7k2q" and "LF-7K2Q" are the same code. */
export function normaliseClaimCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length <= 2) return cleaned;
  return `${cleaned.slice(0, 2)}-${cleaned.slice(2)}`;
}

/** Find the match that owns a collection code. */
export function findByClaimCode(
  matches: MatchCandidate[],
  code: string,
): MatchCandidate | undefined {
  const wanted = normaliseClaimCode(code);
  return matches.find((match) => match.claimCode && normaliseClaimCode(match.claimCode) === wanted);
}

/** Strip anything a public viewer must not see. */
export function toPublicReport(report: ItemReport): PublicReport {
  return {
    id: report.id,
    kind: report.kind,
    title: redactContactDetails(report.title),
    description: redactContactDetails(report.description),
    category: report.category,
    colors: report.colors,
    brand: report.brand,
    location: report.location,
    occurredAt: report.occurredAt,
    photoUrl: report.photoUrl,
    visionSummary: report.vision?.summary ?? null,
    status: report.status,
  };
}

/**
 * A match as the browser is allowed to see it.
 *
 * The `expected` field is the grader's private rubric: if it reached the
 * browser, an impostor could read the answer key from the network tab and
 * defeat the ownership check. The server keeps the full challenge object for
 * grading; every HTTP response uses this projection instead.
 */
export function toPublicMatch(match: MatchCandidate): MatchCandidate {
  return {
    ...match,
    // The collection code and handover are for the owner and the desk, never
    // the public listing. Blanking them here closes the network-tab shortcut
    // that would otherwise let anyone collect a confirmed item.
    claimCode: null,
    handover: null,
    collectedAt: null,
    challenges: match.challenges.map((challenge) => ({
      id: challenge.id,
      question: challenge.question,
      expected: "",
    })),
  };
}

/** First name only — enough for a handover, not enough to be a contact list. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "the owner";
}
