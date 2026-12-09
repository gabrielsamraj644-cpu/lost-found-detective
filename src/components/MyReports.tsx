/**
 * Student tracking.
 *
 * No account, no password: the browser keeps the reference codes the student
 * was shown, and this panel asks the server for each report. A reference can
 * also be typed here, which is how a report follows someone to another device.
 */
import { useCallback, useEffect, useState } from "react";
import type { StudentReportResponse } from "../../shared/types.ts";
import { api, ApiError } from "../api.ts";
import {
  forgetReference,
  normaliseReference,
  readReferences,
  REFERENCES_CHANGED,
  rememberReference,
} from "../references.ts";
import { TicketIcon } from "./Icons.tsx";

type Entry =
  | { status: "loading" }
  | { status: "ready"; data: StudentReportResponse }
  | { status: "error"; message: string };

export function MyReports({ refreshKey = 0 }: { refreshKey?: number }) {
  const [references, setReferences] = useState<string[]>(() => readReferences());
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [typed, setTyped] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (list: string[]) => {
    if (!list.length) {
      setEntries({});
      return;
    }
    setEntries(Object.fromEntries(list.map((reference) => [reference, { status: "loading" }])));

    const results = await Promise.all(
      list.map(async (reference) => {
        try {
          const data = await api.studentReport(reference);
          return [reference, { status: "ready", data }] as const;
        } catch (caught) {
          const message =
            caught instanceof ApiError ? caught.message : "That report could not be loaded.";
          return [reference, { status: "error", message }] as const;
        }
      }),
    );
    setEntries(Object.fromEntries(results));
  }, []);

  useEffect(() => {
    const sync = () => {
      const list = readReferences();
      setReferences(list);
      void load(list);
    };
    sync();
    window.addEventListener(REFERENCES_CHANGED, sync);
    return () => window.removeEventListener(REFERENCES_CHANGED, sync);
  }, [load]);

  useEffect(() => {
    if (refreshKey > 0) void load(readReferences());
  }, [refreshKey, load]);

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const reference = normaliseReference(typed);
    if (!reference) {
      setFormError("Enter the reference you were given, like RPT-7K2Q9M.");
      return;
    }
    setFormError(null);
    rememberReference(reference);
    setTyped("");
  };

  return (
    <div className="my-reports">
      <form className="inline-form" onSubmit={add}>
        <label className="field-label" htmlFor="track-reference">
          Track a report
        </label>
        <div className="inline-row">
          <input
            id="track-reference"
            className="control code-input"
            value={typed}
            onChange={(event) => setTyped(event.target.value.toUpperCase())}
            placeholder="RPT-7K2Q9M"
            autoComplete="off"
            spellCheck={false}
            maxLength={10}
          />
          <button className="btn btn-primary" type="submit" disabled={!typed.trim()}>
            Add reference
          </button>
        </div>
        <p className="form-note">
          Your references stay in this browser. They are the only way to see a collection code
          without an account.
        </p>
        {formError && <p className="notice err">{formError}</p>}
      </form>

      {references.length === 0 ? (
        <p className="empty">
          Nothing tracked yet. File a report and its reference code appears here automatically.
        </p>
      ) : (
        <ul className="report-list">
          {references.map((reference) => {
            const entry = entries[reference];
            return (
              <li key={reference} className="report-row">
                <div className="report-row-head">
                  <span className="code-chip">{reference}</span>
                  {entry?.status === "ready" && (
                    <span
                      className={`badge ${
                        entry.data.report.status === "resolved"
                          ? "ok"
                          : entry.data.report.status === "matched"
                            ? "warn"
                            : ""
                      }`}
                    >
                      {entry.data.report.status}
                    </span>
                  )}
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => forgetReference(reference)}
                    aria-label={`Stop tracking ${reference}`}
                  >
                    Remove
                  </button>
                </div>

                {entry?.status === "loading" && <p className="muted-line">Checking…</p>}

                {entry?.status === "error" && <p className="notice err">{entry.message}</p>}

                {entry?.status === "ready" && (
                  <div className="report-body">
                    <p className="report-title">
                      <span className={`kind-chip ${entry.data.report.kind}`}>
                        {entry.data.report.kind}
                      </span>
                      {entry.data.report.title}
                    </p>
                    <p className="report-meta">
                      {entry.data.report.location} ·{" "}
                      {new Date(entry.data.report.occurredAt).toLocaleString(undefined, {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>

                    {entry.data.claim ? (
                      <div className="ticket">
                        <span className="ticket-label">
                          <TicketIcon /> Collection code
                        </span>
                        <span className="ticket-code">{entry.data.claim.claimCode}</span>
                        <span className="ticket-note">
                          {entry.data.claim.collectedAt
                            ? `Collected on ${new Date(entry.data.claim.collectedAt).toLocaleString()}.`
                            : "Staff approved this handover. Show the code at the desk."}
                        </span>
                        <p className="handover">{entry.data.claim.handover}</p>
                        {entry.data.claim.counterpart && (
                          <p className="report-meta">
                            Counterpart report: {entry.data.claim.counterpart.title}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="muted-line">
                        {entry.data.report.status === "matched"
                          ? "A possible match is with staff for review. A collection code appears here once it is approved."
                          : "Still open. Staff re-check every new report against open items."}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
