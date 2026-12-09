/**
 * Small typed API client.
 *
 * All network access lives here so components stay free of fetch details and
 * error handling stays consistent.
 */
import type {
  CreateReportResponse,
  HealthResponse,
  ItemReport,
  MatchCandidate,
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
  const body = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : "The request failed.";
    throw new ApiError(message, response.status);
  }
  return body as T;
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),

  reports: (kind?: "lost" | "found") =>
    request<{ reports: ItemReport[] }>(`/api/reports${kind ? `?kind=${kind}` : ""}`),

  matches: () => request<{ matches: MatchCandidate[] }>("/api/matches"),

  createReport: (form: FormData) =>
    request<CreateReportResponse>("/api/reports", { method: "POST", body: form }),

  verifyMatch: (id: string, answers: string[]) =>
    request<VerifyResponse>(`/api/matches/${encodeURIComponent(id)}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    }),
};
