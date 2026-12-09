/**
 * Small, dependency-free hardening helpers.
 *
 * These live in one place so the security posture is testable on its own:
 * upload signature checks, contact-detail redaction for public projections,
 * and a sliding-window rate limiter for the write endpoints.
 */
import type { NextFunction, Request, Response } from "express";

/**
 * True when the bytes on disk actually look like the declared image type.
 *
 * A browser-supplied MIME type is a hint, not proof: an attacker can rename
 * anything to `.jpg`. Checking the magic bytes stops a non-image being stored
 * and later served from `/uploads`.
 */
export function sniffImageMime(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

const EMAIL =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
/** Ten or more digits, optionally grouped: 99887 76655, +91-99887-76655. */
const PHONE = /(?:\+?\d[\s().-]?){9,}\d/g;

/**
 * Remove contact details from text that is about to become public.
 *
 * Reporters often paste "call me on ..." into the description. The private
 * record keeps the original; this projection is what browse, search and match
 * cards return. The digit threshold is deliberately 10 so a date like
 * `2026-12-09` or a short model number is not mistaken for a phone.
 */
export function redactContactDetails(text: string): string {
  return text
    .replace(EMAIL, "[contact hidden]")
    .replace(PHONE, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 10 ? "[contact hidden]" : match;
    })
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** Optional clock injection so the limiter can be tested without waiting. */
  now?: () => number;
}

export interface RateLimiter {
  middleware: (req: Request, res: Response, next: NextFunction) => void;
  /** Clear all buckets — used by tests. */
  reset: () => void;
}

/**
 * A sliding-window limiter keyed by client IP.
 *
 * Deliberately in-process: the hackathon deployment runs one Cloud Run
 * instance (`--max-instances 1`), so a shared store would add latency without
 * changing behaviour. A multi-instance build would move this to Firestore or
 * Memorystore.
 */
export function createRateLimiter({
  windowMs,
  max,
  now = Date.now,
}: RateLimitOptions): RateLimiter {
  const hits = new Map<string, number[]>();
  let lastSweep = now();

  const sweep = (time: number) => {
    if (time - lastSweep < windowMs) return;
    lastSweep = time;
    for (const [key, times] of hits) {
      const alive = times.filter((at) => time - at < windowMs);
      if (alive.length) hits.set(key, alive);
      else hits.delete(key);
    }
  };

  return {
    middleware(req, res, next) {
      const time = now();
      sweep(time);
      const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
      const recent = (hits.get(key) ?? []).filter((at) => time - at < windowMs);
      if (recent.length >= max) {
        const retryAfter = Math.max(1, Math.ceil((windowMs - (time - recent[0]!)) / 1000));
        res.setHeader("Retry-After", String(retryAfter));
        res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
        return;
      }
      recent.push(time);
      hits.set(key, recent);
      next();
    },
    reset() {
      hits.clear();
    },
  };
}
