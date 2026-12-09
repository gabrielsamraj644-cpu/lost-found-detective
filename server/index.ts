/**
 * HTTP layer.
 *
 * Express is used deliberately: it is small, well understood, and easy to read.
 * Every route is thin — validation, one store or pipeline call, one response.
 */
import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createReportSchema, type CreateReportResponse, type HealthResponse, type VerifyResponse } from "../shared/types.ts";
import { Store } from "./store.ts";
import { ingestReport, verifyMatch } from "./pipeline.ts";
import { visionConfigured, visionModel } from "./vision.ts";

const PORT = Number(process.env.PORT ?? 8787);
const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR ?? "server/uploads");
const STATE_FILE = process.env.STATE_FILE ?? "server/data/state.json";
const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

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
    });
  });

  app.get("/api/reports", (req: Request, res: Response) => {
    const kind = req.query.kind;
    if (kind !== undefined && kind !== "lost" && kind !== "found") {
      res.status(400).json({ error: "kind must be 'lost' or 'found'." });
      return;
    }
    res.json({ reports: store.listReports(kind) });
  });

  app.get("/api/reports/:id", (req: Request, res: Response) => {
    const report = store.getReport(String(req.params.id));
    if (!report) {
      res.status(404).json({ error: "Report not found." });
      return;
    }
    res.json({ report });
  });

  app.get("/api/matches", (_req: Request, res: Response) => {
    res.json({ matches: store.listMatches() });
  });

  app.post(
    "/api/reports",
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
        res.status(400).json({
          error: parsed.error.issues.map((i) => i.message).join(" "),
        });
        return;
      }

      const data = parsed.data;
      const file = req.file;
      const photo = file
        ? { bytes: readUpload(file.path), mimeType: file.mimetype }
        : null;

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

      res.status(201).json(result);
    },
  );

  const answerSchema = z.object({
    answers: z.array(z.string().max(600)).max(5).default([]),
  });

  app.post(
    "/api/matches/:id/verify",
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
      res.json(result);
    },
  );

  // Unknown /api routes get a JSON 404 instead of the HTML shell.
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found." });
  });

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

if (process.env.NODE_ENV !== "test") {
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Lost & Found Detective API on http://localhost:${PORT}`);
    console.log(`Gemini: ${visionConfigured ? `configured (${visionModel})` : "demo mode"}`);
  });
}
