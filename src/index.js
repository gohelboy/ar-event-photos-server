import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdir } from "node:fs/promises";
import { createApp } from "./app.js";
import { adminPassword, DATA_DIR, loadEnv, serverPort } from "./config.js";
import { loadHttpsOptions } from "./https.js";

loadEnv();

const httpsEnabled =
  process.argv.includes("--https") || process.env.HTTPS === "true";
const port = serverPort();
const password = adminPassword();

await mkdir(DATA_DIR, { recursive: true });

const publicPort = Number(process.env.PUBLIC_PORT || 0) || 5173;
const publicHttps =
  process.env.PUBLIC_HTTPS == null || process.env.PUBLIC_HTTPS === ""
    ? httpsEnabled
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
  console.log(`AR Photo Magnet server on ${scheme}://localhost:${port}`);
});
