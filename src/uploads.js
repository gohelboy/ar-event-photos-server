import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DATA_DIR } from "./config.js";
import { httpError } from "./errors.js";

export const INCOMING_DIR = path.join(DATA_DIR, ".incoming");

const PART_ID = /^[a-f0-9-]{36}$/;
const ABANDONED_MS = 6 * 60 * 60 * 1000;

const sizeOf = (file) => stat(file).then(({ size }) => size, () => 0);

async function removeAbandoned() {
  for (const name of await readdir(INCOMING_DIR)) {
    const file = path.join(INCOMING_DIR, name);
    const info = await stat(file).catch(() => null);
    if (info && Date.now() - info.mtimeMs > ABANDONED_MS) await rm(file, { force: true });
  }
}

// Large files come in parts, because the site's proxy drops slow requests. Each
// part says where it starts, so one that is sent again after a lost answer is
// not added twice. Returns null until the whole file is here.
async function receivePart(req, limit, label) {
  const { part, offset, total } = req.query;
  const [start, length] = [Number(offset), Number(total)];
  if (!PART_ID.test(part) || !Number.isInteger(start) || start < 0 || !Number.isInteger(length) || length < 1) {
    throw httpError(400, "The upload was interrupted. Try again.");
  }
  if (length > limit) throw tooLarge(limit, label);
  const { file, size } = await receiveBody(req, limit, label);
  const whole = path.join(INCOMING_DIR, `${part}.part`);
  try {
    const have = await sizeOf(whole);
    if (start === 0) await removeAbandoned();
    if (start > have || start + size > length) throw httpError(400, "The upload was interrupted. Try again.");
    await pipeline(createReadStream(file), createWriteStream(whole, { flags: have ? "r+" : "w", start }));
  } finally {
    await rm(file, { force: true });
  }
  return (await sizeOf(whole)) === length ? { file: whole, size: length } : null;
}

export const receiveUpload = (req, limit, label) =>
  (req.query.part === undefined ? receiveBody : receivePart)(req, limit, label);

const tooLarge = (limit, label) =>
  httpError(413, `${label} is too large. The limit is ${Math.round(limit / 1024 / 1024)} MB.`);

// Streams to disk, so a large video never sits in memory.
async function receiveBody(req, limit, label) {
  if (Number(req.headers["content-length"]) > limit) throw tooLarge(limit, label);

  await mkdir(INCOMING_DIR, { recursive: true });
  const file = path.join(INCOMING_DIR, randomUUID());
  let size = 0;
  const counter = new Transform({
    transform(chunk, _encoding, done) {
      size += chunk.length;
      done(size > limit ? tooLarge(limit, label) : null, chunk);
    },
  });
  try {
    await pipeline(req, counter, createWriteStream(file));
    if (!size) throw httpError(400, "The file is empty.");
  } catch (error) {
    await rm(file, { force: true });
    if (error.status) throw error;
    throw httpError(400, "The upload was interrupted. Try again.");
  }
  return { file, size };
}

// Trusts the file's contents rather than its name.
export async function videoExtension(file) {
  const handle = await open(file);
  try {
    const { buffer } = await handle.read(Buffer.alloc(12), 0, 12, 0);
    if (buffer.toString("latin1", 4, 8) === "ftyp") return "mp4";
    if (buffer.readUInt32BE(0) === 0x1a45dfa3) return "webm";
  } finally {
    await handle.close();
  }
  throw httpError(400, "The video must be an MP4, MOV, or WebM file.");
}
