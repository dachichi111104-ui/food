import { useEffect, useRef } from "react";

/** Gọi lại `task` định kỳ khi `enabled`, tạm dừng khi tab trình duyệt bị ẩn. */
const usePolling = (task, intervalMs, enabled = true) => {
  const taskRef = useRef(task);

  useEffect(() => {
    taskRef.current = task;
  });

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (!document.hidden) taskRef.current();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, enabled]);
};

export default usePolling;
