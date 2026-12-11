const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();

// Giới hạn tần suất cho các API nhạy cảm: tối đa 10 yêu cầu / IP / 15 phút
const limiterOptions = {
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Bạn thao tác quá nhiều lần. Vui lòng thử lại sau 15 phút." },
};
const authLimiter = rateLimit(limiterOptions);
// Đăng nhập: chỉ đếm các lần SAI, đăng nhập đúng không bị khoá
const loginLimiter = rateLimit({ ...limiterOptions, skipSuccessfulRequests: true });

// Dùng thử: cho phép nhiều lượt hơn đăng nhập thường vì nhà tuyển dụng có thể thử cả 3 vai trò
const demoLimiter = rateLimit({ ...limiterOptions, max: 60 });

const authController = require("../controllers/auth.controller");
const authenticate = require("../middlewares/auth.middleware");
const upload = require("../middlewares/upload.middleware");
const {
  registerRules,
  loginRules,
  forgotPasswordRules,
  resetPasswordRules,
  googleAuthRules,
} = require("../validators/auth.validator");

router.post("/register", authLimiter, registerRules, authController.register);
router.post("/login", loginLimiter, loginRules, authController.login);
router.get("/demo-status", authController.demoStatus);
router.post("/demo-login", demoLimiter, authController.loginDemo);
router.get("/verify-email/:token", authController.verifyEmail);
router.post("/verify-email", authController.verifyEmail);
router.post("/forgot-password", authLimiter, forgotPasswordRules, authController.forgotPassword);
router.post("/reset-password", resetPasswordRules, authController.resetPassword);
router.post("/google", googleAuthRules, authController.googleLogin);

router.get("/me", authenticate, authController.getMe);
router.patch("/me", authenticate, upload.single("avatar"), authController.updateProfile);
router.post("/change-password", authenticate, authController.changePassword);

module.exports = router;