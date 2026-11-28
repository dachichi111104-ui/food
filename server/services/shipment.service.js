const { Shipment, ShopOrder, OrderItem, Shop, Order, User } = require("../models");
const ApiError = require("../utils/ApiError");
const { parseLocation } = require("../utils/geo");

const paging = (page, limit) => {
  const safePage = Math.max(Number(page) || 1, 1);
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 200);
  return { safePage, safeLimit };
};

const listAvailableShipments = async ({ page = 1, limit = 50 }) => {
  const { safePage, safeLimit } = paging(page, limit);
  const shipments = await Shipment.find({ status: "UNASSIGNED" })
    .sort({ createdAt: -1 })
    .skip((safePage - 1) * safeLimit)
    .limit(safeLimit);

  // Đơn chưa nhận: ẩn số điện thoại khách hàng
  const enriched = await enrichShipments(shipments, { hidePhone: true });
  const total = await Shipment.countDocuments({ status: "UNASSIGNED" });

  return { shipments: enriched, total, page: safePage, limit: safeLimit };
};

const listMyShipments = async (shipperId, { status, page = 1, limit = 50 }) => {
  const filter = { shipper_id: shipperId };
  if (status) filter.status = status;

  const { safePage, safeLimit } = paging(page, limit);
  const shipments = await Shipment.find(filter)
    .sort({ updatedAt: -1 })
    .skip((safePage - 1) * safeLimit)
    .limit(safeLimit);

  const enriched = await enrichShipments(shipments);
  const total = await Shipment.countDocuments(filter);

  return { shipments: enriched, total, page: safePage, limit: safeLimit };
};

const maskPhone = (phone) => (phone ? `${phone.slice(0, 3)}****${phone.slice(-3)}` : phone);

const enrichShipments = async (shipments, { hidePhone = false } = {}) => {
  const shopOrderIds = shipments.map((s) => s.shop_order_id);
  const shopOrders = await ShopOrder.find({ _id: { $in: shopOrderIds } });

  const orderIds = shopOrders.map((so) => so.order_id);
  const orders = await Order.find({ _id: { $in: orderIds } });

  const userIds = orders.map((o) => o.user_id);
  const users = await User.find({ _id: { $in: userIds } });

  const shopIds = shopOrders.map((so) => so.shop_id);
  const shops = await Shop.find({ _id: { $in: shopIds } });

  const items = await OrderItem.find({ shop_order_id: { $in: shopOrderIds } });

  return shipments.map((s) => {
    const shopOrder = shopOrders.find((so) => so._id.toString() === s.shop_order_id.toString());
    const order = shopOrder ? orders.find((o) => o._id.toString() === shopOrder.order_id.toString()) : null;
    const user = order ? users.find((u) => u._id.toString() === order.user_id.toString()) : null;
    const shop = shopOrder ? shops.find((sh) => sh._id.toString() === shopOrder.shop_id.toString()) : null;
    const shopOrderItems = shopOrder
      ? items.filter((i) => i.shop_order_id.toString() === shopOrder._id.toString())
      : [];

    const paymentMethod = shopOrder?.payment_method || order?.payment_method || "COD";
    const isPaid = order?.payment_status === "PAID" || (order?.status === "PAID" && paymentMethod === "VNPAY") || s.status === "DELIVERED";
    const paymentStatus = isPaid ? "PAID" : "PENDING";
    const amountToCollect = paymentMethod === "COD" && !isPaid && shopOrder
      ? Math.max(0, (shopOrder.subtotal_amount + shopOrder.shipping_fee - (shopOrder.discount_amount || 0)))
      : 0;

    // Thông tin người nhận lấy theo ĐƠN HÀNG (địa chỉ đã chọn), không theo tài khoản đặt
    const phone = shopOrder?.recipient_phone || order?.recipient_phone || user?.phone || "Chưa cập nhật SĐT";
    const destination = parseLocation(shopOrder?.delivery_location);

    return {
      shipment_id: s._id,
      status: s.status,
      location: parseLocation(s.location),
      shop_order: shopOrder
        ? {
            id: shopOrder._id,
            order_id: shopOrder.order_id,
            status: shopOrder.status,
            payment_method: paymentMethod,
            payment_status: paymentStatus,
            amount_to_collect: amountToCollect,
            subtotal_amount: shopOrder.subtotal_amount,
            shipping_fee: shopOrder.shipping_fee,
            discount_amount: shopOrder.discount_amount || 0,
            distance_km: shopOrder.distance_km,
            delivery_note: shopOrder.delivery_note || "",
            cancel_reason: shopOrder.cancel_reason || "",
            ready_at: shopOrder.ready_at,
            shop_name: shop ? shop.name : null,
            shop_address: shop ? shop.address : null,
            shop_location: shop ? parseLocation(shop) : null,
            delivery_location: destination,
            recipient_name: shopOrder.recipient_name || order?.recipient_name || user?.name || "Khách hàng",
            recipient_phone: hidePhone ? maskPhone(phone) : phone,
            shipping_address: shopOrder.shipping_address || order?.shipping_address || "Chưa cập nhật địa chỉ",
            items: shopOrderItems,
          }
        : null,
    };
  });
};

const getShipmentOwned = async (shipperId, shipmentId) => {
  const shipment = await Shipment.findOne({ _id: shipmentId, shipper_id: shipperId });
  if (!shipment) {
    throw new ApiError(404, "Không tìm thấy đơn vận chuyển hoặc bạn không có quyền xử lý đơn này");
  }
  return shipment;
};

const claimShipment = async (shipperId, shipmentId) => {
  const shipment = await Shipment.findOneAndUpdate(
    { _id: shipmentId, status: "UNASSIGNED" },
    { shipper_id: shipperId, status: "ASSIGNED" },
    { new: true }
  );

  if (!shipment) {
    throw new ApiError(409, "Đơn hàng này đã được nhận bởi một tài xế shipper khác hoặc đã bị hủy");
  }

  return shipment;
};

const moveShipment = async (shipment, from, to) => {
  const updated = await Shipment.findOneAndUpdate(
    { _id: shipment._id, status: from },
    { status: to },
    { new: true }
  );
  if (!updated) {
    throw new ApiError(409, "Đơn hàng vừa được cập nhật, vui lòng tải lại trang");
  }
  return updated;
};

const confirmPickup = async (shipperId, shipmentId) => {
  const shipment = await getShipmentOwned(shipperId, shipmentId);

  if (shipment.status !== "ASSIGNED") {
    throw new ApiError(400, "Không thể xác nhận lấy hàng ở trạng thái hiện tại");
  }

  // Chỉ được lấy hàng khi cửa hàng đã bàn giao đơn
  const shopOrder = await ShopOrder.findById(shipment.shop_order_id);
  if (!shopOrder || shopOrder.status !== "HANDED_TO_SHIPPER") {
    throw new ApiError(400, "Cửa hàng chưa bàn giao đơn hàng, vui lòng chờ cửa hàng chế biến xong");
  }

  return moveShipment(shipment, "ASSIGNED", "HANDED_TO_SHIPPER");
};

/** Tài xế trả lại đơn (chưa lấy hàng) để tài xế khác nhận */
const releaseShipment = async (shipperId, shipmentId) => {
  const shipment = await getShipmentOwned(shipperId, shipmentId);
  const shopOrder = await ShopOrder.findById(shipment.shop_order_id);
  if (shipment.status !== "ASSIGNED" || !shopOrder || !["CONFIRMED", "PREPARING"].includes(shopOrder.status)) {
    throw new ApiError(400, "Chỉ trả được đơn khi quán chưa bàn giao món");
  }
  const updated = await Shipment.findOneAndUpdate(
    { _id: shipment._id, shipper_id: shipperId, status: "ASSIGNED" },
    { $set: { status: "UNASSIGNED", shipper_id: null }, $unset: { location: 1 } },
    { new: true }
  );
  if (!updated) {
    throw new ApiError(409, "Đơn hàng vừa được cập nhật, vui lòng tải lại trang");
  }
  return updated;
};

/** Tài xế gửi vị trí GPS để khách theo dõi trên bản đồ */
const updateLocation = async (shipperId, shipmentId, body) => {
  const location = parseLocation(body);
  if (!location) {
    throw new ApiError(400, "Toạ độ vị trí không hợp lệ");
  }
  const shipment = await Shipment.findOneAndUpdate(
    { _id: shipmentId, shipper_id: shipperId, status: { $in: ["ASSIGNED", "HANDED_TO_SHIPPER"] } },
    { location: { ...location, updated_at: new Date() } },
    { new: true }
  );
  if (!shipment) {
    throw new ApiError(404, "Không có đơn đang giao phù hợp để cập nhật vị trí");
  }
  return shipment;
};

const markDelivered = async (shipperId, shipmentId) => {
  const owned = await getShipmentOwned(shipperId, shipmentId);

  if (owned.status !== "HANDED_TO_SHIPPER") {
    throw new ApiError(400, "Không thể xác nhận giao hàng ở trạng thái hiện tại");
  }

  const shipment = await moveShipment(owned, "HANDED_TO_SHIPPER", "DELIVERED");

  const currentShopOrder = await ShopOrder.findById(shipment.shop_order_id);
  const updateFields = { status: "COMPLETED" };
  if (currentShopOrder && currentShopOrder.payment_method === "COD") {
    updateFields.payment_status = "PAID";
  }

  const shopOrder = await ShopOrder.findOneAndUpdate(
    { _id: shipment.shop_order_id },
    updateFields,
    { new: true }
  );

  if (shopOrder) {
    const remainingUnfinished = await ShopOrder.countDocuments({
      order_id: shopOrder.order_id,
      status: { $nin: ["DELIVERED", "COMPLETED", "CANCELLED"] },
    });
    if (remainingUnfinished === 0) {
      await Order.findByIdAndUpdate(shopOrder.order_id, {
        status: "COMPLETED",
        payment_status: "PAID",
      });
    }
  }

  return shipment;
};

module.exports = {
  listAvailableShipments,
  listMyShipments,
  claimShipment,
  confirmPickup,
  releaseShipment,
  updateLocation,
  markDelivered,
};
