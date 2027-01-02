import { rm } from "node:fs/promises";
import express, { Router } from "express";
import { getActivity } from "../events/activity.js";
import {
  addPhoto, createEvent, deleteEvent, deletePhoto, getEvent, listEvents, saveTracking,
  saveVideo, updateEvent, PHOTO_LIMIT, TRACKING_LIMIT, VIDEO_LIMIT,
} from "../events/store.js";
import { receiveUpload } from "../uploads.js";

const json = express.json({ limit: 10_000 });

// Receives the file, hands it over, and always clears the temporary copy. A part
// of a larger file only gets a receipt.
function withUpload(limit, label, handle) {
  return async (req, res) => {
    const upload = await receiveUpload(req, limit, label);
    if (!upload) return void res.status(202).json({ partial: true });
    try {
      res.json(await handle(req, upload));
    } finally {
      await rm(upload.file, { force: true });
    }
  };
}

export function createEventsRouter() {
  const router = Router();

  router.get("/", async (_req, res) => res.json({ events: await listEvents() }));
  router.post("/", json, async (req, res) => {
    res.status(201).json(await createEvent(req.body?.name, req.body?.type));
  });

  router.get("/:eventId", async (req, res) => res.json(await getEvent(req.params.eventId)));
  router.patch("/:eventId", json, async (req, res) => {
    const { name, type, message, live } = req.body || {};
    res.json(await updateEvent(req.params.eventId, { name, type, message, live }));
  });
  router.delete("/:eventId", async (req, res) => {
    await deleteEvent(req.params.eventId);
    res.json({ ok: true });
  });
  router.get("/:eventId/activity", async (req, res) => {
    res.json(await getActivity(req.params.eventId));
  });

  router.post(
    "/:eventId/photos",
    withUpload(PHOTO_LIMIT, "This photo", (req, upload) =>
      addPhoto(req.params.eventId, upload, req.query.name)),
  );
  router.delete("/:eventId/photos/:photoId", async (req, res) => {
    res.json(await deletePhoto(req.params.eventId, req.params.photoId));
  });
  router.put(
    "/:eventId/photos/:photoId/tracking",
    withUpload(TRACKING_LIMIT, "The tracking file", (req, upload) =>
      saveTracking(req.params.eventId, req.params.photoId, upload)),
  );

  router.put(
    "/:eventId/video",
    withUpload(VIDEO_LIMIT, "This video", (req, upload) =>
      saveVideo(req.params.eventId, upload, req.query.name)),
  );

  return router;
}
