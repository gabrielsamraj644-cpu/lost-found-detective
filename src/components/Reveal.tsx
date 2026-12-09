/**
 * Scroll-in entrance for a block of content.
 *
 * A block materialises out of a brief stardust vortex: particles spiral in
 * from around the section on a single shared canvas while the section itself
 * sharpens from a soft blur into place, and glass panels catch a light sweep.
 *
 * Safety rules, in order of importance:
 * - content renders visible by default and is only hidden after React mounts;
 * - if animation frames never run, the block snaps to its final state;
 * - a settle timer forces the final state even if a transition stalls;
 * - `prefers-reduced-motion` skips the whole effect;
 * - the canvas is one fixed element reused by every block, hidden when idle.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Fraction of the viewport an element must reach before it assembles. */
const TRIGGER = 0.92;

type Phase = "waiting" | "shown" | "instant";

interface Bloom {
  x: number;
  y: number;
  radius: number;
  born: number;
  duration: number;
  color: string;
}

interface Particle {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  size: number;
  born: number;
  duration: number;
  delay: number;
  color: string;
  glow: boolean;
  swirl: number;
  phase: number;
}

let canvas: HTMLCanvasElement | null = null;
let context: CanvasRenderingContext2D | null = null;
let particles: Particle[] = [];
let blooms: Bloom[] = [];
let raf = 0;
let dpr = 1;

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/** Canvas needs a real colour; CSS tokens are hex, so expand them here. */
function withAlpha(color: string, alpha: number): string {
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let value = hex[1] ?? "000";
    if (value.length === 3) {
      value = value
        .split("")
        .map((part) => part + part)
        .join("");
    }
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

function resizeCanvas() {
  if (!canvas || !context) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function ensureCanvas(): CanvasRenderingContext2D | null {
  if (context && canvas) {
    canvas.style.display = "block";
    return context;
  }
  if (typeof document === "undefined") return null;
  canvas = document.createElement("canvas");
  canvas.className = "dust-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  context = canvas.getContext("2d");
  if (!context) return null;
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas, { passive: true });
  return context;
}

function tick(now: number) {
  raf = 0;
  const ctx = context;
  if (!ctx || !canvas) return;
  const width = window.innerWidth;
  const height = window.innerHeight;

  // Fade the previous frame instead of clearing it: that is what turns dots
  // into comet-like streaks.
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "rgba(0, 0, 0, 0.13)";
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";

  const liveBlooms: Bloom[] = [];
  for (const bloom of blooms) {
    const progress = (now - bloom.born) / bloom.duration;
    if (progress >= 1) continue;
    liveBlooms.push(bloom);
    if (progress < 0) continue;
    const eased = easeOutCubic(progress);
    const radius = bloom.radius * (0.3 + eased * 0.8);
    const gradient = ctx.createRadialGradient(
      bloom.x,
      bloom.y,
      0,
      bloom.x,
      bloom.y,
      Math.max(1, radius),
    );
    gradient.addColorStop(0, withAlpha(bloom.color, 0.18 * Math.sin(Math.PI * progress)));
    gradient.addColorStop(1, withAlpha(bloom.color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(bloom.x - radius, bloom.y - radius, radius * 2, radius * 2);
  }
  blooms = liveBlooms;

  const alive: Particle[] = [];
  for (const particle of particles) {
    const progress = (now - particle.born - particle.delay) / particle.duration;
    if (progress >= 1.25) continue;
    alive.push(particle);
    if (progress < 0) continue;

    const t = Math.min(progress, 1);
    const eased = easeOutCubic(t);
    const arc = Math.sin(Math.PI * eased) * particle.swirl;
    const x =
      particle.x0 + (particle.x1 - particle.x0) * eased + Math.cos(particle.phase) * arc;
    const y =
      particle.y0 + (particle.y1 - particle.y0) * eased + Math.sin(particle.phase) * arc;

    ctx.globalAlpha = Math.min(1, t * 5) * (1 - t ** 2.2);
    ctx.fillStyle = particle.color;
    ctx.shadowColor = particle.color;
    ctx.shadowBlur = particle.glow ? 16 : 4;
    ctx.beginPath();
    ctx.arc(x, y, particle.size, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  particles = alive;

  if (particles.length || blooms.length) {
    raf = window.requestAnimationFrame(tick);
  } else if (canvas) {
    ctx.clearRect(0, 0, width, height);
    canvas.style.display = "none";
  }
}

function puffAt(node: HTMLElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rect = node.getBoundingClientRect();
  if (rect.bottom < 0 || rect.top > window.innerHeight) return;

  const ctx = ensureCanvas();
  if (!ctx) return;

  const now = performance.now();
  if (particles.length > 520) return;

  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#ad4a1c";
  const ink = styles.getPropertyValue("--ink").trim() || "#16120d";

  const left = Math.max(rect.left, 8);
  const right = Math.min(rect.right, window.innerWidth - 8);
  const top = Math.max(rect.top, 8);
  const bottom = Math.min(rect.bottom, window.innerHeight - 8);
  if (right <= left || bottom <= top) return;

  const area = (right - left) * Math.max(60, bottom - top);
  const room = Math.max(0, 560 - particles.length);
  const count = Math.min(
    room,
    Math.round(Math.min(150, Math.max(70, area / 5200))),
  );
  if (count === 0) return;

  const band = Math.min(170, (bottom - top) * 0.32);
  const rail = Math.min(58, (right - left) * 0.14);

  blooms.push({
    x: left + (right - left) * (0.28 + Math.random() * 0.28),
    y: top + Math.min(52, (bottom - top) * 0.18),
    radius: Math.min(340, (right - left) * 0.55),
    born: now,
    duration: 560,
    color: accent,
  });
  if (blooms.length > 3) blooms.splice(0, blooms.length - 3);

  for (let index = 0; index < count; index += 1) {
    // Motes gather where the eye lands: the heading band and the side rails,
    // so a wide panel reads as a sparkling outline rather than stray dots.
    const edge = Math.random();
    let targetX: number;
    let targetY: number;
    if (edge < 0.62) {
      targetX = left + Math.random() * (right - left);
      targetY = top + Math.random() * band;
    } else if (edge < 0.82) {
      targetX = left + Math.random() * rail;
      targetY = top + Math.random() * (bottom - top);
    } else {
      targetX = right - Math.random() * rail;
      targetY = top + Math.random() * (bottom - top);
    }

    const angle = Math.random() * Math.PI * 2;
    const radius = 80 + Math.random() * 180;
    const glow = index % 7 === 0;

    particles.push({
      x0: targetX + Math.cos(angle) * radius,
      y0: targetY + Math.sin(angle) * radius * 0.7,
      x1: targetX,
      y1: targetY,
      size: glow ? 2.2 + Math.random() * 1.2 : 0.9 + Math.random() * 0.9,
      born: now,
      duration: 780 + Math.random() * 320,
      delay: Math.random() * 160,
      color: glow || index % 3 === 0 ? accent : ink,
      glow,
      swirl: (Math.random() - 0.5) * 74,
      phase: angle + Math.PI / 2,
    });
  }

  if (!raf) raf = window.requestAnimationFrame(tick);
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
        puffAt(node);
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
      puffAt(node);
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
    const settle = window.setTimeout(() => setPhase("instant"), 1150);
    return () => window.clearTimeout(settle);
  }, [phase]);

  const classes = ["reveal", className].filter(Boolean).join(" ");

  return (
    <div ref={ref} className={classes} data-reveal={phase}>
      {children}
    </div>
  );
}
