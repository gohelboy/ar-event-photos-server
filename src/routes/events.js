import { Router } from "express";
import express from "express";
import {
  addPhoto,
  createEvent,
  deleteEvent,
  deletePhoto,
  getEvent,
  listEvents,
  renameEvent,
  saveEighthWall,
  saveMind,
  saveVideo,
} from "../events/store.js";

function extensionOf(name, fallback) {
  const parts = String(name || "")
    .toLowerCase()
    .split(".");
  return parts.length > 1 ? parts.pop() : fallback;
}

function requireBytes(req, res) {
  if (Buffer.isBuffer(req.body) && req.body.length) return req.body;
  res.status(400).json({ error: "File is required." });
  return null;
}

export function createEventsRouter() {
  const router = Router();

  router.get("/", async (req, res) => {
    res.json({ events: await listEvents() });
  });

  router.post("/", express.json({ limit: 10_000 }), async (req, res) => {
    res.status(201).json(await createEvent(req.body?.name));
  });

  router.get("/:eventId", async (req, res) => {
    res.json(await getEvent(req.params.eventId));
  });

  router.patch("/:eventId", express.json({ limit: 10_000 }), async (req, res) => {
    res.json(await renameEvent(req.params.eventId, req.body?.name));
  });

  router.delete("/:eventId", async (req, res) => {
    await deleteEvent(req.params.eventId);
    res.json({ ok: true });
  });

  router.post(
    "/:eventId/photos",
    express.raw({ type: "*/*", limit: "20mb" }),
    async (req, res) => {
      const name = String(req.query.name || "photo.jpg");
      const extension = extensionOf(name, "jpg");
      if (!["jpg", "jpeg", "png", "webp"].includes(extension)) {
        res.status(400).json({
          error: "Photograph must be a JPG, JPEG, PNG, or WebP file.",
        });
        return;
      }

      const bytes = requireBytes(req, res);
      if (!bytes) return;

      res.status(201).json(
        await addPhoto(req.params.eventId, {
          name,
          width: req.query.width,
          height: req.query.height,
          bytes,
          extension: extension === "jpeg" ? "jpg" : extension,
        }),
      );
    },
  );

  router.delete("/:eventId/photos/:photoId", async (req, res) => {
    res.json(await deletePhoto(req.params.eventId, req.params.photoId));
  });

  router.post(
    "/:eventId/video",
    express.raw({ type: "*/*", limit: "200mb" }),
    async (req, res) => {
      const name = String(req.query.name || "video.mp4");
      const extension = extensionOf(name, "mp4");
      if (!["mp4", "webm"].includes(extension)) {
        res.status(400).json({ error: "Video must be an MP4 or WebM file." });
        return;
      }

      const bytes = requireBytes(req, res);
      if (!bytes) return;

      res.status(201).json(
        await saveVideo(req.params.eventId, {
          name,
          width: req.query.width,
          height: req.query.height,
          bytes,
          extension,
        }),
      );
    },
  );

  router.post(
    "/:eventId/mind",
    express.raw({ type: "*/*", limit: "80mb" }),
    async (req, res) => {
      const bytes = requireBytes(req, res);
      if (!bytes) return;
      res.status(201).json(await saveMind(req.params.eventId, bytes));
    },
  );

  router.post(
    "/:eventId/eighthwall",
    express.json({ limit: "40mb" }),
    async (req, res) => {
      res.status(201).json(await saveEighthWall(req.params.eventId, req.body?.targets));
    },
  );

  return router;
}
