/**
 * Staff portal.
 *
 * Students never see this view: it is behind a username, a password and an
 * HttpOnly session cookie. Here staff can read every report (contact details
 * included), approve or reject matches, look up a collection code and mark the
 * handover complete.
 */
import { useCallback, useEffect, useState } from "react";
import type {
  AdminClaimResponse,
  AdminSession,
  AdminStats,
  ItemReport,
  MatchCandidate,
} from "../../shared/types.ts";
import { api, ApiError } from "../api.ts";
import { TicketIcon, CheckIcon, AlertIcon } from "./Icons.tsx";

type AdminTab = "overview" | "reports" | "matches" | "desk";

const EMPTY_STATS: AdminStats = {
  reports: { total: 0, open: 0, matched: 0, resolved: 0 },
  matches: { total: 0, confirmed: 0, pending: 0, collected: 0 },
};

function when(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

export function AdminPortal() {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    api
      .adminSession()
      .then(setSession)
      .catch(() => setSession({ authenticated: false }))
      .finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <section className="admin-shell" id="staff-top">
        <div className="container">
          <p className="empty">Checking your session…</p>
        </div>
      </section>
    );
  }

  if (!session?.authenticated) {
    return <AdminLogin onSignedIn={setSession} />;
  }

  return <AdminDashboard user={session.user} onSignedOut={() => setSession({ authenticated: false })} />;
}

function AdminLogin({ onSignedIn }: { onSignedIn: (session: AdminSession) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await api.adminLogin(username, password));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-shell" id="staff-top">
      <div className="container admin-narrow">
        <div className="section-head">
          <p className="eyebrow">Staff only</p>
          <h1 className="display">
            The <em>desk</em> portal.
          </h1>
          <p>
            Review reports and matches, approve handovers, and mark items collected. Students do
            not need an account; staff do.
          </p>
        </div>

        <div className="panel panel-solid">
          <div className="panel-head">
            <div>
              <h2>Sign in</h2>
              <p>Use the lost-and-found desk credentials.</p>
            </div>
          </div>
          <div className="panel-body">
            <form className="form" onSubmit={submit}>
              <div className="field">
                <label className="field-label" htmlFor="admin-user">
                  Username
                </label>
                <input
                  id="admin-user"
                  className="control"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="admin-pass">
                  Password
                </label>
                <input
                  id="admin-pass"
                  className="control"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>

              {error && <p className="notice err">{error}</p>}

              <div className="form-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy ? "Signing in…" : "Sign in"}
                </button>
              </div>

              <p className="form-note">
                Demo credentials: <strong>admin</strong> / <strong>desk-demo-2026</strong>. Set
                <code> ADMIN_USER</code> and <code>ADMIN_PASSWORD</code> to override them.
              </p>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

function AdminDashboard({
  user,
  onSignedOut,
}: {
  user?: string;
  onSignedOut: () => void;
}) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [stats, setStats] = useState<AdminStats>(EMPTY_STATS);
  const [reports, setReports] = useState<ItemReport[]>([]);
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextStats, nextReports, nextMatches] = await Promise.all([
        api.adminStats(),
        api.adminReports(),
        api.adminMatches(),
      ]);
      setStats(nextStats);
      setReports(nextReports.reports);
      setMatches(nextMatches.matches);
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        onSignedOut();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "The desk data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [onSignedOut]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: () => Promise<unknown>, message: string) => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(message);
      await load();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        onSignedOut();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "That action failed.");
    } finally {
      setBusyId(null);
    }
  };

  const signOut = async () => {
    try {
      await api.adminLogout();
    } finally {
      onSignedOut();
    }
  };

  const reportById = (id: string) => reports.find((report) => report.id === id);

  const tabs: Array<[AdminTab, string]> = [
    ["overview", "Overview"],
    ["reports", `Reports · ${reports.length}`],
    ["matches", `Matches · ${matches.length}`],
    ["desk", "Desk lookup"],
  ];

  return (
    <section className="admin-shell" id="staff-top">
      <div className="container">
        <div className="admin-bar">
          <div>
            <p className="eyebrow">Staff desk</p>
            <h1 className="display admin-title">
              Good to see you, <em>{user ?? "staff"}</em>.
            </h1>
          </div>
          <button type="button" className="btn btn-glass btn-sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>

        <div className="stat-grid" aria-label="Dashboard statistics">
          <Stat label="Reports" value={stats.reports.total} hint={`${stats.reports.open} open`} />
          <Stat label="Matches" value={stats.matches.total} hint={`${stats.matches.pending} pending`} />
          <Stat label="Approved" value={stats.matches.confirmed} hint="codes issued" />
          <Stat label="Collected" value={stats.matches.collected} hint="handed over" />
        </div>

        <div className="panel panel-solid admin-panel">
          <div className="tab-rail" role="tablist" aria-label="Staff sections">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`admin-tab-${key}`}
                className="tab"
                aria-selected={tab === key}
                aria-controls={`admin-panel-${key}`}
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

            {loading ? (
              <p className="empty">Loading the desk…</p>
            ) : (
              <>
                {tab === "overview" && (
                  <div id="admin-panel-overview" role="tabpanel" aria-labelledby="admin-tab-overview">
                    <h2 className="admin-subhead">Recent reports</h2>
                    {reports.length === 0 ? (
                      <p className="empty">No reports yet.</p>
                    ) : (
                      <ul className="admin-list">
                        {reports.slice(0, 6).map((report) => (
                          <li key={report.id}>
                            <span className={`kind-chip ${report.kind}`}>{report.kind}</span>
                            <span className="admin-list-main">
                              {report.title}
                              <span className="admin-list-meta">
                                {report.location} · {when(report.createdAt)} · {report.reference ?? "no reference"}
                              </span>
                            </span>
                            <span className={`badge ${statusTone(report.status)}`}>{report.status}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <h2 className="admin-subhead">Awaiting review</h2>
                    {matches.filter((match) => !match.claimCode).length === 0 ? (
                      <p className="empty">Nothing is waiting for a decision.</p>
                    ) : (
                      <ul className="admin-list">
                        {matches
                          .filter((match) => !match.claimCode)
                          .slice(0, 6)
                          .map((match) => (
                            <li key={match.id}>
                              <span className="score-pill">{Math.round(match.score * 100)}</span>
                              <span className="admin-list-main">
                                {reportById(match.lostId)?.title ?? "Lost report"} ↔{" "}
                                {reportById(match.foundId)?.title ?? "Found report"}
                                <span className="admin-list-meta">
                                  {match.verification?.verdict ?? "not checked"} ·{" "}
                                  {when(match.createdAt)}
                                </span>
                              </span>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => setTab("matches")}
                              >
                                Review
                              </button>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                )}

                {tab === "reports" && (
                  <div id="admin-panel-reports" role="tabpanel" aria-labelledby="admin-tab-reports">
                    {reports.length === 0 ? (
                      <p className="empty">No reports yet.</p>
                    ) : (
                      <ul className="admin-list detail">
                        {reports.map((report) => (
                          <li key={report.id}>
                            <span className={`kind-chip ${report.kind}`}>{report.kind}</span>
                            <span className="admin-list-main">
                              <strong>{report.title}</strong>
                              <span className="admin-list-meta">
                                {report.category} · {report.location} · {when(report.occurredAt)}
                              </span>
                              <span className="admin-list-meta">
                                {report.reporterName} · {report.reporterContact}
                              </span>
                              <span className="admin-list-meta">
                                Reference {report.reference ?? "—"} · filed {when(report.createdAt)}
                              </span>
                            </span>
                            <span className={`badge ${statusTone(report.status)}`}>{report.status}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {tab === "matches" && (
                  <div id="admin-panel-matches" role="tabpanel" aria-labelledby="admin-tab-matches">
                    {matches.length === 0 ? (
                      <p className="empty">No possible matches yet.</p>
                    ) : (
                      <ul className="admin-match-list">
                        {matches.map((match) => {
                          const lost = reportById(match.lostId);
                          const found = reportById(match.foundId);
                          return (
                            <li key={match.id} className="admin-match">
                              <div className="admin-match-head">
                                <span className="score-pill">{Math.round(match.score * 100)}</span>
                                <div className="admin-match-title">
                                  <strong>
                                    {lost?.title ?? "Lost report"} ↔ {found?.title ?? "Found report"}
                                  </strong>
                                  <span className="admin-list-meta">
                                    {match.verification
                                      ? `${match.verification.verdict} · ${Math.round(match.verification.confidence * 100)}% confidence`
                                      : "Not checked yet"}{" "}
                                    · {when(match.createdAt)}
                                  </span>
                                </div>
                                <span className={`badge ${match.claimCode ? "ok" : "warn"}`}>
                                  {match.claimCode ? (match.collectedAt ? "collected" : "approved") : "pending"}
                                </span>
                              </div>

                              {match.verification?.rationale && (
                                <p className="admin-reason">{match.verification.rationale}</p>
                              )}

                              <div className="admin-match-grid">
                                <div>
                                  <span className="admin-label">Lost · {lost?.reporterName ?? "—"}</span>
                                  <span className="admin-list-meta">{lost?.reporterContact ?? "—"}</span>
                                </div>
                                <div>
                                  <span className="admin-label">Found · {found?.reporterName ?? "—"}</span>
                                  <span className="admin-list-meta">{found?.reporterContact ?? "—"}</span>
                                </div>
                              </div>

                              {match.challenges.length > 0 && (
                                <details className="admin-details">
                                  <summary>Ownership questions and expected answers</summary>
                                  <ul className="admin-questions">
                                    {match.challenges.map((challenge) => (
                                      <li key={challenge.id}>
                                        <strong>{challenge.question}</strong>
                                        <span>{challenge.expected || "No expected answer recorded."}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </details>
                              )}

                              {match.claimCode && (
                                <p className="admin-code">
                                  <TicketIcon /> Code <b>{match.claimCode}</b>
                                  {match.collectedAt ? ` · collected ${when(match.collectedAt)}` : ""}
                                </p>
                              )}

                              <div className="admin-actions">
                                {!match.claimCode && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      disabled={busyId === match.id}
                                      onClick={() =>
                                        void act(
                                          match.id,
                                          () => api.approveMatch(match.id),
                                          "Match approved and a collection code was issued.",
                                        )
                                      }
                                    >
                                      <CheckIcon /> Approve &amp; issue code
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      disabled={busyId === match.id}
                                      onClick={() =>
                                        void act(
                                          match.id,
                                          () => api.rejectMatch(match.id),
                                          "Match rejected; both reports are open again.",
                                        )
                                      }
                                    >
                                      Reject
                                    </button>
                                  </>
                                )}
                                {match.claimCode && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={busyId === match.id}
                                    onClick={() =>
                                      void act(
                                        match.id,
                                        () => api.revokeMatch(match.id),
                                        "Code revoked; both reports are open again.",
                                      )
                                    }
                                  >
                                    <AlertIcon /> Revoke code
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {tab === "desk" && (
                  <div id="admin-panel-desk" role="tabpanel" aria-labelledby="admin-tab-desk">
                    <DeskLookup onCollected={() => void load()} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function DeskLookup({ onCollected }: { onCollected: () => void }) {
  const [code, setCode] = useState("");
  const [claim, setClaim] = useState<AdminClaimResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lookup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    setClaim(null);
    try {
      setClaim(await api.adminClaim(code));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That code could not be checked.");
    } finally {
      setBusy(false);
    }
  };

  const collect = async () => {
    if (!claim) return;
    setBusy(true);
    setError(null);
    try {
      setClaim(await api.collectClaim(claim.claimCode));
      onCollected();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That handover could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="desk-lookup">
      <form className="inline-form" onSubmit={lookup}>
        <label className="field-label" htmlFor="admin-claim-code">
          Collection code
        </label>
        <div className="inline-row">
          <input
            id="admin-claim-code"
            className="control code-input"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="LF-7K2Q"
            autoComplete="off"
            spellCheck={false}
            maxLength={7}
          />
          <button className="btn btn-primary" type="submit" disabled={busy || !code.trim()}>
            {busy ? "Checking…" : "Look up"}
          </button>
        </div>
        <p className="form-note">
          The code unlocks the handover. Contact details stay on the report view, not here.
        </p>
        {error && <p className="notice err">{error}</p>}
      </form>

      {claim && (
        <div className="desk-card-result">
          <p className="report-title">
            <span className="kind-chip found">found</span>
            {claim.foundItem.title}
          </p>
          <p className="report-meta">
            Lost: {claim.lostItem.title} · found at {claim.foundItem.location}
          </p>
          <p className="report-meta">
            Ask for <b>{claim.collectorName}</b>. Hand over only after checking the code.
          </p>
          <p className="handover">{claim.handover}</p>

          {claim.collectedAt ? (
            <p className="notice ok">
              Collected on {when(claim.collectedAt)}. No further handover is needed.
            </p>
          ) : (
            <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void collect()}>
              <CheckIcon /> {busy ? "Saving…" : "Mark collected"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <b className="stat-value">{value}</b>
      <span className="stat-hint">{hint}</span>
    </div>
  );
}

function statusTone(status: ItemReport["status"]): string {
  if (status === "resolved") return "ok";
  if (status === "matched") return "warn";
  return "";
}
