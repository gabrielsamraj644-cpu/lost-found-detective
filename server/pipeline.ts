/**
 * The orchestrator.
 *
 * It owns the agentic workflow and records every step it takes, so the UI can
 * show *how* a conclusion was reached instead of just showing a result.
 *
 *   vision ─▶ matching ─▶ verification ─▶ notification
 *
 * Each step is isolated: a failure in one agent degrades the result instead of
 * crashing the request, and the reason lands in the trace.
 */
import type {
  AgentTrace,
  Challenge,
  ItemReport,
  MatchCandidate,
  VerificationResult,
} from "../shared/types.ts";
import { confidenceLabel, rankMatches } from "../shared/matching.ts";
import { analyseImage, visionConfigured, visionModel } from "./vision.ts";
import { defaultChallenges, generateChallenges, gradeAnswers } from "./verification.ts";
import { uniqueClaimCode } from "./claims.ts";
import type { Store } from "./store.ts";

const now = () => Date.now();

const round = (ms: number) => Math.round(ms);

export interface PhotoInput {
  bytes: Buffer;
  mimeType: string;
}

export interface IngestInput {
  report: Omit<ItemReport, "id" | "createdAt" | "status" | "vision">;
  photo: PhotoInput | null;
}

export interface IngestResult {
  report: ItemReport;
  trace: AgentTrace[];
  matches: MatchCandidate[];
}

/**
 * Run the full pipeline for a newly submitted report.
 */
export async function ingestReport(store: Store, input: IngestInput): Promise<IngestResult> {
  const trace: AgentTrace[] = [];

  // ---- 1. vision agent --------------------------------------------------
  let vision = null;
  if (input.photo) {
    const started = now();
    try {
      vision = await analyseImage(input.photo);
      trace.push({
        agent: "vision",
        status: "completed",
        ms: round(now() - started),
        summary: `${visionSummaryLine(vision)} (model ${visionConfigured ? visionModel : "offline"})`,
      });
    } catch (error) {
      trace.push({
        agent: "vision",
        status: "failed",
        ms: round(now() - started),
        summary: `Photo was stored but not analysed: ${message(error)}`,
      });
    }
  } else {
    trace.push({
      agent: "vision",
      status: "skipped",
      ms: 0,
      summary: "No photo was attached, so the report relies on the written description.",
    });
  }

  const saved = store.addReport({ ...input.report, vision });

  // ---- 2. matching agent ------------------------------------------------
  const matchStarted = now();
  const pool = store.listReports().filter((r) => r.id !== saved.id);
  const ranked = rankMatches(saved, pool);
  trace.push({
    agent: "matching",
    status: "completed",
    ms: round(now() - matchStarted),
    summary: ranked.length
      ? `Checked ${pool.length} open report${pool.length === 1 ? "" : "s"} and found ${ranked.length} candidate${ranked.length === 1 ? "" : "s"} at or above the threshold.`
      : `Checked ${pool.length} open report${pool.length === 1 ? "" : "s"}; nothing cleared the threshold yet.`,
  });

  // ---- 3. verification agent -------------------------------------------
  const matches: MatchCandidate[] = [];
  for (const entry of ranked.slice(0, 3)) {
    const lost = saved.kind === "lost" ? saved : entry.report;
    const found = saved.kind === "found" ? saved : entry.report;

    const existing = store.findMatchForPair(lost.id, found.id);
    if (existing) {
      matches.push(existing);
      continue;
    }

    const verifyStarted = now();
    let challenges: Challenge[] = [];
    try {
      challenges = await generateChallenges({ lost, found });
      trace.push({
        agent: "verification",
        status: "completed",
        ms: round(now() - verifyStarted),
        summary: `Wrote ${challenges.length} ownership question${challenges.length === 1 ? "" : "s"} for the ${confidenceLabel(entry.score).toLowerCase()}.`,
      });
    } catch {
      challenges = defaultChallenges({ lost, found });
      trace.push({
        agent: "verification",
        status: "failed",
        ms: round(now() - verifyStarted),
        summary: "Question generation failed, so a standard question set is used.",
      });
    }

    const candidate = store.addMatch({
      lostId: lost.id,
      foundId: found.id,
      score: entry.score,
      reasons: entry.reasons,
      challenges,
      verification: null,
      handover: null,
    });
    matches.push(candidate);
  }

  // ---- 4. notification agent -------------------------------------------
  if (matches.length) {
    const started = now();
    store.setStatus(saved.id, "matched");
    const partnerIds = new Set(matches.flatMap((m) => [m.lostId, m.foundId]));
    for (const id of partnerIds) {
      const report = store.getReport(id);
      if (report && report.status === "open") store.setStatus(id, "matched");
    }
    trace.push({
      agent: "notification",
      status: "completed",
      ms: round(now() - started),
      summary: `Both reporters would be notified that ${matches.length} possible match${matches.length === 1 ? " is" : "es are"} waiting for verification.`,
    });
  } else {
    trace.push({
      agent: "notification",
      status: "skipped",
      ms: 0,
      summary: "Nothing to notify yet. The report stays open and is re-checked on the next submission.",
    });
  }

  const elapsed = trace.reduce((total, step) => total + step.ms, 0);
  trace.push({
    agent: "orchestrator",
    status: "completed",
    ms: elapsed,
    summary: `Pipeline finished in ${elapsed} ms across ${trace.length - 1} agent step${trace.length === 2 ? "" : "s"}.`,
  });

  return { report: saved, trace, matches };
}

/** Grade ownership answers and produce the handover text. */
export async function verifyMatch(
  store: Store,
  matchId: string,
  answers: string[],
): Promise<{
  candidate: MatchCandidate;
  trace: AgentTrace[];
  notification: string | null;
  limited?: boolean;
} | null> {
  const candidate = store.getMatch(matchId);
  if (!candidate) return null;
  const lost = store.getReport(candidate.lostId);
  const found = store.getReport(candidate.foundId);
  if (!lost || !found) return null;

  // Once ownership is confirmed, later calls must not relitigate the outcome.
  if (candidate.verification?.verdict === "confirmed") {
    return {
      candidate,
      trace: [
        {
          agent: "verification",
          status: "skipped",
          ms: 0,
          summary: "Ownership is already confirmed for this match; no further grading was run.",
        },
      ],
      notification: candidate.handover,
    };
  }

  const attempts = (candidate.attempts ?? 0) + 1;
  if (attempts > 5) {
    return {
      candidate,
      trace: [
        {
          agent: "verification",
          status: "failed",
          ms: 0,
          summary: "Five ownership attempts are already used, so the match is locked for staff review.",
        },
      ],
      notification: null,
      limited: true,
    };
  }
  store.updateMatch(matchId, { attempts });

  const trace: AgentTrace[] = [];
  const started = now();

  let result: VerificationResult;
  try {
    result = await gradeAnswers({ lost, found }, candidate.challenges, answers);
    trace.push({
      agent: "verification",
      status: "completed",
      ms: round(now() - started),
      summary: `Verdict: ${result.verdict} (${Math.round(result.confidence * 100)}% confident). ${result.rationale}`,
    });
  } catch (error) {
    result = {
      verdict: "likely",
      confidence: 0.4,
      rationale: "Automatic grading failed, so a manual check is required.",
    };
    trace.push({
      agent: "verification",
      status: "failed",
      ms: round(now() - started),
      summary: message(error),
    });
  }

  let notification: string | null = null;
  const notifyStarted = now();
  if (result.verdict === "unlikely") {
    // Persist the failed check too: the reporter deserves to know why it failed
    // and which details to add, instead of watching the same match retry blindly.
    store.updateMatch(matchId, { verification: result, handover: null });
    notification = `No handover was arranged. ${found.reporterName} keeps the item and the reports stay open for other candidates.`;
    trace.push({
      agent: "notification",
      status: "skipped",
      ms: round(now() - notifyStarted),
      summary: "Answers did not clear the bar, so nobody was asked to hand the item over.",
    });
  } else {
    const handover = buildHandover(lost, found, result);
    // A confirmed match gets a collection code the desk can verify.
    const taken = store
      .listMatches()
      .map((match) => match.claimCode)
      .filter((code): code is string => Boolean(code));
    const claimCode =
      result.verdict === "confirmed" ? (candidate.claimCode ?? uniqueClaimCode(taken)) : null;
    notification =
      result.verdict === "confirmed"
        ? `Confirmed. ${lost.reporterName} and ${found.reporterName} are both notified, and a collection code was issued.`
        : `Likely match. ${lost.reporterName} and ${found.reporterName} are notified, and ${found.reporterName} is asked to check one detail in person before handing the item over.`;
    store.updateMatch(matchId, {
      verification: result,
      handover,
      claimCode,
    });
    trace.push({
      agent: "notification",
      status: "completed",
      ms: round(now() - notifyStarted),
      summary: notification,
    });
  }

  if (result.verdict !== "unlikely") {
    store.setStatus(lost.id, "resolved");
    store.setStatus(found.id, "resolved");
  }

  const updated = store.getMatch(matchId) ?? candidate;
  return { candidate: updated, trace, notification };
}

/** The concrete recovery plan shown to both reporters. */
export function buildHandover(
  lost: ItemReport,
  found: ItemReport,
  result: VerificationResult,
): string {
  const place = found.location;
  const when = new Date(found.occurredAt).toLocaleString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
  const custody = `The item was handed in at ${place} around ${when}.`;
  const exchange =
    result.verdict === "confirmed"
      ? `Bring a photo ID to the lost-and-found desk at ${place}. ${found.reporterName} has been asked to leave the item there for collection, and ${lost.reporterName} has been told to collect it.`
      : `Meet ${found.reporterName} at ${place} and describe one detail that was not in the public report before taking the item. ${lost.reporterName} has been asked to bring a photo ID as well.`;
  const fallback =
    "If nobody collects it within seven days, the item goes back into the general lost-and-found queue.";
  return [custody, exchange, fallback].join(" ");
}

function visionSummaryLine(vision: NonNullable<ItemReport["vision"]>): string {
  const bits = [vision.colors.join(" / "), vision.brand, vision.category.replace("-", " ")]
    .filter(Boolean)
    .join(" ");
  const confidence = `confidence ${Math.round(vision.confidence * 100)}%`;
  return bits ? `Identified ${bits} (${confidence})` : `Identified the item (${confidence})`;
}

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
