import path from "node:path";
import { DATA_DIR, ID_PATTERN } from "./config.js";

const FILES = {
  photos: /^[a-z0-9-]{8,80}\.(jpg|png|webp)$/,
  videos: /^[a-z0-9-]{8,80}\.(mp4|webm)$/,
  tracking: /^[a-z0-9-]{8,80}\.mind$/,
};

// Serves event media. Every part of the path is checked against a strict
// pattern, so nothing outside these folders can be reached.
export function serveEventFile(req, res) {
  const { eventId, folder, file } = req.params;
  if (!ID_PATTERN.test(eventId) || !Object.hasOwn(FILES, folder) || !FILES[folder].test(file)) {
    res.status(404).send("Not found");
    return;
  }
  res.set("X-Robots-Tag", "noindex");
  // New content always gets a new name, so phones can keep these for good.
  res.sendFile(
    path.join(DATA_DIR, eventId, folder, file),
    { immutable: true, maxAge: "365d", dotfiles: "allow" },
    (error) => {
      if (!error || res.headersSent) return;
      res.removeHeader("Cache-Control");
      res.status(404).send("Not found");
    },
  );
}
