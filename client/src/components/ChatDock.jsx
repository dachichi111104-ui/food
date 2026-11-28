import { useState, useEffect } from "react";
import { MessageCircle, Sparkles, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useRealtime } from "../context/RealtimeContext";
import ChatbotWidget from "./ChatbotWidget";
import LiveChatWidget from "./LiveChatWidget";

/** MỘT nút nổi cho cả chat trực tiếp và trợ lý, để không che nội dung trên màn hình nhỏ */
const ChatDock = () => {
  const { user } = useAuth();
  const { unreadMessages } = useRealtime();
  const [active, setActive] = useState(null); // null | "menu" | "live" | "bot"
  const unread = unreadMessages.total;

  useEffect(() => {
    const openLive = () => setActive("live");
    window.addEventListener("foodgo:open-live-chat", openLive);
    return () => window.removeEventListener("foodgo:open-live-chat", openLive);
  }, []);

  useEffect(() => {
    if (!user) setActive((a) => (a === "live" ? null : a));
  }, [user]);

  const toggle = () => {
    if (active === "menu") setActive(null);
    else setActive(user ? "menu" : "bot");
  };

  return (
    <>
      <ChatbotWidget open={active === "bot"} onClose={() => setActive(null)} />
      {user && active === "live" && <LiveChatWidget onClose={() => setActive(null)} />}

      {active !== "live" && active !== "bot" && (
        <div className="chat-dock">
          {active === "menu" && (
            <div className="chat-dock-menu">
              <button type="button" onClick={() => setActive("live")}>
                <MessageCircle size={17} /> Chat trực tiếp
                {unread > 0 && <span className="badge badge-danger">{unread}</span>}
              </button>
              <button type="button" onClick={() => setActive("bot")}>
                <Sparkles size={17} /> Trợ lý FoodGo
              </button>
            </div>
          )}
          <button type="button" className="chat-dock-btn" onClick={toggle} aria-expanded={active === "menu"}
            aria-label={`Hỗ trợ và trò chuyện${unread ? ` (${unread} tin chưa đọc)` : ""}`} title="Trò chuyện">
            {active === "menu" ? <X size={22} /> : <MessageCircle size={22} />}
            {unread > 0 && active !== "menu" && <span className="cart-badge">{unread > 99 ? "99+" : unread}</span>}
          </button>
        </div>
      )}
    </>
  );
};

export default ChatDock;
