/**
 * Small typed API client.
 *
 * All network access lives here so components stay free of fetch details and
 * error handling stays consistent.
 */
import type {
  ClaimResponse,
  CreateReportResponse,
  HealthResponse,
  MatchCandidate,
  PublicReport,
  SearchResponse,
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
        : "The request failed.";
    throw new ApiError(message, response.status);
  }
  return body as T;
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

  matches: () => request<{ matches: MatchCandidate[] }>("/api/matches"),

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
};
