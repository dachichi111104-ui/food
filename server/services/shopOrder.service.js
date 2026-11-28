const mongoose = require("mongoose");
const { ShopOrder, OrderItem, Shipment, Shop, Order, User } = require("../models");
const { closeOrder } = require("./orderClosure.service");
const { canTransition } = require("../utils/orderStateMachine");
const ApiError = require("../utils/ApiError");
const orderEvents = require("./orderEvents.service");

/** Một chủ quán có thể sở hữu nhiều quán */
const getShopsOfUser = async (userId) => {
  const shops = await Shop.find({ user_id: userId });
  if (!shops.length) throw new ApiError(404, "Bạn chưa có quán ăn nào");
  return shops;
};

const listMyShopOrders = async (userId, { status, shop_id, page = 1, limit = 200 }) => {
  let shops = await getShopsOfUser(userId);
  if (shop_id) {
    shops = shops.filter((s) => String(s._id) === String(shop_id));
    if (!shops.length) throw new ApiError(404, "Quán ăn không thuộc tài khoản của bạn");
  }

  const filter = { shop_id: { $in: shops.map((s) => s._id) } };
  if (status) filter.status = status;

  const safePage = Math.max(Number(page) || 1, 1);
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 5000);
  const shopOrders = await ShopOrder.find(filter)
    .sort({ createdAt: -1 })
    .skip((safePage - 1) * safeLimit)
    .limit(safeLimit);

  const ids = shopOrders.map((so) => so._id);
  const items = await OrderItem.find({ shop_order_id: { $in: ids } });
  const shipments = await Shipment.find({ shop_order_id: { $in: ids } }).lean();

  // Fetch parent Order documents to populate recipient info & user details
  const orderIds = [...new Set(shopOrders.map((so) => so.order_id.toString()))];
  const parentOrders = await Order.find({ _id: { $in: orderIds } }).lean();
  const userIds = [
    ...parentOrders.map((o) => o.user_id),
    ...shipments.map((s) => s.shipper_id).filter(Boolean),
  ];
  const users = await User.find({ _id: { $in: userIds } }, { name: 1, phone: 1, email: 1 }).lean();

  const orderMap = {};
  parentOrders.forEach((o) => { orderMap[o._id.toString()] = o; });
  const userMap = {};
  users.forEach((u) => { userMap[u._id.toString()] = u; });

  const total = await ShopOrder.countDocuments(filter);

  return {
    shopOrders: shopOrders.map((so) => {
      const parentOrder = orderMap[so.order_id?.toString()] || {};
      const buyerUser = userMap[parentOrder.user_id?.toString()] || {};
      const shipment = shipments.find((s) => String(s.shop_order_id) === String(so._id));
      const shipper = shipment?.shipper_id ? userMap[String(shipment.shipper_id)] : null;
      return {
        ...so.toObject(),
        shop_name: shops.find((s) => String(s._id) === String(so.shop_id))?.name || "",
        items: items.filter((i) => i.shop_order_id.toString() === so._id.toString()),
        recipient_name: so.recipient_name || parentOrder.recipient_name || buyerUser.name || "Khách hàng",
        recipient_phone: so.recipient_phone || parentOrder.recipient_phone || buyerUser.phone || "Chưa có SĐT",
        shipping_address: so.shipping_address || parentOrder.shipping_address || "Chưa cập nhật địa chỉ",
        payment_method: so.payment_method || parentOrder.payment_method || "VNPAY",
        buyer_id: parentOrder.user_id || null,
        shipper: shipper ? { name: shipper.name, phone: shipper.phone } : null,
        shipment_status: shipment?.status || null,
      };
    }),
    total,
    page: safePage,
    limit: safeLimit,
  };
};

const getShopOrderOwned = async (userId, shopOrderId) => {
  const shopOrder = await ShopOrder.findById(shopOrderId);
  const owned = shopOrder && (await Shop.exists({ _id: shopOrder.shop_id, user_id: userId }));
  if (!owned) {
    throw new ApiError(404, "Không tìm thấy đơn hàng thuộc quán của bạn");
  }
  return shopOrder;
};

/** Tạo Shipment (chờ Shipper nhận) nếu đơn chưa có */
const ensureShipment = (shopOrderId) =>
  Shipment.updateOne(
    { shop_order_id: shopOrderId },
    { $setOnInsert: { shop_order_id: shopOrderId, status: "UNASSIGNED" } },
    { upsert: true }
  );

/** Chuyển trạng thái có điều kiện: tránh ghi đè khi đơn vừa bị huỷ ở nơi khác */
const moveStatus = async (shopOrder, nextStatus) => {
  if (!canTransition(shopOrder.status, nextStatus)) {
    throw new ApiError(400, "Không thể thực hiện thao tác ở trạng thái hiện tại của đơn hàng");
  }
  const updated = await ShopOrder.findOneAndUpdate(
    { _id: shopOrder._id, status: shopOrder.status },
    { status: nextStatus },
    { new: true }
  );
  if (!updated) {
    throw new ApiError(409, "Đơn hàng vừa được cập nhật, vui lòng tải lại trang");
  }
  return updated;
};

/**
 * Seller xác nhận đơn: PENDING_PAYMENT -> CONFIRMED
 * (đơn đã PAID mới tạo ShopOrder, nên đây là bước seller chủ động confirm)
 */
const confirmOrder = async (userId, shopOrderId) => {
  const shopOrder = await getShopOrderOwned(userId, shopOrderId);

  // Đơn VNPAY phải thanh toán thành công trước khi cửa hàng được xác nhận
  if (shopOrder.payment_method === "VNPAY" && shopOrder.payment_status !== "PAID") {
    throw new ApiError(400, "Đơn hàng chưa được thanh toán, cửa hàng chưa thể xác nhận");
  }

  const updated = await moveStatus(shopOrder, "CONFIRMED");
  // Tạo Shipment ngay khi Shop xác nhận đơn để Shipper nhìn thấy và nhận đơn ngay
  await ensureShipment(updated._id);
  orderEvents.emit(updated._id, "created");
  return updated;
};

/**
 * Chuyển trạng thái CONFIRMED -> PREPARING
 */
const startPreparing = async (userId, shopOrderId) => {
  const shopOrder = await getShopOrderOwned(userId, shopOrderId);
  const updated = await moveStatus(shopOrder, "PREPARING");
  await ensureShipment(updated._id);
  orderEvents.emit(updated._id, "preparing");
  return updated;
};

/**
 * Quán báo món đã xong: đơn vẫn ở PREPARING, tài xế thấy thông báo đến lấy.
 */
const markReady = async (userId, shopOrderId) => {
  const shopOrder = await getShopOrderOwned(userId, shopOrderId);
  const updated = await ShopOrder.findOneAndUpdate(
    { _id: shopOrder._id, status: "PREPARING" },
    { ready_at: shopOrder.ready_at || new Date() },
    { new: true }
  );
  if (!updated) {
    throw new ApiError(400, "Chỉ báo món xong khi đơn đang được chuẩn bị");
  }
  await ensureShipment(updated._id);
  if (!shopOrder.ready_at) orderEvents.emit(updated._id, "ready");
  return updated;
};

/**
 * Chuyển trạng thái PREPARING -> HANDED_TO_SHIPPER. Chỉ bàn giao được khi đã có tài xế nhận đơn.
 */
const handToShipper = async (userId, shopOrderId) => {
  const shopOrder = await getShopOrderOwned(userId, shopOrderId);
  if (!canTransition(shopOrder.status, "HANDED_TO_SHIPPER")) {
    throw new ApiError(400, "Không thể thực hiện thao tác ở trạng thái hiện tại của đơn hàng");
  }
  const claimed = await Shipment.exists({ shop_order_id: shopOrder._id, status: "ASSIGNED" });
  if (!claimed) {
    throw new ApiError(400, "Chưa có tài xế nhận đơn. Hãy báo \"Món đã xong\" và chờ tài xế.");
  }
  const updated = await moveStatus(shopOrder, "HANDED_TO_SHIPPER");
  if (!updated.ready_at) {
    updated.ready_at = new Date();
    await updated.save();
  }
  orderEvents.emit(updated._id, "handed");
  return updated;
};

/**
 * Seller hủy đơn - chỉ được trước khi bàn giao Shipper.
 * Hoàn kho, hoàn lượt voucher, đóng đơn cha và đưa đơn đã trả tiền online vào hàng chờ hoàn tiền.
 */
const cancelByShop = async (userId, shopOrderId, reason) => {
  const shopOrder = await getShopOrderOwned(userId, shopOrderId);

  if (!canTransition(shopOrder.status, "CANCELLED")) {
    throw new ApiError(400, "Đơn đã bàn giao hoặc đã kết thúc, không thể hủy");
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() =>
      closeOrder(shopOrder.order_id, {
        session,
        allowedStatuses: ["PENDING_PAYMENT", "CONFIRMED", "PREPARING"],
        reason,
      })
    );
  } finally {
    await session.endSession();
  }

  orderEvents.emit(shopOrder._id, "cancelled_by_shop");
  return ShopOrder.findById(shopOrder._id);
};

module.exports = {
  listMyShopOrders,
  getShopOrderOwned,
  confirmOrder,
  startPreparing,
  markReady,
  handToShipper,
  cancelByShop,
};
