import { useState } from "react";
import { ArrowIcon, SearchIcon } from "./Icons.tsx";

/**
 * Hero: one statement of intent and one real search.
 *
 * The search box is not decoration — it runs the public found-item search and
 * hands the query to the workspace below.
 */
export function Hero({
  counts,
  onSearch,
}: {
  counts: { reports: number; inReview: number; resolved: number };
  onSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState("");

  return (
    <section className="hero" id="top">
      <div className="container hero-inner">
        <p className="eyebrow">Campus lost &amp; found</p>

        <h1 className="display">
          Find what you&rsquo;ve <em>lost</em>.<br />
          Prove it&rsquo;s yours.
        </h1>

        <p className="lede">
          Hand in a photo, a description, a place and a time. Four agents read the item,
          compare it with every open report, ask questions only the owner could answer, and
          issue a collection code.
        </p>

        <form
          className="search-pill"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            onSearch(query);
          }}
        >
          <SearchIcon />
          <label className="sr-only" htmlFor="hero-search">
            Search found items
          </label>
          <input
            id="hero-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="What did you lose?"
            autoComplete="off"
          />
          <button className="search-submit" type="submit" aria-label="Search found items">
            <ArrowIcon />
          </button>
        </form>

        <div className="hero-foot">
          <div className="hero-counts">
            <div className="count">
              <b>{counts.reports}</b>
              <span>Reports</span>
            </div>
            <div className="count-divider" aria-hidden="true" />
            <div className="count">
              <b>{counts.inReview}</b>
              <span>In review</span>
            </div>
            <div className="count-divider" aria-hidden="true" />
            <div className="count">
              <b>{counts.resolved}</b>
              <span>Returned</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
