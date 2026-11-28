const { Shop, Category, ShopOrder, Order, OrderItem, User, PaymentTransaction } = require("../models");
const vnpayService = require("./vnpay.service");
const orderEvents = require("./orderEvents.service");
const { notifySoon } = require("./notification.service");
const { canTransition } = require("../utils/orderStateMachine");
const ApiError = require("../utils/ApiError");

const listShopsForReview = async ({ status, page = 1, limit = 200 }) => {
  const filter = {};
  if (status) filter.status = status;

  const shops = await Shop.find(filter)
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(Number(limit));

  const total = await Shop.countDocuments(filter);
  return { shops, total, page: Number(page), limit: Number(limit) };
};

const approveShop = async (shopId, status) => {
  const shop = await Shop.findById(shopId);
  if (!shop) throw new ApiError(404, "Shop not found");

  shop.status = status;
  await shop.save();

  const text = {
    approved: "đã được duyệt và đang mở bán",
    rejected: "bị từ chối, hãy cập nhật hồ sơ và gửi lại",
    suspended: "đang bị tạm khóa",
    hidden: "đang bị ẩn khỏi trang người mua",
  }[status];
  notifySoon(shop.user_id, {
    type: "shop_status",
    title: "Trạng thái quán thay đổi",
    body: `Quán "${shop.name}" ${text}.`,
    url: "/seller/shop",
  });
  return shop;
};

const updateCategory = async (categoryId, data) => {
  const category = await Category.findById(categoryId);
  if (!category) throw new ApiError(404, "Category not found");

  if (data.name) category.name = data.name;
  if (data.parent_id !== undefined) category.parent_id = data.parent_id;
  await category.save();
  return category;
};

const deleteCategory = async (categoryId) => {
  const { Product } = require("../models");
  const inUse = await Product.exists({ category_id: categoryId });
  if (inUse) {
    throw new ApiError(409, "Cannot delete category currently used by products");
  }
  const category = await Category.findByIdAndDelete(categoryId);
  if (!category) throw new ApiError(404, "Category not found");
  return category;
};

/**
 * Admin xem toàn bộ Order trong hệ thống (giám sát), không giới hạn theo user.
 */
const listAllOrders = async ({ status, page = 1, limit = 100 }) => {
  const filter = {};
  if (status === "REFUND") {
    // Các đơn đang chờ hoàn tiền
    const pending = await ShopOrder.distinct("order_id", { status: "REFUNDING" });
    filter._id = { $in: pending };
  } else if (status) {
    filter.status = status;
  }

  const safePage = Math.max(Number(page) || 1, 1);
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 200);
  const orders = await Order.find(filter)
    .sort({ createdAt: -1 })
    .skip((safePage - 1) * safeLimit)
    .limit(safeLimit)
    .lean();

  const shopOrders = await ShopOrder.find({ order_id: { $in: orders.map((o) => o._id) } }).lean();
  const shops = await Shop.find({ _id: { $in: shopOrders.map((so) => so.shop_id) } }, { name: 1 }).lean();
  const users = await User.find({ _id: { $in: orders.map((o) => o.user_id) } }, { name: 1 }).lean();

  const enriched = orders.map((o) => {
    const so = shopOrders.find((x) => String(x.order_id) === String(o._id));
    return {
      ...o,
      buyer_name: users.find((u) => String(u._id) === String(o.user_id))?.name || "",
      shop_name: (so && shops.find((s) => String(s._id) === String(so.shop_id))?.name) || "",
      shop_order: so
        ? { id: so._id, status: so.status, payment_status: so.payment_status, cancel_reason: so.cancel_reason }
        : null,
    };
  });

  const total = await Order.countDocuments(filter);
  return { orders: enriched, total, page: safePage, limit: safeLimit };
};

/**
 * Admin đánh dấu hoàn tiền thủ công.
 */
const markRefunding = async (shopOrderId) => {
  const shopOrder = await ShopOrder.findById(shopOrderId);
  if (!shopOrder) throw new ApiError(404, "ShopOrder not found");

  if (!canTransition(shopOrder.status, "REFUNDING")) {
    throw new ApiError(400, `Cannot move from ${shopOrder.status} to REFUNDING`);
  }

  shopOrder.status = "REFUNDING";
  await shopOrder.save();
  return shopOrder;
};

const markRefunded = async (shopOrderId, note) => {
  const shopOrder = await ShopOrder.findById(shopOrderId);
  if (!shopOrder) throw new ApiError(404, "ShopOrder not found");

  if (!canTransition(shopOrder.status, "REFUNDED")) {
    throw new ApiError(400, `Cannot move from ${shopOrder.status} to REFUNDED`);
  }

  shopOrder.status = "REFUNDED";
  shopOrder.cancel_reason = note; // tái dùng field này để lưu ghi chú hoàn tiền
  shopOrder.payment_status = "REFUNDED";
  await shopOrder.save();
  await Order.findByIdAndUpdate(shopOrder.order_id, { payment_status: "REFUNDED" });
  orderEvents.emit(shopOrder._id, "refunded");
  return shopOrder;
};

/** Ngày tạo giao dịch gốc theo định dạng VNPay (giao dịch cũ suy ra từ mã tham chiếu) */
const originalCreateDate = (transaction) => {
  if (transaction.vnp_create_date) return transaction.vnp_create_date;
  const stamp = Number(transaction.gateway_transaction_ref.split("_")[1]);
  return vnpayService.vnpayDate(Number.isFinite(stamp) ? new Date(stamp) : transaction.createdAt);
};

/**
 * Gọi API hoàn tiền của VNPay cho đơn đang chờ hoàn. Thành công thì đóng đơn hoàn tiền;
 * thất bại thì giữ nguyên để thử lại hoặc xử lý thủ công.
 */
const refundViaVnpay = async (shopOrderId, admin, ipAddr) => {
  const shopOrder = await ShopOrder.findById(shopOrderId);
  if (!shopOrder) throw new ApiError(404, "Không tìm thấy đơn hàng");
  if (shopOrder.status !== "REFUNDING") {
    throw new ApiError(400, "Đơn chưa ở trạng thái chờ hoàn tiền");
  }

  const success = { order_id: shopOrder.order_id, method: "VNPAY", status: "SUCCESS" };
  // Giữ chỗ giao dịch để không gửi 2 yêu cầu hoàn cùng lúc
  const transaction = await PaymentTransaction.findOneAndUpdate(
    { ...success, "refund.status": { $nin: ["PENDING", "SUCCESS"] } },
    { $set: { refund: { status: "PENDING", requested_by: admin.id, requested_at: new Date() } } },
    { new: true, sort: { createdAt: -1 } }
  );
  if (!transaction) {
    const exists = await PaymentTransaction.exists(success);
    throw new ApiError(
      exists ? 409 : 400,
      exists
        ? "Yêu cầu hoàn tiền cho giao dịch này đang được xử lý hoặc đã hoàn"
        : "Đơn này không có giao dịch VNPay thành công, hãy hoàn tiền thủ công"
    );
  }

  const adminUser = await User.findById(admin.id, { name: 1 });
  let result;
  try {
    result = await vnpayService.refundTransaction({
      txnRef: transaction.gateway_transaction_ref,
      amount: transaction.amount,
      transactionNo: transaction.vnp_transaction_no || transaction.raw_response?.vnp_TransactionNo,
      transactionDate: originalCreateDate(transaction),
      createBy: adminUser?.email || String(admin.id),
      ipAddr,
    });
  } catch (err) {
    await PaymentTransaction.updateOne(
      { _id: transaction._id },
      { "refund.status": "FAILED", "refund.message": err.message }
    );
    throw err;
  }

  await PaymentTransaction.updateOne(
    { _id: transaction._id },
    {
      "refund.status": result.ok ? "SUCCESS" : "FAILED",
      "refund.request_id": result.requestId,
      "refund.response_code": result.code,
      "refund.message": result.message,
    }
  );
  if (!result.ok) {
    throw new ApiError(502, `VNPay chưa hoàn được tiền (mã ${result.code}): ${result.message}`);
  }
  return markRefunded(shopOrderId, `Hoàn tự động qua VNPay (mã yêu cầu ${result.requestId.slice(0, 12)})`);
};

/**
 * Admin thống kê Dashboard:
 * - Tổng doanh thu
 * - Tổng đơn theo trạng thái
 * - Top 5 sản phẩm bán chạy
 * - Doanh thu 7 ngày gần nhất
 */
const getStats = async () => {
  // 1. Tổng doanh thu đơn hoàn tất / đã giao
  const revenueAgg = await ShopOrder.aggregate([
    {
      $match: { status: { $in: ["COMPLETED", "DELIVERED"] } },
    },
    {
      $group: {
        _id: null,
        totalRevenue: {
          $sum: {
            $subtract: [
              { $add: ["$subtotal_amount", "$shipping_fee"] },
              { $ifNull: ["$discount_amount", 0] },
            ],
          },
        },
      },
    },
  ]);
  const totalRevenue = revenueAgg[0]?.totalRevenue || 0;

  // 2. Tổng đơn và phân loại đơn theo trạng thái
  const statusAgg = await ShopOrder.aggregate([
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
      },
    },
  ]);

  const ordersByStatus = {};
  let totalOrders = 0;
  statusAgg.forEach((item) => {
    ordersByStatus[item._id] = item.count;
    totalOrders += item.count;
  });

  // 3. Top 5 sản phẩm bán chạy nhất
  const soldShopOrderIds = await ShopOrder.distinct("_id", {
    status: { $in: ["CONFIRMED", "PREPARING", "HANDED_TO_SHIPPER", "DELIVERED", "COMPLETED"] },
  });
  const topProducts = await OrderItem.aggregate([
    { $match: { shop_order_id: { $in: soldShopOrderIds } } },
    {
      $group: {
        _id: "$product_name_snapshot",
        totalQuantity: { $sum: "$quantity" },
        totalSales: { $sum: { $multiply: ["$price_at_order", "$quantity"] } },
      },
    },
    { $sort: { totalQuantity: -1 } },
    { $limit: 5 },
  ]);

  // 4. Doanh thu 7 ngày gần nhất (tính theo giờ Việt Nam, GMT+7)
  const VN_OFFSET = 7 * 60 * 60 * 1000;
  const vnDate = (daysAgo) =>
    new Date(Date.now() + VN_OFFSET - daysAgo * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const sevenDaysAgo = new Date(`${vnDate(6)}T00:00:00+07:00`);

  const recentRevenueAgg = await ShopOrder.aggregate([
    {
      $match: {
        createdAt: { $gte: sevenDaysAgo },
        status: { $in: ["COMPLETED", "DELIVERED", "CONFIRMED", "PREPARING", "HANDED_TO_SHIPPER"] },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "+07:00" },
        },
        revenue: {
          $sum: {
            $subtract: [
              { $add: ["$subtotal_amount", "$shipping_fee"] },
              { $ifNull: ["$discount_amount", 0] },
            ],
          },
        },
        ordersCount: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  // Format 7 ngày liên tục
  const recentRevenue = [];
  for (let i = 6; i >= 0; i--) {
    const dateStr = vnDate(i);
    const found = recentRevenueAgg.find((r) => r._id === dateStr);
    recentRevenue.push({
      date: dateStr,
      revenue: found ? found.revenue : 0,
      ordersCount: found ? found.ordersCount : 0,
    });
  }

  const totalShops = await Shop.countDocuments();
  const totalUsers = await User.countDocuments();

  return {
    totalRevenue,
    totalOrders,
    totalShops,
    totalUsers,
    ordersByStatus,
    topProducts,
    recentRevenue,
  };
};

module.exports = {
  listShopsForReview,
  approveShop,
  updateCategory,
  deleteCategory,
  listAllOrders,
  markRefunding,
  markRefunded,
  refundViaVnpay,
  getStats,
};