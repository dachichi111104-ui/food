const { Report, ShopOrder, Shipment, User, Shop, Order } = require("../models");
const ApiError = require("../utils/ApiError");
const { storeImage } = require("../utils/imageStore");
const { notifySoon, adminIds } = require("./notification.service");

const createReport = async (userId, payload) => {
  const { shop_order_id, target_type = "shop", reason, description, images = [] } = payload;

  const proofs = Array.isArray(images) ? images : [];
  const validProof = (img) =>
    typeof img === "string" && img.length <= 1.8 * 1024 * 1024 && /^(data:image\/|https?:\/\/)/.test(img);
  if (proofs.length > 4 || !proofs.every(validProof)) {
    throw new ApiError(400, "Chỉ gửi tối đa 4 ảnh minh chứng, mỗi ảnh dưới 1.3MB");
  }

  let shipper_id = null;
  if (shop_order_id) {
    const shopOrder = await ShopOrder.findById(shop_order_id);
    const ownedOrder = shopOrder
      ? await Order.findOne({ _id: shopOrder.order_id, user_id: userId })
      : null;
    if (!ownedOrder) {
      throw new ApiError(403, "Đơn hàng này không thuộc về tài khoản của bạn");
    }
    const shipment = await Shipment.findOne({ shop_order_id });
    if (shipment) shipper_id = shipment.shipper_id;
  }

  const report = await Report.create({
    user_id: userId,
    shop_order_id: shop_order_id || null,
    target_type,
    shipper_id,
    reason,
    description,
    images: await Promise.all(proofs.map((image) => storeImage(image))),
  });

  adminIds().then((ids) =>
    notifySoon(ids, { type: "report_new", title: "Có khiếu nại mới", body: report.reason, url: "/admin/reports" })
  );

  return report;
};

const listReports = async ({ status, page = 1, limit = 20 }) => {
  const filter = {};
  if (status) filter.status = status;

  const reports = await Report.find(filter)
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(Number(limit))
    .lean();

  const userIds = [...new Set(reports.map((r) => r.user_id?.toString()).filter(Boolean))];
  const shipperIds = [...new Set(reports.map((r) => r.shipper_id?.toString()).filter(Boolean))];
  const shopOrderIds = [...new Set(reports.map((r) => r.shop_order_id?.toString()).filter(Boolean))];

  const users = await User.find({ _id: { $in: [...userIds, ...shipperIds] } }, { name: 1, phone: 1 }).lean();
  const shopOrders = await ShopOrder.find({ _id: { $in: shopOrderIds } }).lean();
  const shopIds = [...new Set(shopOrders.map((so) => so.shop_id?.toString()).filter(Boolean))];
  const shops = await Shop.find({ _id: { $in: shopIds } }, { name: 1 }).lean();

  const userMap = {}; users.forEach((u) => { userMap[u._id.toString()] = u; });
  const shopOrderMap = {}; shopOrders.forEach((so) => { shopOrderMap[so._id.toString()] = so; });
  const shopMap = {}; shops.forEach((sh) => { shopMap[sh._id.toString()] = sh; });

  const enrichedReports = reports.map((r) => {
    const user = userMap[r.user_id?.toString()] || {};
    const shipper = userMap[r.shipper_id?.toString()] || {};
    const shopOrder = shopOrderMap[r.shop_order_id?.toString()] || {};
    const shop = shopMap[shopOrder.shop_id?.toString()] || {};

    return {
      ...r,
      user_name: user.name || "Người dùng",
      user_phone: user.phone || "",
      shipper_name: shipper.name || "Tài xế Shipper",
      shop_name: shop.name || "Quán ăn",
      order_id: shopOrder.order_id || null,
      order_status: shopOrder.status || null,
      payment_method: shopOrder.payment_method || null,
      payment_status: shopOrder.payment_status || null,
      order_total: shopOrder._id
        ? Math.max(0, shopOrder.subtotal_amount + shopOrder.shipping_fee - (shopOrder.discount_amount || 0))
        : null,
    };
  });

  const total = await Report.countDocuments(filter);
  return { reports: enrichedReports, total, page: Number(page), limit: Number(limit) };
};

const resolveReport = async (reportId, resolution_note) => {
  const report = await Report.findById(reportId);
  if (!report) throw new ApiError(404, "Không tìm thấy khiếu nại này");

  report.status = "RESOLVED";
  report.resolution_note = resolution_note || "Đã kiểm tra và xử lý khiếu nại thành công";
  await report.save();
  notifySoon(report.user_id, {
    type: "report_resolved",
    title: "Khiếu nại đã được xử lý",
    body: report.resolution_note,
    url: "/orders",
  });
  return report;
};

module.exports = { createReport, listReports, resolveReport };