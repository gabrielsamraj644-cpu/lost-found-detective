/**
 * HTTP layer.
 *
 * Express is used deliberately: it is small, well understood, and easy to read.
 * Every route is thin â€” validation, one store or pipeline call, one response.
 */
import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { resolve, extname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  CATEGORIES,
  createReportSchema,
  type ClaimResponse,
  type CreateReportResponse,
  type HealthResponse,
  type SearchResponse,
  type StudentReportResponse,
  type VerifyResponse,
} from "../shared/types.ts";
import { searchReports } from "../shared/matching.ts";
import { Store } from "./store.ts";
import { ingestReport, verifyMatch } from "./pipeline.ts";
import { visionConfigured, visionModel } from "./vision.ts";
import { findByClaimCode, firstName, toPublicMatch, toPublicReport } from "./claims.ts";
import { createRateLimiter, sniffImageMime } from "./hardening.ts";
import { createAdminRouter } from "./admin.ts";

const PORT = Number(process.env.PORT ?? 8787);
const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR ?? "server/uploads");
const STATE_FILE = process.env.STATE_FILE ?? "server/data/state.json";
const DIST_DIR = resolve(process.env.DIST_DIR ?? "dist");
const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);
const CATEGORY_SET = new Set<string>(CATEGORIES);
const VERSION = "1.1.0";
const LIMITERS_OFF = process.env.NODE_ENV === "test" || process.env.DISABLE_RATE_LIMIT === "1";

function limiter(windowMs: number, max: number) {
  const instance = createRateLimiter({ windowMs, max });
  return LIMITERS_OFF
    ? (_req: Request, _res: Response, next: NextFunction) => next()
    : instance.middleware;
}

/** Write endpoints are budgeted so one client cannot exhaust the store. */
const reportLimiter = limiter(10 * 60 * 1000, 30);
const verifyLimiter = limiter(10 * 60 * 1000, 30);
const claimLimiter = limiter(60 * 1000, 60);

mkdirSync(UPLOAD_DIR, { recursive: true });

export const store = new Store({ file: process.env.NODE_ENV === "test" ? null : STATE_FILE });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = extname(file.originalname).toLowerCase() || ".jpg";
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.has(file.mimetype)) {
      cb(new Error("Only JPG, PNG or WebP photos are accepted."));
      return;
    }
    cb(null, true);
  },
});

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // A small, explicit header set: no framework, no surprises.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https://api.fontshare.com https://fonts.googleapis.com",
        "font-src 'self' data: https://cdn.fontshare.com https://fonts.gstatic.com",
        "img-src 'self' data: blob:",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    );
    next();
  });

  app.use(express.json({ limit: "64kb" }));

  // Photos are served read-only; no directory listing is exposed.
  app.use("/uploads", express.static(UPLOAD_DIR, { index: false, dotfiles: "deny" }));

  app.get("/api/health", (_req: Request, res: Response<HealthResponse>) => {
    const { reports, matches } = store.counts();
    res.json({
      ok: true,
      gemini: visionConfigured ? "configured" : "demo",
      model: visionModel,
      reports,
      matches,
      version: VERSION,
    });
  });

  app.get("/api/reports", (req: Request, res: Response) => {
    const kind = req.query.kind;
    if (kind !== undefined && kind !== "lost" && kind !== "found") {
      res.status(400).json({ error: "kind must be 'lost' or 'found'." });
      return;
    }
    // Public list: no contact details, ever.
    res.json({ reports: store.listReports(kind).map(toPublicReport) });
  });

  app.get("/api/reports/:id", (req: Request, res: Response) => {
    const report = store.getReport(String(req.params.id));
    if (!report) {
      res.status(404).json({ error: "Report not found." });
      return;
    }
    res.json({ report: toPublicReport(report) });
  });

  /**
   * Public search over found items.
   * GET /api/search?q=navy+backpack&category=bag&location=library&days=30
   */
  app.get("/api/search", (req: Request, res: Response<SearchResponse | { error: string }>) => {
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 200) : "";
    const category = typeof req.query.category === "string" ? req.query.category : null;
    const location = typeof req.query.location === "string" ? req.query.location.slice(0, 120) : null;
    const days = Number(req.query.days);

    if (category && !CATEGORY_SET.has(category)) {
      res.status(400).json({ error: "Unknown category." });
      return;
    }

    const hits = searchReports(store.listReports("found"), {
      text: q,
      category,
      location,
      withinHours: Number.isFinite(days) && days > 0 ? days * 24 : null,
    });

    res.json({
      query: q,
      total: hits.length,
      hits: hits.map((hit) => ({ ...hit, report: toPublicReport(hit.report) })),
    });
  });

  /** Redeem a collection code at the desk. */
  app.get(
    "/api/claims/:code",
    claimLimiter,
    (req: Request, res: Response<ClaimResponse | { error: string }>) => {
      const match = findByClaimCode(store.listMatches(), String(req.params.code));
      if (!match) {
        res.status(404).json({ error: "That code is not recognised." });
        return;
      }
      const lost = store.getReport(match.lostId);
      const found = store.getReport(match.foundId);
      if (!lost || !found) {
        res.status(404).json({ error: "The reports behind that code are gone." });
        return;
      }
      res.json({
        claimCode: match.claimCode ?? "",
        foundItem: toPublicReport(found),
        collectorName: firstName(lost.reporterName),
        handover: match.handover ?? "",
        collectedAt: match.collectedAt ?? match.createdAt,
      });
    },
  );

  /**
   * Student tracking. A reporter keeps the reference code they were shown and
   * can check their own report without an account. The response includes the
   * collection code only when staff have approved a handover.
   */
  app.get(
    "/api/student/reports/:reference",
    (req: Request, res: Response<StudentReportResponse | { error: string }>) => {
      const report = store.findByReference(String(req.params.reference));
      if (!report) {
        res.status(404).json({ error: "That reference code is not recognised." });
        return;
      }

      const match = store
        .listMatches()
        .find(
          (m) =>
            (m.lostId === report.id || m.foundId === report.id) &&
            Boolean(m.claimCode) &&
            Boolean(m.handover),
        );
      const counterpart = match
        ? store.getReport(match.lostId === report.id ? match.foundId : match.lostId)
        : undefined;

      res.json({
        report: toPublicReport(report),
        reference: report.reference ?? "",
        claim:
          match && match.claimCode
            ? {
                claimCode: match.claimCode,
                handover: match.handover ?? "",
                collectedAt: match.collectedAt ?? null,
                counterpart: counterpart ? toPublicReport(counterpart) : null,
              }
            : null,
      });
    },
  );

  // Staff portal API. Sign-in issues the session cookie; every other route in
  // that router is protected.
  app.use("/api/admin", createAdminRouter(store));

  app.post(
    "/api/reports",
    reportLimiter,
    (req: Request, res: Response, next: NextFunction) => {
      upload.single("photo")(req, res, (error) => {
        if (error) {
          res.status(400).json({ error: (error as Error).message });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response<CreateReportResponse | { error: string }>) => {
      const raw = { ...req.body };
      if (typeof raw.colors === "string") raw.colors = safeJson(raw.colors, []);
      if (typeof raw.distinctiveMarks === "string") {
        raw.distinctiveMarks = safeJson(raw.distinctiveMarks, []);
      }

      const parsed = createReportSchema.safeParse(raw);
      if (!parsed.success) {
        if (req.file) unlinkSync(req.file.path);
        res.status(400).json({
          error: parsed.error.issues.map((i) => i.message).join(" "),
        });
        return;
      }

      const data = parsed.data;
      const file = req.file;
      let photoMime = file?.mimetype ?? null;
      if (file) {
        const sniffed = sniffImageMime(readFileSync(file.path).subarray(0, 12));
        if (!sniffed) {
          unlinkSync(file.path);
          res.status(400).json({ error: "That file is not a valid JPG, PNG or WebP image." });
          return;
        }
        photoMime = sniffed;
      }
      const photo = file && photoMime ? { bytes: readUpload(file.path), mimeType: photoMime } : null;

      const result = await ingestReport(store, {
        report: {
          kind: data.kind,
          title: data.title,
          description: data.description,
          category: data.category,
          colors: data.colors,
          brand: data.brand?.trim() ? data.brand.trim() : null,
          distinctiveMarks: data.distinctiveMarks,
          location: data.location,
          occurredAt: normaliseDate(data.occurredAt),
          photoUrl: file ? `/uploads/${file.filename}` : null,
          reporterName: data.reporterName,
          reporterContact: data.reporterContact,
        },
        photo,
      });

      res.status(201).json({
        ...result,
        reference: result.report.reference ?? "",
        matches: result.matches.map(toPublicMatch),
      });
    },
  );

  const answerSchema = z.object({
    answers: z.array(z.string().max(600)).max(5).default([]),
  });

  app.post(
    "/api/matches/:id/verify",
    verifyLimiter,
    async (req: Request, res: Response<VerifyResponse | { error: string }>) => {
      const parsed = answerSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Send answers as an array of strings." });
        return;
      }
      const result = await verifyMatch(store, String(req.params.id), parsed.data.answers);
      if (!result) {
        res.status(404).json({ error: "Match not found." });
        return;
      }
      if (result.limited) {
        res
          .status(429)
          .json({ error: "Five ownership attempts are used. Ask the lost-and-found desk to review this match." });
        return;
      }
      res.json({
        ...result,
        candidate: toPublicMatch(result.candidate),
      });
    },
  );

  // Unknown /api routes get a JSON 404 instead of the HTML shell.
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found." });
  });

  // In production the API also serves the built single-page app, so the whole
  // product is one container on Cloud Run. During development Vite serves it.
  if (existsSync(DIST_DIR)) {
    app.use(
      express.static(DIST_DIR, {
        index: "index.html",
        maxAge: "1h",
        setHeaders: (res, path) => {
          // Hashed assets can be cached; the shell must always be revalidated so
          // a deploy is picked up on the next visit.
          if (path.endsWith("index.html") || path.endsWith("robots.txt")) {
            res.setHeader("Cache-Control", "no-cache");
          }
        },
      }),
    );
    app.get("*", (_req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(join(DIST_DIR, "index.html"));
    });
  }

  // Central error handler: never leak a stack trace to the client.
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[api]", error.message);
    res.status(500).json({ error: "Something went wrong on the server." });
  });

  return app;
}

function safeJson(value: string, fallback: string[]): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : fallback;
  } catch {
    return value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
}

function readUpload(path: string): Buffer {
  return readFileSync(path);
}

/** Accept an ISO string, or a datetime-local value, and normalise it. */
function normaliseDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

// Netlify Server imports this module and starts the listener itself, after it
// has pointed the store at /tmp and planted the demo pair.
if (process.env.NODE_ENV !== "test" && process.env.NO_AUTO_LISTEN !== "1") {
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Lost & Found Detective API on http://localhost:${PORT}`);
    console.log(`Gemini: ${visionConfigured ? `configured (${visionModel})` : "demo mode"}`);
  });
}

