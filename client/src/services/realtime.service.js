import api from "./api";

export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export const listNotifications = () => api.get("/notifications").then((r) => r.data);
export const readAllNotifications = () => api.patch("/notifications/read-all").then((r) => r.data);
export const getUnreadMessages = () => api.get("/messages/unread").then((r) => r.data);

/**
 * Nghe luồng sự kiện của server. Dùng fetch (không dùng EventSource) để gửi token qua header.
 * onEvent(tên, dữ liệu); tự kết nối lại khi rớt mạng. Trả về hàm ngắt kết nối.
 */
export const connectEvents = (token, onEvent) => {
  const controller = new AbortController();
  let delay = 2000;

  const run = async () => {
    while (!controller.signal.aborted) {
      try {
        const res = await fetch(`${API_URL}/events`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (res.status === 401 || res.status === 404) return; // phiên hết hạn hoặc server bản cũ
        if (!res.ok || !res.body) throw new Error("stream unavailable");
        delay = 2000;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop();
          for (const block of blocks) {
            const name = block.match(/^event: (.*)$/m)?.[1];
            const data = block.match(/^data: (.*)$/m)?.[1];
            if (name && data) onEvent(name, JSON.parse(data));
          }
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 30000);
    }
  };

  run();
  return () => controller.abort();
};
