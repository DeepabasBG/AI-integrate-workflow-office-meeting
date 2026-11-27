/**
 * Console-only logger (no file output, no environment variables).
 */
function write(level, message, meta) {
  const prefix = `[${new Date().toISOString()}] [${level}] ${message}`;
  const hasMeta = meta && Object.keys(meta).length > 0;
  const method = level === "ERROR" ? "error" : level === "WARN" ? "warn" : "log";
  if (hasMeta) console[method](prefix, meta);
  else console[method](prefix);
}

module.exports = {
  info: (message, meta) => write("INFO", message, meta),
  warn: (message, meta) => write("WARN", message, meta),
  error: (message, meta) => write("ERROR", message, meta)
};
