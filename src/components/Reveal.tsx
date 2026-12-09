/**
 * Scroll-in entrance for a block of content.
 *
 * Blocks are assembled out of dust: a cloud of motes converges on the section
 * while the section itself materialises into place. Content is visible by
 * default and is only hidden once React has committed, so a renderer with no
 * JavaScript still shows the page. If animation frames or the observer never
 * run, the block drops to an "instant" state and simply appears, and a settle
 * timer guarantees the final state even if a transition stalls halfway.
 * `prefers-reduced-motion` opts out of both the fade and the dust.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Fraction of the viewport an element must reach before it assembles. */
const TRIGGER = 0.92;

type Phase = "waiting" | "shown" | "instant";

interface Mote {
  /** Where the mote lands, in viewport coordinates. */
  x: number;
  y: number;
  /** Where it starts, as an offset from the landing point. */
  fromX: number;
  fromY: number;
  size: number;
  delay: number;
  color: string;
  glow: boolean;
}

/** Only one cloud per scroll gesture — a fast scroll shouldn't spawn hundreds. */
let lastBurst = 0;

/** Scatter motes around the block; they converge inward to form it. */
function dustFrom(node: HTMLElement): Mote[] {
  const rect = node.getBoundingClientRect();
  const width = Math.max(80, Math.min(rect.width, window.innerWidth - 24));
  const left = Math.min(Math.max(rect.left, 12), window.innerWidth - width - 12);
  const top = Math.max(rect.top, 0);
  const height = Math.min(Math.max(rect.height * 0.9, 90), window.innerHeight * 0.62);
  const count = window.innerWidth < 720 ? 36 : 64;

  return Array.from({ length: count }, (_, index) => {
    const angle = Math.random() * Math.PI * 2;
    const radius = 58 + Math.random() * 150;
    const glow = index % 5 === 0;
    return {
      x: left + ((index + 0.5) / count) * width + (Math.random() - 0.5) * 26,
      y: top + 14 + Math.random() * height,
      fromX: Math.cos(angle) * radius,
      fromY: Math.sin(angle) * radius * 0.7 - 24,
      size: glow ? 3.5 + Math.random() * 3 : 1.8 + Math.random() * 2.8,
      delay: Math.random() * 200,
      color: glow || index % 4 === 0 ? "var(--accent)" : "var(--ink)",
      glow,
    };
  });
}

export function Reveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("shown");
  const [dust, setDust] = useState<Mote[] | null>(null);
  const dustTimer = useRef(0);

  const puff = (node: HTMLElement) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = node.getBoundingClientRect();
    // Don't puff for blocks that were skipped past off screen.
    if (rect.bottom < 0 || rect.top > window.innerHeight) return;
    const now = performance.now();
    if (now - lastBurst < 140) return;
    lastBurst = now;
    setDust(dustFrom(node));
    window.clearTimeout(dustTimer.current);
    dustTimer.current = window.setTimeout(() => setDust(null), 1450);
  };

  // Decide before the first paint whether this block should start hidden.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") return;

    const rect = node.getBoundingClientRect();
    const onScreen = rect.top < window.innerHeight * TRIGGER && rect.bottom > 0;
    setPhase("waiting");

    // If frames never arrive, an entrance can't play; settle immediately.
    let framesRun = false;
    const frame = window.requestAnimationFrame(() => {
      framesRun = true;
      if (onScreen) {
        setPhase("shown");
        puff(node);
      }
    });
    const probe = window.setTimeout(() => {
      if (!framesRun) setPhase("instant");
    }, 700);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(probe);
    };
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(dustTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (phase !== "waiting") return;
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
      puff(node);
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

  // Once the assembly has finished, drop to the no-transition state so a
  // stalled frame can never leave the block half-faded or half-offset.
  useEffect(() => {
    if (phase !== "shown") return;
    const settle = window.setTimeout(() => setPhase("instant"), 1300);
    return () => window.clearTimeout(settle);
  }, [phase]);

  const classes = ["reveal", className].filter(Boolean).join(" ");

  return (
    <>
      <div ref={ref} className={classes} data-reveal={phase}>
        {children}
      </div>
      {dust &&
        createPortal(
          <div className="dust-layer" aria-hidden="true">
            {dust.map((mote, index) => (
              <span
                key={index}
                className="dust-mote"
                style={
                  {
                    left: mote.x,
                    top: mote.y,
                    width: mote.size,
                    height: mote.size,
                    background: mote.color,
                    animationDelay: `${mote.delay}ms`,
                    boxShadow: mote.glow ? "0 0 10px 1px var(--accent)" : undefined,
                    "--from-x": `${mote.fromX}px`,
                    "--from-y": `${mote.fromY}px`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
