/** Đăng ký / huỷ thông báo đẩy của trình duyệt này */
import api from "../services/api";

export const pushSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const decodeKey = (key) => {
  const padded = (key + "=".repeat((4 - (key.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

const currentSubscription = async () => {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
};

export const isPushEnabled = async () =>
  pushSupported() && Notification.permission === "granted" && Boolean(await currentSubscription());

export const enablePush = async () => {
  if (!pushSupported()) throw new Error("Trình duyệt này không hỗ trợ thông báo đẩy");
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Bạn chưa cho phép thông báo. Hãy bật quyền thông báo cho trang web.");
  }
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const { data } = await api.get("/push/public-key");
  const subscription =
    (await registration.pushManager.getSubscription()) ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(data.publicKey),
    }));
  await api.post("/push/subscribe", { subscription: subscription.toJSON() });
};

/** Gọi khi đăng xuất: thiết bị không còn nhận thông báo của tài khoản cũ */
export const disablePush = async (token) => {
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    if (token) {
      await api.post("/push/unsubscribe", { endpoint }, { headers: { Authorization: `Bearer ${token}` } });
    }
  } catch {
    // đăng xuất vẫn tiếp tục dù huỷ thông báo thất bại
  }
};
