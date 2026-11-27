const { Router } = require("express");
const { processManual, processDynamic, sendEmails } = require("../controllers/workflow.controller");

const router = Router();
router.post("/manual", processManual);
router.post("/process", processDynamic);
router.post("/send-emails", sendEmails);

module.exports = router;
