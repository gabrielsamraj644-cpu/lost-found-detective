import { describe, expect, it } from "vitest";
import request from "supertest";

process.env.NODE_ENV = "test";
process.env.DEMO_MODE = "1";
process.env.GEMINI_API_KEY = "";
process.env.ADMIN_USER = "desk";
process.env.ADMIN_PASSWORD = "test-desk-pass";

const { createApp, store } = await import("../server/index.ts");
const { resetAdminSessions } = await import("../server/adminAuth.ts");

const app = createApp();
const agent = request.agent(app);

async function signIn(): Promise<void> {
  const response = await agent
    .post("/api/admin/login")
    .send({ username: "desk", password: "test-desk-pass" });
  expect(response.status).toBe(200);
  expect(response.body.authenticated).toBe(true);
}

function addPair(title: string): { lostReference: string; matchId: string } {
  const lost = store.addReport({
    kind: "lost",
    title,
    description: `A ${title} with a private detail only the owner knows`,
    category: "other",
    colors: ["Red"],
    brand: null,
    distinctiveMarks: ["wooden handle"],
    location: "Library desk",
    occurredAt: "2026-12-09T10:00:00.000Z",
    photoUrl: null,
    vision: null,
    reporterName: "Nina Patel",
    reporterContact: "nina@college.edu",
  });
  const found = store.addReport({
    kind: "found",
    title: `Found: ${title}`,
    description: `Found a ${title} near the library`,
    category: "other",
    colors: ["Red"],
    brand: null,
    distinctiveMarks: ["wooden handle"],
    location: "Library desk",
    occurredAt: "2026-12-09T11:00:00.000Z",
    photoUrl: null,
    vision: null,
    reporterName: "Omar Shah",
    reporterContact: "omar@college.edu",
  });
  const match = store.addMatch({
    lostId: lost.id,
    foundId: found.id,
    score: 0.84,
    reasons: [],
    challenges: [
      { id: "handle", question: "What is written on the handle?", expected: "A small chip" },
    ],
    verification: null,
    handover: null,
  });
  return { lostReference: lost.reference ?? "", matchId: match.id };
}

describe("admin authentication", () => {
  it("rejects anonymous access to staff data", async () => {
    resetAdminSessions();
    const response = await request(app).get("/api/admin/stats");
    expect(response.status).toBe(401);
  });

  it("rejects a wrong username or password", async () => {
    const response = await request(app)
      .post("/api/admin/login")
      .send({ username: "desk", password: "not-the-password" });
    expect(response.status).toBe(401);
    expect(response.body.error).toContain("do not match");
  });

  it("signs in and keeps a session cookie", async () => {
    await signIn();
    const session = await agent.get("/api/admin/session");
    expect(session.status).toBe(200);
    expect(session.body).toMatchObject({ authenticated: true, user: "desk" });

    const stats = await agent.get("/api/admin/stats");
    expect(stats.status).toBe(200);
    expect(stats.body.reports).toBeTypeOf("object");
  });
});

describe("staff review workflow", () => {
  it("approves a match, issues a code, and marks the item collected", async () => {
    await signIn();
    const { lostReference, matchId } = addPair("Red umbrella");

    const approved = await agent.post(`/api/admin/matches/${matchId}/approve`);
    expect(approved.status).toBe(200);
    const code = approved.body.match.claimCode as string;
    expect(code).toMatch(/^LF-[A-Z0-9]{4}$/);
    expect(approved.body.match.verification.verdict).toBe("confirmed");
    expect(approved.body.match.handover).toBeTruthy();

    // Both reports are resolved once staff approve the handover.
    const lostId = approved.body.match.lostId as string;
    const foundId = approved.body.match.foundId as string;
    expect(store.getReport(lostId)?.status).toBe("resolved");
    expect(store.getReport(foundId)?.status).toBe("resolved");

    // The student sees the code through their reference, without an account.
    const student = await request(app).get(
      `/api/student/reports/${encodeURIComponent(lostReference)}`,
    );
    expect(student.status).toBe(200);
    expect(student.body.reference).toBe(lostReference);
    expect(student.body.claim.claimCode).toBe(code);
    expect(student.body.claim.collectedAt).toBeNull();

    // The desk can look it up and complete the handover.
    const lookup = await agent.get(`/api/admin/claims/${code}`);
    expect(lookup.status).toBe(200);
    expect(lookup.body.collectorName).toBe("Nina");

    const collected = await agent.post(`/api/admin/claims/${code}/collect`);
    expect(collected.status).toBe(200);
    expect(collected.body.collectedAt).toBeTruthy();

    const again = await request(app).get(
      `/api/student/reports/${encodeURIComponent(lostReference)}`,
    );
    expect(again.body.claim.collectedAt).toBeTruthy();
  });

  it("rejects a match and reopens both reports", async () => {
    await signIn();
    const { matchId } = addPair("Blue notebook");

    const rejected = await agent.post(`/api/admin/matches/${matchId}/reject`);
    expect(rejected.status).toBe(200);
    expect(rejected.body.match.claimCode).toBeNull();
    expect(rejected.body.match.verification.verdict).toBe("unlikely");

    expect(store.getReport(rejected.body.match.lostId)?.status).toBe("open");
    expect(store.getReport(rejected.body.match.foundId)?.status).toBe("open");
  });

  it("revokes an issued code", async () => {
    await signIn();
    const { matchId } = addPair("Green scarf");

    const approved = await agent.post(`/api/admin/matches/${matchId}/approve`);
    expect(approved.body.match.claimCode).toBeTruthy();

    const revoked = await agent.post(`/api/admin/matches/${matchId}/revoke`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.match.claimCode).toBeNull();
    expect(revoked.body.match.handover).toBeNull();
  });
});

describe("student reporting", () => {
  it("returns a reference on create and 404s an unknown reference", async () => {
    const created = await request(app)
      .post("/api/reports")
      .field("kind", "found")
      .field("title", "Silver keyring near the gate")
      .field("description", "A silver keyring with three keys on a red loop")
      .field("category", "keys")
      .field("colors", JSON.stringify(["Silver"]))
      .field("distinctiveMarks", JSON.stringify(["red loop"]))
      .field("location", "Main gate")
      .field("occurredAt", "2026-12-09T12:00:00.000Z")
      .field("reporterName", "Priya")
      .field("reporterContact", "priya@college.edu");

    expect(created.status).toBe(201);
    expect(created.body.reference).toMatch(/^RPT-[A-Z0-9]{6}$/);

    const missing = await request(app).get("/api/student/reports/RPT-ZZZZZZ");
    expect(missing.status).toBe(404);
  });
});
