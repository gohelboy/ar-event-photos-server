import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { DATA_DIR, ID_PATTERN } from "./config.js";

const EVENT_FILE = /^(event\.json|targets\.mind|video\.mp4|video\.webm)$/;
const PHOTO_FILE = /^[a-z0-9-]{8,80}\.(jpg|jpeg|png|webp)$/;
const EIGHTH_FILE = /^[a-z0-9-]{8,80}(_luminance\.jpg|\.json)$/;

function safeJoin(root, relative) {
  const decoded = decodeURIComponent(relative);
  const file = path.normalize(path.join(root, decoded));
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (file !== root && !file.startsWith(rootWithSep)) return null;
  return file;
}

function isPublicEventPath(parts) {
  if (parts.length < 2 || !ID_PATTERN.test(parts[0])) return false;
  if (parts.length === 2) return EVENT_FILE.test(parts[1]);
  if (parts.length === 3 && parts[1] === "photos") return PHOTO_FILE.test(parts[2]);
  if (parts.length === 3 && parts[1] === "eighthwall") return EIGHTH_FILE.test(parts[2]);
  return false;
}

export function serveEventFile(req, res, next) {
  if (!req.path.startsWith("/events/")) {
    next();
    return;
  }

  const parts = req.path.slice("/events/".length).split("/").filter(Boolean);
  if (!isPublicEventPath(parts)) {
    res.status(404).send("Not found");
    return;
  }

  const file = safeJoin(DATA_DIR, parts.join(path.sep));
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    res.status(404).send("Not found");
    return;
  }

  res.setHeader(
    "Cache-Control",
    parts[parts.length - 1].endsWith(".json") ? "no-store" : "public, max-age=60",
  );
  res.sendFile(file, { acceptRanges: true }, (error) => {
    if (!error || res.headersSent) return;
    res.status(error.status || 404).send("Not found");
  });
}
