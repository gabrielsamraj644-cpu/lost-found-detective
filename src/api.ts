/**
 * Small typed API client.
 *
 * All network access lives here so components stay free of fetch details and
 * error handling stays consistent.
 */
import type {
  AdminClaimResponse,
  AdminSession,
  AdminStats,
  ClaimResponse,
  CreateReportResponse,
  HealthResponse,
  ItemReport,
  MatchCandidate,
  PublicReport,
  SearchResponse,
  StudentReportResponse,
  VerifyResponse,
} from "../shared/types.ts";

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError("The server could not be reached.", 0);
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : notFoundMessage(response.status);
    throw new ApiError(message, response.status);
  }
  return body as T;
}

/**
 * A proxy or edge can answer with HTML instead of our JSON error shape. Give
 * the visitor something honest rather than "The request failed.".
 */
function notFoundMessage(status: number): string {
  if (status === 502 || status === 503 || status === 504) {
    return "The lost & found desk is unreachable right now. Please try again in a moment.";
  }
  if (status === 404) return "That endpoint does not exist.";
  if (status === 413) return "That file is too large. Photos must be under 8 MB.";
  if (status >= 500) return "The desk ran into a problem. Please try again.";
  return "The request failed.";
}

export interface SearchParams {
  q?: string;
  category?: string;
  location?: string;
  days?: number;
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),

  reports: (kind?: "lost" | "found") =>
    request<{ reports: PublicReport[] }>(`/api/reports${kind ? `?kind=${kind}` : ""}`),

  search: (params: SearchParams) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set("q", params.q.trim());
    if (params.category) query.set("category", params.category);
    if (params.location?.trim()) query.set("location", params.location.trim());
    if (params.days) query.set("days", String(params.days));
    const suffix = query.toString();
    return request<SearchResponse>(`/api/search${suffix ? `?${suffix}` : ""}`);
  },

  claim: (code: string) =>
    request<ClaimResponse>(`/api/claims/${encodeURIComponent(code.trim())}`),

  createReport: (form: FormData) =>
    request<CreateReportResponse>("/api/reports", { method: "POST", body: form }),

  verifyMatch: (id: string, answers: string[]) =>
    request<VerifyResponse>(`/api/matches/${encodeURIComponent(id)}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    }),

  // ---- student portal: no account, just the reference code ----------------
  studentReport: (reference: string) =>
    request<StudentReportResponse>(
      `/api/student/reports/${encodeURIComponent(reference.trim())}`,
    ),

  // ---- staff portal: cookie session --------------------------------------
  adminSession: () => request<AdminSession>("/api/admin/session"),

  adminLogin: (username: string, password: string) =>
    request<AdminSession>("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),

  adminLogout: () => request<AdminSession>("/api/admin/logout", { method: "POST" }),

  adminStats: () => request<AdminStats>("/api/admin/stats"),

  adminReports: () => request<{ reports: ItemReport[] }>("/api/admin/reports"),

  adminMatches: () => request<{ matches: MatchCandidate[] }>("/api/admin/matches"),

  approveMatch: (id: string) =>
    request<{ match: MatchCandidate }>(`/api/admin/matches/${encodeURIComponent(id)}/approve`, {
      method: "POST",
    }),

  rejectMatch: (id: string) =>
    request<{ match: MatchCandidate }>(`/api/admin/matches/${encodeURIComponent(id)}/reject`, {
      method: "POST",
    }),

  revokeMatch: (id: string) =>
    request<{ match: MatchCandidate }>(`/api/admin/matches/${encodeURIComponent(id)}/revoke`, {
      method: "POST",
    }),

  adminClaim: (code: string) =>
    request<AdminClaimResponse>(`/api/admin/claims/${encodeURIComponent(code.trim())}`),

  collectClaim: (code: string) =>
    request<AdminClaimResponse>(
      `/api/admin/claims/${encodeURIComponent(code.trim())}/collect`,
      { method: "POST" },
    ),
};
