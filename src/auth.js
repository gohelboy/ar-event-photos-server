import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./config.js";

const COOKIE_NAME = "ar_admin";
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;

// Saved so a server restart does not sign the admin out. Only a hash of each
// token is stored, and changing the password drops every session.
const SESSION_FILE = path.join(DATA_DIR, ".sessions.json");
let sessions = new Map();
let passwordSalt = "";
let passwordKey = "";
const loginFailures = new Map();

function hashPassword(value) {
  return createHash("sha256").update(String(value)).digest();
}

const tokenKey = (token) => createHash("sha256").update(token).digest("hex");

const derivePasswordKey = (password, salt) => scryptSync(password, salt, 32).toString("hex");

export function loadSessions(password) {
  sessions = new Map();
  try {
    const saved = JSON.parse(readFileSync(SESSION_FILE, "utf8"));
    if (derivePasswordKey(password, saved.passwordSalt) === saved.passwordKey) {
      ({ passwordSalt, passwordKey } = saved);
      sessions = new Map(saved.sessions);
      return;
    }
  } catch {
    // No saved sessions yet.
  }
  passwordSalt = randomBytes(16).toString("hex");
  passwordKey = derivePasswordKey(password, passwordSalt);
}

function saveSessions() {
  mkdirSync(DATA_DIR, { recursive: true });
  const temp = `${SESSION_FILE}.tmp`;
  writeFileSync(temp, JSON.stringify({ passwordSalt, passwordKey, sessions: [...sessions] }), { mode: 0o600 });
  renameSync(temp, SESSION_FILE);
}

function safeEqual(left, right) {
  return timingSafeEqual(hashPassword(left), hashPassword(right));
}

function readCookies(header) {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const split = part.indexOf("=");
    if (split < 1) continue;
    cookies[part.slice(0, split).trim()] = part.slice(split + 1).trim();
  }
  return cookies;
}

function clientIp(req) {
  // Express resolves this using "trust proxy", so callers cannot choose it.
  return req.ip || req.socket.remoteAddress || "unknown";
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
  sessions.set(tokenKey(token), { expiresAt: Date.now() + SESSION_MS });
  saveSessions();
  return token;
}

export function destroySession(req) {
  const token = readCookies(req.headers.cookie)[COOKIE_NAME];
  if (token && sessions.delete(tokenKey(token))) saveSessions();
}

export function hasSession(req) {
  pruneSessions();
  const token = readCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token) return false;
  const session = sessions.get(tokenKey(token));
  if (!session || session.expiresAt <= Date.now()) {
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

export function requireAdmin(req, res, next) {
  if (hasSession(req)) {
    next();
    return;
  }
  res.status(401).json({ error: "Sign in required." });
}
