/**
 * Staff authentication.
 *
 * The student portal is open; the admin portal is not. Credentials come from
 * ADMIN_USER / ADMIN_PASSWORD (with a documented demo fallback), and a login
 * issues a random, HttpOnly, SameSite=Strict session cookie. Sessions live in
 * this process only, which matches the one-instance demo deployment: an
 * instance that scales to zero signs staff out.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const COOKIE = "lfd_admin";
const SESSION_MS = 8 * 60 * 60 * 1000;
const DEMO_PASSWORD = "desk-demo-2026";

interface Session {
  user: string;
  expiresAt: number;
}

const sessions = new Map<string, Session>();

export function adminUser(): string {
  return process.env.ADMIN_USER?.trim() || "admin";
}

export function adminPassword(): string {
  return process.env.ADMIN_PASSWORD || DEMO_PASSWORD;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Constant-time comparison of two secrets. */
function sameSecret(a: string, b: string): boolean {
  const left = digest(a);
  const right = digest(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function checkCredentials(username: string, password: string): boolean {
  return sameSecret(username, adminUser()) && sameSecret(password, adminPassword());
}

export function createSession(user: string): string {
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { user, expiresAt: Date.now() + SESSION_MS });
  return token;
}

function readToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function sessionFor(req: Request): Session | null {
  const token = readToken(req);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

export function destroySession(req: Request): void {
  const token = readToken(req);
  if (token) sessions.delete(token);
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = req.secure || process.env.NODE_ENV === "production";
  const parts = [
    `${COOKIE}=${token}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${Math.floor(SESSION_MS / 1000)}`,
  ];
  if (secure) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
  );
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = sessionFor(req);
  if (!session) {
    res.status(401).json({ error: "Sign in as staff to continue." });
    return;
  }
  res.locals.adminUser = session.user;
  next();
}

/** Used by tests to keep sessions from leaking between cases. */
export function resetAdminSessions(): void {
  sessions.clear();
}
