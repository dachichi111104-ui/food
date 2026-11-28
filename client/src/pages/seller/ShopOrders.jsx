import { useState, useEffect } from "react";
import { listMyShopOrders, startPreparing, markReady, handToShipper, cancelShopOrder } from "../../services/shopOrder.service";
import DashboardLayout from "../../components/DashboardLayout";
import { getMyShops } from "../../services/shop.service";
import useLiveRefresh from "../../hooks/useLiveRefresh";
import { orderTotal, orderCode, money, isPaid } from "../../utils/order";
import { AlertCircle, Package, ChefHat, Bike, XCircle, Eye, User, Phone, MapPin, CreditCard, X, Check } from "lucide-react";

const STATUS_CONFIG = {
  PENDING_PAYMENT: { label: "Chờ TT VNPay",  badge: "badge-warning" },
  CONFIRMED:       { label: "Cần xử lý/chuẩn bị", badge: "badge-primary" },
  PREPARING:       { label: "Đang làm món", badge: "badge-warning" },
  HANDED_TO_SHIPPER: { label: "Đã giao Shipper", badge: "" },
  DELIVERED:       { label: "Đã giao hàng",     badge: "" },
  COMPLETED:       { label: "Hoàn tất",    badge: "badge-success" },
  CANCELLED:       { label: "Đã hủy",      badge: "badge-danger" },
  REFUNDING:       { label: "Hoàn tiền",   badge: "badge-warning" },
  REFUNDED:        { label: "Đã hoàn",     badge: "badge-success" },
};

const FILTER_TABS = [
  { value: "", label: "Tất cả" },
  { value: "CONFIRMED", label: "Cần chuẩn bị" },
  { value: "PREPARING", label: "Đang chuẩn bị" },
  { value: "HANDED_TO_SHIPPER", label: "Đã bàn giao" },
  { value: "COMPLETED", label: "Hoàn tất" },
  { value: "CANCELLED", label: "Đã hủy" },
  { value: "REFUNDING", label: "Chờ hoàn tiền" },
];

/** Đơn đang làm: báo món xong, và chỉ giao khi đã có tài xế nhận */
const PreparingActions = ({ order, busy, onAction, size = "btn-sm" }) => {
  const hasShipper = order.shipment_status === "ASSIGNED";
  const buttonStyle = { display: "inline-flex", alignItems: "center", gap: 6 };
  return (
    <>
      {!order.ready_at && (
        <button onClick={() => onAction(markReady, order._id)} disabled={busy} className={`btn btn-outline ${size}`} style={buttonStyle}>
          <Check size={14} /> Món đã xong
        </button>
      )}
      <button onClick={() => onAction(handToShipper, order._id)} disabled={busy || !hasShipper} className={`btn btn-primary ${size}`}
        title={hasShipper ? "" : "Chờ tài xế nhận đơn"} style={buttonStyle}>
        <Bike size={14} /> {hasShipper ? "Giao cho tài xế" : "Chờ tài xế nhận đơn"}
      </button>
    </>
  );
};

const ShopOrders = () => {
  const [shopOrders, setShopOrders] = useState([]);
  const [filterStatus, setFilterStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState(null);
  const [shops, setShops] = useState([]);
  const [shopFilter, setShopFilter] = useState("");
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");

  /* Order Detail Modal */
  const [selectedOrderModal, setSelectedOrderModal] = useState(null);

  const fetchOrders = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const params = { limit: 100 };
      if (filterStatus) params.status = filterStatus;
      if (shopFilter) params.shop_id = shopFilter;
      setShopOrders((await listMyShopOrders(params)).shopOrders);
      if (!silent) setError("");
    } catch (err) {
      if (!silent) setError(err.response?.data?.message || "Không tải được đơn hàng");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getMyShops().then((data) => setShops(data.shops || [])).catch(() => {});
  }, []);

  useEffect(() => { fetchOrders(); }, [filterStatus, shopFilter]);

  // Tự nhận đơn mới mà không cần tải lại trang
  useLiveRefresh(() => fetchOrders({ silent: true }), ["order"], 30000);

  const handleAction = async (fn, id) => {
    setActionLoading(id);
    setError("");
    try {
      await fn(id);
      if (selectedOrderModal && selectedOrderModal._id === id) {
        setSelectedOrderModal(null);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Thao tác thất bại");
    } finally {
      await fetchOrders({ silent: true });
      setActionLoading(null);
    }
  };

  const openCancel = (id) => {
    setCancelReason("");
    setCancelTarget(id);
    setSelectedOrderModal(null);
  };

  const handleCancel = async (e) => {
    e.preventDefault();
    const id = cancelTarget;
    setCancelTarget(null);
    await handleAction((orderId) => cancelShopOrder(orderId, cancelReason.trim()), id);
  };

  return (
    <DashboardLayout title="Quản lý Đơn hàng Quán">
      {cancelTarget && (
        <div className="logout-modal-overlay" onClick={() => setCancelTarget(null)}>
          <form className="logout-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleCancel} style={{ textAlign: "left" }}>
            <div className="logout-modal-title">Hủy đơn hàng</div>
            <p className="logout-modal-desc">
              Lý do sẽ được hiển thị cho khách. Đơn đã thanh toán online sẽ chuyển sang chờ hoàn tiền.
            </p>
            <input className="input" autoFocus required maxLength={200} placeholder="VD: Hết nguyên liệu"
              value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} style={{ marginBottom: 16 }} />
            <div className="logout-modal-actions" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-outline" onClick={() => setCancelTarget(null)}>Đóng</button>
              <button type="submit" className="btn btn-danger" disabled={!cancelReason.trim()}>Xác nhận hủy</button>
            </div>
          </form>
        </div>
      )}

      {shops.length > 1 && (
        <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <label htmlFor="shop-filter" style={{ fontSize: 13, fontWeight: 700 }}>Quán:</label>
          <select id="shop-filter" className="input" value={shopFilter} onChange={(e) => setShopFilter(e.target.value)} style={{ width: "auto", minWidth: 220 }}>
            <option value="">Tất cả quán của tôi</option>
            {shops.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </div>
      )}

      {/* Filter tabs */}
      <div className="tab-bar" style={{ marginBottom: 20, overflowX: "auto", maxWidth: "100%" }}>
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setFilterStatus(tab.value)}
            className={`tab-btn ${filterStatus === tab.value ? "active" : ""}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading && <div className="spinner-wrap"><div className="spinner" /><span>Đang tải đơn hàng...</span></div>}
      {error && <div className="alert alert-error" style={{ display: "flex", alignItems: "center", gap: 6 }}><AlertCircle size={16} /> {error}</div>}

      {!loading && shopOrders.length === 0 && (
        <div className="empty-state card card-body" style={{ padding: 48 }}>
          <div style={{ marginBottom: 16 }}>
            <Package size={40} style={{ opacity: 0.2, margin: "0 auto" }} />
          </div>
          <div className="empty-state-title">Không có đơn hàng nào</div>
          <p className="empty-state-desc">Các đơn hàng mới của quán sẽ hiển thị tại đây.</p>
        </div>
      )}

      {/* Order Cards List */}
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {shopOrders.map((so) => {
          const cfg = STATUS_CONFIG[so.status] || { label: so.status, badge: "" };
          const isCOD = so.payment_method === "COD";

          return (
            <div key={so._id} className="card card-body" style={{ border: "1px solid var(--color-border)", borderRadius: "var(--radius-md)" }}>
              {/* Header Info */}
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 12 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                    {/* Payment & Order Status Badges */}
                    {isCOD ? (
                      <span className="badge badge-gold" style={{ fontSize: 11 }}>COD - Thu tiền khi giao</span>
                    ) : !isPaid(so) ? (
                      <span className="badge badge-warning" style={{ fontSize: 11 }}>
                        {so.payment_status === "REFUNDED" ? "VNPay - Đã hoàn tiền" : "VNPay - Chưa thanh toán"}
                      </span>
                    ) : (
                      <span className="badge badge-success" style={{ fontSize: 11 }}>VNPay - Đã thanh toán</span>
                    )}

                    {so.status !== "PENDING_PAYMENT" && (
                      <span className={`badge ${cfg.badge}`}>
                        <span className="badge-dot" />
                        {cfg.label}
                      </span>
                    )}

                    <span style={{ fontSize: 12, color: "var(--color-muted)", fontWeight: 700 }}>
                      Mã: {orderCode(so.order_id)}
                    </span>
                    {shops.length > 1 && <span className="text-muted" style={{ fontSize: 12 }}>· {so.shop_name}</span>}
                  </div>

                  {/* Customer Brief Info */}
                  <div style={{ fontSize: 13.5, color: "var(--color-ink)", fontWeight: 600, display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                    <User size={14} color="var(--color-primary)" />
                    {so.recipient_name}
                    <span style={{ color: "var(--color-muted)", fontWeight: 400, fontSize: 12.5 }}>({so.recipient_phone})</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--color-muted)", marginTop: 2, display: "flex", alignItems: "center", gap: 6 }}>
                    <MapPin size={13} color="var(--color-muted)" />
                    {so.shipping_address}
                  </div>
                </div>

                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div className="text-price" style={{ fontSize: 18 }}>
                    {money(orderTotal(so))}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--color-muted)", marginTop: 2 }}>
                    Tạm tính: {so.subtotal_amount?.toLocaleString()}đ
                  </div>
                </div>
              </div>

              {/* Items Summary */}
              <div style={{ background: "var(--color-cream-pale)", padding: "10px 14px", borderRadius: "var(--radius-sm)", marginBottom: 12 }}>
                {so.items.map((item) => (
                  <div key={item._id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, margin: "2px 0" }}>
                    <span>
                      <strong>{item.quantity}x</strong> {item.product_name_snapshot} {item.variant_name_snapshot && <span className="text-muted">({item.variant_name_snapshot})</span>}
                    </span>
                    <span style={{ fontWeight: 600 }}>{(item.price_at_order * item.quantity).toLocaleString()}đ</span>
                  </div>
                ))}
              </div>

              {so.status === "PREPARING" && so.ready_at && (
                <div className="alert alert-success" style={{ fontSize: 12.5, marginBottom: 12 }}>
                  Món đã xong, {so.shipper ? "chờ tài xế đến lấy" : "đang chờ tài xế nhận đơn"}.
                </div>
              )}

              {(so.items.some((i) => i.note) || so.delivery_note || so.shipper || so.cancel_reason) && (
                <div style={{ fontSize: 12.5, marginBottom: 12, display: "flex", flexDirection: "column", gap: 4 }}>
                  {so.items.filter((i) => i.note).map((i) => (
                    <div key={i._id} style={{ color: "var(--color-warning)", fontWeight: 600 }}>📝 {i.product_name_snapshot}: {i.note}</div>
                  ))}
                  {so.delivery_note && <div className="text-muted">Lưu ý giao hàng: {so.delivery_note}</div>}
                  {so.shipper && <div className="text-muted">🛵 Tài xế: {so.shipper.name} · {so.shipper.phone}</div>}
                  {so.cancel_reason && <div style={{ color: "var(--color-danger)" }}>Lý do hủy/hoàn: {so.cancel_reason}</div>}
                </div>
              )}

              {/* Actions Footer */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, paddingTop: 6, borderTop: "1px dashed var(--color-border)" }}>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => setSelectedOrderModal(so)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}
                >
                  <Eye size={14} /> Xem chi tiết đơn
                </button>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {(so.status === "CONFIRMED" || (so.status === "PENDING_PAYMENT" && isCOD)) && (
                    <button
                      onClick={() => handleAction(startPreparing, so._id)}
                      disabled={actionLoading === so._id}
                      className="btn btn-primary btn-sm"
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <ChefHat size={14} /> {isCOD ? "Xác nhận & Bắt đầu làm" : "Bắt đầu làm món"}
                    </button>
                  )}

                  {so.status === "PREPARING" && (
                    <PreparingActions order={so} busy={actionLoading === so._id} onAction={handleAction} />
                  )}

                  {["CONFIRMED", "PREPARING", "PENDING_PAYMENT"].includes(so.status) && (
                    <button
                      onClick={() => openCancel(so._id)}
                      disabled={actionLoading === so._id}
                      className="btn btn-ghost btn-sm"
                      style={{ color: "var(--color-danger)", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      <XCircle size={14} /> Hủy đơn
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Order Detail Modal */}
      {selectedOrderModal && (
        <div className="logout-modal-overlay" onClick={() => setSelectedOrderModal(null)}>
          <div
            className="logout-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 580, width: "92vw", textAlign: "left", borderRadius: 20, padding: 0 }}
          >
            {/* Modal Header */}
            <div style={{ padding: "16px 20px", background: "linear-gradient(135deg, #1A365D 0%, #2B6CB0 100%)", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ fontSize: 17, margin: 0, color: "#fff" }}>Chi tiết đơn hàng {orderCode(selectedOrderModal.order_id)}</h3>
                <span style={{ fontSize: 12, opacity: 0.85 }}>Ngày đặt: {new Date(selectedOrderModal.createdAt).toLocaleString("vi-VN")}</span>
              </div>
              <button onClick={() => setSelectedOrderModal(null)} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer" }}>
                <X size={20} />
              </button>
            </div>

            {/* Modal Content */}
            <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Customer Info Box */}
              <div style={{ padding: 14, background: "var(--color-cream-mid)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)" }}>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8, color: "var(--color-ink)", display: "flex", alignItems: "center", gap: 6 }}>
                  <User size={16} color="var(--color-primary)" /> Thông tin người đặt & giao hàng:
                </div>
                <div style={{ fontSize: 13.5, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div><strong>Người nhận:</strong> {selectedOrderModal.recipient_name}</div>
                  <div><strong>Số điện thoại:</strong> {selectedOrderModal.recipient_phone}</div>
                  <div><strong>Địa chỉ giao:</strong> {selectedOrderModal.shipping_address}</div>
                  {selectedOrderModal.delivery_note && <div><strong>Lưu ý giao hàng:</strong> {selectedOrderModal.delivery_note}</div>}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                    <strong>Hình thức thanh toán:</strong>
                    <span className={`badge ${selectedOrderModal.payment_method === "COD" ? "badge-gold" : "badge-success"}`}>
                      <CreditCard size={12} /> {selectedOrderModal.payment_method === "COD" ? "COD - Thu tiền mặt khi giao" : isPaid(selectedOrderModal) ? "VNPay - Đã thanh toán online" : "VNPay - Chưa thanh toán"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Danh sách món ăn:</div>
                <div style={{ border: "1px solid var(--color-border)", borderRadius: "var(--radius-sm)", overflow: "hidden" }}>
                  {selectedOrderModal.items.map((item, idx) => (
                    <div
                      key={item._id}
                      style={{
                        padding: "10px 14px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        borderBottom: idx === selectedOrderModal.items.length - 1 ? "none" : "1px solid var(--color-border-light)",
                        fontSize: 13.5,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700 }}>{item.product_name_snapshot}</div>
                        {item.variant_name_snapshot && <div style={{ fontSize: 12, color: "var(--color-muted)" }}>Loại: {item.variant_name_snapshot}</div>}
                        {item.note && <div style={{ fontSize: 12, color: "var(--color-warning)", fontWeight: 600 }}>Ghi chú: {item.note}</div>}
                        <div style={{ fontSize: 12, color: "var(--color-muted)" }}>Đơn giá: {item.price_at_order.toLocaleString()}đ × {item.quantity}</div>
                      </div>
                      <div style={{ fontWeight: 700, color: "var(--color-primary)" }}>
                        {(item.price_at_order * item.quantity).toLocaleString()}đ
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Financial Summary */}
              <div style={{ padding: "12px 14px", background: "var(--color-white)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                  <span>Tạm tính món ăn:</span>
                  <span>{selectedOrderModal.subtotal_amount?.toLocaleString()}đ</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                  <span>Phí giao hàng:</span>
                  <span>{money(selectedOrderModal.shipping_fee)}</span>
                </div>
                {selectedOrderModal.discount_amount > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6, color: "var(--color-success)" }}>
                    <span>Giảm giá voucher:</span>
                    <span>-{money(selectedOrderModal.discount_amount)}</span>
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 700, borderTop: "1px solid var(--color-border)", paddingTop: 6, color: "var(--color-primary)" }}>
                  <span>Tổng giá trị đơn hàng:</span>
                  <span>{money(orderTotal(selectedOrderModal))}</span>
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div style={{ padding: "14px 20px", background: "var(--color-cream-mid)", borderTop: "1px solid var(--color-border)", display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button className="btn btn-outline" onClick={() => setSelectedOrderModal(null)}>Đóng</button>

              {(selectedOrderModal.status === "CONFIRMED" || (selectedOrderModal.status === "PENDING_PAYMENT" && selectedOrderModal.payment_method === "COD")) && (
                <button
                  onClick={() => handleAction(startPreparing, selectedOrderModal._id)}
                  disabled={actionLoading === selectedOrderModal._id}
                  className="btn btn-primary"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <ChefHat size={15} /> Bắt đầu chuẩn bị
                </button>
              )}

              {selectedOrderModal.status === "PREPARING" && (
                <PreparingActions order={selectedOrderModal} busy={actionLoading === selectedOrderModal._id} onAction={handleAction} size="" />
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};

export default ShopOrders;