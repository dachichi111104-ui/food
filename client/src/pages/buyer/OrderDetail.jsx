import { useState, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { getOrderDetail, cancelOrder, reorder } from "../../services/order.service";
import { createPayment } from "../../services/payment.service";
import { useCart } from "../../context/CartContext";
import { createReview, createShipperReview, getShipperReview } from "../../services/review.service";
import { createReport } from "../../services/report.service";
import DeliveryMap from "../../components/DeliveryMap";
import useLiveRefresh from "../../hooks/useLiveRefresh";
import { compressImage } from "../../utils/image";
import { orderCode, money, isPaid } from "../../utils/order";
import { ArrowLeft, Star, CheckCircle2, XCircle, Clock, Truck, Package, AlertCircle, Loader2, AlertTriangle, Upload, Camera, Bike, Store, CreditCard, RotateCcw } from "lucide-react";

const SHOP_ORDER_STATUS = {
  PENDING_PAYMENT:   { label: "Chờ thanh toán",         step: 0, badge: "badge-warning",  Icon: Clock },
  CONFIRMED:         { label: "Đã xác nhận",             step: 1, badge: "badge-primary",  Icon: CheckCircle2 },
  PREPARING:         { label: "Đang chuẩn bị",           step: 2, badge: "badge-warning",  Icon: Package },
  HANDED_TO_SHIPPER: { label: "Đang giao",               step: 3, badge: "badge-primary",  Icon: Truck },
  DELIVERED:         { label: "Đã giao thành công",      step: 5, badge: "badge-success",  Icon: CheckCircle2 },
  COMPLETED:         { label: "Hoàn tất",                step: 5, badge: "badge-success",  Icon: CheckCircle2 },
  CANCELLED:         { label: "Đã hủy",                  step: -1, badge: "badge-danger",  Icon: XCircle },
  REFUNDING:         { label: "Đang hoàn tiền",          step: -1, badge: "badge-warning", Icon: Clock },
  REFUNDED:          { label: "Đã hoàn tiền",            step: -1, badge: "badge-success", Icon: CheckCircle2 },
};

const STEPS = [
  { label: "Xác nhận", Icon: CheckCircle2 },
  { label: "Chuẩn bị", Icon: Package },
  { label: "Đang giao", Icon: Truck },
  { label: "Đã giao", Icon: CheckCircle2 },
  { label: "Hoàn tất", Icon: CheckCircle2 },
];

/* Food Review Component */
const ReviewBox = ({ item }) => {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [savedReview, setSavedReview] = useState(item.review || null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (item.review) {
      setSavedReview(item.review);
    }
  }, [item.review]);

  const handleSubmit = async () => {
    setSubmitting(true); setError("");
    try {
      const res = await createReview({ order_item_id: item._id, rating, comment });
      setSavedReview(res.review || { rating, comment });
    } catch (err) {
      const msg = err.response?.data?.message || "Gửi đánh giá thất bại";
      if (msg.toLowerCase().includes("đã được gửi đánh giá")) {
        setSavedReview({ rating: 5, comment: comment || "Đã gửi đánh giá trước đó" });
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (savedReview) return (
    <div style={{ padding: "8px 12px", background: "var(--color-primary-pale)", borderRadius: "var(--radius-xs)", fontSize: 13, color: "var(--color-primary)", marginTop: 8, display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
      <Star size={14} fill="var(--color-primary)" color="var(--color-primary)" /> Đã đánh giá món ăn ({savedReview.rating}/5 ⭐): "{savedReview.comment || 'Ngon hợp vị'}"
    </div>
  );

  return (
    <div style={{ background: "var(--color-cream-mid)", border: "1px solid var(--color-border)", padding: "12px 14px", borderRadius: "var(--radius-sm)", marginTop: 10 }}>
      <p style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700 }}>Đánh giá chất lượng món ăn</p>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        {[1, 2, 3, 4, 5].map((r) => (
          <button key={r} onClick={() => setRating(r)} type="button" style={{ background: "none", border: "none", cursor: "pointer", padding: 2 }}>
            <Star size={20} fill={r <= rating ? "#C9A15A" : "none"} color={r <= rating ? "#C9A15A" : "var(--color-border)"} />
          </button>
        ))}
      </div>
      <textarea
        className="input" placeholder="Nhận xét của bạn về hương vị món ăn..."
        value={comment} onChange={(e) => setComment(e.target.value)}
        style={{ minHeight: 54, resize: "vertical", marginBottom: 8, fontSize: 13 }}
      />
      {error && <p style={{ color: "var(--color-danger)", fontSize: 12, margin: "0 0 6px" }}>{error}</p>}
      <button onClick={handleSubmit} disabled={submitting} className="btn btn-primary btn-sm" style={{ fontSize: 12 }}>
        {submitting ? "Đang gửi..." : "Gửi đánh giá món ăn"}
      </button>
    </div>
  );
};

/* Shipper Review Component */
const ShipperReviewBox = ({ shopOrderId }) => {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [savedReview, setSavedReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getShipperReview(shopOrderId)
      .then((res) => {
        if (res.review) setSavedReview(res.review);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [shopOrderId]);

  const handleSubmit = async () => {
    setSubmitting(true); setError("");
    try {
      const res = await createShipperReview({ shop_order_id: shopOrderId, rating, comment });
      setSavedReview(res.review || { rating, comment });
    } catch (err) {
      setError(err.response?.data?.message || "Gửi đánh giá Shipper thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return null;

  if (savedReview) return (
    <div style={{ padding: "10px 14px", background: "var(--color-primary-pale)", borderRadius: "var(--radius-sm)", fontSize: 13, color: "var(--color-primary)", marginTop: 12, display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
      <Bike size={16} /> Đã đánh giá Shipper ({savedReview.rating}/5 ⭐): "{savedReview.comment || 'Tài xế giao nhanh, thân thiện'}"
    </div>
  );

  return (
    <div style={{ background: "var(--color-cream-pale)", border: "1px solid var(--color-border)", padding: "14px 16px", borderRadius: "var(--radius-sm)", marginTop: 14 }}>
      <p style={{ margin: "0 0 8px", fontSize: 13.5, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
        <Bike size={16} color="var(--color-primary)" /> Đánh giá thái độ & tốc độ của Tài xế Shipper
      </p>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        {[1, 2, 3, 4, 5].map((r) => (
          <button key={r} onClick={() => setRating(r)} type="button" style={{ background: "none", border: "none", cursor: "pointer", padding: 2 }}>
            <Star size={20} fill={r <= rating ? "#C9A15A" : "none"} color={r <= rating ? "#C9A15A" : "var(--color-border)"} />
          </button>
        ))}
      </div>
      <input
        className="input" placeholder="Tài xế giao hàng đúng hẹn, lịch sự..."
        value={comment} onChange={(e) => setComment(e.target.value)}
        style={{ marginBottom: 8, fontSize: 13 }}
      />
      {error && <p style={{ color: "var(--color-danger)", fontSize: 12, margin: "0 0 6px" }}>{error}</p>}
      <button onClick={handleSubmit} disabled={submitting} className="btn btn-outline btn-sm" style={{ fontSize: 12 }}>
        {submitting ? "Đang gửi..." : "Gửi đánh giá Shipper"}
      </button>
    </div>
  );
};

const OrderDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { refreshCartCount } = useCart();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [paying, setPaying] = useState(false);
  const [reordering, setReordering] = useState(false);

  /* Complaint modal state */
  const [showComplaintModal, setShowComplaintModal] = useState(false);
  const [complaintShopOrderId, setComplaintShopOrderId] = useState(null);
  const [targetType, setTargetType] = useState("shop"); // 'shop' | 'shipper'
  const [complaintReason, setComplaintReason] = useState("Giao thiếu món / sai món");
  const [complaintDesc, setComplaintDesc] = useState("");
  const [proofImages, setProofImages] = useState([]);
  const [complaintSubmitting, setComplaintSubmitting] = useState(false);
  const [complaintMsg, setComplaintMsg] = useState("");
  const [complaintError, setComplaintError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);

  const fetchData = async () => {
    try { setData(await getOrderDetail(id)); }
    catch (err) { setError(err.response?.data?.message || "Không tải được đơn hàng"); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    setLoading(true);
    setData(null);
    setError("");
    fetchData();
  }, [id]);

  // Tự cập nhật trạng thái và vị trí tài xế khi đơn còn đang xử lý
  const isActiveOrder = Boolean(
    data?.shopOrders?.some((so) => ["CONFIRMED", "PREPARING", "HANDED_TO_SHIPPER"].includes(so.status))
  );
  useLiveRefresh(
    () => getOrderDetail(id).then(setData).catch(() => {}),
    ["order", "location"],
    30000,
    isActiveOrder
  );

  const handleRetryPayment = async () => {
    setPaying(true);
    setError("");
    try {
      const res = await createPayment(id);
      if (res.paymentUrl) {
        window.location.href = res.paymentUrl;
      }
    } catch (err) {
      setError(err.response?.data?.message || "Không thể khởi tạo thanh toán VNPay. Vui lòng thử lại!");
      setPaying(false);
    }
  };

  const handleReorder = async () => {
    setReordering(true);
    setError("");
    try {
      await reorder(id);
      await refreshCartCount();
      navigate("/cart");
    } catch (err) {
      setError(err.response?.data?.message || "Không thể mua lại đơn này. Món ăn có thể đã hết hàng!");
      setReordering(false);
    }
  };

  const handleCancel = async () => {
    setActionLoading(true);
    setError("");
    try { setData(await cancelOrder(id)); }
    catch (err) { setError(err.response?.data?.message || "Hủy đơn thất bại"); await fetchData(); }
    finally { setActionLoading(false); setConfirmCancel(false); }
  };

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 4 - proofImages.length);
    e.target.value = "";
    setComplaintError("");
    try {
      const images = await Promise.all(files.map((file) => compressImage(file)));
      setProofImages((prev) => [...prev, ...images].slice(0, 4));
    } catch (err) {
      setComplaintError(err.message);
    }
  };

  const handleSubmitComplaint = async (e) => {
    e.preventDefault();
    setComplaintSubmitting(true);
    setComplaintError("");
    try {
      await createReport({
        shop_order_id: complaintShopOrderId,
        target_type: targetType,
        reason: complaintReason,
        description: complaintDesc,
        images: proofImages,
      });
      setComplaintMsg(`Đã gửi khiếu nại (${targetType === "shop" ? "Chủ Quán" : "Tài xế Shipper"}) tới Admin. Admin sẽ xem xét và xử lý.`);
      setTimeout(() => {
        setShowComplaintModal(false);
        setComplaintMsg("");
        setComplaintDesc("");
        setProofImages([]);
      }, 1800);
    } catch (err) {
      setComplaintError(err.response?.data?.message || "Gửi khiếu nại thất bại. Vui lòng thử lại!");
    } finally {
      setComplaintSubmitting(false);
    }
  };

  if (loading) return (
    <div className="container" style={{ padding: "40px 32px" }}>
      <div className="spinner-wrap"><div className="spinner" /><span>Đang tải đơn hàng...</span></div>
    </div>
  );
  if (!data) return (
    <div className="container" style={{ padding: "60px 32px", maxWidth: 640 }}>
      <div className="alert alert-error">{error}</div>
      <Link to="/orders" className="btn btn-outline" style={{ marginTop: 16 }}>← Lịch sử đơn hàng</Link>
    </div>
  );

  const { order, shopOrders } = data;

  return (
    <div style={{ background: "var(--color-bg)", minHeight: "60vh", padding: "40px 0 64px" }}>
      {confirmCancel && (
        <div className="logout-modal-overlay" onClick={() => setConfirmCancel(false)}>
          <div className="logout-modal" onClick={(e) => e.stopPropagation()}>
            <div className="logout-modal-icon"><XCircle size={24} color="var(--color-danger)" /></div>
            <div className="logout-modal-title">Hủy đơn hàng này?</div>
            <p className="logout-modal-desc">
              Đơn {orderCode(order._id)} sẽ bị hủy. Nếu bạn đã thanh toán online, khoản tiền sẽ được chuyển sang chờ hoàn.
            </p>
            <div className="logout-modal-actions">
              <button className="btn btn-outline" onClick={() => setConfirmCancel(false)}>Giữ đơn</button>
              <button className="btn btn-danger" onClick={handleCancel} disabled={actionLoading}>
                {actionLoading ? "Đang hủy..." : "Hủy đơn"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complaint Modal */}
      {showComplaintModal && (
        <div className="logout-modal-overlay" onClick={() => setShowComplaintModal(false)}>
          <div className="logout-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520, textAlign: "left" }}>
            <h3 style={{ fontSize: 18, marginBottom: 12, display: "flex", alignItems: "center", gap: 8, color: "var(--color-danger)" }}>
              <AlertTriangle size={20} /> Gửi Khiếu nại / Phản ánh đơn hàng
            </h3>

            {complaintMsg && <div className="alert alert-success" style={{ marginBottom: 14, fontSize: 13 }}>{complaintMsg}</div>}
            {complaintError && <div className="alert alert-error" style={{ marginBottom: 14, fontSize: 13 }}>{complaintError}</div>}

            <form onSubmit={handleSubmitComplaint} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* Target Selector */}
              <div className="field">
                <label>Đối tượng khiếu nại *</label>
                <div style={{ display: "flex", gap: 10 }}>
                  <button
                    type="button"
                    className={`btn ${targetType === "shop" ? "btn-primary" : "btn-outline"} btn-sm`}
                    onClick={() => { setTargetType("shop"); setComplaintReason("Giao thiếu món / sai món"); }}
                    style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                  >
                    <Store size={14} /> Khiếu nại Chủ Quán
                  </button>
                  <button
                    type="button"
                    className={`btn ${targetType === "shipper" ? "btn-primary" : "btn-outline"} btn-sm`}
                    onClick={() => { setTargetType("shipper"); setComplaintReason("Shipper có thái độ xấu / không lịch sự"); }}
                    style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                  >
                    <Bike size={14} /> Khiếu nại Tài xế Shipper
                  </button>
                </div>
              </div>

              <div className="field">
                <label>Lý do khiếu nại *</label>
                {targetType === "shop" ? (
                  <select className="input" value={complaintReason} onChange={(e) => setComplaintReason(e.target.value)}>
                    <option value="Giao thiếu món / sai món">Giao thiếu món / sai món</option>
                    <option value="Đồ ăn hư hỏng / đổ vỡ / ôi thiu">Đồ ăn hư hỏng / đổ vỡ / ôi thiu</option>
                    <option value="Chất lượng đồ ăn kém xa quảng cáo">Chất lượng đồ ăn kém xa quảng cáo</option>
                    <option value="Khác">Lý do khác</option>
                  </select>
                ) : (
                  <select className="input" value={complaintReason} onChange={(e) => setComplaintReason(e.target.value)}>
                    <option value="Shipper có thái độ xấu / không lịch sự">Shipper có thái độ xấu / không lịch sự</option>
                    <option value="Giao hàng quá chậm / không đúng giờ">Giao hàng quá chậm / không đúng giờ</option>
                    <option value="Làm đổ vỡ / dập nát hộp đồ ăn">Làm đổ vỡ / dập nát hộp đồ ăn</option>
                    <option value="Thu tiền sai so với tổng đơn">Thu tiền sai so với tổng đơn</option>
                    <option value="Khác">Lý do khác</option>
                  </select>
                )}
              </div>

              <div className="field">
                <label>Mô tả chi tiết sự cố</label>
                <textarea
                  className="input"
                  placeholder="Mô tả sự cố bạn gặp phải..."
                  value={complaintDesc}
                  onChange={(e) => setComplaintDesc(e.target.value)}
                  style={{ minHeight: 70, resize: "vertical" }}
                />
              </div>

              {/* Upload Proof Images */}
              <div className="field">
                <label>Hình ảnh minh chứng (tối đa 4 ảnh)</label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {proofImages.map((imgSrc, idx) => (
                    <div key={idx} style={{ position: "relative", width: 60, height: 60, borderRadius: 8, overflow: "hidden", border: "1px solid var(--color-border)" }}>
                      <img src={imgSrc} alt="Proof" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      <button
                        type="button"
                        onClick={() => setProofImages((prev) => prev.filter((_, i) => i !== idx))}
                        style={{ position: "absolute", top: 2, right: 2, background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", borderRadius: "50%", width: 18, height: 18, fontSize: 10, cursor: "pointer" }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  {proofImages.length < 4 && (
                    <label className="btn btn-outline btn-sm" style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
                      <Camera size={14} /> Thêm ảnh
                      <input type="file" accept="image/*" multiple onChange={handleImageUpload} style={{ display: "none" }} />
                    </label>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowComplaintModal(false)}>Hủy</button>
                <button type="submit" className="btn btn-danger btn-sm" disabled={complaintSubmitting || Boolean(complaintMsg)}>
                  {complaintSubmitting ? "Đang gửi..." : "Gửi khiếu nại tới Admin"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="container" style={{ maxWidth: 760 }}>
        <Link to="/orders" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5, color: "var(--color-muted)", marginBottom: 24, textDecoration: "none" }}>
          <ArrowLeft size={15} /> Lịch sử đơn hàng
        </Link>

        {/* Pending Payment Warning & Retry Action */}
        {order.status === "PENDING_PAYMENT" && order.payment_method !== "COD" && (
          <div
            className="card card-body"
            style={{
              marginBottom: 20,
              padding: "16px 20px",
              background: "linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)",
              border: "1px solid #FCD34D",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    background: "#FDE68A",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <Clock size={22} color="#D97706" />
                </div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16, color: "#92400E" }}>
                    Đơn hàng đang chờ thanh toán qua VNPay
                  </div>
                  <div style={{ fontSize: 13, color: "#B45309", marginTop: 2 }}>
                    Bạn chưa hoàn tất thanh toán. Vui lòng thanh toán để quán ăn bắt đầu chuẩn bị món.
                  </div>
                </div>
              </div>

              <button
                onClick={handleRetryPayment}
                disabled={paying}
                className="btn btn-primary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  fontWeight: 700,
                  padding: "10px 20px",
                  fontSize: 14,
                }}
              >
                {paying ? <Loader2 size={16} className="spin" /> : <CreditCard size={16} />}
                {paying ? "Đang kết nối VNPay..." : "Thanh toán lại ngay"}
              </button>
            </div>

            <div
              style={{
                padding: "10px 14px",
                background: "#FEF9C3",
                borderRadius: "var(--radius-xs)",
                border: "1px dashed #F59E0B",
                fontSize: 12.5,
                color: "#78350F",
                lineHeight: 1.5,
              }}
            >
              💡 <strong>Lưu ý test VNPay Sandbox:</strong> KHÔNG bấm vào mục <em>"App Ngân hàng và Ví điện tử (VNPAYQR)"</em> ở đầu trang VNPay. Bấm <em>"Thanh toán lại ngay"</em> ➔ Chọn mục <strong>"Thẻ nội địa và tài khoản ngân hàng" &gt; chọn ngân hàng NCB</strong> ➔ Nhập thẻ: <code>9704198526191432198</code>, Tên: <code>NGUYEN VAN A</code>, Ngày: <code>07/15</code>, OTP: <code>123456</code>.
            </div>
          </div>
        )}

        {/* Order header */}
        <div className="card card-body" style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <div>
              <h1 style={{ fontSize: "clamp(18px, 3vw, 22px)", marginBottom: 6 }}>
                Đơn {orderCode(order._id)}
              </h1>
              <p className="text-muted" style={{ fontSize: 13, marginBottom: 6 }}>
                {new Date(order.createdAt).toLocaleString("vi-VN", {
                  day: "2-digit", month: "long", year: "numeric",
                  hour: "2-digit", minute: "2-digit",
                })}
              </p>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="badge badge-outline" style={{ fontSize: 12 }}>
                  {order.payment_method === "COD" ? "Thanh toán khi nhận hàng (COD)" : "Ví điện tử VNPAY"}
                </span>
                <span className={`badge ${isPaid(order) ? "badge-success" : "badge-warning"}`} style={{ fontSize: 12 }}>
                  {isPaid(order)
                    ? "✓ Đã thanh toán"
                    : order.payment_status === "REFUNDED"
                    ? "Đã hoàn tiền"
                    : order.status === "CANCELLED"
                    ? "Đơn đã hủy"
                    : order.payment_method === "COD"
                    ? "Thanh toán khi nhận hàng"
                    : "Chờ thanh toán VNPAY"}
                </span>
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="text-price" style={{ fontSize: 24 }}>{order.total_amount.toLocaleString()}đ</div>
              {order.discount_amount > 0 && (
                <div style={{ fontSize: 12, color: "var(--color-success)", fontWeight: 600, marginTop: 2 }}>
                  Đã giảm voucher: -{order.discount_amount.toLocaleString()}đ
                </div>
              )}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10, flexWrap: "wrap" }}>
                <button
                  onClick={handleReorder}
                  disabled={reordering}
                  className="btn btn-outline btn-sm"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}
                >
                  {reordering ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
                  {reordering ? "Đang thêm..." : "Mua lại đơn này"}
                </button>

                {!["CANCELLED", "COMPLETED"].includes(order.status) && shopOrders.length > 0 && shopOrders.every((so) => ["PENDING_PAYMENT", "CONFIRMED"].includes(so.status)) && (
                  <>
                    {order.status === "PENDING_PAYMENT" && order.payment_method !== "COD" && (
                      <button
                        onClick={handleRetryPayment}
                        disabled={paying}
                        className="btn btn-primary btn-sm"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}
                      >
                        {paying ? <Loader2 size={14} className="spin" /> : <CreditCard size={14} />}
                        {paying ? "Đang kết nối..." : "Thanh toán lại"}
                      </button>
                    )}
                    <button onClick={() => setConfirmCancel(true)} disabled={actionLoading} className="btn btn-danger btn-sm" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <XCircle size={14} /> {actionLoading ? "Đang hủy..." : "Hủy đơn hàng"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {error && <div className="alert alert-error" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}><AlertCircle size={15} />{error}</div>}

        {/* Shop orders */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {shopOrders.map((so) => {
            const cfg = SHOP_ORDER_STATUS[so.status] || { label: so.status, step: 0, badge: "", Icon: Package };
            const currentStep = cfg.step;
            const StatusIcon = cfg.Icon;
            const isCompletedOrDelivered = ["DELIVERED", "COMPLETED"].includes(so.status);

            return (
              <div key={so._id} className="card card-body">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 10 }}>
                  <h3 style={{ fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
                    <Store size={16} color="var(--color-primary)" />
                    {so.shop ? <Link to={`/shops/${so.shop.id}`} style={{ color: "var(--color-ink)" }}>{so.shop.name}</Link> : "Chi tiết đơn"}
                  </h3>
                  <span className={`badge ${cfg.badge}`} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <StatusIcon size={12} />
                    {cfg.label}
                  </span>
                </div>

                {/* Progress tracker */}
                {currentStep >= 1 && (
                  <div style={{ marginBottom: 28 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", position: "relative" }}>
                      {STEPS.map((step, i) => {
                        const isStepDone = i + 1 <= currentStep;
                        const StepIcon = step.Icon;
                        return (
                          <div key={step.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", position: "relative" }}>
                            {i < STEPS.length - 1 && (
                              <div style={{
                                position: "absolute", top: 15, left: "50%", width: "100%", height: 2,
                                background: i + 1 < currentStep ? "var(--color-success)" : "var(--color-border)", zIndex: 0,
                              }} />
                            )}
                            <div style={{
                              width: 30, height: 30, borderRadius: "50%",
                              background: isStepDone ? "var(--color-success)" : "var(--color-border)",
                              display: "flex", alignItems: "center", justifyContent: "center",
                              position: "relative", zIndex: 1,
                            }}>
                              <StepIcon size={14} color="#fff" />
                            </div>
                            <div style={{
                              fontSize: 11, marginTop: 6, textAlign: "center", maxWidth: 60,
                              color: isStepDone ? "var(--color-ink)" : "var(--color-muted)",
                              fontWeight: isStepDone ? 600 : 400,
                            }}>
                              {step.label}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {so.cancel_reason && ["CANCELLED", "REFUNDING", "REFUNDED"].includes(so.status) && (
                  <div className="alert alert-warning" style={{ fontSize: 13, marginBottom: 16 }}>Ghi chú: {so.cancel_reason}</div>
                )}

                {so.status === "PREPARING" && so.ready_at && (
                  <div className="alert alert-success" style={{ fontSize: 13, marginBottom: 16 }}>
                    Món đã làm xong, đang chờ tài xế đến lấy.
                  </div>
                )}

                {/* Giao hàng & bản đồ theo dõi */}
                <div style={{ marginBottom: 18, padding: "12px 14px", background: "var(--color-cream-pale)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", fontSize: 13.5, lineHeight: 1.7 }}>
                  <div><strong>Người nhận:</strong> {so.recipient_name || "—"} {so.recipient_phone && `(${so.recipient_phone})`}</div>
                  <div><strong>Giao đến:</strong> {so.shipping_address || "—"}</div>
                  {so.delivery_note && <div><strong>Lưu ý cho tài xế:</strong> {so.delivery_note}</div>}
                  {so.shipment?.shipper ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--color-primary)", fontWeight: 700 }}>
                      <Bike size={15} /> Tài xế {so.shipment.shipper.name}
                      {so.shipment.shipper.phone && <a href={`tel:${so.shipment.shipper.phone}`}>· {so.shipment.shipper.phone}</a>}
                    </div>
                  ) : (
                    ["CONFIRMED", "PREPARING", "HANDED_TO_SHIPPER"].includes(so.status) && (
                      <div className="text-muted">Đang tìm tài xế nhận đơn...</div>
                    )
                  )}
                </div>
                {!["CANCELLED", "REFUNDING", "REFUNDED"].includes(so.status) && (so.shop || so.shipping_address) && (
                  <div style={{ marginBottom: 18 }}>
                    <DeliveryMap
                      shop={so.shop}
                      destination={{ name: so.recipient_name, address: so.shipping_address, location: so.delivery_location }}
                      shipperLocation={so.shipment?.location}
                      height={260}
                      showDirections={false}
                    />
                    {["ASSIGNED", "HANDED_TO_SHIPPER"].includes(so.shipment?.status) && !so.shipment.location && (
                      <p className="text-muted" style={{ fontSize: 12, marginTop: 6 }}>
                        Vị trí tài xế sẽ hiện trên bản đồ khi tài xế bật chia sẻ vị trí.
                      </p>
                    )}
                  </div>
                )}

                {/* Items */}
                <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
                  {so.items.map((item) => (
                    <div key={item._id}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, gap: 12 }}>
                        <div style={{ flex: 1 }}>
                          <span style={{ fontWeight: 600 }}>{item.product_name_snapshot}</span>
                          {item.variant_name_snapshot && <span className="text-muted"> · {item.variant_name_snapshot}</span>}
                          <span className="text-muted"> ×{item.quantity}</span>
                        </div>
                        <span style={{ fontWeight: 700, flexShrink: 0 }}>{money(item.price_at_order * item.quantity)}</span>
                      </div>
                      {item.note && <div className="text-muted" style={{ fontSize: 12 }}>Ghi chú: {item.note}</div>}
                      {isCompletedOrDelivered && <ReviewBox item={item} />}
                    </div>
                  ))}
                </div>

                {/* Shipper Review Box */}
                {isCompletedOrDelivered && <ShipperReviewBox shopOrderId={so._id} />}

                <div className="divider-dashed" />
                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13.5, paddingTop: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span className="text-muted">Tạm tính</span><span>{money(so.subtotal_amount)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span className="text-muted">Phí giao hàng{so.distance_km != null && ` (${so.distance_km} km)`}</span>
                    <span>{money(so.shipping_fee)}</span>
                  </div>
                  {so.discount_amount > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", color: "var(--color-success)" }}>
                      <span>Giảm giá</span><span>-{money(so.discount_amount)}</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                    <span>Tổng cộng</span><span>{money(order.total_amount)}</span>
                  </div>
                </div>

                {isCompletedOrDelivered && (
                  <div style={{ display: "flex", gap: 10, marginTop: 16, justifyContent: "flex-end" }}>
                    <button
                      onClick={() => {
                        setComplaintShopOrderId(so._id);
                        setShowComplaintModal(true);
                      }}
                      className="btn btn-outline btn-sm"
                      style={{ fontSize: 12, color: "var(--color-danger)", borderColor: "var(--color-danger)", display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      <AlertTriangle size={13} /> Khiếu nại / Phản ánh đơn này
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default OrderDetail;