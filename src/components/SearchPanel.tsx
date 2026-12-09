import type { PublicReport } from "../../shared/types.ts";
import { CATEGORIES } from "../../shared/catalogue.ts";
import type { SearchHit } from "../../shared/types.ts";
import { PinIcon, SearchIcon } from "./Icons.tsx";

const CATEGORY_LABELS: Record<string, string> = {
  "id-card": "ID card",
  phone: "Phone",
  laptop: "Laptop",
  bag: "Bag",
  wallet: "Wallet",
  keys: "Keys",
  book: "Book",
  clothing: "Clothing",
  accessory: "Accessory",
  other: "Other",
};

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "unknown time";
  const minutes = Math.round((Date.now() - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export function ResultRow({
  report,
  score,
}: {
  report: PublicReport;
  score?: number;
}) {
  return (
    <li className="result">
      {report.photoUrl ? (
        <img className="result-thumb" src={report.photoUrl} alt="" loading="lazy" />
      ) : (
        <div className="result-ph" aria-hidden="true">
          no photo
        </div>
      )}

      <div style={{ minWidth: 0 }}>
        <div className="result-title">
          <span className={`badge ${report.kind === "found" ? "ok" : ""}`}>
            {report.kind}
          </span>
          {report.title}
          {report.status === "resolved" && <span className="badge warn">returned</span>}
        </div>
        <p className="result-meta">
          <PinIcon className="inline-pin" /> {report.location} ·{" "}
          {relativeTime(report.occurredAt)} · {CATEGORY_LABELS[report.category] ?? "Other"}
        </p>
        <p className="result-desc">{report.description}</p>
      </div>

      {typeof score === "number" && score > 0 ? (
        <span className="result-score">{Math.round(score * 100)}% fit</span>
      ) : (
        <span className="result-score" aria-hidden="true" />
      )}
    </li>
  );
}

export interface SearchFilters {
  q: string;
  category: string;
  location: string;
  days: string;
}

export function SearchPanel({
  filters,
  onFilters,
  onSubmit,
  results,
  busy,
}: {
  filters: SearchFilters;
  onFilters: (next: SearchFilters) => void;
  onSubmit: () => void;
  results: SearchHit[] | null;
  busy: boolean;
}) {
  const set = <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) =>
    onFilters({ ...filters, [key]: value });

  return (
    <div>
      <form
        className="search-row"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <label className="sr-only" htmlFor="browse-q">
          Words to search for
        </label>
        <input
          id="browse-q"
          className="control"
          value={filters.q}
          onChange={(event) => set("q", event.target.value)}
          placeholder="navy backpack, broken zip"
          style={{ flex: "2 1 220px" }}
        />

        <label className="sr-only" htmlFor="browse-category">
          Category
        </label>
        <select
          id="browse-category"
          className="control"
          value={filters.category}
          onChange={(event) => set("category", event.target.value)}
          style={{ flex: "1 1 130px" }}
        >
          <option value="">All categories</option>
          {CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="browse-location">
          Where it was lost
        </label>
        <input
          id="browse-location"
          className="control"
          value={filters.location}
          onChange={(event) => set("location", event.target.value)}
          placeholder="Where lost"
          style={{ flex: "1 1 130px" }}
        />

        <label className="sr-only" htmlFor="browse-days">
          Found within
        </label>
        <select
          id="browse-days"
          className="control"
          value={filters.days}
          onChange={(event) => set("days", event.target.value)}
          style={{ flex: "0 1 120px" }}
        >
          <option value="">Any date</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>

        <button className="btn btn-primary" type="submit" disabled={busy}>
          <SearchIcon />
          {busy ? "Searching…" : "Search"}
        </button>
      </form>

      {results === null ? (
        <p className="empty">
          Search the items that have been handed in, or leave the box empty and press Search to
          browse everything.
        </p>
      ) : results.length === 0 ? (
        <p className="empty">
          Nothing matched. Try fewer words, a wider date range, or report the item so the agents
          keep looking as new items arrive.
        </p>
      ) : (
        <>
          <p className="result-meta" style={{ margin: "0 0 10px" }} role="status">
            {results.length} item{results.length === 1 ? "" : "s"} found
          </p>
          <ul className="result-grid">
            {results.map((hit) => (
              <ResultRow key={hit.report.id} report={hit.report} score={hit.score} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
