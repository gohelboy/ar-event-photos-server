import express from "express";
import { requireAdmin } from "./auth.js";
import { trustedProxies } from "./config.js";
import { errorHandler, notFound } from "./errors.js";
import { serveEventFile } from "./files.js";
import { createAdminRouter } from "./routes/admin.js";
import { createEventsRouter } from "./routes/events.js";
import { createGuestRouter } from "./routes/guest.js";
import { createHostRouter } from "./routes/host.js";

export function createApp({ https, password, publicPort, publicHttps }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustedProxies());
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "same-origin");
    next();
  });
  // Keeps the site's CDN from storing answers. Files that may be kept say so themselves.
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/events/:eventId/:folder/:file", serveEventFile);
  app.use("/api/guest", createGuestRouter());
  app.use("/api/admin", createAdminRouter({ https, password, publicHttps }));
  app.use("/api/host", requireAdmin, createHostRouter({ https, publicPort, publicHttps }));
  app.use("/api/events", requireAdmin, createEventsRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
