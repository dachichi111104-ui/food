import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "./AuthContext";
import {
  connectEvents, listNotifications, readAllNotifications, getUnreadMessages,
} from "../services/realtime.service";

const RealtimeContext = createContext(null);
const EMPTY_UNREAD = { total: 0, support: 0, orders: [], by_user: {} };

/** Một kết nối thời gian thực cho cả ứng dụng: thông báo, tin chưa đọc và sự kiện đơn hàng */
export const RealtimeProvider = ({ children }) => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(EMPTY_UNREAD);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const refreshUnread = useCallback(() => {
    getUnreadMessages().then(setUnreadMessages).catch(() => {});
  }, []);

  const refreshNotifications = useCallback(() => {
    listNotifications()
      .then((data) => {
        setNotifications(data.notifications);
        setUnreadCount(data.unread);
      })
      .catch(() => {});
  }, []);

  const markAllRead = async () => {
    await readAllNotifications().catch(() => {});
    refreshNotifications();
  };

  useEffect(() => {
    setNotifications([]);
    setUnreadCount(0);
    setUnreadMessages(EMPTY_UNREAD);
    setToast(null);
    if (!user) return;

    refreshNotifications();
    refreshUnread();
    const disconnect = connectEvents(localStorage.getItem("token"), (name, data) => {
      // Các trang đang mở tự tải lại phần liên quan
      window.dispatchEvent(new CustomEvent("foodgo:event", { detail: { name, data } }));
      if (name === "notification") {
        setNotifications((list) => [data, ...list.filter((n) => n._id !== data._id)].slice(0, 30));
        setUnreadCount((n) => n + 1);
        setToast(data);
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 5000);
      }
      if (name === "message") refreshUnread();
    });

    // Dự phòng khi mạng chặn luồng sự kiện
    const timer = setInterval(() => {
      if (!document.hidden) {
        refreshUnread();
        refreshNotifications();
      }
    }, 60000);

    return () => {
      disconnect();
      clearInterval(timer);
      clearTimeout(toastTimer.current);
    };
  }, [user?.id]);

  return (
    <RealtimeContext.Provider
      value={{ notifications, unreadCount, unreadMessages, toast, setToast, markAllRead, refreshUnread }}
    >
      {children}
    </RealtimeContext.Provider>
  );
};

export const useRealtime = () => useContext(RealtimeContext);
