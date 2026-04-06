const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const { reclaimOwnership } = require("../controllers/ownershipController");

router.post("/reclaim", authMiddleware, reclaimOwnership);

module.exports = router;
