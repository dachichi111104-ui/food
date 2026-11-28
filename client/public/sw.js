/* Service worker chỉ dùng cho thông báo đẩy */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "FoodGo", body: event.data?.text() };
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Đang mở FoodGo trước mặt thì chuông trong trang đã báo, không hiện thêm
      if (windows.some((w) => w.focused)) return null;
      return self.registration.showNotification(data.title || "FoodGo", {
        body: data.body || "",
        icon: "/favicon.svg",
        data: { url: data.url || "/" },
      });
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => "focus" in w);
      if (open) return open.navigate(url).then((w) => (w || open).focus()).catch(() => self.clients.openWindow(url));
      return self.clients.openWindow(url);
    })
  );
});
