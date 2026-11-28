/**
 * Mỗi thay đổi của đơn hàng: cập nhật màn hình đang mở (sự kiện "order" / "shipments")
 * và gửi thông báo cho đúng người liên quan.
 */
const { ShopOrder, Order, Shop, Shipment, User } = require("../models");
const realtime = require("./realtime.service");
const { notify } = require("./notification.service");

/** Tài xế đang được phép nhận đơn (tài khoản cũ chưa có trạng thái được coi là đã duyệt) */
const approvedShipperIds = () =>
  User.find({ role: "shipper", is_active: true, shipper_status: { $nin: ["pending", "suspended"] } }).distinct("_id");

const buyerUrl = (ctx) => `/orders/${ctx.orderId}`;

/** kind -> danh sách [người nhận, tiêu đề, nội dung] */
const MESSAGES = {
  created: (c) => [
    ["seller", "Quán có đơn mới", `Đơn ${c.code} đang chờ chuẩn bị.`],
    ["pool", "Có đơn mới chờ nhận", `${c.shopName} - đơn ${c.code}.`],
  ],
  paid: (c) => [
    ["buyer", "Thanh toán thành công", `Đơn ${c.code} đã được thanh toán.`],
    ["seller", "Quán có đơn mới (đã thanh toán)", `Đơn ${c.code} đang chờ chuẩn bị.`],
    ["pool", "Có đơn mới chờ nhận", `${c.shopName} - đơn ${c.code}.`],
  ],
  claimed: (c) => [
    ["buyer", "Tài xế đã nhận đơn", `${c.shipperName} sẽ giao đơn ${c.code}.`],
    ["seller", "Tài xế đã nhận đơn", `${c.shipperName} sẽ đến lấy đơn ${c.code}.`],
  ],
  released: (c) => [
    ["seller", "Tài xế đã trả đơn", `Đơn ${c.code} đang tìm tài xế khác.`],
    ["pool", "Có đơn chờ nhận", `${c.shopName} - đơn ${c.code}.`],
  ],
  preparing: (c) => [["buyer", "Quán đang chuẩn bị món", `Đơn ${c.code} tại ${c.shopName}.`]],
  ready: (c) => [
    ["buyer", "Món đã làm xong", `Đơn ${c.code} đang chờ tài xế đến lấy.`],
    c.shipperId
      ? ["shipper", "Món đã xong, đến lấy nhé", `${c.shopName} - đơn ${c.code}.`]
      : ["pool", "Món đã xong, cần tài xế", `${c.shopName} - đơn ${c.code}.`],
  ],
  handed: (c) => [["shipper", "Quán đã bàn giao đơn", `Bấm "Đã lấy hàng" cho đơn ${c.code}.`]],
  picked: (c) => [["buyer", "Đơn đang được giao", `${c.shipperName} đã lấy đơn ${c.code}.`]],
  delivered: (c) => [
    ["buyer", "Giao hàng thành công", `Đơn ${c.code} đã giao. Hãy đánh giá món ăn nhé!`],
    ["seller", "Đơn đã giao thành công", `Đơn ${c.code} đã đến tay khách.`],
  ],
  cancelled_by_buyer: (c) => [
    ["seller", "Khách đã hủy đơn", `Đơn ${c.code} đã bị hủy.`],
    ["shipper", "Đơn đã bị hủy", `Đơn ${c.code} đã bị khách hủy.`],
  ],
  cancelled_by_shop: (c) => [
    ["buyer", "Quán đã hủy đơn", `Đơn ${c.code}: ${c.reason || "không rõ lý do"}.`],
    ["shipper", "Đơn đã bị hủy", `Quán đã hủy đơn ${c.code}.`],
  ],
  expired: (c) => [["buyer", "Đơn đã tự hủy", `Đơn ${c.code} quá hạn thanh toán.`]],
  refunded: (c) => [["buyer", "Đã hoàn tiền", `Tiền đơn ${c.code} đã được hoàn.`]],
};

// Các thay đổi làm danh sách "đơn chờ nhận" của tài xế khác đi
const POOL_CHANGES = ["created", "paid", "claimed", "released", "ready", "cancelled_by_buyer", "cancelled_by_shop"];

const run = async (shopOrderId, kind) => {
  const shopOrder = await ShopOrder.findById(shopOrderId).lean();
  if (!shopOrder) return;
  const [order, shop, shipment] = await Promise.all([
    Order.findById(shopOrder.order_id, { user_id: 1 }).lean(),
    Shop.findById(shopOrder.shop_id, { user_id: 1, name: 1 }).lean(),
    Shipment.findOne({ shop_order_id: shopOrder._id }).lean(),
  ]);
  const shipper = shipment?.shipper_id ? await User.findById(shipment.shipper_id, { name: 1 }).lean() : null;

  const ctx = {
    orderId: shopOrder.order_id,
    code: `#${String(shopOrder.order_id).slice(-8).toUpperCase()}`,
    shopName: shop?.name || "Quán ăn",
    reason: shopOrder.cancel_reason,
    shipperId: shipper?._id,
    shipperName: shipper?.name || "Tài xế",
  };
  const targets = { buyer: order?.user_id, seller: shop?.user_id, shipper: shipper?._id };

  const payload = { orderId: ctx.orderId, shopOrderId: shopOrder._id, kind };
  realtime.publish(Object.values(targets), "order", payload);

  const pool = POOL_CHANGES.includes(kind) ? await approvedShipperIds() : [];
  if (pool.length) realtime.publish(pool, "shipments", { kind });

  const urls = { buyer: buyerUrl(ctx), seller: "/seller/orders", shipper: "/shipper/orders", pool: "/shipper/orders" };
  for (const [who, title, body] of MESSAGES[kind]?.(ctx) || []) {
    const ids = who === "pool" ? pool : targets[who];
    await notify(ids, { type: `order_${kind}`, title, body, url: urls[who] });
  }
};

/** Chạy nền, không chặn phản hồi API */
const emit = (shopOrderId, kind) => {
  run(shopOrderId, kind).catch((e) => console.error("[OrderEvents]", kind, e.message));
};

module.exports = { emit, approvedShipperIds };
