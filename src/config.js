import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SERVER_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const CERT_DIR = path.join(SERVER_DIR, "data", "certs");
export const ID_PATTERN = /^[a-z0-9-]{8,80}$/;

function applyEnvFile(file) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const split = line.indexOf("=");
    if (split < 1) continue;
    const key = line.slice(0, split).trim();
    let value = line.slice(split + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null || process.env[key] === "") {
      process.env[key] = value;
    }
  }
}

export function loadEnv() {
  applyEnvFile(path.join(SERVER_DIR, ".env"));
}

loadEnv();

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(SERVER_DIR, "data", "events");

export function adminPassword() {
  const password = String(process.env.ADMIN_PASSWORD || "").trim();
  if (password) return password;
  if (process.env.NODE_ENV === "production") {
    throw new Error("ADMIN_PASSWORD is required in production.");
  }
  console.warn("ADMIN_PASSWORD is not set. Using the local default.");
  return "gohel";
}

// Number of reverse proxies in front of this server. Each one appends an address
// to X-Forwarded-For; anything beyond that count is caller-supplied.
export function trustedProxies() {
  const fallback = process.env.NODE_ENV === "production" ? 1 : 0;
  const raw = String(process.env.TRUST_PROXY || "").trim();
  if (!raw) return fallback;
  const hops = Number(raw);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  throw new Error("TRUST_PROXY must be a whole number of proxies.");
}

export function serverPort() {
  const port = Number(process.env.PORT || 8787);
  return Number.isInteger(port) && port > 0 ? port : 8787;
}
