import path from "node:path";
import express, { Router } from "express";
import { httpError } from "../errors.js";
import { recordActivity } from "../events/activity.js";
import { eventDir, getGuestEvent } from "../events/store.js";
import { previewImage } from "../images.js";
import { rateLimit } from "../rateLimit.js";

const escape = (text) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

// Chat apps do not run scripts, so they get this small page instead of the app
// when somebody shares an event's link.
function previewPage(event, origin) {
  const link = `${origin}/e/${event.id}`;
  const tags = {
    "og:type": "website",
    "og:site_name": "Photu",
    "og:title": event.name,
    "og:description": event.message || "Point your phone at a printed photo and watch it play.",
    "og:url": link,
    ...(event.photos && { "og:image": `${origin}/api/guest/${event.id}/preview.jpg`, "og:image:type": "image/jpeg" }),
  };
  const meta = Object.entries(tags).map(([name, value]) => `<meta property="${name}" content="${escape(value)}">`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(event.name)}</title>
${meta.join("\n")}
<meta name="twitter:card" content="summary_large_image">
</head><body><a href="${escape(link)}">${escape(event.name)}</a></body></html>`;
}

export function createGuestRouter() {
  const router = Router();
  // High enough for a whole party sharing one Wi-Fi address.
  const limit = rateLimit({ windowMs: 60_000, max: 600 });

  router.get("/:eventId", async (req, res) => {
    res.json(await getGuestEvent(req.params.eventId));
  });

  router.get("/:eventId/preview", async (req, res) => {
    const event = await getGuestEvent(req.params.eventId);
    const host = req.get("x-forwarded-host") || req.get("host");
    res.set("X-Robots-Tag", "noindex");
    res.type("html").send(previewPage(event, `${req.protocol}://${host}`));
  });
  router.get("/:eventId/preview.jpg", limit, async (req, res) => {
    const event = await getGuestEvent(req.params.eventId);
    if (!event.photos) throw httpError(404, "Not found.");
    const photo = path.join(eventDir(event.id), "photos", path.basename(event.photos[0].url));
    res.set({ "Cache-Control": "public, max-age=3600", "X-Robots-Tag": "noindex" });
    res.type("jpg").send(await previewImage(photo));
  });

  // A guest who installs the page gets this event, not the host's sign-in.
  router.get("/:eventId/manifest.webmanifest", async (req, res) => {
    const { id, name } = await getGuestEvent(req.params.eventId);
    res.type("application/manifest+json").json({
      id: `/e/${id}`,
      name,
      short_name: name,
      start_url: `/e/${id}`,
      scope: `/e/${id}`,
      display: "standalone",
      background_color: "#bfded3",
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icons/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    });
  });

  router.post("/:eventId/activity", limit, express.json({ limit: 1_000 }), async (req, res) => {
    await recordActivity(req.params.eventId, String(req.body?.type));
    res.status(204).end();
  });

  return router;
}
