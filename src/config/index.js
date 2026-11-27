require("dotenv").config();

const PLACEHOLDER_KEYS = ["your_api_key_here", "your_cohere_api_key_here"];
const cohereKey = process.env.COHERE_API_KEY || "";

const config = {
  port: Number(process.env.PORT) || 3000,
  maxNotesLength: 15000,
  maxHistoryItems: 15,
  cohere: {
    apiKey: cohereKey,
    model: process.env.COHERE_MODEL || "command-a-03-2025",
    isConfigured: Boolean(cohereKey) && !PLACEHOLDER_KEYS.includes(cohereKey)
  },
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
    user: (process.env.SMTP_USER || "").trim(),
    pass: (process.env.SMTP_PASS || "").trim(),
    from: process.env.SMTP_FROM
  }
};

config.smtp.isConfigured = Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);

module.exports = config;
