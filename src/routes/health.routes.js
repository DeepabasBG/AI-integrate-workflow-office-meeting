const { Router } = require("express");
const { getHealth, getHistory } = require("../controllers/health.controller");

const router = Router();
router.get("/health", getHealth);
router.get("/workflow/history", getHistory);

module.exports = router;
