import { describe, expect, it } from "vitest";
import request from "supertest";

process.env.NODE_ENV = "test";
process.env.DEMO_MODE = "1";
process.env.GEMINI_API_KEY = "";

const { createApp, store } = await import("../server/index.ts");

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
    for (const candidate of lostResponse.body.matches) {
      for (const challenge of candidate.challenges) {
        expect(challenge.expected).toBe("");
      }
    }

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
    expect(verify.body.candidate.challenges.every((challenge: { expected: string }) => challenge.expected === "")).toBe(true);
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

describe("GET /api/search", () => {
  it("finds a handed-in item and hides contact details", async () => {
    await request(app)
      .post("/api/reports")
      .field("kind", "found")
      .field("title", "Crimson umbrella")
      .field("description", "Crimson red umbrella with a wooden handle and a torn panel")
      .field("category", "accessory")
      .field("colors", JSON.stringify(["Red"]))
      .field("distinctiveMarks", JSON.stringify(["wooden handle"]))
      .field("location", "Library entrance")
      .field("occurredAt", new Date().toISOString())
      .field("reporterName", "Meera Krishnan")
      .field("reporterContact", "meera@college.edu");

    const response = await request(app).get("/api/search?q=crimson%20umbrella");

    expect(response.status).toBe(200);
    expect(response.body.query).toBe("crimson umbrella");
    expect(response.body.total).toBeGreaterThan(0);

    const hit = response.body.hits[0];
    expect(hit.report.title).toBe("Crimson umbrella");
    expect(hit.score).toBeGreaterThan(0);
    expect(hit.report.reporterContact).toBeUndefined();
    expect(hit.report.reporterName).toBeUndefined();
  });

  it("browses found items when the query is empty", async () => {
    const response = await request(app).get("/api/search");
    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.hits)).toBe(true);
    for (const hit of response.body.hits) {
      expect(hit.report.kind).toBe("found");
    }
  });

  it("rejects an unknown category", async () => {
    const response = await request(app).get("/api/search?category=spaceship");
    expect(response.status).toBe(400);
    expect(response.body.error).toBeTruthy();
  });
});

describe("GET /api/claims/:code", () => {
  it("404s a code that was never issued", async () => {
    const response = await request(app).get("/api/claims/LF-ZZZZ");
    expect(response.status).toBe(404);
    expect(response.body.error).toBeTruthy();
  });

  it("redeems a confirmed code and shows only what the desk needs", async () => {
    const lost = store.addReport({
      kind: "lost",
      title: "Lost brown wallet",
      description: "Brown leather wallet with a broken clasp",
      category: "wallet",
      colors: ["Brown"],
      brand: null,
      distinctiveMarks: ["broken clasp"],
      location: "Main gate",
      occurredAt: "2026-12-09T11:45:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Aarav Sharma",
      reporterContact: "aarav@college.edu",
    });

    const found = store.addReport({
      kind: "found",
      title: "Brown wallet at the gate",
      description: "Brown leather wallet with a broken clasp",
      category: "wallet",
      colors: ["Brown"],
      brand: null,
      distinctiveMarks: ["broken clasp"],
      location: "Main gate",
      occurredAt: "2026-12-09T12:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Meera Krishnan",
      reporterContact: "meera@college.edu",
    });

    store.addMatch({
      lostId: lost.id,
      foundId: found.id,
      score: 0.91,
      reasons: [],
      challenges: [],
      verification: {
        verdict: "confirmed",
        confidence: 0.94,
        rationale: "The answers matched details only the owner would know.",
      },
      handover: "Hand it over at the library desk before 6pm.",
      claimCode: "LF-4M8P",
    });

    const response = await request(app).get("/api/claims/lf4m8p");

    expect(response.status).toBe(200);
    expect(response.body.claimCode).toBe("LF-4M8P");
    expect(response.body.foundItem.title).toBe("Brown wallet at the gate");
    expect(response.body.collectorName).toBe("Aarav");
    expect(response.body.handover).toContain("library desk");
    expect(response.body.foundItem.reporterContact).toBeUndefined();
    expect(response.body.foundItem.reporterName).toBeUndefined();
  });
});

describe("upload hardening", () => {
  it("rejects a renamed non-image even when the client claims image/jpeg", async () => {
    const response = await request(app)
      .post("/api/reports")
      .field("kind", "lost")
      .field("title", "Fake photo upload")
      .field("description", "A description long enough to pass validation for the test")
      .field("category", "other")
      .field("location", "Library")
      .field("occurredAt", "2026-12-09T10:00:00.000Z")
      .field("reporterName", "Aarav")
      .field("reporterContact", "aarav@college.edu")
      .attach("photo", Buffer.from("this is not an image"), {
        filename: "renamed.jpg",
        contentType: "image/jpeg",
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain("valid JPG");
  });
});

describe("public projection", () => {
  it("redacts contact details pasted into a description", async () => {
    const report = store.addReport({
      kind: "lost",
      title: "Blue water bottle",
      description: "Blue steel bottle with a dented cap. Call 99887 76655 or aarav@college.edu.",
      category: "other",
      colors: ["Blue"],
      brand: null,
      distinctiveMarks: ["dented cap"],
      location: "Canteen",
      occurredAt: "2026-12-09T09:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Aarav",
      reporterContact: "aarav@college.edu",
    });

    const response = await request(app).get(`/api/reports/${report.id}`);
    expect(response.status).toBe(200);
    expect(response.body.report.description).not.toContain("99887");
    expect(response.body.report.description).not.toContain("aarav@college.edu");
    expect(response.body.report.description).toContain("Blue steel bottle");
  });
});

describe("ownership attempt cap", () => {
  it("locks a match after five failed attempts", async () => {
    const lost = store.addReport({
      kind: "lost",
      title: "Lost green umbrella",
      description: "Green folding umbrella with a wooden handle",
      category: "other",
      colors: ["Green"],
      brand: null,
      distinctiveMarks: ["wooden handle"],
      location: "Main gate",
      occurredAt: "2026-12-09T09:00:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Aarav",
      reporterContact: "aarav@college.edu",
    });
    const found = store.addReport({
      kind: "found",
      title: "Green umbrella at the gate",
      description: "Green folding umbrella with a wooden handle",
      category: "other",
      colors: ["Green"],
      brand: null,
      distinctiveMarks: ["wooden handle"],
      location: "Main gate",
      occurredAt: "2026-12-09T09:30:00.000Z",
      photoUrl: null,
      vision: null,
      reporterName: "Meera",
      reporterContact: "meera@college.edu",
    });
    const match = store.addMatch({
      lostId: lost.id,
      foundId: found.id,
      score: 0.82,
      reasons: [],
      challenges: [],
      verification: null,
      handover: null,
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app)
        .post(`/api/matches/${match.id}/verify`)
        .send({ answers: [] });
      expect(response.status).toBe(200);
    }

    const blocked = await request(app)
      .post(`/api/matches/${match.id}/verify`)
      .send({ answers: [] });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toContain("Five ownership attempts");
  });
});
