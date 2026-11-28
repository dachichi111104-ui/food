const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const helmet = require("helmet");

const healthRoute = require("./routes/health.route");
const authRoute = require("./routes/auth.route");
const shopRoute = require("./routes/shop.route");
const categoryRoute = require("./routes/category.route");
const productRoute = require("./routes/product.route");
const errorHandler = require("./middlewares/errorHandler.middleware");
const cartRoute = require("./routes/cart.route");
const orderRoute = require("./routes/order.route");
const paymentRoute = require("./routes/payment.route");
const shopOrderRoute = require("./routes/shopOrder.route");
const shipmentRoute = require("./routes/shipment.route");
const adminRoute = require("./routes/admin.route");
const reportRoute = require("./routes/report.route");
const reviewRoute = require("./routes/review.route");
const addressRoute = require("./routes/address.route");
const favoriteRoute = require("./routes/favorite.route");
const bannerRoute = require("./routes/banner.route");
const voucherRoute = require("./routes/voucher.route");
const chatbotRoute = require("./routes/chatbot.route");
const messageRoute = require("./routes/message.route");
const { events: eventRoute, notificationRouter, pushRouter } = require("./routes/realtime.route");

const app = express();

// Chạy sau reverse proxy (Render/Vercel): lấy đúng IP khách cho giới hạn tần suất
app.set("trust proxy", 1);

// Security HTTP headers
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  })
);
// Khiếu nại có kèm ảnh minh chứng (base64) nên cần giới hạn body lớn hơn
app.use("/api/reports", express.json({ limit: "8mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));

// Routes
app.use("/api/health", healthRoute);
app.use("/api/auth", authRoute);
app.use("/api/shops", shopRoute);
app.use("/api/categories", categoryRoute);
app.use("/api/products", productRoute);
app.use("/api/cart", cartRoute);
app.use("/api/orders", orderRoute);
app.use("/api/payments", paymentRoute);
app.use("/api/shop-orders", shopOrderRoute);
app.use("/api/shipments", shipmentRoute);
app.use("/api/admin", adminRoute);
app.use("/api/reports", reportRoute);
app.use("/api/reviews", reviewRoute);
app.use("/api/addresses", addressRoute);
app.use("/api/favorites", favoriteRoute);
app.use("/api/banners", bannerRoute);
app.use("/api/vouchers", voucherRoute);
app.use("/api/chatbot", chatbotRoute);
app.use("/api/messages", messageRoute);
app.use("/api/events", eventRoute);
app.use("/api/notifications", notificationRouter);
app.use("/api/push", pushRouter);

app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

app.use(errorHandler);

module.exports = app;