const config = require("./config");
const app = require("./app");
const logger = require("./utils/logger");

app.listen(config.port, () => {
  logger.info("Server started", { url: `http://localhost:${config.port}` });
});

process.on("unhandledRejection", (reason) => logger.error("Unhandled promise rejection", { reason: String(reason) }));
process.on("uncaughtException", (err) => logger.error("Uncaught exception", { message: err.message, stack: err.stack }));
