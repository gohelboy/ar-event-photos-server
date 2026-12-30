import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "ar_admin";
export const SESSION_MS = 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;

const sessions = new Map();
const loginFailures = new Map();

function hashPassword(value) {
  return createHash("sha256").update(String(value)).digest();
}

function safeEqual(left, right) {
  return timingSafeEqual(hashPassword(left), hashPassword(right));
}

function readCookies(header) {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const split = part.indexOf("=");
    if (split < 1) continue;
    cookies[part.slice(0, split).trim()] = decodeURIComponent(
      part.slice(split + 1).trim(),
    );
  }
  return cookies;
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

function pruneSessions() {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
}

export function isSecureRequest(req, httpsEnabled) {
  if (httpsEnabled || req.socket.encrypted) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return proto === "https";
}

export function sessionCookie(token, { secure, maxAgeSec }) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie({ secure }) {
  return sessionCookie("", { secure, maxAgeSec: 0 });
}

export function createSession() {
  pruneSessions();
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { expiresAt: Date.now() + SESSION_MS });
  return token;
}

export function destroySession(req) {
  const token = readCookies(req.headers.cookie)[COOKIE_NAME];
  if (token) sessions.delete(token);
}

export function hasSession(req) {
  pruneSessions();
  const token = readCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token) return false;
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export function loginAllowed(req) {
  const ip = clientIp(req);
  const record = loginFailures.get(ip);
  if (!record) return true;
  if (record.resetAt <= Date.now()) {
    loginFailures.delete(ip);
    return true;
  }
  return record.count < LOGIN_MAX_FAILURES;
}

export function recordLoginFailure(req) {
  const ip = clientIp(req);
  const now = Date.now();
  const record = loginFailures.get(ip);
  if (!record || record.resetAt <= now) {
    loginFailures.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  record.count += 1;
}

export function clearLoginFailures(req) {
  loginFailures.delete(clientIp(req));
}

export function passwordMatches(input, expected) {
  return safeEqual(input, expected);
}
