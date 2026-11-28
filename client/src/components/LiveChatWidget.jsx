import { useState, useEffect, useRef } from "react";
import { MessageCircle, X, Send, User, Store, Truck, ShieldAlert, Loader2, Package, Lock } from "lucide-react";
import { getMessages, sendMessage, getSupportThreads } from "../services/message.service";
import { listMyShopOrders } from "../services/shopOrder.service";
import { listMyOrders } from "../services/order.service";
import { listMyShipments } from "../services/shipment.service";
import { useAuth } from "../context/AuthContext";
import { statusOf, orderCode } from "../utils/order";

const CLOSED = ["COMPLETED", "DELIVERED", "CANCELLED", "REFUNDING", "REFUNDED"];
const ROLE_LABEL = { buyer: "Khách hàng", seller: "Chủ quán", shipper: "Tài xế", admin: "Admin" };

const CHANNELS_BY_ROLE = {
  buyer: [
    { key: "seller", label: "Chủ Quán", Icon: Store },
    { key: "shipper", label: "Tài xế", Icon: Truck },
    { key: "admin", label: "Admin Hỗ trợ", Icon: ShieldAlert },
  ],
  seller: [
    { key: "buyer", label: "Khách hàng", Icon: User },
    { key: "shipper", label: "Tài xế", Icon: Truck },
    { key: "admin", label: "Admin Hỗ trợ", Icon: ShieldAlert },
  ],
  shipper: [
    { key: "buyer", label: "Khách hàng", Icon: User },
    { key: "seller", label: "Chủ Quán", Icon: Store },
    { key: "admin", label: "Admin Hỗ trợ", Icon: ShieldAlert },
  ],
};

/** Danh sách đơn để chọn hội thoại, quy về cùng một dạng { id, status, label } */
const loadOrders = async (role) => {
  if (role === "seller") {
    const res = await listMyShopOrders({ limit: 30 });
    return res.shopOrders.map((o) => ({
      id: o._id, status: o.status, code: orderCode(o.order_id),
      label: `${orderCode(o.order_id)} · ${o.recipient_name} · ${statusOf(o.status).label}`,
    }));
  }
  if (role === "shipper") {
    const res = await listMyShipments({ limit: 30 });
    return res.shipments.filter((s) => s.shop_order).map((s) => {
      const status = s.status === "CANCELLED" ? "CANCELLED" : s.status === "DELIVERED" ? "DELIVERED" : s.shop_order.status;
      return {
        id: s.shop_order.id, status, code: orderCode(s.shop_order.order_id),
        label: `${orderCode(s.shop_order.order_id)} · ${s.shop_order.shop_name} · ${statusOf(status).label}`,
      };
    });
  }
  const res = await listMyOrders({ limit: 30 });
  return res.orders.map((o) => {
    const status = o.shop_order_status || o.status;
    return { id: o._id, status, code: orderCode(o._id), label: `${orderCode(o._id)} · ${o.shop_name || "Đơn hàng"} · ${statusOf(status).label}` };
  });
};

const ChatWindow = ({ user, onClose }) => {
  const role = user.role;
  const isAdmin = role === "admin";
  const channels = CHANNELS_BY_ROLE[role] || [];

  const [channel, setChannel] = useState(channels[0]?.key || "admin");
  const [orders, setOrders] = useState([]);
  const [threads, setThreads] = useState([]);
  const [selectedId, setSelectedId] = useState(""); // mã đơn, hoặc mã người dùng (admin)
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const endRef = useRef(null);
  const requestRef = useRef(0);

  const supportChannel = !isAdmin && channel === "admin";
  const needsSelection = !supportChannel;
  const selectedOrder = orders.find((o) => o.id === selectedId);
  const selectedThread = threads.find((t) => t.user_id === selectedId);
  const isClosed = !isAdmin && !supportChannel && CLOSED.includes(selectedOrder?.status);

  const loadList = async () => {
    try {
      if (isAdmin) {
        const res = await getSupportThreads();
        setThreads(res.threads);
        setSelectedId((id) => id || res.threads[0]?.user_id || "");
      } else {
        const list = await loadOrders(role);
        setOrders(list);
        setSelectedId((id) => (list.some((o) => o.id === id) ? id : list.find((o) => !CLOSED.includes(o.status))?.id || list[0]?.id || ""));
      }
    } catch {
      setErrorMessage("Không tải được danh sách trò chuyện");
    }
  };

  const fetchMessages = async () => {
    const requestId = ++requestRef.current;
    if (needsSelection && !selectedId) return;
    try {
      const params = isAdmin
        ? { user_id: selectedId }
        : supportChannel
        ? { target_role: "admin" }
        : { target_role: channel, order_id: selectedId };
      const data = await getMessages(params);
      if (requestId !== requestRef.current) return;
      setMessages(data.messages || []);
    } catch (err) {
      if (requestId === requestRef.current) setErrorMessage(err.response?.data?.message || "Không thể tải tin nhắn");
    }
  };

  useEffect(() => {
    loadList();
    const timer = setInterval(loadList, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setMessages([]);
    setErrorMessage("");
    fetchMessages();
    const timer = setInterval(() => !document.hidden && fetchMessages(), 3500);
    return () => clearInterval(timer);
  }, [channel, selectedId]);

  const lastId = messages[messages.length - 1]?._id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [lastId]);

  const canType = !isClosed && (!needsSelection || Boolean(selectedId));

  const handleSend = async (e) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending || !canType) return;

    setSending(true);
    setErrorMessage("");
    try {
      const payload = isAdmin
        ? { recipient_id: selectedId, target_role: selectedThread?.user_role, text }
        : supportChannel
        ? { target_role: "admin", text }
        : { target_role: channel, order_id: selectedId, text };
      await sendMessage(payload);
      setInput("");
      await fetchMessages();
    } catch (err) {
      setErrorMessage(err.response?.data?.message || "Lỗi gửi tin nhắn");
    } finally {
      setSending(false);
    }
  };

  const channelLabel = channels.find((c) => c.key === channel)?.label;
  const banner = isAdmin
    ? selectedThread ? `Hỗ trợ ${selectedThread.user_name} (${ROLE_LABEL[selectedThread.user_role]})` : "Chưa có yêu cầu hỗ trợ"
    : supportChannel
    ? "Bạn đang chat với Admin Hỗ trợ"
    : selectedOrder ? `Đang chat với ${channelLabel} · Đơn ${selectedOrder.code}` : "Bạn chưa có đơn hàng để trò chuyện";

  return (
    <div
      className="chat-panel"
      style={{
        width: "clamp(340px, 92vw, 420px)", height: "min(560px, calc(100vh - 100px))", background: "var(--color-white)",
        borderRadius: 20, boxShadow: "0 14px 45px rgba(0,0,0,0.25)", border: "1px solid var(--color-border-light)",
        display: "flex", flexDirection: "column", overflow: "hidden", animation: "slideUp 0.25s ease",
      }}
    >
      <div style={{ padding: "14px 18px", background: "linear-gradient(135deg, #1A365D 0%, #2B6CB0 100%)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MessageCircle size={20} color="#fff" />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>{isAdmin ? "Hộp thư hỗ trợ" : "Kênh Chat Trực Tiếp FoodGo"}</div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>{isAdmin ? "Trả lời người dùng cần hỗ trợ" : "Nhắn theo đơn hàng hoặc gặp Admin"}</div>
          </div>
        </div>
        <button onClick={onClose} aria-label="Đóng chat" style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", opacity: 0.85 }}>
          <X size={20} />
        </button>
      </div>

      {!isAdmin && (
        <div style={{ display: "flex", background: "var(--color-cream-mid)", borderBottom: "1px solid var(--color-border)" }}>
          {channels.map(({ key, label, Icon }) => {
            const active = channel === key;
            return (
              <button key={key} onClick={() => setChannel(key)}
                style={{
                  flex: 1, padding: "9px 4px", border: "none", background: active ? "#fff" : "transparent",
                  color: active ? "var(--color-primary)" : "var(--color-muted)", fontWeight: active ? 700 : 500,
                  fontSize: 11.5, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
                  borderBottom: active ? "2px solid var(--color-primary)" : "2px solid transparent",
                }}>
                <Icon size={13} /> {label}
              </button>
            );
          })}
        </div>
      )}

      {needsSelection && (isAdmin ? threads.length > 0 : orders.length > 0) && (
        <div style={{ padding: "8px 12px", background: "var(--color-cream-pale)", borderBottom: "1px solid var(--color-border)", fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
          {isAdmin ? <User size={14} color="var(--color-primary)" /> : <Package size={14} color="var(--color-primary)" />}
          <span style={{ fontWeight: 700, flexShrink: 0 }}>{isAdmin ? "Người dùng:" : "Đơn hàng:"}</span>
          <select aria-label="Chọn hội thoại" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}
            style={{ flex: 1, minWidth: 0, padding: "4px 8px", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", fontSize: 12 }}>
            {isAdmin
              ? threads.map((t) => (
                  <option key={t.user_id} value={t.user_id}>
                    {t.needs_reply ? "● " : ""}{t.user_name} ({ROLE_LABEL[t.user_role]}) — {t.last_text.slice(0, 30)}
                  </option>
                ))
              : orders.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
      )}

      <div style={{ padding: "6px 14px", background: isClosed ? "#FFF5F5" : "var(--color-primary-pale)", borderBottom: "1px solid var(--color-border-light)", fontSize: 11.5, color: isClosed ? "#C53030" : "var(--color-primary)", fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
        {isClosed && <Lock size={12} />}
        <span>{banner}</span>
      </div>

      {errorMessage && (
        <div role="alert" style={{ padding: "6px 12px", background: "#FED7D7", color: "#9B2C2C", fontSize: 11.5, fontWeight: 600 }}>
          ⚠️ {errorMessage}
        </div>
      )}

      <div style={{ flex: 1, padding: 14, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, background: "var(--color-bg)" }}>
        {messages.length === 0 ? (
          <div style={{ textAlign: "center", color: "var(--color-muted)", fontSize: 13, marginTop: 30 }}>
            <p>Chưa có tin nhắn nào trong cuộc trò chuyện này.</p>
            {canType && <p style={{ fontSize: 12, marginTop: 4 }}>Nhập tin nhắn bên dưới để liên hệ.</p>}
          </div>
        ) : (
          messages.map((m) => {
            const isMe = String(m.sender_id) === String(user.id || user._id);
            return (
              <div key={m._id} style={{ alignSelf: isMe ? "flex-end" : "flex-start", maxWidth: "84%" }}>
                {!isMe && (
                  <div style={{ fontSize: 10.5, color: "var(--color-muted)", marginBottom: 2, fontWeight: 700 }}>
                    {m.sender_name} ({ROLE_LABEL[m.sender_role] || m.sender_role})
                  </div>
                )}
                <div style={{
                  padding: "8px 12px", borderRadius: isMe ? "14px 14px 2px 14px" : "14px 14px 14px 2px",
                  background: isMe ? "var(--color-primary)" : "#fff", color: isMe ? "#fff" : "var(--color-ink)",
                  fontSize: 13, lineHeight: 1.45, boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                  border: isMe ? "none" : "1px solid var(--color-border-light)", overflowWrap: "anywhere",
                }}>
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {isClosed ? (
        <div style={{ padding: 12, background: "#EDF2F7", textAlign: "center", fontSize: 12, color: "#4A5568", fontWeight: 600, borderTop: "1px solid var(--color-border-light)" }}>
          🔒 Đơn hàng đã kết thúc/hủy. Cần giúp đỡ hãy chuyển sang kênh Admin Hỗ trợ.
        </div>
      ) : (
        <form onSubmit={handleSend} style={{ padding: "10px 12px", background: "#fff", borderTop: "1px solid var(--color-border-light)", display: "flex", gap: 8 }}>
          <input type="text" aria-label="Nội dung tin nhắn" placeholder={canType ? "Nhập tin nhắn..." : "Chưa có hội thoại"}
            value={input} maxLength={1000} disabled={!canType} onChange={(e) => setInput(e.target.value)}
            style={{ flex: 1, minWidth: 0, border: "1px solid var(--color-border)", borderRadius: 20, padding: "7px 12px", fontSize: 13 }} />
          <button type="submit" aria-label="Gửi" disabled={sending || !input.trim() || !canType}
            style={{ width: 34, height: 34, borderRadius: "50%", background: "var(--color-primary)", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", opacity: sending || !input.trim() || !canType ? 0.5 : 1, flexShrink: 0 }}>
            {sending ? <Loader2 size={15} className="spin" /> : <Send size={14} />}
          </button>
        </form>
      )}
    </div>
  );
};

const LiveChatWidget = () => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const openChat = () => setOpen(true);
    const closeChat = (e) => e.detail !== "live" && setOpen(false);
    window.addEventListener("foodgo:open-live-chat", openChat);
    window.addEventListener("foodgo:chat-opened", closeChat);
    return () => {
      window.removeEventListener("foodgo:open-live-chat", openChat);
      window.removeEventListener("foodgo:chat-opened", closeChat);
    };
  }, []);

  // Chỉ mở một khung chat tại một thời điểm
  useEffect(() => {
    if (open) window.dispatchEvent(new CustomEvent("foodgo:chat-opened", { detail: "live" }));
  }, [open]);

  if (!user) return null;

  return (
    <div style={{ position: "fixed", bottom: 24, right: open ? 24 : 92, zIndex: open ? 1550 : 1500 }}>
      {open ? (
        <ChatWindow key={user.id} user={user} onClose={() => setOpen(false)} />
      ) : (
        <button
          onClick={() => setOpen(true)}
          style={{ width: 56, height: 56, borderRadius: "50%", background: "linear-gradient(135deg, #1A365D 0%, #2B6CB0 100%)", color: "#fff", border: "none", boxShadow: "0 8px 24px rgba(26, 54, 93, 0.35)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          title="Chat trực tiếp"
          aria-label="Mở chat trực tiếp"
        >
          <MessageCircle size={24} color="#fff" />
        </button>
      )}
    </div>
  );
};

export default LiveChatWidget;
