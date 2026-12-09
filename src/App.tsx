import { useCallback, useEffect, useState } from "react";
import type {
  AgentTrace,
  HealthResponse,
  PublicReport,
  SearchHit,
} from "../shared/types.ts";
import { api, ApiError } from "./api.ts";
import { Header } from "./components/Header.tsx";
import { Hero } from "./components/Hero.tsx";
import { HowItWorks } from "./components/HowItWorks.tsx";
import { AdminPortal } from "./components/AdminPortal.tsx";
import { MyReports } from "./components/MyReports.tsx";
import { Reveal } from "./components/Reveal.tsx";
import { ReportForm, type ReportDraft } from "./components/ReportForm.tsx";
import { PipelineTrace } from "./components/PipelineTrace.tsx";
import { SearchPanel, type SearchFilters } from "./components/SearchPanel.tsx";
import { rememberReference } from "./references.ts";

type Tab = "submit" | "my" | "browse";
type Route = "student" | "staff";

const EMPTY_FILTERS: SearchFilters = { q: "", category: "", location: "", days: "" };

function readRoute(): Route {
  return window.location.hash.startsWith("#/staff") ? "staff" : "student";
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => readRoute());

  const [tab, setTab] = useState<Tab>("submit");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [reports, setReports] = useState<PublicReport[]>([]);
  const [trace, setTrace] = useState<AgentTrace[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [receipt, setReceipt] = useState<{ reference: string; matched: boolean } | null>(null);
  const [myRefresh, setMyRefresh] = useState(0);

  const [filters, setFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [healthResponse, reportsResponse] = await Promise.all([api.health(), api.reports()]);
      setHealth(healthResponse);
      setReports(reportsResponse.reports);
    } catch (caught) {
      setError(describe(caught));
    }
  }, []);

  // Refresh on the student route too: a hash link back from the staff portal
  // does not reload the document, so totals would otherwise stay stale.
  useEffect(() => {
    if (route === "student") void refresh();
  }, [route, refresh]);

  const scrollTo = (target: string) => {
    const node = document.getElementById(target);
    if (node) node.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const navigate = (target: string) => {
    if (target === "staff") {
      window.location.hash = "#/staff";
      return;
    }
    if (target === "home") {
      window.location.hash = "#/";
      return;
    }
    if (route === "staff") {
      window.location.hash = "#/";
      window.setTimeout(() => scrollTo(target), 60);
      return;
    }
    scrollTo(target);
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
    scrollTo("workspace");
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
      rememberReference(result.reference);
      setReceipt({ reference: result.reference, matched: result.matches.length > 0 });
      setMyRefresh((value) => value + 1);
      setTrace(result.trace);
      setNotice(
        result.matches.length
          ? "Report filed. A possible match went to the lost-and-found desk for review."
          : "Report filed. No match yet — the desk re-checks every new report against open items.",
      );
      await refresh();
      setTab("my");
      return true;
    } catch (caught) {
      setError(describe(caught));
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const counts = {
    reports: health?.reports ?? reports.length,
    inReview: health?.matches ?? 0,
    resolved: reports.filter((report) => report.status === "resolved").length,
  };

  const tabs: Array<[Tab, string]> = [
    ["submit", "Report an item"],
    ["my", "My reports"],
    ["browse", "Browse found items"],
  ];

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>

      <Header onNavigate={navigate} variant={route} />

      <main id="main">
        {route === "staff" ? (
          <AdminPortal />
        ) : (
          <>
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
                      File a report, keep its reference code, and search what has already been
                      handed in. Matches are reviewed by staff.
                    </p>
                  </div>
                </Reveal>

                <div className="workspace-shell">
                  <Reveal>
                    <section className="panel" aria-label="Student lost and found desk">
                      <div className="panel-head">
                        <div>
                          <h2>Open the desk</h2>
                          <p>
                            No account needed. Your reference code tracks your report; contact
                            details stay private.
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

                        {receipt && (
                          <div className="receipt">
                            <div>
                              <span className="receipt-label">Your reference code</span>
                              <span className="receipt-code">{receipt.reference}</span>
                            </div>
                            <p>
                              Keep this. Type it into <strong>My reports</strong> on any device to
                              see your status and collection code.
                            </p>
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              onClick={() => {
                                void navigator.clipboard?.writeText(receipt.reference);
                              }}
                            >
                              Copy code
                            </button>
                          </div>
                        )}

                        {tab === "submit" && (
                          <div id="panel-submit" role="tabpanel" aria-labelledby="tab-submit">
                            <ReportForm submitting={submitting} onSubmit={submitReport} />
                          </div>
                        )}

                        {tab === "my" && (
                          <div id="panel-my" role="tabpanel" aria-labelledby="tab-my">
                            <MyReports refreshKey={myRefresh} />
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
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div>
            <div className="footer-brand">
              Lost &amp; Found<span className="brand-dot">.</span>
            </div>
            <p className="footer-text">
              Built for PromptWars · Best Innovation University. A student portal without
              accounts, a staff desk with real sign-in, and no item handed over on a score alone.
            </p>
          </div>
          <div className="footer-meta">
            <span>
              {health
                ? health.gemini === "demo"
                  ? "Demo mode — deterministic verification"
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
