/**
 * Scroll-in entrance for a block of content.
 *
 * The block is only hidden once React has committed it, so a page with no
 * JavaScript (or a renderer that never runs effects) still shows everything.
 * Visibility is driven by an IntersectionObserver *and* a passive scroll
 * check, so a throttled or misbehaving observer cannot leave a section blank.
 * If animation frames never run at all, the block switches to an "instant"
 * state and simply appears. `prefers-reduced-motion` opts out entirely.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Fraction of the viewport an element must reach before it plays in. */
const TRIGGER = 0.92;

type Phase = "shown" | "hidden" | "instant";

export function Reveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("shown");

  // Decide before the first paint whether this block should start hidden.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") return;

    const rect = node.getBoundingClientRect();
    const onScreen = rect.top < window.innerHeight * TRIGGER && rect.bottom > 0;
    setPhase("hidden");

    // If frames never arrive, an entrance can't play; show the block instead
    // of leaving it transparent.
    let framesRun = false;
    const frame = window.requestAnimationFrame(() => {
      framesRun = true;
      if (onScreen) setPhase((current) => (current === "hidden" ? "shown" : current));
    });
    const probe = window.setTimeout(() => {
      if (!framesRun) setPhase((current) => (current === "hidden" ? "instant" : current));
    }, 700);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(probe);
    };
  }, []);

  useEffect(() => {
    if (phase !== "hidden") return;
    const node = ref.current;
    if (!node) return;

    let done = false;
    let failsafe = 0;

    const cleanup = () => {
      observer.disconnect();
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(failsafe);
    };

    const reveal = () => {
      if (done) return;
      done = true;
      setPhase("shown");
      cleanup();
    };

    const check = () => {
      // Anything at or above the trigger line counts as reached — including
      // blocks the reader scrolled past between two checks.
      if (node.getBoundingClientRect().top < window.innerHeight * TRIGGER) reveal();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") check();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reveal();
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.01 },
    );

    observer.observe(node);
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    document.addEventListener("visibilitychange", onVisibility);
    // Catch an element that is on screen but whose observer never fires.
    failsafe = window.setTimeout(check, 1200);

    return cleanup;
  }, [phase]);

  const classes = ["reveal", className].filter(Boolean).join(" ");

  return (
    <div ref={ref} className={classes} data-reveal={phase}>
      {children}
    </div>
  );
}
