import { useEffect, useState } from "react";
import { applyTheme, readTheme, type Theme } from "../theme.ts";
import { MoonIcon, SunIcon } from "./Icons.tsx";

/**
 * Header.
 *
 * Sticky, but transparent until the page scrolls, so the hero keeps its space.
 * The theme control is a real two-button group: each option is independently
 * labelled and reports `aria-pressed`.
 *
 * The student header links to the staff portal; the staff header links back.
 * Both are hash links, so the whole product is still one static page.
 */
export function Header({
  onNavigate,
  variant = "student",
}: {
  onNavigate: (target: string) => void;
  variant?: "student" | "staff";
}) {
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [stuck, setStuck] = useState(false);
  const student = variant === "student";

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
        <a
          className="brand"
          href={student ? "#top" : "#/"}
          onClick={(event) => {
            event.preventDefault();
            onNavigate(student ? "top" : "home");
          }}
        >
          Lost &amp; Found<span className="brand-dot">.</span>
          <span className="brand-sub">Detective</span>
        </a>

        <nav className="header-nav" aria-label="Sections">
          {student ? (
            <>
              <a href="#how" onClick={(event) => { event.preventDefault(); onNavigate("how"); }}>
                How it works
              </a>
              <a href="#workspace" onClick={(event) => { event.preventDefault(); onNavigate("workspace"); }}>
                My reports
              </a>
              <a href="#/staff" onClick={(event) => { event.preventDefault(); onNavigate("staff"); }}>
                Staff sign-in
              </a>
            </>
          ) : (
            <>
              <a href="#staff-top" onClick={(event) => { event.preventDefault(); onNavigate("staff"); }}>
                Dashboard
              </a>
              <a href="#/" onClick={(event) => { event.preventDefault(); onNavigate("home"); }}>
                Student portal
              </a>
            </>
          )}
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
            onClick={() => onNavigate(student ? "workspace" : "home")}
          >
            {student ? "Report an item" : "Student view"}
          </button>
        </div>
      </div>
    </header>
  );
}
