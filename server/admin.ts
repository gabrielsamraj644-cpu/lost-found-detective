/**
 * Staff / admin API.
 *
 * The student portal is public; this router is the only part of the product
 * that needs credentials. Every route below `/login` is protected by the
 * session cookie issued in `adminAuth.ts`, so a student can never read another
 * reporter's contact details or issue their own collection code.
 *
 * Staff can still do the one thing the automated verifier cannot: look at a
 * match, approve or reject it, and mark the item collected at the desk.
 */
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type {
  AdminClaimResponse,
  AdminSession,
  AdminStats,
  ItemReport,
  MatchCandidate,
  VerificationResult,
} from "../shared/types.ts";
import { uniqueClaimCode, findByClaimCode, firstName, toPublicReport } from "./claims.ts";
import { buildHandover } from "./pipeline.ts";
import { createRateLimiter } from "./hardening.ts";
import {
  checkCredentials,
  clearSessionCookie,
  createSession,
  destroySession,
  requireAdmin,
  sessionFor,
  setSessionCookie,
} from "./adminAuth.ts";
import type { Store } from "./store.ts";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200),
});

const LIMITERS_OFF = process.env.NODE_ENV === "test" || process.env.DISABLE_RATE_LIMIT === "1";

/** Slow down password guessing without making the demo annoying. */
const loginLimiter = LIMITERS_OFF
  ? (_req: Request, _res: Response, next: NextFunction) => next()
  : createRateLimiter({ windowMs: 60_000, max: 10 }).middleware;

/** The public view of a match plus the private bits only staff may see. */
function claimView(store: Store, match: MatchCandidate): AdminClaimResponse | null {
  const lost = store.getReport(match.lostId);
  const found = store.getReport(match.foundId);
  if (!lost || !found) return null;
  return {
    claimCode: match.claimCode ?? "",
    lostItem: toPublicReport(lost),
    foundItem: toPublicReport(found),
    collectorName: firstName(lost.reporterName),
    handover: match.handover ?? "",
    collectedAt: match.collectedAt ?? null,
  };
}

/** Approve a match, or leave an already-approved one untouched. */
function approve(store: Store, match: MatchCandidate): MatchCandidate | null {
  const lost = store.getReport(match.lostId);
  const found = store.getReport(match.foundId);
  if (!lost || !found) return null;

  if (match.claimCode) {
    store.setStatus(lost.id, "resolved");
    store.setStatus(found.id, "resolved");
    return match;
  }

  const prior = match.verification;
  const verification: VerificationResult = {
    verdict: "confirmed",
    confidence: prior && prior.verdict === "confirmed" ? prior.confidence : 1,
    rationale: prior?.rationale?.trim()
      ? prior.rationale
      : "A staff member reviewed the match and confirmed the handover.",
  };
  const taken = store
    .listMatches()
    .map((m) => m.claimCode)
    .filter((code): code is string => Boolean(code));
  const handover = match.handover ?? buildHandover(lost, found, verification);

  const updated = store.updateMatch(match.id, {
    verification,
    claimCode: uniqueClaimCode(taken),
    handover,
    collectedAt: null,
  });
  store.setStatus(lost.id, "resolved");
  store.setStatus(found.id, "resolved");
  return updated ?? null;
}

/** Send a match back for review and reopen both reports. */
function reopen(store: Store, match: MatchCandidate): MatchCandidate | null {
  const lost = store.getReport(match.lostId);
  const found = store.getReport(match.foundId);
  const updated = store.updateMatch(match.id, {
    claimCode: null,
    handover: null,
    collectedAt: null,
  });
  if (lost) store.setStatus(lost.id, "open");
  if (found) store.setStatus(found.id, "open");
  return updated ?? null;
}

export function createAdminRouter(store: Store): Router {
  const router = Router();

  // ---- unauthenticated: sign in / out / who am I -------------------------
  router.post(
    "/login",
    loginLimiter,
    (req: Request, res: Response<AdminSession | { error: string }>) => {
      const parsed = loginSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Enter a username and password." });
        return;
      }
      const { username, password } = parsed.data;
      if (!checkCredentials(username, password)) {
        res.status(401).json({ error: "That username and password do not match." });
        return;
      }
      const token = createSession(username);
      setSessionCookie(req, res, token);
      res.json({ authenticated: true, user: username });
    },
  );

  router.post("/logout", (req: Request, res: Response<AdminSession>) => {
    destroySession(req);
    clearSessionCookie(res);
    res.json({ authenticated: false });
  });

  router.get("/session", (req: Request, res: Response<AdminSession>) => {
    const session = sessionFor(req);
    if (!session) {
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, user: session.user });
  });

  // ---- everything below needs a staff session ----------------------------
  router.use(requireAdmin);

  router.get("/stats", (_req: Request, res: Response<AdminStats>) => {
    res.json(store.stats());
  });

  router.get("/reports", (_req: Request, res: Response<{ reports: ItemReport[] }>) => {
    // Staff need the whole record, including contact details and references.
    res.json({ reports: store.listReports() });
  });

  router.get("/matches", (_req: Request, res: Response<{ matches: MatchCandidate[] }>) => {
    res.json({ matches: store.listMatches() });
  });

  router.post(
    "/matches/:id/approve",
    (req: Request, res: Response<{ match: MatchCandidate } | { error: string }>) => {
      const match = store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: "Match not found." });
        return;
      }
      const updated = approve(store, match);
      if (!updated) {
        res.status(404).json({ error: "The reports behind that match are gone." });
        return;
      }
      res.json({ match: store.getMatch(updated.id) ?? updated });
    },
  );

  router.post(
    "/matches/:id/reject",
    (req: Request, res: Response<{ match: MatchCandidate } | { error: string }>) => {
      const match = store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: "Match not found." });
        return;
      }
      store.updateMatch(match.id, {
        verification: {
          verdict: "unlikely",
          confidence: 0.1,
          rationale: "A staff member reviewed the match and did not approve the handover.",
        },
      });
      const updated = reopen(store, match);
      res.json({ match: updated ?? match });
    },
  );

  router.post(
    "/matches/:id/revoke",
    (req: Request, res: Response<{ match: MatchCandidate } | { error: string }>) => {
      const match = store.getMatch(String(req.params.id));
      if (!match) {
        res.status(404).json({ error: "Match not found." });
        return;
      }
      const updated = reopen(store, match);
      res.json({ match: updated ?? match });
    },
  );

  router.get(
    "/claims/:code",
    (req: Request, res: Response<AdminClaimResponse | { error: string }>) => {
      const match = findByClaimCode(store.listMatches(), String(req.params.code));
      if (!match) {
        res.status(404).json({ error: "That code is not recognised." });
        return;
      }
      const view = claimView(store, match);
      if (!view) {
        res.status(404).json({ error: "The reports behind that code are gone." });
        return;
      }
      res.json(view);
    },
  );

  router.post(
    "/claims/:code/collect",
    (req: Request, res: Response<AdminClaimResponse | { error: string }>) => {
      const match = findByClaimCode(store.listMatches(), String(req.params.code));
      if (!match) {
        res.status(404).json({ error: "That code is not recognised." });
        return;
      }
      const collectedAt = match.collectedAt ?? new Date().toISOString();
      store.updateMatch(match.id, { collectedAt });
      store.setStatus(match.lostId, "resolved");
      store.setStatus(match.foundId, "resolved");
      const view = claimView(store, match);
      if (!view) {
        res.status(404).json({ error: "The reports behind that code are gone." });
        return;
      }
      res.json(view);
    },
  );

  return router;
}
