import os from "node:os";
import { Router } from "express";
import { isSecureRequest } from "../auth.js";

function listLanUrls(port, https) {
  const urls = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== "IPv4" || address.internal) continue;
      if (address.address.startsWith("169.254.")) continue;
      urls.push({
        name,
        url: `${https ? "https" : "http"}://${address.address}:${port}`,
        wifi: /wi-?fi/i.test(name),
      });
    }
  }

  return urls
    .sort((left, right) => Number(right.wifi) - Number(left.wifi))
    .map((entry) => entry.url);
}

export function createHostRouter({ https, publicPort, publicHttps }) {
  const router = Router();

  router.get("/", (req, res) => {
    const secure = publicHttps ?? isSecureRequest(req, https);
    const port = publicPort || req.socket.localPort;
    res.json({ https: secure, urls: listLanUrls(port, secure) });
  });

  return router;
}
