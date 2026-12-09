import { useCallback, useEffect, useState } from "react";
import type {
  AgentTrace,
  HealthResponse,
  MatchCandidate,
  PublicReport,
  SearchHit,
  VerifyResponse,
} from "../shared/types.ts";
import { api, ApiError } from "./api.ts";
import { Header } from "./components/Header.tsx";
import { Hero } from "./components/Hero.tsx";
import { HowItWorks } from "./components/HowItWorks.tsx";
import { DeskPanel } from "./components/DeskPanel.tsx";
import { Reveal } from "./components/Reveal.tsx";
import { ReportForm, type ReportDraft } from "./components/ReportForm.tsx";
import { PipelineTrace } from "./components/PipelineTrace.tsx";
import { MatchCard } from "./components/MatchCard.tsx";
import {
  SearchPanel,
  type SearchFilters,
} from "./components/SearchPanel.tsx";

type Tab = "submit" | "matches" | "browse";

const EMPTY_FILTERS: SearchFilters = { q: "", category: "", location: "", days: "" };

export default function App() {
  const [tab, setTab] = useState<Tab>("submit");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [reports, setReports] = useState<PublicReport[]>([]);
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [trace, setTrace] = useState<AgentTrace[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const [filters, setFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);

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

  const goTo = (target: string) => {
    const node = document.getElementById(target);
    if (node) node.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const runSearch = useCallback(async (next: SearchFilters) => {
    setSearching(true);
    setError(null);
    try {
      const response = await api.search({
        q: next.q,
        category: next.category || undefined,
        location: next.location || undefined,
        days: next.days ? Number(next.days) : undefined,
      });
      setResults(response.hits);
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setSearching(false);
    }
  }, []);

  const searchFromHero = (query: string) => {
    const next: SearchFilters = { ...filters, q: query };
    setFilters(next);
    setTab("browse");
    goTo("workspace");
    void runSearch(next);
  };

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
          ? `${result.matches.length} possible match${result.matches.length === 1 ? "" : "es"} found. Answer the ownership questions in the Matches tab.`
          : "Report filed. No match yet — the matching agent re-checks every open report whenever a new one arrives.",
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
      setTrace((current) => [...result.trace, ...current].slice(0, 10));
      setNotice(result.notification);
      await refresh();
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setVerifyingId(null);
    }
  };

  const reportById = (id: string) => reports.find((report) => report.id === id);

  const counts = {
    reports: health?.reports ?? reports.length,
    matches: health?.matches ?? matches.length,
    resolved: reports.filter((report) => report.status === "resolved").length,
  };

  const tabs: Array<[Tab, string]> = [
    ["submit", "Report an item"],
    ["matches", `Matches · ${matches.length}`],
    ["browse", "Browse found items"],
  ];

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>

      <Header onNavigate={goTo} />

      <main id="main">
        <Hero counts={counts} onSearch={searchFromHero} />

        <HowItWorks />

        <section className="workspace" id="workspace">
          <div className="container">
            <Reveal>
              <div className="section-head">
                <h2 className="display">
                  The <em>desk</em>.
                </h2>
                <p>
                  File a report, check possible matches, or search what has already been handed in.
                </p>
              </div>
            </Reveal>

            <div className="workspace-shell">
              <Reveal>
                <section className="panel" aria-label="Lost and found desk">
                  <div className="panel-head">
                    <div>
                      <h2>Open the desk</h2>
                      <p>
                        Reports are public in outline only. Contact details stay private until
                        ownership is verified.
                      </p>
                    </div>
                  </div>

                  <div className="tab-rail" role="tablist" aria-label="Desk sections">
                    {tabs.map(([key, label]) => (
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

                  <div className="panel-body">
                    <div role="status" aria-live="polite">
                      {error && <p className="notice err">{error}</p>}
                      {notice && !error && <p className="notice ok">{notice}</p>}
                    </div>

                    {tab === "submit" && (
                      <div id="panel-submit" role="tabpanel" aria-labelledby="tab-submit">
                        <ReportForm submitting={submitting} onSubmit={submitReport} />
                      </div>
                    )}

                    {tab === "matches" && (
                      <div
                        id="panel-matches"
                        role="tabpanel"
                        aria-labelledby="tab-matches"
                        className="match-list"
                      >
                        {matches.length === 0 ? (
                          <p className="empty">
                            No matches yet. File a report — or a counter-report — and the matching
                            agent compares it against everything open.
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
                    )}

                    {tab === "browse" && (
                      <div id="panel-browse" role="tabpanel" aria-labelledby="tab-browse">
                        <SearchPanel
                          filters={filters}
                          onFilters={setFilters}
                          onSubmit={() => void runSearch(filters)}
                          results={results}
                          busy={searching}
                        />
                      </div>
                    )}
                  </div>
                </section>
              </Reveal>

              <Reveal className="aside-wrap">
                <aside className="panel" aria-label="Agent activity">
                  <div className="panel-head">
                    <div>
                      <h2>Agent activity</h2>
                      <p>Every decision is logged, step by step.</p>
                    </div>
                  </div>
                  <div className="panel-body">
                    {trace.length ? (
                      <PipelineTrace trace={trace} />
                    ) : (
                      <p className="empty">
                        Submit a report to watch the pipeline run: vision → matching →
                        verification → notification.
                      </p>
                    )}
                  </div>
                </aside>
              </Reveal>
            </div>
          </div>
        </section>

        <DeskPanel />
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div>
            <div className="footer-brand">
              Lost &amp; Found<span className="brand-dot">.</span>
            </div>
            <p className="footer-text">
              Built for PromptWars · Best Innovation University. Four agents, one collection code,
              and no item handed over on a score alone.
            </p>
          </div>
          <div className="footer-meta">
            <span>
              {health
                ? health.gemini === "demo"
                  ? "Demo mode — no Gemini key configured"
                  : `Gemini · ${health.model}`
                : "Connecting…"}
            </span>
            <span>Gemini runs server-side; the key never reaches the browser.</span>
            <span>v{health?.version ?? "1.0.0"} · 2026</span>
          </div>
        </div>
      </footer>
    </>
  );
}

function describe(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
