/**
 * In-memory store with optional JSON persistence.
 *
 * The hackathon build keeps state in a single process. Writes are debounced
 * and atomic so a restart does not corrupt the file, and tests can use an
 * isolated store with persistence disabled.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomInt, randomUUID } from "node:crypto";
import type {
  ItemReport,
  MatchCandidate,
  ReportStatus,
} from "../shared/types.ts";

/** No O/0 or I/1 — references get read out loud and typed from a screenshot. */
const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REFERENCE_LENGTH = 6;

function newReference(): string {
  let out = "";
  for (let i = 0; i < REFERENCE_LENGTH; i += 1) {
    out += REFERENCE_ALPHABET[randomInt(0, REFERENCE_ALPHABET.length)];
  }
  return `RPT-${out}`;
}

/** "rpt 7k2q9m" and "RPT-7K2Q9M" are the same reference. */
export function normaliseReference(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export interface StoreState {
  reports: ItemReport[];
  matches: MatchCandidate[];
}

export interface StoreOptions {
  file?: string | null;
  /** Milliseconds to wait before flushing to disk. */
  flushDelayMs?: number;
}

const EMPTY: StoreState = { reports: [], matches: [] };

export class Store {
  private state: StoreState = { reports: [], matches: [] };
  private readonly file: string | null;
  private readonly flushDelayMs: number;
  private timer: NodeJS.Timeout | null = null;

  constructor(options: StoreOptions = {}) {
    this.file = options.file ? resolve(options.file) : null;
    this.flushDelayMs = options.flushDelayMs ?? 250;
    this.load();
  }

  private load(): void {
    if (!this.file || !existsSync(this.file)) return;
    try {
      const raw = readFileSync(this.file, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoreState>;
      const matches = Array.isArray(parsed.matches)
        ? (parsed.matches as MatchCandidate[])
        : [];
      this.state = {
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        // Older state files predate attempt tracking; default it to zero.
        matches: matches.map((match) => ({
          ...match,
          attempts: Number.isFinite(match.attempts) ? match.attempts : 0,
          collectedAt: match.collectedAt ?? null,
        })),
      };
    } catch {
      // A corrupt state file should never stop the app from starting.
      this.state = { ...EMPTY };
    }
  }

  private scheduleFlush(): void {
    if (!this.file) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.flushDelayMs);
    this.timer.unref?.();
  }

  /** Write current state atomically (temp file + rename). */
  flush(): void {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
      renameSync(tmp, this.file);
    } catch {
      // Persistence is best-effort; the API keeps working in memory.
    }
  }

  listReports(kind?: ItemReport["kind"]): ItemReport[] {
    return kind ? this.state.reports.filter((r) => r.kind === kind) : [...this.state.reports];
  }

  getReport(id: string): ItemReport | undefined {
    return this.state.reports.find((r) => r.id === id);
  }

  addReport(input: Omit<ItemReport, "id" | "createdAt" | "status">): ItemReport {
    const report: ItemReport = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      status: "open",
      reference: input.reference ?? this.uniqueReference(),
    };
    this.state.reports.unshift(report);
    this.scheduleFlush();
    return report;
  }

  private uniqueReference(): string {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const reference = newReference();
      if (!this.findByReference(reference)) return reference;
    }
    return newReference();
  }

  findByReference(reference: string): ItemReport | undefined {
    const wanted = normaliseReference(reference);
    return this.state.reports.find(
      (report) => report.reference && normaliseReference(report.reference) === wanted,
    );
  }

  setStatus(id: string, status: ReportStatus): ItemReport | undefined {
    const report = this.getReport(id);
    if (!report) return undefined;
    report.status = status;
    this.scheduleFlush();
    return report;
  }

  listMatches(): MatchCandidate[] {
    return [...this.state.matches].sort((a, b) => b.score - a.score);
  }

  getMatch(id: string): MatchCandidate | undefined {
    return this.state.matches.find((m) => m.id === id);
  }

  findMatchForPair(lostId: string, foundId: string): MatchCandidate | undefined {
    return this.state.matches.find((m) => m.lostId === lostId && m.foundId === foundId);
  }

  addMatch(
    input: Omit<MatchCandidate, "id" | "createdAt" | "claimCode" | "attempts"> & {
      claimCode?: string | null;
    },
  ): MatchCandidate {
    const match: MatchCandidate = {
      ...input,
      claimCode: input.claimCode ?? null,
      attempts: 0,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.state.matches.unshift(match);
    this.scheduleFlush();
    return match;
  }

  updateMatch(id: string, patch: Partial<MatchCandidate>): MatchCandidate | undefined {
    const match = this.getMatch(id);
    if (!match) return undefined;
    Object.assign(match, patch);
    this.scheduleFlush();
    return match;
  }

  counts(): { reports: number; matches: number } {
    return { reports: this.state.reports.length, matches: this.state.matches.length };
  }

  stats(): {
    reports: { total: number; open: number; matched: number; resolved: number };
    matches: { total: number; confirmed: number; pending: number; collected: number };
  } {
    const reports = this.state.reports;
    const matches = this.state.matches;
    return {
      reports: {
        total: reports.length,
        open: reports.filter((r) => r.status === "open").length,
        matched: reports.filter((r) => r.status === "matched").length,
        resolved: reports.filter((r) => r.status === "resolved").length,
      },
      matches: {
        total: matches.length,
        confirmed: matches.filter((m) => Boolean(m.claimCode)).length,
        pending: matches.filter((m) => !m.claimCode && m.verification?.verdict !== "unlikely").length,
        collected: matches.filter((m) => Boolean(m.collectedAt)).length,
      },
    };
  }

  /** Used by tests to inspect the raw state. */
  snapshot(): StoreState {
    return {
      reports: [...this.state.reports],
      matches: [...this.state.matches],
    };
  }
}
