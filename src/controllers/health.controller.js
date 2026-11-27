const config = require("../config");
const logger = require("../utils/logger");
const { isRealSmtpConfigured } = require("../services/emailDispatcher");
const { listRecords } = require("../services/history.service");

function getHealth(req, res) {
  const status = {
    ok: true,
    configured: config.cohere.isConfigured,
    smtpConfigured: isRealSmtpConfigured(),
    timestamp: new Date().toISOString()
  };
  logger.info("Health check evaluated", { cohereConfigured: status.configured, smtpConfigured: status.smtpConfigured });
  res.json(status);
}

function getHistory(req, res) {
  const items = listRecords();
  logger.info("Workflow history requested", { count: items.length });
  res.json({ items });
}

module.exports = { getHealth, getHistory };
