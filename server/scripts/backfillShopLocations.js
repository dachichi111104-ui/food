/**
 * Bổ sung toạ độ bản đồ cho các quán mẫu CHƯA có vị trí. Không xoá, không ghi đè dữ liệu khác.
 * Chạy:  node scripts/backfillShopLocations.js
 * Quán do người bán tự tạo: chủ quán ghim vị trí tại trang "Shop của tôi".
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const { Shop } = require("../models");
const locations = require("./demoShopLocations");

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  let updated = 0;
  for (const [name, coords] of Object.entries(locations)) {
    const res = await Shop.updateMany({ name, latitude: null }, coords);
    updated += res.modifiedCount;
  }
  const missing = await Shop.countDocuments({ latitude: null });
  console.log(`Đã bổ sung toạ độ cho ${updated} quán. Còn ${missing} quán chưa có vị trí.`);
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error("Lỗi:", err.message);
  await mongoose.disconnect();
  process.exit(1);
});
