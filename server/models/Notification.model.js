const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    url: { type: String, default: "/" },
    read_at: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ user_id: 1, createdAt: -1 });
// Tự xoá thông báo cũ sau 30 ngày
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model("Notification", notificationSchema);
