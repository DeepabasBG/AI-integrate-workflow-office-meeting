const { Router } = require("express");
const healthRoutes = require("./health.routes");
const workflowRoutes = require("./workflow.routes");

const router = Router();
router.use(healthRoutes);
router.use("/workflow", workflowRoutes);

module.exports = router;
