import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR, ID_PATTERN } from "../config.js";
import { httpError } from "../errors.js";
import { savePhoto, saveThumb } from "../images.js";
import { videoExtension } from "../uploads.js";
import { readTracking, trackingQuality, writeTracking } from "./tracking.js";

export const PHOTO_LIMIT = 24 * 1024 * 1024;
export const VIDEO_LIMIT = 200 * 1024 * 1024;
export const TRACKING_LIMIT = 20 * 1024 * 1024;
const PHOTO_COUNT_LIMIT = 12;
const SCHEMA = 2;
// The guest page has a look for each of these; the client keeps the same list.
const TYPES = [
  "wedding", "engagement", "haldi", "sangeet", "anniversary",
  "birthday", "baby", "graduation", "home", "memorial",
  "diwali", "holi", "navratri", "durgapuja", "ganesh", "rakhi", "janmashtami", "sankranti",
  "pongal", "onam", "independence", "festival",
  "eid", "christmas", "newyear", "valentine", "easter", "halloween", "lunar",
  "party", "trip", "sports", "business", "other",
];
const MEDIA_FOLDERS = ["photos", "videos", "tracking"];
const queues = new Map();

function assertId(id) {
  if (!ID_PATTERN.test(String(id || ""))) throw httpError(400, "Invalid link.");
}

export function eventDir(id) {
  assertId(id);
  return path.join(DATA_DIR, id);
}

// Runs changes to one event in order, so each starts from the last saved state.
export async function withEventLock(id, change) {
  const previous = queues.get(id) || Promise.resolve();
  const result = previous.then(change);
  const settled = result.catch(() => {});
  queues.set(id, settled);
  try {
    return await result;
  } finally {
    if (queues.get(id) === settled) queues.delete(id);
  }
}

export async function writeJson(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value, null, 2));
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function readEvent(id) {
  try {
    return JSON.parse(await readFile(path.join(eventDir(id), "meta.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") throw httpError(404, "Event not found.");
    throw error;
  }
}

function findPhoto(event, photoId) {
  const photo = event.photos.find((item) => item.id === photoId);
  if (!photo) throw httpError(404, "Photo not found.");
  return photo;
}

const mediaUrl = (event, folder, file) => `/events/${event.id}/${folder}/${file}`;

const videoView = (event) =>
  event.video && { name: event.video.name, url: mediaUrl(event, "videos", event.video.file) };

const photoView = (event, photo) => ({
  id: photo.id,
  name: photo.name,
  width: photo.width,
  height: photo.height,
  url: mediaUrl(event, "photos", photo.file),
  thumb: mediaUrl(event, "photos", photo.thumb),
});

function eventStatus(event) {
  if (!event.live) return "paused";
  if (!event.photos.length) return "needs-photos";
  if (!event.video) return "needs-video";
  return event.photos.every((photo) => photo.tracked) ? "ready" : "preparing";
}

// Events made before there were types have none.
const eventType = (event) => event.type || "other";

const adminView = (event) => ({
  id: event.id,
  name: event.name,
  type: eventType(event),
  message: event.message,
  createdAt: event.createdAt,
  live: event.live,
  status: eventStatus(event),
  photoLimit: PHOTO_COUNT_LIMIT,
  video: videoView(event),
  photos: event.photos.map((photo) => ({
    ...photoView(event, photo),
    tracked: photo.tracked,
    quality: photo.quality,
  })),
});

// Only what a guest's phone needs. The photos are in the same order as in the
// tracking file, and ones still being prepared are left out.
export async function getGuestEvent(id) {
  const event = await readEvent(id);
  const view = { id: event.id, name: event.name, type: eventType(event), message: event.message };
  if (!event.live) return { ...view, state: "paused" };
  if (!event.targets || !event.video) return { ...view, state: "preparing" };
  return {
    ...view,
    state: "ready",
    video: videoView(event),
    targetsUrl: mediaUrl(event, "tracking", event.targets.file),
    photos: event.targets.photoIds.map((photoId) => photoView(event, findPhoto(event, photoId))),
  };
}

async function readdirSafe(folder) {
  try {
    return await readdir(folder);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

// Joins the tracking of every prepared photo into the one file guests load.
async function rebuildTargets(event) {
  const photos = event.photos.filter((photo) => photo.tracked);
  const photoIds = photos.map((photo) => photo.id);
  if (event.targets && event.targets.photoIds.join() === photoIds.join()) return;
  const replaced = event.targets?.file || null;
  if (!photos.length) {
    event.targets = null;
    return;
  }
  const folder = path.join(eventDir(event.id), "tracking");
  const dataList = [];
  for (const photo of photos) {
    dataList.push(...readTracking(await readFile(path.join(folder, `${photo.id}.mind`))));
  }
  const file = `${randomUUID()}.mind`;
  await writeFile(path.join(folder, file), writeTracking(dataList));
  // The last version stays for guests who opened the page a moment ago.
  event.targets = { file, photoIds, previous: replaced };
}

async function removeUnusedFiles(event) {
  const keep = {
    photos: event.photos.flatMap((photo) => [photo.file, photo.thumb]),
    videos: [event.video?.file],
    tracking: [
      ...event.photos.map((photo) => `${photo.id}.mind`),
      event.targets?.file,
      event.targets?.previous,
    ],
  };
  for (const folder of MEDIA_FOLDERS) {
    const used = new Set(keep[folder]);
    for (const name of await readdirSafe(path.join(eventDir(event.id), folder))) {
      if (!used.has(name)) {
        await rm(path.join(eventDir(event.id), folder, name), { force: true }).catch(() => {});
      }
    }
  }
}

async function saveEvent(event) {
  event.updatedAt = new Date().toISOString();
  await rebuildTargets(event);
  await writeJson(path.join(eventDir(event.id), "meta.json"), event);
  await removeUnusedFiles(event);
  return adminView(event);
}

function changeEvent(id, change) {
  return withEventLock(id, async () => {
    const event = await readEvent(id);
    await change(event);
    return saveEvent(event);
  });
}

function cleanName(name) {
  const trimmed = String(name || "").trim().slice(0, 80);
  if (!trimmed) throw httpError(400, "Give the event a name.");
  return trimmed;
}

function cleanType(type) {
  if (!TYPES.includes(type)) throw httpError(400, "Choose a kind of event.");
  return type;
}

export async function listEvents() {
  await mkdir(DATA_DIR, { recursive: true });
  const events = [];
  for (const id of await readdir(DATA_DIR)) {
    if (!ID_PATTERN.test(id)) continue;
    try {
      events.push(adminView(await readEvent(id)));
    } catch (error) {
      console.warn(`Skipped event ${id}: ${error.message}`);
    }
  }
  return events.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

async function makeFolders(id) {
  for (const folder of MEDIA_FOLDERS) {
    await mkdir(path.join(eventDir(id), folder), { recursive: true });
  }
}

export async function createEvent(name, type = "other") {
  const event = {
    version: SCHEMA,
    id: randomUUID(),
    name: cleanName(name),
    type: cleanType(type),
    message: "",
    createdAt: new Date().toISOString(),
    live: true,
    photos: [],
    video: null,
    targets: null,
  };
  await makeFolders(event.id);
  return saveEvent(event);
}

export async function getEvent(id) {
  return adminView(await readEvent(id));
}

export function updateEvent(id, changes) {
  return changeEvent(id, (event) => {
    if (changes.name !== undefined) event.name = cleanName(changes.name);
    if (changes.type !== undefined) event.type = cleanType(changes.type);
    if (changes.message !== undefined) event.message = String(changes.message).trim().slice(0, 200);
    if (changes.live !== undefined) event.live = changes.live === true;
  });
}

export function deleteEvent(id) {
  return withEventLock(id, async () => {
    await readEvent(id);
    await rm(eventDir(id), { recursive: true, force: true, maxRetries: 3 });
  });
}

export async function addPhoto(id, upload, name) {
  const photo = {
    id: randomUUID(),
    name: String(name || "Photo").slice(0, 120),
    file: `${randomUUID()}.jpg`,
    thumb: `${randomUUID()}.webp`,
    tracked: false,
    quality: "",
  };
  // Checked again under the lock, since uploads can overlap.
  const assertRoom = (event) => {
    if (event.photos.length >= PHOTO_COUNT_LIMIT) {
      throw httpError(400, `An event can have at most ${PHOTO_COUNT_LIMIT} photos.`);
    }
  };
  assertRoom(await readEvent(id));
  const folder = path.join(eventDir(id), "photos");
  const ready = path.join(path.dirname(upload.file), photo.file);
  const readyThumb = path.join(path.dirname(upload.file), photo.thumb);
  try {
    Object.assign(photo, await savePhoto(upload.file, ready, readyThumb));
    return await changeEvent(id, async (event) => {
      assertRoom(event);
      await rename(ready, path.join(folder, photo.file));
      await rename(readyThumb, path.join(folder, photo.thumb));
      event.photos.push(photo);
    });
  } finally {
    await rm(ready, { force: true });
    await rm(readyThumb, { force: true });
  }
}

export function deletePhoto(id, photoId) {
  return changeEvent(id, (event) => {
    findPhoto(event, photoId);
    event.photos = event.photos.filter((photo) => photo.id !== photoId);
  });
}

// A photo's picture never changes after upload, so its tracking cannot go stale.
export async function saveTracking(id, photoId, upload) {
  const [entry, ...extra] = readTracking(await readFile(upload.file));
  if (extra.length) throw httpError(400, "The tracking file is invalid.");
  return changeEvent(id, async (event) => {
    const photo = findPhoto(event, photoId);
    await writeFile(path.join(eventDir(id), "tracking", `${photo.id}.mind`), writeTracking([entry]));
    photo.quality = trackingQuality(entry);
    photo.tracked = true;
    event.targets = null;
  });
}

export async function saveVideo(id, upload, name) {
  const file = `${randomUUID()}.${await videoExtension(upload.file)}`;
  return changeEvent(id, async (event) => {
    await rename(upload.file, path.join(eventDir(id), "videos", file));
    event.video = { name: String(name || "Video").slice(0, 120), file };
  });
}

// Upgrades events made by the first version, which had no thumbnails and kept
// its files in other places.
export async function upgradeEvents() {
  for (const id of await readdirSafe(DATA_DIR)) {
    if (!ID_PATTERN.test(id)) continue;
    try {
      await withEventLock(id, () => upgradeEvent(id));
    } catch (error) {
      console.warn(`Could not upgrade event ${id}: ${error.message}`);
    }
  }
}

async function upgradeEvent(id) {
  const event = await readEvent(id);
  if (event.version === SCHEMA) return;
  const dir = eventDir(id);
  await makeFolders(id);
  await writeJson(path.join(dir, "meta.v1.json"), event);

  let tracking = [];
  if (event.mindFile) {
    try {
      tracking = readTracking(await readFile(path.join(dir, event.mindFile)));
    } catch {
      tracking = [];
    }
  }
  // The old file held one entry per photo, in the same order.
  const usable = tracking.length === event.photos.length;
  const photos = [];
  for (const [index, photo] of event.photos.entries()) {
    const source = path.join(dir, "photos", photo.file);
    const thumb = `${randomUUID()}.webp`;
    await saveThumb(source, path.join(dir, "photos", thumb));
    if (usable) {
      await writeFile(path.join(dir, "tracking", `${photo.id}.mind`), writeTracking([tracking[index]]));
    }
    photos.push({
      ...photo,
      thumb,
      tracked: usable,
      quality: usable ? trackingQuality(tracking[index]) : "",
    });
  }

  let video = null;
  if (event.video) {
    const file = `${randomUUID()}${path.extname(event.video.file)}`;
    await cp(path.join(dir, event.video.file), path.join(dir, "videos", file));
    video = { name: event.video.name, file };
  }
  await saveEvent({
    version: SCHEMA,
    id,
    name: event.name,
    message: "",
    createdAt: event.createdAt,
    live: true,
    photos,
    video,
    targets: null,
  });
  // The originals now live in the new folders.
  for (const name of ["event.json", "targets.mind", "video.mp4", "video.webm", "eighthwall"]) {
    await rm(path.join(dir, name), { recursive: true, force: true });
  }
  console.log(`Upgraded event "${event.name}".`);
}
