/**
 * A single possible match.
 *
 * The design rule here: a score is never shown alone. It sits in a dial next to
 * a plain-language label, and every contribution is listed underneath. An
 * uncertainty is stated in words, not hidden behind a colour.
 */
import { useState } from "react";
import type { MatchCandidate, PublicReport } from "../../shared/types.ts";
import { confidenceLabel } from "../../shared/matching.ts";
import { TicketIcon } from "./Icons.tsx";

function dialTone(score: number): string {
  if (score >= 0.65) return "score-dial";
  if (score >= 0.5) return "score-dial mid";
  return "score-dial low";
}

export interface MatchCardProps {
  match: MatchCandidate;
  lost?: PublicReport;
  found?: PublicReport;
  onVerify: (answers: string[]) => Promise<void>;
  busy: boolean;
}

export function MatchCard({ match, lost, found, onVerify, busy }: MatchCardProps) {
  const [answers, setAnswers] = useState<string[]>(() => match.challenges.map(() => ""));
  const verdict = match.verification?.verdict ?? null;
  const attempts = match.attempts ?? 0;
  const locked = attempts >= 5 && verdict !== "confirmed" && verdict !== "likely";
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
        <div
          className={dialTone(match.score)}
          style={{ "--pct": Math.round(match.score * 100) } as React.CSSProperties}
          aria-hidden="true"
        >
          <b>{Math.round(match.score * 100)}</b>
        </div>

        <div style={{ minWidth: 0, flex: 1 }}>
          <h3 className="match-title" id={`match-${match.id}`}>
            {confidenceLabel(match.score)}
            {verdict && (
              <span className={`badge ${unlikely ? "bad" : verdict === "confirmed" ? "ok" : "warn"}`}>
                {verdict}
              </span>
            )}
          </h3>
          <p className="match-sub">
            <span className="match-pair">
              <span className="kind-chip lost">Lost</span>
              <span>{lost ? lost.title : "Lost report"}</span>
            </span>
            <span className="match-pair">
              <span className="kind-chip found">Found</span>
              <span>
                {found ? found.title : "Found report"}
                {found ? ` · ${found.location}` : ""}
              </span>
            </span>
          </p>
        </div>
      </div>

      {match.reasons.length > 0 && (
        <ul className="reasons">
          {match.reasons.slice(0, 5).map((reason, index) => (
            <li key={`${reason.label}-${index}`}>
              <span className="r-label">{reason.label}</span>
              <span className="r-detail">{reason.detail}</span>
            </li>
          ))}
        </ul>
      )}

      {showForm && (
        <form className="questions" onSubmit={submit}>
          <p className="q-intro">
            {locked
              ? "Five ownership attempts are used. Ask the lost-and-found desk to review this match in person."
              : unlikely
                ? "Those answers were not specific enough. Add a detail a stranger could not guess, then try again."
                : "Ownership check. Answer what you can — the verification agent grades these."}
          </p>
          {attempts > 0 && !locked && (
            <p className="q-note">
              Attempts used: {attempts} of 5
            </p>
          )}

          {match.challenges.map((challenge, index) => (
            <div className="q-field" key={challenge.id}>
              <label htmlFor={`${match.id}-${challenge.id}`}>{challenge.question}</label>
              <input
                id={`${match.id}-${challenge.id}`}
                value={answers[index] ?? ""}
                onChange={(event) => {
                  const next = [...answers];
                  next[index] = event.target.value;
                  setAnswers(next);
                }}
                maxLength={600}
                autoComplete="off"
              />
            </div>
          ))}

          <div>
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy || locked}>
              {busy ? "Checking…" : unlikely ? "Try again" : "Submit answers"}
            </button>
          </div>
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
            · {Math.round(match.verification.confidence * 100)}% confidence —{" "}
            {match.verification.rationale}
          </div>

          {match.handover && <p className="handover">{match.handover}</p>}

          {match.claimCode && (
            <div className="ticket">
              <span className="ticket-label">
                <TicketIcon /> Collection code
              </span>
              <span className="ticket-code">{match.claimCode}</span>
              <span className="ticket-note">
                Show this code at the lost &amp; found desk. The desk can verify it on the
                Collect an item page.
              </span>
            </div>
          )}
        </>
      )}
    </article>
  );
}
