const mongoose = require("mongoose");

const shipmentSchema = new mongoose.Schema(
  {
    shop_order_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ShopOrder",
      required: true,
      unique: true,
    },
    shipper_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    status: {
      type: String,
      enum: ["UNASSIGNED", "ASSIGNED", "HANDED_TO_SHIPPER", "DELIVERED", "CANCELLED"],
      default: "UNASSIGNED",
      required: true,
    },
    // Vị trí GPS gần nhất do tài xế gửi lên khi đang giao
    location: {
      lat: { type: Number },
      lng: { type: Number },
      updated_at: { type: Date },
    },
  },
  { timestamps: true }
);

shipmentSchema.index({ shipper_id: 1 });

module.exports = mongoose.model("Shipment", shipmentSchema);