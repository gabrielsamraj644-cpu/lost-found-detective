import { useEffect, useState } from "react";
import { applyTheme, readTheme, type Theme } from "../theme.ts";
import { MoonIcon, SunIcon } from "./Icons.tsx";

/**
 * Header.
 *
 * Sticky, but transparent until the page scrolls, so the hero keeps its space.
 * The theme control is a real two-button group: each option is independently
 * labelled and reports `aria-pressed`.
 */
export function Header({ onNavigate }: { onNavigate: (target: string) => void }) {
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    applyTheme(theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#141109" : "#f5f0e9");
  }, [theme]);

  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`site-header${stuck ? " is-stuck" : ""}`}>
      <div className="container header-inner">
        <a className="brand" href="#top" onClick={() => onNavigate("top")}>
          Lost &amp; Found<span className="brand-dot">.</span>
          <span className="brand-sub">Detective</span>
        </a>

        <nav className="header-nav" aria-label="Sections">
          <a href="#how" onClick={() => onNavigate("how")}>How it works</a>
          <a href="#workspace" onClick={() => onNavigate("workspace")}>Open the desk</a>
          <a href="#claims" onClick={() => onNavigate("claims")}>Collect an item</a>
        </nav>

        <div className="header-actions">
          <div className="theme-toggle" role="group" aria-label="Colour theme">
            <button
              type="button"
              aria-pressed={theme === "light"}
              aria-label="Light theme"
              title="Light theme"
              onClick={() => setTheme("light")}
            >
              <SunIcon />
            </button>
            <button
              type="button"
              aria-pressed={theme === "dark"}
              aria-label="Dark theme"
              title="Dark theme"
              onClick={() => setTheme("dark")}
            >
              <MoonIcon />
            </button>
          </div>

          <button
            type="button"
            className="btn btn-glass btn-sm"
            onClick={() => onNavigate("workspace")}
          >
            Report an item
          </button>
        </div>
      </div>
    </header>
  );
}
