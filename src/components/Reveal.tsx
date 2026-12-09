/**
 * Scroll-in entrance for a block of content.
 *
 * The block slides up a little and releases a brief puff of dust. It is never
 * made transparent, so a frozen renderer cannot leave a washed-out "layer"
 * over the page. Content is visible by default and is only offset once React
 * has committed it; if animation frames never run, it snaps to its final
 * position. IntersectionObserver and a passive scroll check both trigger the
 * entrance, and `prefers-reduced-motion` opts out entirely.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Fraction of the viewport an element must reach before it plays in. */
const TRIGGER = 0.92;
const MOTES = 16;

type Phase = "waiting" | "shown" | "instant";

interface Mote {
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  delay: number;
  color: string;
}

/** Sample a short-lived cloud just inside the top edge of the block. */
function dustFrom(node: HTMLElement): Mote[] {
  const rect = node.getBoundingClientRect();
  const width = Math.max(80, Math.min(rect.width, window.innerWidth - 24));
  const left = Math.min(Math.max(rect.left, 12), window.innerWidth - width - 12);
  const top = Math.max(rect.top, 0);
  const height = Math.min(Math.max(rect.height * 0.3, 40), 150);

  return Array.from({ length: MOTES }, (_, index) => ({
    x: left + ((index + 0.5) / MOTES) * width + (Math.random() - 0.5) * 24,
    y: top + 8 + Math.random() * height,
    dx: (Math.random() - 0.5) * 64,
    dy: -18 - Math.random() * 54,
    size: 2 + Math.random() * 3.8,
    delay: Math.random() * 140,
    color: index % 3 === 0 ? "var(--ink)" : "var(--accent)",
  }));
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
    setDust(dustFrom(node));
    window.clearTimeout(dustTimer.current);
    dustTimer.current = window.setTimeout(() => setDust(null), 1100);
  };

  // Decide before the first paint whether this block should start offset.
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

  // Once the slide has finished, drop to the no-transition state so a stalled
  // frame can never leave the block halfway offset, and future renders are
  // cheap.
  useEffect(() => {
    if (phase !== "shown") return;
    const settle = window.setTimeout(() => setPhase("instant"), 1200);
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
                    "--dx": `${mote.dx}px`,
                    "--dy": `${mote.dy}px`,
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
