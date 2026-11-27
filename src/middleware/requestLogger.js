const logger = require("../utils/logger");

module.exports = function requestLogger(req, res, next) {
  if (!req.originalUrl.startsWith("/api")) return next();

  const startMs = Date.now();
  logger.info("API request received", { method: req.method, path: req.originalUrl });

  res.on("finish", () => {
    const payload = {
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Date.now() - startMs
    };
    if (res.statusCode >= 500) logger.error("API response server error", payload);
    else if (res.statusCode >= 400) logger.warn("API response client error", payload);
    else logger.info("API response completed", payload);
  });

  next();
};
