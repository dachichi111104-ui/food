const { Notification, User } = require("../models");
const realtime = require("./realtime.service");
const push = require("./push.service");

/** Lưu thông báo, đẩy tới tab đang mở và gửi thông báo đẩy tới thiết bị */
const notify = async (userIds, { type, title, body = "", url = "/" }) => {
  const unique = [...new Set([].concat(userIds).filter(Boolean).map(String))];
  if (!unique.length) return;
  const docs = await Notification.insertMany(unique.map((user_id) => ({ user_id, type, title, body, url })));
  docs.forEach((doc) => realtime.publish(doc.user_id, "notification", doc));
  push.sendToUsers(unique, { title, body, url }).catch((e) => console.error("[Push]", e.message));
};

/** Chạy nền: lỗi gửi thông báo không được làm hỏng thao tác chính */
const notifySoon = (userIds, message) => {
  notify(userIds, message).catch((e) => console.error("[Notify]", e.message));
};

const adminIds = () => User.find({ role: "admin", is_active: true }).distinct("_id");

const list = async (userId) => {
  const notifications = await Notification.find({ user_id: userId }).sort({ createdAt: -1, _id: -1 }).limit(30);
  const unread = await Notification.countDocuments({ user_id: userId, read_at: null });
  return { notifications, unread };
};

const markAllRead = (userId) =>
  Notification.updateMany({ user_id: userId, read_at: null }, { read_at: new Date() });

module.exports = { notify, notifySoon, adminIds, list, markAllRead };
