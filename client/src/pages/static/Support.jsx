import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { Search, ShoppingBag, CreditCard, Package, UserCircle, ChevronDown, Mail, Phone, MessageCircle } from "lucide-react";

const FAQ_SECTIONS = [
  {
    category: "Đặt món",
    Icon: ShoppingBag,
    items: [
      { q: "Làm sao để đặt món trên FoodGo?", a: "Chọn quán ăn bạn muốn, thêm món vào giỏ hàng, sau đó vào giỏ hàng, chọn món của một quán và tiến hành thanh toán với địa chỉ giao hàng của bạn." },
      { q: "Tôi có thể đặt từ nhiều quán cùng lúc không?", a: "Không. Mỗi đơn hàng chỉ gồm món của 1 quán. Giỏ hàng vẫn lưu được món của nhiều quán, nhưng bạn đặt và thanh toán từng quán một, mỗi quán là một đơn riêng với phí giao riêng." },
      { q: "Tôi có thể ghi chú cho món ăn hoặc tài xế không?", a: "Có. Bạn ghi chú cho từng món khi thêm vào giỏ (ví dụ ít cay, không hành) và ghi lưu ý cho tài xế ở bước thanh toán." },
      { q: "Vì sao tôi không đặt được món của một quán?", a: "Quán đang ngoài giờ mở cửa hoặc tạm nghỉ. Món vẫn thêm được vào giỏ, bạn đặt khi quán mở lại; giờ mở cửa hiển thị ở trang của quán." },
      { q: "Tôi có thể hủy đơn hàng không?", a: "Bạn có thể hủy đơn khi đơn đang \"Chờ thanh toán\" hoặc \"Đã xác nhận\". Khi quán đã bắt đầu chuẩn bị món thì không hủy trực tiếp được, hãy liên hệ hỗ trợ." },
    ],
  },
  {
    category: "Thanh toán",
    Icon: CreditCard,
    items: [
      { q: "FoodGo hỗ trợ phương thức thanh toán nào?", a: "FoodGo hỗ trợ thanh toán khi nhận hàng (COD) và thanh toán trực tuyến qua VNPay (hiện chạy ở môi trường thử nghiệm Sandbox)." },
      { q: "Phí giao hàng được tính như thế nào?", a: "Khi quán và địa chỉ của bạn đều đã ghim vị trí trên bản đồ: 12.000đ cho 2km đầu, thêm 3.000đ cho mỗi km tiếp theo, phạm vi giao tối đa 30km. Nếu chưa có vị trí, phí giao cố định là 15.000đ." },
      { q: "Đơn VNPay chưa thanh toán thì sao?", a: "Bạn có thể bấm \"Thanh toán lại\" trong lịch sử đơn hàng. Đơn không được thanh toán trong 24 giờ sẽ tự động hủy." },
      { q: "Tôi có được hoàn tiền khi đơn bị hủy không?", a: "Đơn đã thanh toán trực tuyến mà bị hủy sẽ chuyển sang trạng thái \"Đang hoàn tiền\". Quản trị viên gửi yêu cầu hoàn tiền qua VNPay, hoặc chuyển khoản thủ công nếu cổng không hoàn được; tiền thường về trong 3–7 ngày làm việc tùy ngân hàng." },
    ],
  },
  {
    category: "Đơn hàng & Giao hàng",
    Icon: Package,
    items: [
      { q: "Đơn hàng được xử lý theo trình tự nào?", a: "Đặt đơn xong, quán và tài xế cùng thấy đơn. Tài xế nhận đơn rồi tới quán trong lúc quán làm món. Quán báo \"Món đã xong\", bàn giao cho tài xế; tài xế xác nhận đã lấy hàng, giao tới bạn và xác nhận giao thành công." },
      { q: "Làm sao để theo dõi đơn hàng?", a: "Vào \"Đơn hàng của tôi\" và mở đơn: bạn thấy trạng thái (Đã xác nhận → Chuẩn bị → Đang giao → Hoàn tất), thông tin tài xế và bản đồ giao hàng. Trang tự cập nhật." },
      { q: "Vì sao tôi chưa thấy tài xế trên bản đồ?", a: "Vị trí tài xế chỉ hiện sau khi tài xế nhận đơn, bật chia sẻ vị trí và đang mở trang giao hàng trên điện thoại của họ." },
      { q: "Làm sao để nhận thông báo về đơn hàng?", a: "Bấm biểu tượng chuông trên thanh đầu trang để xem thông báo. Trong đó bạn có thể bật thông báo đẩy để được báo ngay cả khi không mở FoodGo (trình duyệt phải hỗ trợ và bạn cho phép)." },
      { q: "Tôi nhận được món không đúng như đã đặt, phải làm sao?", a: "Mở chi tiết đơn đã giao, bấm \"Khiếu nại / Phản ánh đơn này\", chọn lý do và gửi kèm ảnh minh chứng. Quản trị viên sẽ xem xét và xử lý." },
    ],
  },
  {
    category: "Tài khoản & Đối tác",
    Icon: UserCircle,
    items: [
      { q: "Làm sao để đăng ký bán hàng trên FoodGo?", a: "Đăng ký tài khoản với vai trò \"Người bán\", tạo hồ sơ quán ăn và ghim vị trí quán trên bản đồ. Quản trị viên sẽ duyệt hồ sơ trước khi quán mở bán." },
      { q: "Làm sao để làm tài xế giao hàng?", a: "Đăng ký tài khoản với vai trò \"Tài xế\" và chờ Quản trị viên duyệt. Sau khi được duyệt, bạn nhận đơn tại trang Đơn giao hàng; số đơn giữ cùng lúc có giới hạn." },
      { q: "Tôi quên mật khẩu, làm sao để lấy lại?", a: "Bấm \"Quên mật khẩu\" ở trang đăng nhập, nhập email và làm theo liên kết được gửi tới hộp thư (hiệu lực 15 phút)." },
    ],
  },
];

const AccordionItem = ({ item, isOpen, onToggle }) => (
  <div style={{ borderBottom: "1px solid var(--color-border-light)" }}>
    <button onClick={onToggle} style={{
      width: "100%", textAlign: "left",
      background: isOpen ? "var(--color-primary-pale)" : "transparent",
      border: "none", padding: "18px 24px", fontSize: 15, fontWeight: 600,
      display: "flex", justifyContent: "space-between", alignItems: "center",
      cursor: "pointer", color: isOpen ? "var(--color-primary)" : "var(--color-ink)",
      transition: "background 0.2s ease, color 0.2s ease", gap: 12,
    }}>
      <span>{item.q}</span>
      <ChevronDown size={18} color="var(--color-primary)" style={{
        transform: isOpen ? "rotate(180deg)" : "none",
        transition: "transform 0.25s ease", flexShrink: 0,
      }} />
    </button>
    <div style={{ maxHeight: isOpen ? 400 : 0, overflow: "hidden", transition: "max-height 0.3s ease" }}>
      <div style={{ padding: "4px 24px 20px", fontSize: 14.5, lineHeight: 1.75, color: "var(--color-muted)" }}>
        {item.a}
      </div>
    </div>
  </div>
);

const Support = () => {
  const [activeSection, setActiveSection] = useState(0);
  const [openIndex, setOpenIndex] = useState(0);
  const [searchQ, setSearchQ] = useState("");
  const { user } = useAuth();
  const navigate = useNavigate();

  const openSupportChat = () => {
    if (!user) navigate("/login");
    else window.dispatchEvent(new Event("foodgo:open-live-chat"));
  };

  const currentSection = FAQ_SECTIONS[activeSection];
  const filteredItems = searchQ
    ? FAQ_SECTIONS.flatMap((s) => s.items).filter(
        (item) => item.q.toLowerCase().includes(searchQ.toLowerCase()) || item.a.toLowerCase().includes(searchQ.toLowerCase())
      )
    : currentSection.items;

  return (
    <div>
      {/* Hero */}
      <section style={{
        background: "linear-gradient(135deg, var(--color-cream-mid) 0%, var(--color-cream) 100%)",
        padding: "56px 0", borderBottom: "1px solid var(--color-border)",
      }}>
        <div className="container" style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: "clamp(26px, 4vw, 38px)", marginBottom: 12 }}>Trung tâm hỗ trợ</h1>
          <p className="text-muted" style={{ fontSize: 16, marginBottom: 32 }}>
            Tìm câu trả lời nhanh cho mọi thắc mắc của bạn
          </p>

          {/* Search */}
          <div style={{ maxWidth: 480, margin: "0 auto", position: "relative" }}>
            <Search size={18} style={{
              position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)",
              color: "var(--color-muted)", pointerEvents: "none",
            }} />
            <input
              className="input input-pill"
              type="text"
              placeholder="Tìm kiếm câu hỏi..."
              value={searchQ}
              onChange={(e) => { setSearchQ(e.target.value); setOpenIndex(-1); }}
              style={{ paddingLeft: 48, background: "var(--color-white)" }}
            />
          </div>
        </div>
      </section>

      {/* Content */}
      <section style={{ background: "var(--color-bg)", padding: "48px 0 80px" }}>
        <div className="container">
          <div className={searchQ ? "" : "layout-support"}>

            {/* Category sidebar */}
            {!searchQ && (
              <div className="sticky-side">
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {FAQ_SECTIONS.map((section, i) => (
                    <button
                      key={section.category}
                      onClick={() => { setActiveSection(i); setOpenIndex(0); }}
                      style={{
                        textAlign: "left", padding: "11px 16px", border: "none",
                        borderRadius: "var(--radius-sm)",
                        background: activeSection === i ? "var(--color-primary-pale)" : "transparent",
                        color: activeSection === i ? "var(--color-primary)" : "var(--color-muted)",
                        fontWeight: activeSection === i ? 700 : 500, fontSize: 14,
                        cursor: "pointer", transition: "all 0.15s ease",
                        borderLeft: activeSection === i ? "3px solid var(--color-primary)" : "3px solid transparent",
                        display: "flex", alignItems: "center", gap: 10,
                      }}
                    >
                      <section.Icon size={15} />
                      {section.category}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* FAQ Accordion */}
            <div>
              {searchQ && (
                <p className="text-muted" style={{ marginBottom: 16, fontSize: 14 }}>
                  Tìm thấy {filteredItems.length} kết quả cho &ldquo;{searchQ}&rdquo;
                </p>
              )}

              {filteredItems.length > 0 ? (
                <div className="card" style={{ overflow: "hidden" }}>
                  {filteredItems.map((item, idx) => (
                    <AccordionItem key={idx} item={item} isOpen={openIndex === idx}
                      onToggle={() => setOpenIndex(openIndex === idx ? -1 : idx)} />
                  ))}
                </div>
              ) : (
                <div className="empty-state card card-body" style={{ padding: 48 }}>
                  <div style={{ marginBottom: 16 }}><Search size={40} style={{ opacity: 0.3, margin: "0 auto" }} /></div>
                  <div className="empty-state-title">Không tìm thấy câu trả lời</div>
                  <p className="empty-state-desc">Thử tìm với từ khoá khác hoặc liên hệ hỗ trợ bên dưới.</p>
                </div>
              )}
            </div>
          </div>

          {/* Contact card */}
          <div className="card card-body" style={{ marginTop: 40, textAlign: "center", padding: 40 }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: "var(--color-cream-mid)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
              <Mail size={24} color="var(--color-primary)" />
            </div>
            <h3 style={{ fontSize: 20, marginBottom: 8 }}>Vẫn cần trợ giúp?</h3>
            <p className="text-muted" style={{ marginBottom: 28, fontSize: 14.5 }}>
              Nhắn trực tiếp cho Admin trong khung chat (chọn kênh "Admin Hỗ trợ") hoặc liên hệ qua email, điện thoại.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <button type="button" onClick={openSupportChat} className="btn btn-primary"
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <MessageCircle size={15} /> {user ? "Chat với Admin" : "Đăng nhập để chat"}
              </button>
              <a href="mailto:support@foodgo.vn" className="btn btn-outline"
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Mail size={15} /> support@foodgo.vn
              </a>
              <a href="tel:19001234" className="btn btn-outline"
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Phone size={15} /> 1900 1234
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Support;