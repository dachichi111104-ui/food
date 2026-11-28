const { Message, User, ShopOrder, Order, Shipment } = require("../models");
const ApiError = require("../utils/ApiError");
const realtime = require("./realtime.service");
const push = require("./push.service");
const { adminIds } = require("./notification.service");

const CHAT_ROLES = ["buyer", "seller", "shipper"];
const CLOSED_STATUSES = ["COMPLETED", "CANCELLED", "REFUNDING", "REFUNDED", "DELIVERED"];

/**
 * Validate user membership in an order and verify channel permission based on order status
 */
async function validateOrderChatPermission(userId, userRole, orderId, targetRole, action = "send") {
  // Find shop order
  let shopOrder = await ShopOrder.findById(orderId).populate("shop_id");
  let parentOrder = null;

  if (shopOrder) {
    parentOrder = await Order.findById(shopOrder.order_id);
  } else {
    // Check if orderId is parent Order ID
    parentOrder = await Order.findById(orderId);
    if (parentOrder) {
      shopOrder = await ShopOrder.findOne({ order_id: parentOrder._id }).populate("shop_id");
    }
  }

  if (!shopOrder && !parentOrder) {
    throw new ApiError(404, "Không tìm thấy thông tin đơn hàng.");
  }

  const actualOrderId = shopOrder ? shopOrder._id : parentOrder._id;
  const buyerId = parentOrder ? parentOrder.user_id?.toString() : null;
  const sellerOwnerId = shopOrder?.shop_id?.user_id?.toString();

  // Find shipment to check assigned shipper
  const shipment = shopOrder ? await Shipment.findOne({ shop_order_id: shopOrder._id }) : null;
  const shipperId = shipment?.shipper_id?.toString();

  // 1. Security Check: Ownership & Role relationship
  if (userRole === "admin") {
    // Admin has access to support any order
  } else if (userRole === "buyer") {
    if (!buyerId || buyerId !== userId.toString()) {
      throw new ApiError(403, "Bạn không có quyền truy cập cuộc trò chuyện của đơn hàng này.");
    }
  } else if (userRole === "seller") {
    if (!sellerOwnerId || sellerOwnerId !== userId.toString()) {
      throw new ApiError(403, "Bạn không phải chủ quán của đơn hàng này.");
    }
  } else if (userRole === "shipper") {
    if (!shipperId || shipperId !== userId.toString()) {
      throw new ApiError(403, "Bạn không phải là Shipper phụ trách đơn hàng này.");
    }
  } else {
    throw new ApiError(403, "Vai trò của bạn không được phép tham gia nhắn tin.");
  }

  const orderStatus = shopOrder ? shopOrder.status : parentOrder?.status;

  // 2. Action Check: Cannot send new messages on closed/cancelled orders
  if (action === "send" && userRole !== "admin") {
    if (CLOSED_STATUSES.includes(orderStatus)) {
      throw new ApiError(400, "Đơn hàng đã kết thúc hoặc bị hủy. Cuộc trò chuyện chỉ có thể xem lại lịch sử.");
    }

    // 3. Channel Pairing Availability by Order State
    if (targetRole === "shipper" && !shipperId) {
      throw new ApiError(400, "Đơn hàng chưa được phân công Shipper, chưa thể nhắn với Shipper.");
    }
  }

  return {
    shopOrder,
    parentOrder,
    shipment,
    orderStatus,
    actualOrderId,
    shopName: shopOrder?.shop_id?.name || "",
  };
}

const shortCode = (id) => `#${id.toString().slice(-6).toUpperCase()}`;

const CHAT_URLS = { buyer: "/orders", seller: "/seller/orders", shipper: "/shipper/orders", admin: "/admin/dashboard" };

/** Báo ngay cho người nhận (tab đang mở và thiết bị đã bật thông báo đẩy) */
const deliver = async (message) => {
  const recipients = message.recipient_id
    ? [message.recipient_id]
    : message.target_role === "admin"
    ? await adminIds()
    : [];
  if (!recipients.length) return;
  realtime.publish(recipients, "message", {
    id: message._id,
    order_id: message.order_id,
    sender_id: message.sender_id,
    sender_role: message.sender_role,
  });
  await push.sendToUsers(recipients.map(String), {
    title: `Tin nhắn từ ${message.sender_name}`,
    body: message.text.slice(0, 120),
    url: CHAT_URLS[message.target_role] || "/",
  });
};

const createMessage = async (data) => {
  const message = await Message.create(data);
  deliver(message).catch((e) => console.error("[Chat]", e.message));
  return message;
};

const sendMessage = async (senderId, payload) => {
  const sender = await User.findById(senderId);
  if (!sender) throw new ApiError(404, "Không tìm thấy thông tin người gửi.");

  const { target_role, order_id, recipient_id } = payload;
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (!text) throw new ApiError(400, "Nội dung tin nhắn không được để trống.");
  if (text.length > 1000) throw new ApiError(400, "Tin nhắn tối đa 1000 ký tự.");

  const base = {
    sender_id: senderId,
    sender_name: sender.name,
    sender_role: sender.role,
    text,
  };

  // 1. Người dùng nhắn cho Admin hỗ trợ: hội thoại riêng, không gắn vào chat của đơn hàng
  if (target_role === "admin" && sender.role !== "admin") {
    return createMessage({ ...base, target_role: "admin" });
  }

  // 2. Admin trả lời riêng một người dùng
  if (sender.role === "admin" && recipient_id) {
    const recipient = await User.findById(recipient_id);
    if (!recipient || recipient.role === "admin") {
      throw new ApiError(404, "Không tìm thấy người nhận.");
    }
    return createMessage({ ...base, target_role: recipient.role, recipient_id: recipient._id });
  }

  // Thông báo chung của Admin tới một nhóm vai trò
  if (sender.role === "admin" && !order_id && CHAT_ROLES.includes(target_role)) {
    return createMessage({ ...base, target_role });
  }

  // 3. Chat theo đơn hàng giữa Khách - Quán - Tài xế
  if (!order_id) throw new ApiError(400, "Vui lòng chọn đơn hàng để trò chuyện.");
  if (!CHAT_ROLES.includes(target_role) || target_role === sender.role) {
    throw new ApiError(400, "Người nhận không hợp lệ.");
  }

  const perm = await validateOrderChatPermission(senderId, sender.role, order_id, target_role, "send");

  const recipient = {
    buyer: perm.parentOrder?.user_id,
    seller: perm.shopOrder?.shop_id?.user_id,
    shipper: perm.shipment?.shipper_id,
  }[target_role];

  return createMessage({
    ...base,
    target_role,
    recipient_id: recipient || null,
    order_id: perm.actualOrderId,
    order_code: shortCode(perm.actualOrderId),
    shop_id: perm.shopOrder?.shop_id?._id || null,
    shop_name: perm.shopName,
  });
};

/** Hội thoại hỗ trợ giữa 1 người dùng và Admin */
const supportThreadFilter = (userId) => ({
  $or: [
    { sender_id: userId, target_role: "admin" },
    { recipient_id: userId, sender_role: "admin", order_id: null },
  ],
});

const listMessages = async (userId, userRole, query = {}) => {
  const { target_role, order_id, user_id } = query;
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 300);

  let filter;

  if (userRole === "admin" && user_id) {
    filter = supportThreadFilter(user_id);
  } else if (userRole !== "admin" && target_role === "admin") {
    filter = supportThreadFilter(userId);
  } else if (order_id) {
    const perm = await validateOrderChatPermission(userId, userRole, order_id, target_role, "view");
    const ids = [perm.actualOrderId, perm.parentOrder?._id].filter(Boolean);
    filter = { order_id: { $in: ids } };

    // Chỉ trả về đúng cặp hội thoại mà người xem tham gia
    if (userRole !== "admin") {
      filter.$or = CHAT_ROLES.includes(target_role)
        ? [
            { sender_role: userRole, target_role },
            { sender_role: target_role, target_role: userRole },
            { sender_role: "admin", target_role: userRole },
          ]
        : [{ sender_role: userRole }, { target_role: userRole }];
    }
  } else if (userRole === "admin") {
    filter = target_role ? { target_role } : {};
  } else {
    // Không có đơn hàng: chỉ được xem tin nhắn của chính mình
    filter = { $or: [{ sender_id: userId }, { recipient_id: userId }] };
  }

  // Lấy các tin mới nhất rồi sắp xếp lại theo thời gian tăng dần
  const messages = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit);
  await markRead(userId, userRole, messages);
  return messages.reverse();
};

/** Người nhận mở xem hội thoại -> đánh dấu đã đọc */
const markRead = async (userId, userRole, messages) => {
  const ids = messages
    .filter(
      (m) =>
        !m.read_at &&
        (String(m.recipient_id) === String(userId) ||
          (userRole === "admin" && m.target_role === "admin" && m.sender_role !== "admin"))
    )
    .map((m) => m._id);
  if (ids.length) await Message.updateMany({ _id: { $in: ids } }, { read_at: new Date() });
};

/** Số tin chưa đọc, chia theo hội thoại */
const unreadSummary = async (userId, userRole) => {
  if (userRole === "admin") {
    const unread = await Message.find(
      { target_role: "admin", sender_role: { $ne: "admin" }, read_at: null },
      { sender_id: 1 }
    ).lean();
    const byUser = {};
    unread.forEach((m) => {
      byUser[m.sender_id] = (byUser[m.sender_id] || 0) + 1;
    });
    return { total: unread.length, support: unread.length, by_user: byUser, orders: [] };
  }

  const unread = await Message.find({ recipient_id: userId, read_at: null }, { order_id: 1, sender_role: 1 }).lean();
  const shopOrders = await ShopOrder.find(
    { _id: { $in: unread.map((m) => m.order_id).filter(Boolean) } },
    { order_id: 1 }
  ).lean();

  const orders = new Map();
  let support = 0;
  for (const m of unread) {
    if (!m.order_id) {
      support += 1;
      continue;
    }
    const key = `${m.order_id}:${m.sender_role}`;
    if (!orders.has(key)) {
      const shopOrder = shopOrders.find((so) => String(so._id) === String(m.order_id));
      orders.set(key, {
        order_id: m.order_id,
        parent_order_id: shopOrder?.order_id || null,
        from_role: m.sender_role,
        count: 0,
      });
    }
    orders.get(key).count += 1;
  }
  return { total: unread.length, support, orders: [...orders.values()] };
};

/** Admin: danh sách người dùng đã nhắn hỗ trợ, mới nhất trước */
const listSupportThreads = async () => {
  const recent = await Message.find({
    $or: [{ target_role: "admin" }, { sender_role: "admin", recipient_id: { $ne: null }, order_id: null }],
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(1000)
    .lean();

  const threads = new Map();
  for (const m of recent) {
    const fromAdmin = m.sender_role === "admin";
    const key = String(fromAdmin ? m.recipient_id : m.sender_id);
    if (!threads.has(key)) {
      threads.set(key, { user_id: key, last_text: m.text, last_at: m.createdAt, needs_reply: !fromAdmin, unread: 0 });
    }
    if (!fromAdmin && !m.read_at) threads.get(key).unread += 1;
  }

  const users = await User.find({ _id: { $in: [...threads.keys()] } }, { name: 1, role: 1 }).lean();
  return [...threads.values()]
    .map((t) => {
      const user = users.find((u) => String(u._id) === t.user_id);
      return user ? { ...t, user_name: user.name, user_role: user.role } : null;
    })
    .filter(Boolean);
};

module.exports = { sendMessage, listMessages, listSupportThreads, unreadSummary };
