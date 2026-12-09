import { describe, expect, it } from "vitest";
import { api, ApiError } from "../src/api.ts";

/**
 * The client must not show a raw status code or a generic "request failed"
 * when a proxy or edge answers on the API's behalf. These tests pin the
 * wording a judge will actually read.
 */
function callWith(status: number, body: string): Promise<unknown> {
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(body, { status, headers: { "Content-Type": "text/html" } })) as typeof fetch;
  return api.health().finally(() => {
    globalThis.fetch = original;
  });
}

describe("api client error messages", () => {
  it("explains a 502 proxy failure instead of saying 'the request failed'", async () => {
    const error = await callWith(502, "<html>Bad Gateway</html>").catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toContain("unreachable");
  });

  it("keeps the server's own JSON error when one is provided", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "That code is not recognised." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;
    const error = await api.claim("LF-ZZZZ")
      .catch((caught) => caught)
      .finally(() => {
        globalThis.fetch = original;
      });
    expect((error as ApiError).status).toBe(404);
    expect((error as ApiError).message).toBe("That code is not recognised.");
  });

  it("tells the person a photo is too large rather than showing 413", async () => {
    const error = await callWith(413, "").catch((caught) => caught);
    expect((error as ApiError).message).toContain("under 8 MB");
  });

  it("reports an unreachable server as a network problem", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const error = await api.health()
      .catch((caught) => caught)
      .finally(() => {
        globalThis.fetch = original;
      });
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toContain("could not be reached");
  });
});
