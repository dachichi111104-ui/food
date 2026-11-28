const mongoose = require("mongoose");
const { Order, ShopOrder, OrderItem, PaymentTransaction, Shipment } = require("../models");
const vnpayService = require("./vnpay.service");
const inventoryService = require("./inventory.service");
const ApiError = require("../utils/ApiError");
const orderEvents = require("./orderEvents.service");

const createPayment = async (userId, orderId, ipAddr) => {
  const order = await Order.findOne({ _id: orderId, user_id: userId });
  if (!order) {
    throw new ApiError(404, "Order not found");
  }
  if (order.status !== "PENDING_PAYMENT") {
    throw new ApiError(400, "Order is not pending payment");
  }

  // txnRef phải unique - dùng orderId + timestamp để tránh trùng nếu Buyer bấm thanh toán lại
  const txnRef = `${order._id}_${Date.now()}`;

  const createDate = vnpayService.vnpayDate();
  // Tạo URL trước: nếu cổng chưa cấu hình thì không để lại giao dịch rác
  const paymentUrl = vnpayService.buildPaymentUrl({
    orderId: order._id.toString(),
    amount: order.total_amount,
    txnRef,
    ipAddr: ipAddr || "127.0.0.1",
    createDate,
  });

  await PaymentTransaction.create({
    order_id: order._id,
    method: "VNPAY",
    amount: order.total_amount,
    status: "PENDING",
    gateway_transaction_ref: txnRef,
    vnp_create_date: createDate,
  });

  return { paymentUrl };
};

/**
 * Xử lý khi VNPay redirect Buyer về return URL.
 * Idempotent: nếu PaymentTransaction đã SUCCESS/FAILED rồi thì không xử lý lại.
 */
const handleReturn = async (query) => {
  const isValidSignature = vnpayService.verifyReturnUrl(query);
  if (!isValidSignature) {
    throw new ApiError(400, "Invalid signature");
  }

  const txnRef = query.vnp_TxnRef;
  const responseCode = query.vnp_ResponseCode;

  let transaction = await PaymentTransaction.findOne({ gateway_transaction_ref: txnRef });
  if (!transaction && txnRef) {
    const orderIdCandidate = txnRef.split("_")[0];
    if (mongoose.Types.ObjectId.isValid(orderIdCandidate)) {
      transaction = await PaymentTransaction.findOne({ order_id: orderIdCandidate }).sort({ createdAt: -1 });
    }
  }

  if (!transaction && txnRef) {
    const orderIdCandidate = txnRef.split("_")[0];
    if (mongoose.Types.ObjectId.isValid(orderIdCandidate)) {
      const existingOrder = await Order.findById(orderIdCandidate);
      if (existingOrder) {
        transaction = await PaymentTransaction.create({
          order_id: existingOrder._id,
          method: "VNPAY",
          amount: existingOrder.total_amount,
          status: "PENDING",
          gateway_transaction_ref: txnRef,
        });
      }
    }
  }

  if (!transaction) {
    throw new ApiError(404, "Transaction not found");
  }

  // Idempotency guard: đã xử lý rồi thì trả kết quả cũ, không làm lại
  if (transaction.status !== "PENDING") {
    return {
      status: transaction.status,
      order_id: transaction.order_id,
    };
  }

  const order = await Order.findById(transaction.order_id);
  if (!order) {
    throw new ApiError(404, "Order not found");
  }
  if (query.vnp_TransactionNo) {
    transaction.vnp_transaction_no = String(query.vnp_TransactionNo);
  }

  // Số tiền VNPay báo về phải khớp số tiền của giao dịch
  if (responseCode === "00" && Number(query.vnp_Amount) !== Math.round(transaction.amount * 100)) {
    transaction.status = "FAILED";
    transaction.raw_response = query;
    await transaction.save();
    return { status: "FAILED", order_id: order._id };
  }

  // Đơn đã bị hủy/hết hạn trong lúc khách thanh toán: không "sống lại" đơn và không trừ kho lần nữa,
  // chuyển vào hàng chờ hoàn tiền cho Admin xử lý.
  if (order.status !== "PENDING_PAYMENT") {
    transaction.status = responseCode === "00" ? "SUCCESS" : "FAILED";
    transaction.raw_response = query;
    await transaction.save();
    if (responseCode === "00" && order.status === "CANCELLED") {
      await ShopOrder.updateMany(
        { order_id: order._id, status: "CANCELLED" },
        { status: "REFUNDING", payment_status: "PAID" }
      );
      await Order.updateOne({ _id: order._id }, { payment_status: "PAID" });
    }
    return { status: "FAILED", order_id: order._id };
  }

  if (responseCode === "00") {
    // THÀNH CÔNG
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        // Chỉ chuyển PAID nếu đơn vẫn đang chờ thanh toán (tránh đụng với thao tác hủy)
        const paidOrder = await Order.findOneAndUpdate(
          { _id: order._id, status: "PENDING_PAYMENT" },
          { status: "PAID", payment_status: "PAID" },
          { new: true, session }
        );
        if (!paidOrder) {
          throw new ApiError(409, "Đơn hàng vừa được cập nhật, vui lòng kiểm tra lại");
        }

        await PaymentTransaction.updateOne(
          { _id: transaction._id },
          { status: "SUCCESS", raw_response: query, vnp_transaction_no: transaction.vnp_transaction_no },
          { session }
        );

        const shopOrders = await ShopOrder.find({ order_id: order._id }).session(session);
        const shopOrderIds = shopOrders.map((so) => so._id);
        const items = await OrderItem.find({ shop_order_id: { $in: shopOrderIds } }).session(
          session
        );

        // Commit tồn kho thật (trừ stock, giảm reserved_quantity)
        for (const item of items) {
          await inventoryService.commitStock(item.variant_id, item.quantity, session);
        }

        // ShopOrder chuyển từ PENDING_PAYMENT -> CONFIRMED và payment_status: PAID
        await ShopOrder.updateMany(
          { order_id: order._id },
          { status: "CONFIRMED", payment_status: "PAID" },
          { session }
        );

        // Tạo Shipment ngay cho các ShopOrder để Shipper nhìn thấy và nhận đơn giao ngay
        for (const so of shopOrders) {
          const existingShipment = await Shipment.findOne({ shop_order_id: so._id }).session(session);
          if (!existingShipment) {
            await Shipment.create(
              [
                {
                  shop_order_id: so._id,
                  status: "UNASSIGNED",
                },
              ],
              { session }
            );
          }
        }
      });
    } finally {
      await session.endSession();
    }

    const paid = await ShopOrder.find({ order_id: order._id }, { _id: 1 });
    paid.forEach((so) => orderEvents.emit(so._id, "paid"));

    return { status: "SUCCESS", order_id: order._id };
  } else {
    // THẤT BẠI HOẶC KHÁCH BẤM HỦY TRÊN CỔNG VNPAY
    // Ghi nhận transaction này FAILED, NHƯNG giữ order ở PENDING_PAYMENT để Buyer có thể bấm "Thanh toán lại".
    // Khách có thể chủ động hủy đơn nếu muốn, hoặc hệ thống tự động hủy sau khi hết hạn.
    transaction.status = "FAILED";
    transaction.raw_response = query;
    await transaction.save();

    return { status: "FAILED", order_id: order._id };
  }
};

module.exports = { createPayment, handleReturn };