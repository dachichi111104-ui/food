/**
 * Đóng (huỷ) một đơn hàng - dùng chung cho Người mua huỷ, Quán huỷ và tự huỷ khi quá hạn.
 * Phải được gọi bên trong 1 transaction.
 */
const { Order, ShopOrder, OrderItem, Shipment, Voucher, ProductVariant } = require("../models");
const inventoryService = require("./inventory.service");
const ApiError = require("../utils/ApiError");

const closeOrder = async (orderId, { session, allowedStatuses, reason, blockedMessage }) => {
  // Cập nhật có điều kiện: nếu 2 yêu cầu huỷ chạy cùng lúc thì chỉ 1 yêu cầu thành công
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: { $ne: "CANCELLED" } },
    { status: "CANCELLED" },
    { new: true, session }
  );
  if (!order) {
    throw new ApiError(400, "Đơn hàng này đã bị hủy trước đó");
  }

  const shopOrders = await ShopOrder.find({ order_id: order._id }).session(session);
  const open = shopOrders.filter((so) => so.status !== "CANCELLED");
  if (open.some((so) => !allowedStatuses.includes(so.status))) {
    throw new ApiError(400, blockedMessage || "Không thể hủy đơn ở trạng thái hiện tại");
  }

  for (const shopOrder of open) {
    const method = shopOrder.payment_method || order.payment_method;
    const paid = shopOrder.payment_status === "PAID" || order.payment_status === "PAID";
    // Đã trừ kho thật (COD hoặc đã thanh toán online) -> cộng lại stock;
    // đơn online chưa thanh toán chỉ mới giữ chỗ -> giải phóng reserved_quantity
    const stockCommitted = method === "COD" || paid;

    const items = await OrderItem.find({ shop_order_id: shopOrder._id }).session(session);
    for (const item of items) {
      if (stockCommitted) {
        await ProductVariant.findOneAndUpdate(
          { _id: item.variant_id },
          { $inc: { stock: item.quantity } },
          { session }
        );
      } else {
        await inventoryService.releaseStock(item.variant_id, item.quantity, session);
      }
    }

    // Khách đã trả tiền online -> đưa vào hàng chờ Admin hoàn tiền
    shopOrder.status = method === "VNPAY" && paid ? "REFUNDING" : "CANCELLED";
    if (reason) shopOrder.cancel_reason = reason;
    await shopOrder.save({ session });

    // Gỡ đơn khỏi danh sách của Shipper
    await Shipment.updateMany({ shop_order_id: shopOrder._id }, { status: "CANCELLED" }, { session });
  }

  if (order.voucher_id) {
    await Voucher.updateOne(
      { _id: order.voucher_id, used_count: { $gt: 0 } },
      { $inc: { used_count: -1 } },
      { session }
    );
  }

  return order;
};

module.exports = { closeOrder };
