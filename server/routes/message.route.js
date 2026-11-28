const express = require("express");
const router = express.Router();
const messageController = require("../controllers/message.controller");
const authMiddleware = require("../middlewares/auth.middleware");
const authorize = require("../middlewares/authorize.middleware");

router.use(authMiddleware);

router.get("/threads", authorize("admin"), messageController.listThreads);
router.get("/unread", messageController.unread);
router.get("/", messageController.listMessages);
router.post("/", messageController.sendMessage);

module.exports = router;
