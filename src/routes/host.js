import { Router } from "express";
import { isSecureRequest } from "../auth.js";
import { listLanUrls } from "../lan.js";

export function createHostRouter({ https, publicPort, publicHttps }) {
  const router = Router();

  router.get("/", (req, res) => {
    const secure = publicHttps ?? isSecureRequest(req, https);
    const port = publicPort || req.socket.localPort;
    res.json({ https: secure, urls: listLanUrls(port, secure) });
  });

  return router;
}
