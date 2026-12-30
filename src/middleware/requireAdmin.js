import { hasSession } from "../auth.js";

export function requireAdmin(req, res, next) {
  if (hasSession(req)) {
    next();
    return;
  }
  res.status(401).json({ error: "Sign in required." });
}
