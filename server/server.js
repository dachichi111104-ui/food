const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const app = require("./app");
const connectDB = require("./config/db");
const { cancelExpiredUnpaidOrders } = require("./services/order.service");
const emailService = require("./services/email.service");

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  // Run 24h payment timeout check on startup and then every 15 minutes
  cancelExpiredUnpaidOrders().catch((err) =>
    console.error("[OrderTimeout] Initial check error:", err.message)
  );
  setInterval(() => {
    cancelExpiredUnpaidOrders().catch((err) =>
      console.error("[OrderTimeout] Interval check error:", err.message)
    );
  }, 15 * 60 * 1000);

  app.listen(PORT, () => {
    console.log(`[Server] Running on http://localhost:${PORT}`);
  });

  // Kiểm tra đăng nhập máy chủ mail (kết quả xem ở /api/health)
  emailService.checkMail().then((ok) => console.log(`[EmailService] Ready: ${ok}`));
};

startServer();