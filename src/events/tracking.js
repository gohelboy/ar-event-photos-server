import { decode, encode } from "@msgpack/msgpack";
import { httpError } from "../errors.js";

// MindAR stores tracking as { v: 2, dataList: [one entry per photo] }.
const VERSION = 2;

export function readTracking(bytes) {
  let content;
  try {
    content = decode(bytes);
  } catch {
    throw httpError(400, "The tracking file is invalid.");
  }
  const valid =
    content?.v === VERSION &&
    Array.isArray(content.dataList) &&
    content.dataList.length > 0 &&
    content.dataList.every(
      (entry) =>
        entry?.targetImage?.width > 0 &&
        entry.targetImage.height > 0 &&
        Array.isArray(entry.trackingData) &&
        Array.isArray(entry.matchingData),
    );
  if (!valid) throw httpError(400, "The tracking file is invalid.");
  return content.dataList;
}

// 32-bit numbers are precise enough here and halve what guests download.
export function writeTracking(dataList) {
  return Buffer.from(encode({ v: VERSION, dataList }, { forceFloat32: true }));
}

// How easily a phone will recognise the photo, judged by how many distinct
// details it has and how well they spread across the picture.
export function trackingQuality(entry) {
  const details = entry.matchingData[0]
    ? [...entry.matchingData[0].maximaPoints, ...entry.matchingData[0].minimaPoints]
    : [];
  const { width = 1, height = 1 } = entry.matchingData[0] || {};
  const cells = new Set(
    details.map(
      (point) =>
        Math.min(3, Math.floor((point.x / width) * 4)) * 4 +
        Math.min(3, Math.floor((point.y / height) * 4)),
    ),
  );
  const followed = entry.trackingData.at(-1)?.points?.length || 0;
  if (followed < 5 || details.length < 40 || cells.size < 4) return "poor";
  if (followed < 10 || details.length < 110 || cells.size < 8) return "fair";
  return "good";
}
