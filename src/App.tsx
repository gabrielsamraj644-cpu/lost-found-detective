import { useCallback, useEffect, useState } from "react";
import type {
  AgentTrace,
  HealthResponse,
  ItemReport,
  MatchCandidate,
  VerifyResponse,
} from "../shared/types.ts";
import { api, ApiError } from "./api.ts";
import { ReportForm, type ReportDraft } from "./components/ReportForm.tsx";
import { PipelineTrace } from "./components/PipelineTrace.tsx";
import { MatchCard } from "./components/MatchCard.tsx";
import { ReportList } from "./components/ReportList.tsx";

type Tab = "submit" | "matches" | "reports";

export default function App() {
  const [tab, setTab] = useState<Tab>("submit");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [reports, setReports] = useState<ItemReport[]>([]);
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [trace, setTrace] = useState<AgentTrace[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [healthResponse, reportsResponse, matchesResponse] = await Promise.all([
        api.health(),
        api.reports(),
        api.matches(),
      ]);
      setHealth(healthResponse);
      setReports(reportsResponse.reports);
      setMatches(matchesResponse.matches);
    } catch (caught) {
      setError(describe(caught));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const submitReport = async (draft: ReportDraft): Promise<boolean> => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("kind", draft.kind);
      form.append("title", draft.title);
      form.append("description", draft.description);
      form.append("category", draft.category);
      form.append("colors", JSON.stringify(draft.colors));
      if (draft.brand.trim()) form.append("brand", draft.brand.trim());
      form.append("distinctiveMarks", JSON.stringify(draft.distinctiveMarks));
      form.append("location", draft.location);
      form.append("occurredAt", new Date(draft.occurredAt).toISOString());
      form.append("reporterName", draft.reporterName);
      form.append("reporterContact", draft.reporterContact);
      if (draft.photo) form.append("photo", draft.photo);

      const result = await api.createReport(form);
      setTrace(result.trace);
      setNotice(
        result.matches.length
          ? `${result.matches.length} possible match${result.matches.length === 1 ? "" : "es"} found. Copy the ownership questions and answer them in the Matches tab.`
          : "Report filed. No match yet — the matching agent re-checks every open report on each new submission.",
      );
      await refresh();
      setTab("matches");
      return true;
    } catch (caught) {
      setError(describe(caught));
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const verify = async (matchId: string, answers: string[]) => {
    setVerifyingId(matchId);
    setError(null);
    try {
      const result: VerifyResponse = await api.verifyMatch(matchId, answers);
      setTrace((current) => [...result.trace, ...current].slice(0, 8));
      setNotice(result.notification);
      await refresh();
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setVerifyingId(null);
    }
  };

  const reportById = (id: string) => reports.find((r) => r.id === id);
  const lostCount = reports.filter((r) => r.kind === "lost").length;
  const foundCount = reports.filter((r) => r.kind === "found").length;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>

      <div className="shell">
        <header className="masthead">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              L&amp;F
            </div>
            <div>
              <div className="brand-title">Lost &amp; Found Detective</div>
              <div className="brand-sub">Agentic matching for campus belongings</div>
            </div>
          </div>
          <div className="header-right">
            <span className="pill">
              <span className={`dot${health?.gemini === "demo" ? " warn" : ""}`} aria-hidden="true" />
              {health ? (health.gemini === "demo" ? "Demo mode — no API key" : `Gemini · ${health.model}`) : "Connecting…"}
            </span>
            <span className="pill">
              {health?.reports ?? 0} reports · {health?.matches ?? 0} matches
            </span>
          </div>
        </header>

        <main id="main">
          <section className="hero">
            <h1>
              Report it once. The agents find it <em>before you give up.</em>
            </h1>
            <p>
              One photo, a description, a place and a time. The vision agent reads the item, the
              matching agent compares it against every open report, and the verification agent asks
              questions only a real owner can answer.
            </p>
            <div className="pipeline-strip" aria-label="Agent pipeline">
              {["Vision", "Matching", "Verification", "Notification"].map((step, index) => (
                <span className="step-chip" key={step}>
                  <span className="n" aria-hidden="true">
                    {index + 1}
                  </span>
                  {step}
                </span>
              ))}
            </div>
          </section>

          <div className="tabs" role="tablist" aria-label="Sections">
            {(
              [
                ["submit", "New report"],
                ["matches", `Matches (${matches.length})`],
                ["reports", `Reports (${reports.length})`],
              ] as Array<[Tab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`tab-${key}`}
                className="tab"
                aria-selected={tab === key}
                aria-controls={`panel-${key}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {(notice || error) && (
            <div role="status" aria-live="polite" style={{ marginTop: 16 }}>
              {error && <div className="alert">{error}</div>}
              {notice && !error && (
                <div className="alert" style={{ borderColor: "#1f6b52", background: "#0e1f1a", color: "#a9f0d4" }}>
                  {notice}
                </div>
              )}
            </div>
          )}

          <div className="grid">
            <div>
              {tab === "submit" && (
                <div id="panel-submit" role="tabpanel" aria-labelledby="tab-submit">
                  <ReportForm submitting={submitting} onSubmit={submitReport} />
                </div>
              )}

              {tab === "matches" && (
                <section
                  id="panel-matches"
                  role="tabpanel"
                  aria-labelledby="tab-matches"
                  className="card"
                >
                  <div className="card-head">
                    <div>
                      <h2>Possible matches</h2>
                      <p>Ranked by evidence, with the reasons shown. Nothing is handed over automatically.</p>
                    </div>
                  </div>
                  <div className="card-body">
                    {matches.length === 0 ? (
                      <p className="empty">
                        No matches yet. File a report — or a counter-report — and the matching agent
                        compares it against everything open.
                      </p>
                    ) : (
                      matches.map((match) => (
                        <MatchCard
                          key={match.id}
                          match={match}
                          lost={reportById(match.lostId)}
                          found={reportById(match.foundId)}
                          busy={verifyingId === match.id}
                          onVerify={(answers) => verify(match.id, answers)}
                        />
                      ))
                    )}
                  </div>
                </section>
              )}

              {tab === "reports" && (
                <section
                  id="panel-reports"
                  role="tabpanel"
                  aria-labelledby="tab-reports"
                  className="card"
                >
                  <div className="card-head">
                    <div>
                      <h2>All reports</h2>
                      <p>
                        {lostCount} lost · {foundCount} found. Contact details are never shown here.
                      </p>
                    </div>
                  </div>
                  <div className="card-body">
                    <ReportList reports={reports} emptyText="No reports yet. Start with the New report tab." />
                  </div>
                </section>
              )}
            </div>

            <aside aria-label="Agent activity">
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2>Agent activity</h2>
                    <p>Every decision is logged, step by step.</p>
                  </div>
                </div>
                <div className="card-body">
                  {trace.length ? (
                    <PipelineTrace trace={trace} />
                  ) : (
                    <p className="empty">
                      Submit a report to watch the pipeline run: vision → matching → verification →
                      notification.
                    </p>
                  )}
                </div>
              </section>
            </aside>
          </div>
        </main>

        <footer>
          <span>
            Built for PromptWars · Best Innovation University. Gemini vision runs server-side; the API
            key never reaches the browser.
          </span>
          <span>Lost &amp; Found Detective · 2026</span>
        </footer>
      </div>
    </>
  );
}

function describe(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
