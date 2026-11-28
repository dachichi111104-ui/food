const mongoose = require("mongoose");

/** Cấu hình do hệ thống tự sinh (vd. cặp khoá VAPID cho thông báo đẩy) */
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Setting", settingSchema);
