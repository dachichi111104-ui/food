/**
 * Chuyển ảnh khiếu nại cũ (base64 trong MongoDB) sang Cloudinary.
 * Chạy:  node scripts/migrateReportImages.js          (chỉ đếm)
 *        node scripts/migrateReportImages.js --apply  (tải lên và thay bằng đường dẫn)
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const { Report } = require("../models");
const { storeImage } = require("../utils/imageStore");

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const reports = await Report.find({ images: { $regex: /^data:/ } });
  const total = reports.reduce((n, r) => n + r.images.filter((i) => i.startsWith("data:")).length, 0);
  console.log(`${reports.length} khiếu nại còn ${total} ảnh lưu trong MongoDB.`);

  if (process.argv.includes("--apply")) {
    for (const report of reports) {
      // Chỉ thay dữ liệu sau khi mọi ảnh của khiếu nại đã tải lên thành công
      const urls = await Promise.all(report.images.map((image) => storeImage(image)));
      await Report.updateOne({ _id: report._id }, { images: urls });
    }
    console.log("Đã chuyển xong.");
  }
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error("Lỗi:", err.message);
  await mongoose.disconnect();
  process.exit(1);
});
