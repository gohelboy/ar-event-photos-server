import { Router } from "express";
import express from "express";
import {
  clearLoginFailures,
  clearSessionCookie,
  createSession,
  destroySession,
  hasSession,
  isSecureRequest,
  loginAllowed,
  passwordMatches,
  recordLoginFailure,
  sessionCookie,
  SESSION_MS,
} from "../auth.js";

export function createAdminRouter({ https, password, publicHttps }) {
  const router = Router();

  function cookieSecure(req) {
    return publicHttps ?? isSecureRequest(req, https);
  }

  router.post("/login", express.json({ limit: 2_000 }), (req, res) => {
    if (!loginAllowed(req)) {
      res.status(429).json({ error: "Too many sign-in attempts. Try again later." });
      return;
    }

    if (!passwordMatches(req.body?.password || "", password)) {
      recordLoginFailure(req);
      res.status(401).json({ error: "Wrong password." });
      return;
    }

    clearLoginFailures(req);
    const token = createSession();
    res.setHeader(
      "Set-Cookie",
      sessionCookie(token, {
        secure: cookieSecure(req),
        maxAgeSec: Math.floor(SESSION_MS / 1000),
      }),
    );
    res.json({ ok: true });
  });

  router.post("/logout", (req, res) => {
    destroySession(req);
    res.setHeader("Set-Cookie", clearSessionCookie({ secure: cookieSecure(req) }));
    res.json({ ok: true });
  });

  router.get("/session", (req, res) => {
    if (!hasSession(req)) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
