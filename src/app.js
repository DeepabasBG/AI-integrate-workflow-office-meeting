const path = require("path");
const express = require("express");
const requestLogger = require("./middleware/requestLogger");
const errorHandler = require("./middleware/errorHandler");
const apiRoutes = require("./routes");

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(requestLogger);
app.use(express.static(path.join(__dirname, "..", "public")));
app.use("/api", apiRoutes);
app.use("/api", (req, res) => res.status(404).json({ error: "API route not found." }));
app.use(errorHandler);

module.exports = app;
