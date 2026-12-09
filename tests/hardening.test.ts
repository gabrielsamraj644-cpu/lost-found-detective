import { describe, expect, it } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { createRateLimiter, redactContactDetails, sniffImageMime } from "../server/hardening.ts";

describe("sniffImageMime", () => {
  it("recognises the three accepted formats from their magic bytes", () => {
    expect(sniffImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(
      sniffImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe("image/png");
    expect(
      sniffImageMime(
        Uint8Array.from([
          0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
        ]),
      ),
    ).toBe("image/webp");
  });

  it("rejects renamed files that only claim to be images", () => {
    expect(sniffImageMime(Buffer.from("not really a photo"))).toBeNull();
    expect(sniffImageMime(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'>"))).toBeNull();
  });
});

describe("redactContactDetails", () => {
  it("hides emails and phone numbers but keeps the description useful", () => {
    const text =
      "Navy backpack with a broken zip. Call 99887 76655 or email aarav@college.edu if found.";
    const safe = redactContactDetails(text);
    expect(safe).not.toContain("99887");
    expect(safe).not.toContain("aarav@college.edu");
    expect(safe).toContain("Navy backpack with a broken zip");
    expect(safe).toContain("[contact hidden]");
  });

  it("leaves model numbers and short digit runs alone", () => {
    expect(redactContactDetails("Dell XPS 13 with a blue tag")).toBe(
      "Dell XPS 13 with a blue tag",
    );
    expect(redactContactDetails("Lost on 2026-12-09 near the library")).toBe(
      "Lost on 2026-12-09 near the library",
    );
  });
});

interface Captured {
  status: number | null;
  body: unknown;
  headers: Record<string, string>;
}

function fakeRequest(ip: string): Request {
  return { ip, socket: {} } as unknown as Request;
}

function fakeResponse(captured: Captured): Response {
  const response = {
    setHeader(name: string, value: string) {
      captured.headers[name] = value;
      return response;
    },
    status(code: number) {
      captured.status = code;
      return response;
    },
    json(body: unknown) {
      captured.body = body;
      return response;
    },
  };
  return response as unknown as Response;
}

describe("createRateLimiter", () => {
  it("allows requests up to the budget, then answers 429 with Retry-After", () => {
    let clock = 0;
    const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => clock });
    let passed = 0;
    const next: NextFunction = () => {
      passed += 1;
    };

    limiter.middleware(fakeRequest("1.1.1.1"), fakeResponse({ status: null, body: null, headers: {} }), next);
    clock = 100;
    limiter.middleware(fakeRequest("1.1.1.1"), fakeResponse({ status: null, body: null, headers: {} }), next);

    const captured: Captured = { status: null, body: null, headers: {} };
    clock = 200;
    limiter.middleware(fakeRequest("1.1.1.1"), fakeResponse(captured), next);

    expect(passed).toBe(2);
    expect(captured.status).toBe(429);
    expect(captured.headers["Retry-After"]).toBe("1");
    expect(captured.body).toEqual({
      error: "Too many requests. Please wait a moment and try again.",
    });
  });

  it("tracks each client separately and frees the bucket after the window", () => {
    let clock = 0;
    const limiter = createRateLimiter({ windowMs: 1000, max: 1, now: () => clock });
    let passed = 0;
    const next: NextFunction = () => {
      passed += 1;
    };

    limiter.middleware(fakeRequest("a"), fakeResponse({ status: null, body: null, headers: {} }), next);
    limiter.middleware(fakeRequest("b"), fakeResponse({ status: null, body: null, headers: {} }), next);
    expect(passed).toBe(2);

    clock = 1001;
    limiter.middleware(fakeRequest("a"), fakeResponse({ status: null, body: null, headers: {} }), next);
    expect(passed).toBe(3);

    limiter.reset();
    limiter.middleware(fakeRequest("a"), fakeResponse({ status: null, body: null, headers: {} }), next);
    expect(passed).toBe(4);
  });
});
