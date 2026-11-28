const mongoose = require("mongoose");

const addressSchema = new mongoose.Schema(
  {
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    // Nhãn tự do: "Nhà", "Trường", "Công ty" hoặc tên người dùng tự đặt
    label: { type: String, trim: true, maxlength: 40, default: "Nhà" },
    recipient_name: { type: String, required: true, trim: true },
    recipient_phone: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    // Không bắt buộc: nhiều địa phương đã bỏ cấp quận/huyện
    district: { type: String, trim: true, default: "" },
    ward: { type: String, required: true, trim: true },
    street: { type: String, trim: true },
    house_number: { type: String, trim: true },
    full_address: { type: String, required: true, trim: true },
    latitude: { type: Number },
    longitude: { type: Number },
    delivery_note: { type: String, trim: true },
    is_default: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Address", addressSchema);
