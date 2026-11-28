import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Bell, BellRing, CheckCheck, X } from "lucide-react";
import { useRealtime } from "../context/RealtimeContext";
import { enablePush, isPushEnabled, pushSupported } from "../utils/push";

const timeAgo = (value) => {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`;
  return new Date(value).toLocaleDateString("vi-VN");
};

const NotificationBell = () => {
  const { notifications, unreadCount, markAllRead, toast, setToast } = useRealtime();
  const [open, setOpen] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [pushError, setPushError] = useState("");
  const boxRef = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    isPushEnabled().then(setPushOn).catch(() => {});
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) setToast(null);
    if (!next && unreadCount) markAllRead();
  };

  const go = (item) => {
    setOpen(false);
    setToast(null);
    markAllRead();
    navigate(item.url || "/");
  };

  const handleEnablePush = async () => {
    setPushError("");
    try {
      await enablePush();
      setPushOn(true);
    } catch (err) {
      setPushError(err.response?.data?.message || err.message || "Không bật được thông báo đẩy");
    }
  };

  return (
    <div ref={boxRef} className="notify">
      <button type="button" className="nav-icon-btn" onClick={toggle} aria-expanded={open}
        aria-label={`Thông báo${unreadCount ? ` (${unreadCount} chưa đọc)` : ""}`} title="Thông báo" style={{ position: "relative", border: "none", cursor: "pointer" }}>
        <Bell size={18} />
        {unreadCount > 0 && <span className="cart-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>

      {open && (
        <div className="notify-panel">
          <div className="notify-head">
            <strong>Thông báo</strong>
            <button type="button" className="notify-link" onClick={markAllRead} disabled={!unreadCount}>
              <CheckCheck size={14} /> Đã đọc hết
            </button>
          </div>

          {pushSupported() && !pushOn && (
            <button type="button" className="notify-push" onClick={handleEnablePush}>
              <BellRing size={15} /> Bật thông báo đẩy (nhận cả khi đã đóng trang)
            </button>
          )}
          {pushError && <div className="alert alert-error" style={{ margin: 8, fontSize: 12 }}>{pushError}</div>}

          <div className="notify-list">
            {notifications.length === 0 ? (
              <p className="text-muted" style={{ padding: 24, textAlign: "center", fontSize: 13 }}>Chưa có thông báo nào.</p>
            ) : (
              notifications.map((n) => (
                <button type="button" key={n._id} className={`notify-item${n.read_at ? "" : " unread"}`} onClick={() => go(n)}>
                  <span style={{ fontWeight: 700 }}>{n.title}</span>
                  <span>{n.body}</span>
                  <small>{timeAgo(n.createdAt)}</small>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {toast && !open && (
        <div className="notify-toast" role="status">
          <button type="button" className="notify-toast-body" onClick={() => go(toast)}>
            <strong>{toast.title}</strong>
            <span>{toast.body}</span>
          </button>
          <button type="button" aria-label="Đóng" onClick={() => setToast(null)} className="notify-link"><X size={15} /></button>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
