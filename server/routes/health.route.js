const express = require("express");
const router = express.Router();
const vnpayService = require("../services/vnpay.service");
const emailService = require("../services/email.service");

router.get("/", (req, res) => {
  res.status(200).json({
    status: "ok",
    message: "Food delivery API is running",
    timestamp: new Date().toISOString(),
    // Cấu hình không bí mật, dùng để kiểm tra sau khi deploy
    config: {
      client_url: process.env.CLIENT_URL || null,
      vnpay_return_url: vnpayService.getReturnUrl(),
      vnpay_configured: vnpayService.isConfigured(),
      ...emailService.status(),
    },
  });
});

module.exports = router;
