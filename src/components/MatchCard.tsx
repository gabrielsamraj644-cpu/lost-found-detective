/**
 * A single possible match: score, reasons, ownership questions, verdict.
 *
 * The component is intentionally explicit about uncertainty. A score is shown
 * next to a plain-language label, and the verdict never reads as a guarantee.
 */
import { useState } from "react";
import type { ItemReport, MatchCandidate } from "../../shared/types.ts";
import { confidenceLabel } from "../../shared/matching.ts";

function scoreClass(score: number): string {
  if (score >= 0.65) return "score";
  if (score >= 0.5) return "score mid";
  return "score low";
}

export interface MatchCardProps {
  match: MatchCandidate;
  lost?: ItemReport;
  found?: ItemReport;
  onVerify: (answers: string[]) => Promise<void>;
  busy: boolean;
}

export function MatchCard({ match, lost, found, onVerify, busy }: MatchCardProps) {
  const [answers, setAnswers] = useState<string[]>(() => match.challenges.map(() => ""));
  const verdict = match.verification?.verdict ?? null;
  const unlikely = verdict === "unlikely";
  // An "unlikely" verdict is not a dead end: the reporter can add detail and retry.
  const showForm = verdict === null || unlikely;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    await onVerify(answers);
  };

  return (
    <article className="match" aria-labelledby={`match-${match.id}`}>
      <div className="match-top">
        <span className={scoreClass(match.score)}>{Math.round(match.score * 100)}%</span>
        <div>
          <h3 className="match-title" id={`match-${match.id}`}>
            {confidenceLabel(match.score)}
          </h3>
          <p className="match-sub">
            {lost ? `Lost: ${lost.title}` : "Lost report"} · {found ? `Found: ${found.title}` : "Found report"}
          </p>
        </div>
        {verdict && (
          <span className={`tag ${unlikely ? "lost" : "resolved"}`}>
            {verdict}
          </span>
        )}
      </div>

      <ul className="reasons">
        {match.reasons.slice(0, 5).map((reason, index) => (
          <li key={`${reason.label}-${index}`}>
            <strong>{reason.label}:</strong> {reason.detail}
          </li>
        ))}
      </ul>

      {showForm && (
        <form className="q" onSubmit={submit}>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 10, lineHeight: 1.55 }}>
            {unlikely
              ? "The answers were not specific enough. Add a detail a stranger could not guess, then try again."
              : "Ownership check — answer what you can. The verification agent grades these answers."}
          </p>
          {match.challenges.map((challenge, index) => (
            <div key={challenge.id} style={{ marginBottom: 10 }}>
              <label htmlFor={`${match.id}-${challenge.id}`}>{challenge.question}</label>
              <input
                id={`${match.id}-${challenge.id}`}
                value={answers[index] ?? ""}
                onChange={(e) => {
                  const next = [...answers];
                  next[index] = e.target.value;
                  setAnswers(next);
                }}
                maxLength={600}
                autoComplete="off"
              />
            </div>
          ))}
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
            {busy ? "Checking…" : unlikely ? "Try again" : "Submit answers"}
          </button>
        </form>
      )}

      {match.verification && (
        <>
          <div className={`verdict ${match.verification.verdict}`} role="status">
            <strong>
              {match.verification.verdict === "confirmed"
                ? "Ownership confirmed"
                : match.verification.verdict === "likely"
                  ? "Likely the same item"
                  : "Not enough evidence"}
            </strong>{" "}
            ({Math.round(match.verification.confidence * 100)}% confidence) —{" "}
            {match.verification.rationale}
          </div>
          {match.handover && <p className="handover">{match.handover}</p>}
        </>
      )}
    </article>
  );
}
