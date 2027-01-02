import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdir, rm } from "node:fs/promises";
import { createApp } from "./app.js";
import { loadSessions } from "./auth.js";
import { adminPassword, DATA_DIR, loadEnv, serverPort } from "./config.js";
import { upgradeEvents } from "./events/store.js";
import { loadHttpsOptions } from "./https.js";
import { INCOMING_DIR } from "./uploads.js";

loadEnv();

const httpsEnabled =
  process.argv.includes("--https") || process.env.HTTPS === "true";
const port = serverPort();
const password = adminPassword();

await mkdir(DATA_DIR, { recursive: true });
// Left over from uploads that were cut off by a restart.
await rm(INCOMING_DIR, { recursive: true, force: true });
await upgradeEvents();
loadSessions(password);

const publicPort = Number(process.env.PUBLIC_PORT || 0) || 5173;
// Left undefined when unknown, so each request is checked for HTTPS instead.
const publicHttps =
  process.env.PUBLIC_HTTPS == null || process.env.PUBLIC_HTTPS === ""
    ? httpsEnabled || undefined
    : process.env.PUBLIC_HTTPS === "true";

const app = createApp({
  https: httpsEnabled,
  password,
  publicPort: publicPort || port,
  publicHttps,
});

const server = httpsEnabled
  ? createHttpsServer(loadHttpsOptions(), app)
  : createHttpServer(app);

server.listen(port, "0.0.0.0", () => {
  const scheme = httpsEnabled ? "https" : "http";
  console.log(`Photu server on ${scheme}://localhost:${port}`);
});
