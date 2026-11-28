/** Admin duyệt / tạm khóa tài xế và kiểm tra điều kiện nhận đơn */
const { User, Shipment, ShipperReview } = require("../models");
const ApiError = require("../utils/ApiError");
const realtime = require("./realtime.service");
const { notifySoon } = require("./notification.service");

const ACTIVE_STATUSES = ["ASSIGNED", "HANDED_TO_SHIPPER"];
const STATUSES = ["pending", "approved", "suspended"];

const maxActiveShipments = () => Math.max(Number(process.env.MAX_ACTIVE_SHIPMENTS) || 3, 1);

/** Tài khoản có từ trước khi có chức năng duyệt được coi là đã duyệt */
const statusOf = (user) => user?.shipper_status || "approved";

const blockedReason = (user) => {
  if (!user || !user.is_active) return "Tài khoản của bạn đã bị khóa";
  if (statusOf(user) === "pending") return "Tài khoản tài xế đang chờ Admin duyệt";
  if (statusOf(user) === "suspended") return "Tài khoản tài xế đang bị tạm khóa";
  return null;
};

const listShippers = async ({ status } = {}) => {
  const users = await User.find(
    { role: "shipper" },
    { name: 1, email: 1, phone: 1, shipper_status: 1, is_active: 1, createdAt: 1 }
  )
    .sort({ createdAt: -1 })
    .lean();
  const filtered = users.filter((u) => !status || statusOf(u) === status);
  const ids = filtered.map((u) => u._id);

  const counts = await Shipment.aggregate([
    { $match: { shipper_id: { $in: ids } } },
    { $group: { _id: { shipper: "$shipper_id", status: "$status" }, count: { $sum: 1 } } },
  ]);
  const ratings = await ShipperReview.aggregate([
    { $match: { shipper_id: { $in: ids } } },
    { $group: { _id: "$shipper_id", rating: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);

  return filtered.map((u) => {
    const mine = counts.filter((c) => String(c._id.shipper) === String(u._id));
    const sum = (list) => mine.filter((c) => list.includes(c._id.status)).reduce((a, c) => a + c.count, 0);
    const rating = ratings.find((r) => String(r._id) === String(u._id));
    return {
      ...u,
      shipper_status: statusOf(u),
      active_count: sum(ACTIVE_STATUSES),
      delivered_count: sum(["DELIVERED"]),
      rating: rating ? Number(rating.rating.toFixed(1)) : null,
      review_count: rating?.count || 0,
      max_active: maxActiveShipments(),
    };
  });
};

const setStatus = async (shipperId, status) => {
  if (!STATUSES.includes(status)) {
    throw new ApiError(400, "Trạng thái tài xế không hợp lệ");
  }
  const user = await User.findOneAndUpdate(
    { _id: shipperId, role: "shipper" },
    { shipper_status: status },
    { new: true }
  );
  if (!user) throw new ApiError(404, "Không tìm thấy tài xế");

  // Khóa tài xế: trả các đơn chưa lấy hàng về danh sách chờ nhận
  let released = 0;
  if (status !== "approved") {
    const result = await Shipment.updateMany(
      { shipper_id: shipperId, status: "ASSIGNED" },
      { $set: { status: "UNASSIGNED", shipper_id: null }, $unset: { location: 1 } }
    );
    released = result.modifiedCount;
  }

  const text = {
    approved: ["Tài khoản tài xế đã được duyệt", "Bạn có thể nhận đơn ngay bây giờ."],
    suspended: ["Tài khoản tài xế bị tạm khóa", "Liên hệ Admin để biết thêm chi tiết."],
    pending: ["Tài khoản tài xế chờ duyệt lại", "Admin sẽ xem xét tài khoản của bạn."],
  }[status];
  realtime.publish(shipperId, "shipments", { kind: "status" });
  notifySoon(shipperId, { type: "shipper_status", title: text[0], body: text[1], url: "/shipper/orders" });

  return { id: user._id, shipper_status: user.shipper_status, released };
};

module.exports = { ACTIVE_STATUSES, maxActiveShipments, statusOf, blockedReason, listShippers, setStatus };
