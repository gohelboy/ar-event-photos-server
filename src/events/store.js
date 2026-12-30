import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DATA_DIR, ID_PATTERN } from "../config.js";

const PHOTO_LIMIT = 20 * 1024 * 1024;
const PHOTO_COUNT_LIMIT = 12;
const VIDEO_LIMIT = 200 * 1024 * 1024;
const MIND_LIMIT = 80 * 1024 * 1024;
const writeQueues = new Map();

function assertId(id) {
  if (!ID_PATTERN.test(id)) {
    const error = new Error("Invalid id.");
    error.status = 400;
    throw error;
  }
}

function eventDir(id) {
  assertId(id);
  return path.join(DATA_DIR, id);
}

function metaFile(id) {
  return path.join(eventDir(id), "meta.json");
}

async function writeJson(file, value) {
  const previous = writeQueues.get(file) || Promise.resolve();
  let release = () => {};
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  writeQueues.set(file, queued);

  await previous;
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value, null, 2));
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  } finally {
    release();
    if (writeQueues.get(file) === queued) writeQueues.delete(file);
  }
}

async function readEvent(id) {
  try {
    return JSON.parse(await readFile(metaFile(id), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      const missing = new Error("Event not found.");
      missing.status = 404;
      throw missing;
    }
    throw error;
  }
}

function publicEvent(event) {
  return {
    id: event.id,
    name: event.name,
    createdAt: event.createdAt,
    photoLimit: PHOTO_COUNT_LIMIT,
    photos: event.photos.map((photo) => ({
      id: photo.id,
      name: photo.name,
      width: photo.width,
      height: photo.height,
      url: `/events/${event.id}/photos/${photo.file}`,
    })),
    video: event.video
      ? {
          name: event.video.name,
          width: event.video.width,
          height: event.video.height,
          url: `/events/${event.id}/${event.video.file}`,
        }
      : null,
    ready: Boolean(event.mindFile && event.video && event.photos.length),
    mindUrl: event.mindFile ? `/events/${event.id}/${event.mindFile}` : "",
    eighthWallReady: Boolean(
      event.eighthWallReady && event.video && event.photos.length,
    ),
    eighthWallTargets: event.eighthWallReady
      ? event.photos.map(
          (photo) => `/events/${event.id}/eighthwall/${photo.id}.json`,
        )
      : [],
  };
}

async function clearEighthWall(id) {
  await rm(path.join(eventDir(id), "eighthwall"), {
    recursive: true,
    force: true,
  });
}

async function clearTracking(event) {
  event.mindFile = null;
  event.eighthWallReady = false;
  await clearEighthWall(event.id);
  await rm(path.join(eventDir(event.id), "targets.mind"), { force: true });
}

async function removePhotoFiles(id, photo) {
  await rm(path.join(eventDir(id), "photos", photo.file), { force: true });
  await rm(path.join(eventDir(id), "eighthwall", `${photo.id}.json`), {
    force: true,
  });
  await rm(path.join(eventDir(id), "eighthwall", `${photo.id}_luminance.jpg`), {
    force: true,
  });
}

async function sweepPhotoFiles(event) {
  const folder = path.join(eventDir(event.id), "photos");
  const keep = new Set(event.photos.map((photo) => photo.file));
  let names = [];
  try {
    names = await readdir(folder);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  for (const name of names) {
    if (!keep.has(name)) {
      await rm(path.join(folder, name), { force: true });
    }
  }
}

async function saveEvent(event) {
  await writeJson(metaFile(event.id), event);
  await writeJson(
    path.join(eventDir(event.id), "event.json"),
    publicEvent(event),
  );
}

export async function listEvents() {
  await mkdir(DATA_DIR, { recursive: true });
  const ids = await readdir(DATA_DIR);
  const events = [];
  for (const id of ids) {
    try {
      events.push(publicEvent(await readEvent(id)));
    } catch {
      // Skip incomplete folders.
    }
  }
  return events.sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );
}

export async function createEvent(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) {
    const error = new Error("Event name is required.");
    error.status = 400;
    throw error;
  }

  const event = {
    id: randomUUID(),
    name: trimmed.slice(0, 80),
    createdAt: new Date().toISOString(),
    photos: [],
    video: null,
    mindFile: null,
    eighthWallReady: false,
  };

  await mkdir(path.join(eventDir(event.id), "photos"), { recursive: true });
  await saveEvent(event);
  return publicEvent(event);
}

export async function getEvent(id) {
  return publicEvent(await readEvent(id));
}

export async function deleteEvent(id) {
  await readEvent(id);
  await rm(eventDir(id), { recursive: true, force: true });
}

export async function renameEvent(id, name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) {
    const error = new Error("Event name is required.");
    error.status = 400;
    throw error;
  }

  const event = await readEvent(id);
  event.name = trimmed.slice(0, 80);
  await saveEvent(event);
  return publicEvent(event);
}

export async function addPhoto(id, { name, width, height, bytes, extension }) {
  if (bytes.length > PHOTO_LIMIT) {
    const error = new Error("Photograph is too large.");
    error.status = 413;
    throw error;
  }

  const event = await readEvent(id);
  if (event.photos.length >= PHOTO_COUNT_LIMIT) {
    const error = new Error(
      `An event can have at most ${PHOTO_COUNT_LIMIT} photographs.`,
    );
    error.status = 400;
    throw error;
  }

  const photo = {
    id: randomUUID(),
    name: String(name || "photo").slice(0, 120),
    width: Number(width) || 0,
    height: Number(height) || 0,
    file: `${randomUUID()}.${extension}`,
  };

  if (!photo.width || !photo.height) {
    const error = new Error("Photograph size is required.");
    error.status = 400;
    throw error;
  }

  const photoPath = path.join(eventDir(id), "photos", photo.file);
  await writeFile(photoPath, bytes);
  event.photos.push(photo);
  try {
    await clearTracking(event);
    await saveEvent(event);
  } catch (error) {
    await rm(photoPath, { force: true });
    throw error;
  }
  await sweepPhotoFiles(event);
  return publicEvent(event);
}

export async function deletePhoto(id, photoId) {
  assertId(photoId);
  const event = await readEvent(id);
  const photo = event.photos.find((item) => item.id === photoId);
  if (!photo) {
    const error = new Error("Photograph not found.");
    error.status = 404;
    throw error;
  }

  event.photos = event.photos.filter((item) => item.id !== photoId);
  await clearTracking(event);
  await saveEvent(event);
  await removePhotoFiles(id, photo);
  await sweepPhotoFiles(event);
  return publicEvent(event);
}

export async function saveVideo(id, { name, width, height, bytes, extension }) {
  if (bytes.length > VIDEO_LIMIT) {
    const error = new Error("Video is too large.");
    error.status = 413;
    throw error;
  }

  const event = await readEvent(id);
  const previousFile = event.video?.file;
  const file = `video.${extension}`;
  await writeFile(path.join(eventDir(id), file), bytes);
  event.video = {
    name: String(name || file).slice(0, 120),
    width: Number(width) || 0,
    height: Number(height) || 0,
    file,
  };
  await saveEvent(event);
  if (previousFile && previousFile !== file) {
    await rm(path.join(eventDir(id), previousFile), { force: true });
  }
  return publicEvent(event);
}

export async function saveMind(id, bytes) {
  if (!bytes.length || bytes.length > MIND_LIMIT) {
    const error = new Error("Tracking file is invalid.");
    error.status = 400;
    throw error;
  }

  const event = await readEvent(id);
  if (!event.photos.length) {
    const error = new Error("Add photographs before compiling.");
    error.status = 400;
    throw error;
  }

  await writeFile(path.join(eventDir(id), "targets.mind"), bytes);
  event.mindFile = "targets.mind";
  await saveEvent(event);
  return publicEvent(event);
}

export async function saveEighthWall(id, targets) {
  if (!Array.isArray(targets) || !targets.length) {
    const error = new Error("8th Wall tracking files are invalid.");
    error.status = 400;
    throw error;
  }

  const event = await readEvent(id);
  if (!event.photos.length) {
    const error = new Error("Add photographs before compiling.");
    error.status = 400;
    throw error;
  }

  const folder = path.join(eventDir(id), "eighthwall");
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });

  for (const target of targets) {
    const name = String(target?.name || "");
    if (
      !event.photos.some((photo) => photo.id === name) ||
      !target?.json ||
      !target?.luminance
    ) {
      const error = new Error("8th Wall tracking files are invalid.");
      error.status = 400;
      throw error;
    }
    const luminance = Buffer.from(String(target.luminance), "base64");
    if (!luminance.length) {
      const error = new Error("8th Wall tracking files are invalid.");
      error.status = 400;
      throw error;
    }
    await writeFile(
      path.join(folder, `${name}.json`),
      JSON.stringify(target.json, null, 2),
    );
    await writeFile(path.join(folder, `${name}_luminance.jpg`), luminance);
  }

  event.eighthWallReady = true;
  await saveEvent(event);
  return publicEvent(event);
}
