import { describe, expect, it } from "vitest";
import request from "supertest";

process.env.NODE_ENV = "test";
process.env.DEMO_MODE = "1";
process.env.GEMINI_API_KEY = "";

const { createApp } = await import("../server/index.ts");

const app = createApp();

describe("GET /api/health", () => {
  it("reports demo mode and totals", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(response.body.gemini).toBe("demo");
    expect(typeof response.body.reports).toBe("number");
  });
});

describe("unknown routes", () => {
  it("returns JSON 404 for unknown api paths", async () => {
    const response = await request(app).get("/api/does-not-exist");
    expect(response.status).toBe(404);
    expect(response.body.error).toBeTruthy();
  });
});

describe("POST /api/reports", () => {
  it("rejects a payload that fails validation", async () => {
    const response = await request(app)
      .post("/api/reports")
      .field("kind", "lost")
      .field("title", "ab");
    expect(response.status).toBe(400);
    expect(response.body.error).toBeTruthy();
  });

  it("accepts a valid report and returns a trace", async () => {
    const response = await request(app)
      .post("/api/reports")
      .field("kind", "lost")
      .field("title", "Black backpack")
      .field("description", "Navy canvas backpack with a broken front zip and a blue tag")
      .field("category", "bag")
      .field("colors", JSON.stringify(["Navy"]))
      .field("distinctiveMarks", JSON.stringify(["broken zip"]))
      .field("location", "Library, 2nd floor")
      .field("occurredAt", "2026-12-09T10:00:00.000Z")
      .field("reporterName", "Aarav")
      .field("reporterContact", "aarav@college.edu");

    expect(response.status).toBe(201);
    expect(response.body.report.id).toBeTruthy();
    expect(response.body.report.status).toBe("open");
    expect(Array.isArray(response.body.trace)).toBe(true);
    const agents = response.body.trace.map((step: { agent: string }) => step.agent);
    expect(agents).toContain("vision");
    expect(agents).toContain("matching");
    expect(agents).toContain("orchestrator");
  });

  it("matches a lost report against an existing found report", async () => {
    await request(app)
      .post("/api/reports")
      .field("kind", "found")
      .field("title", "Navy backpack found in library")
      .field("description", "Navy canvas backpack with a broken front zip, blue tag on the strap")
      .field("category", "bag")
      .field("colors", JSON.stringify(["Navy"]))
      .field("distinctiveMarks", JSON.stringify(["broken zip", "blue tag"]))
      .field("location", "Library, 2nd floor")
      .field("occurredAt", "2026-12-09T11:30:00.000Z")
      .field("reporterName", "Meera")
      .field("reporterContact", "meera@college.edu");

    const response = await request(app)
      .post("/api/reports")
      .field("kind", "lost")
      .field("title", "Lost navy backpack")
      .field("description", "Navy canvas backpack with a broken front zip, blue tag on the strap")
      .field("category", "bag")
      .field("colors", JSON.stringify(["Navy"]))
      .field("distinctiveMarks", JSON.stringify(["broken zip", "blue tag"]))
      .field("location", "Library, 2nd floor")
      .field("occurredAt", "2026-12-09T10:00:00.000Z")
      .field("reporterName", "Aarav")
      .field("reporterContact", "aarav@college.edu");

    expect(response.status).toBe(201);
    expect(response.body.matches.length).toBeGreaterThan(0);
    const match = response.body.matches[0];
    expect(match.score).toBeGreaterThan(0.5);
    expect(match.challenges.length).toBeGreaterThan(0);
    expect(match.challenges[0].question).toBeTruthy();
  });
});

describe("POST /api/matches/:id/verify", () => {
  it("404s an unknown match", async () => {
    const response = await request(app)
      .post("/api/matches/not-a-match/verify")
      .send({ answers: ["x"] });
    expect(response.status).toBe(404);
  });

  it("grades answers and returns a notification", async () => {
    const created = await request(app)
      .post("/api/reports")
      .field("kind", "found")
      .field("title", "Brown wallet on the main gate")
      .field("description", "Brown leather wallet with a broken clasp and a library card inside")
      .field("category", "wallet")
      .field("colors", JSON.stringify(["Brown"]))
      .field("distinctiveMarks", JSON.stringify(["broken clasp"]))
      .field("location", "Main gate")
      .field("occurredAt", "2026-12-09T12:00:00.000Z")
      .field("reporterName", "Meera")
      .field("reporterContact", "meera@college.edu");

    const lostResponse = await request(app)
      .post("/api/reports")
      .field("kind", "lost")
      .field("title", "Lost brown wallet")
      .field("description", "Brown leather wallet with a broken clasp and a library card inside")
      .field("category", "wallet")
      .field("colors", JSON.stringify(["Brown"]))
      .field("distinctiveMarks", JSON.stringify(["broken clasp"]))
      .field("location", "Main gate")
      .field("occurredAt", "2026-12-09T11:45:00.000Z")
      .field("reporterName", "Aarav")
      .field("reporterContact", "aarav@college.edu");

    expect(created.status).toBe(201);
    expect(lostResponse.body.matches.length).toBeGreaterThan(0);

    const matchId = lostResponse.body.matches[0].id;
    const verify = await request(app)
      .post(`/api/matches/${matchId}/verify`)
      .send({
        answers: [
          "There is a small crack on the inner flap that is not visible in the photo.",
          "It had my library card and about two hundred rupees inside.",
          "I last used it at the main gate around 11:40 in the morning.",
        ],
      });

    expect(verify.status).toBe(200);
    expect(verify.body.candidate.verification).toBeTruthy();
    expect(["confirmed", "likely", "unlikely"]).toContain(
      verify.body.candidate.verification.verdict,
    );
    expect(Array.isArray(verify.body.trace)).toBe(true);
  });
});

describe("GET /api/reports", () => {
  it("filters by kind and rejects an invalid kind", async () => {
    const ok = await request(app).get("/api/reports?kind=lost");
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.body.reports)).toBe(true);

    const bad = await request(app).get("/api/reports?kind=stolen");
    expect(bad.status).toBe(400);
  });
});
