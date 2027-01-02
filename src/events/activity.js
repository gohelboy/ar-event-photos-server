import { readFile } from "node:fs/promises";
import path from "node:path";
import { httpError } from "../errors.js";
import { eventDir, getEvent, withEventLock, writeJson } from "./store.js";

// Counts only. Nothing that identifies a guest is stored.
const statsFile = (id) => path.join(eventDir(id), "activity.json");

export async function getActivity(id) {
  await getEvent(id);
  try {
    return JSON.parse(await readFile(statsFile(id), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { visit: 0, scan: 0, watch: 0 };
  }
}

export function recordActivity(id, type) {
  return withEventLock(id, async () => {
    const counts = await getActivity(id);
    if (!Object.hasOwn(counts, type)) throw httpError(400, "Unknown activity.");
    counts[type] += 1;
    await writeJson(statsFile(id), counts);
  });
}
