// An error whose message is safe to show to the person using the app.
export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function notFound(req, res) {
  if (req.path.startsWith("/api/")) {
    res.status(404).json({ error: "Not found." });
    return;
  }
  res.status(404).send("Not found");
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error?.type === "entity.too.large") {
    res.status(413).json({ error: "File too large." });
    return;
  }

  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    res.status(400).json({ error: "Invalid JSON." });
    return;
  }

  const status = Number(error?.status) || 500;
  if (status >= 500) console.error(error);

  // Details of unexpected failures stay in the log.
  const message =
    status >= 500 ? "Something went wrong. Try again." : error?.message || "Request failed.";
  if (req.path.startsWith("/api/")) {
    res.status(status).json({ error: message });
    return;
  }

  res.status(status).send(status >= 500 ? "Server error" : message);
}
