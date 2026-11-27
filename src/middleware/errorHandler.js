const logger = require("../utils/logger");

// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(err, req, res, next) {
  const status = err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
  logger.error("Request failed", { path: req.originalUrl, status, message: err.message, stack: err.stack });
  res.status(status).json({ error: err.message || "Unexpected server error." });
};
