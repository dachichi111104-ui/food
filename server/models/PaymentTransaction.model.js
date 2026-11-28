const mongoose = require("mongoose");

const paymentTransactionSchema = new mongoose.Schema(
  {
    order_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    method: {
      type: String,
      enum: ["VNPAY"],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["PENDING", "SUCCESS", "FAILED"],
      default: "PENDING",
      required: true,
    },
    gateway_transaction_ref: {
      type: String,
      required: true,
      unique: true,
    },
    raw_response: { type: mongoose.Schema.Types.Mixed }, // lưu payload gốc từ gateway để debug
    // Thông tin VNPay cần khi gọi API hoàn tiền
    vnp_create_date: { type: String },
    vnp_transaction_no: { type: String },
    refund: {
      status: { type: String, enum: ["PENDING", "SUCCESS", "FAILED"] },
      request_id: { type: String },
      response_code: { type: String },
      message: { type: String },
      requested_by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      requested_at: { type: Date },
    },
  },
  { timestamps: true }
);

paymentTransactionSchema.index({ order_id: 1 });

module.exports = mongoose.model("PaymentTransaction", paymentTransactionSchema);