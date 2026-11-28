/**
 * Thông báo đẩy (Web Push): vẫn nhận được khi đã đóng tab.
 * Khoá VAPID lấy từ biến môi trường, nếu chưa có thì tự sinh một lần và lưu trong MongoDB.
 */
const { PushSubscription, Setting } = require("../models");
const ApiError = require("../utils/ApiError");

// Chỉ gửi tới máy chủ push của các trình duyệt phổ biến (tránh bị lợi dụng gọi địa chỉ tuỳ ý)
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

let ready = null;

const setup = () => {
  if (!ready) {
    ready = (async () => {
      const lib = await import("web-push");
      const webpush = lib.default || lib;
      let keys = {
        publicKey: process.env.VAPID_PUBLIC_KEY,
        privateKey: process.env.VAPID_PRIVATE_KEY,
      };
      if (!keys.publicKey || !keys.privateKey) {
        const saved = await Setting.findOneAndUpdate(
          { key: "vapid" },
          { $setOnInsert: { key: "vapid", value: webpush.generateVAPIDKeys() } },
          { upsert: true, new: true }
        );
        keys = saved.value;
      }
      webpush.setVapidDetails("mailto:support@foodgo.vn", keys.publicKey, keys.privateKey);
      return { webpush, publicKey: keys.publicKey };
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
};

const getPublicKey = async () => (await setup()).publicKey;

const isAllowedEndpoint = (endpoint) => {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
    );
  } catch {
    return false;
  }
};

const subscribe = async (userId, subscription) => {
  const { endpoint, keys } = subscription || {};
  if (!isAllowedEndpoint(endpoint) || !keys?.p256dh || !keys?.auth) {
    throw new ApiError(400, "Đăng ký thông báo đẩy không hợp lệ");
  }
  await PushSubscription.findOneAndUpdate(
    { endpoint },
    { user_id: userId, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
    { upsert: true }
  );
};

const unsubscribe = (userId, endpoint) => PushSubscription.deleteOne({ user_id: userId, endpoint });

/** Gửi tới mọi thiết bị đã đăng ký của các người dùng. Lỗi gửi không làm hỏng nghiệp vụ. */
const sendToUsers = async (userIds, payload) => {
  if (process.env.PUSH_DISABLED === "1" || !userIds.length) return;
  const subscriptions = await PushSubscription.find({ user_id: { $in: userIds } }).lean();
  if (!subscriptions.length) return;
  const { webpush } = await setup();
  await Promise.all(
    subscriptions.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), {
          TTL: 60 * 60,
          timeout: 10000,
        });
      } catch (err) {
        // Thiết bị đã huỷ đăng ký -> xoá
        if ([404, 410].includes(err.statusCode)) await PushSubscription.deleteOne({ _id: s._id });
        else console.error("[Push] Send failed:", err.statusCode || err.message);
      }
    })
  );
};

module.exports = { getPublicKey, subscribe, unsubscribe, sendToUsers, isAllowedEndpoint };
