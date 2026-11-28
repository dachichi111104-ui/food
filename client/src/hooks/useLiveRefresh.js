import { useEffect, useRef } from "react";
import usePolling from "./usePolling";

/**
 * Tải lại dữ liệu ngay khi server báo có thay đổi; vẫn hỏi định kỳ (thưa) để dự phòng.
 * events: tên sự kiện cần nghe, vd. ["order", "shipments"].
 */
const useLiveRefresh = (task, events, fallbackMs = 30000, enabled = true) => {
  const taskRef = useRef(task);
  const names = events.join(",");

  useEffect(() => {
    taskRef.current = task;
  });

  useEffect(() => {
    if (!enabled) return;
    let timer = null;
    const handle = (e) => {
      if (!names.split(",").includes(e.detail?.name)) return;
      // Gộp nhiều sự kiện đến sát nhau thành một lần tải
      clearTimeout(timer);
      timer = setTimeout(() => taskRef.current(e.detail), 250);
    };
    window.addEventListener("foodgo:event", handle);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("foodgo:event", handle);
    };
  }, [names, enabled]);

  usePolling(task, fallbackMs, enabled);
};

export default useLiveRefresh;
