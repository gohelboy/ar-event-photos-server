import express from "express";
import { serveEventFile } from "./files.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { requireAdmin } from "./middleware/requireAdmin.js";
import { createAdminRouter } from "./routes/admin.js";
import { createEventsRouter } from "./routes/events.js";
import { createHostRouter } from "./routes/host.js";

export function createApp({ https, password, publicPort, publicHttps }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/events/*path", serveEventFile);
  app.head("/events/*path", serveEventFile);

  app.use("/api/admin", createAdminRouter({ https, password, publicHttps }));
  app.use("/api/host", requireAdmin, createHostRouter({ https, publicPort, publicHttps }));
  app.use("/api/events", requireAdmin, createEventsRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
