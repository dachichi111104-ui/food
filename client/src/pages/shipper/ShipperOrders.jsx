import { useState, useEffect, useRef } from "react";
import {
  listAvailableShipments, listMyShipments, claimShipment, releaseShipment, confirmPickup, markDelivered, sendShipmentLocation,
} from "../../services/shipment.service";
import DashboardLayout from "../../components/DashboardLayout";
import DeliveryMap from "../../components/DeliveryMap";
import useLiveRefresh from "../../hooks/useLiveRefresh";
import { haversineKm, directionsUrl } from "../../utils/map";
import { money, orderTotal, orderCode } from "../../utils/order";
import {
  Truck, Package, CheckCircle2, MapPin, Store, Clock, Loader2, Navigation, FileText, Phone,
  Banknote, CreditCard, XCircle, Map as MapIcon, LocateFixed,
} from "lucide-react";

const STATUS_CONFIG = {
  UNASSIGNED:        { label: "Chờ nhận",   badge: "badge-warning", Icon: Clock },
  ASSIGNED:          { label: "Đã nhận",    badge: "badge-primary", Icon: Package },
  HANDED_TO_SHIPPER: { label: "Đang giao",  badge: "badge-warning", Icon: Truck },
  DELIVERED:         { label: "Đã giao",    badge: "badge-success", Icon: CheckCircle2 },
  CANCELLED:         { label: "Đã hủy",     badge: "badge-danger",  Icon: XCircle },
};

const ACTIVE = ["ASSIGNED", "HANDED_TO_SHIPPER"];
const SEND_INTERVAL_MS = 8000;

/**
 * Chia sẻ vị trí GPS: gửi vị trí cho mọi đơn đang thực hiện để khách theo dõi trên bản đồ.
 */
const useLocationSharing = (onError) => {
  const [sharing, setSharing] = useState(() => localStorage.getItem("shareLocation") === "1");
  const [position, setPosition] = useState(null);
  const lastSentRef = useRef(0);

  useEffect(() => {
    localStorage.setItem("shareLocation", sharing ? "1" : "0");
    if (!sharing) {
      setPosition(null);
      return;
    }
    if (!navigator.geolocation) {
      onError("Trình duyệt không hỗ trợ định vị");
      setSharing(false);
      return;
    }

    const send = async (coords) => {
      lastSentRef.current = Date.now();
      try {
        const { shipments } = await listMyShipments({ limit: 100 });
        await Promise.all(
          shipments.filter((s) => ACTIVE.includes(s.status)).map((s) => sendShipmentLocation(s.shipment_id, coords))
        );
      } catch {
        // lần gửi sau sẽ thử lại
      }
    };

    let latest = null;

    // Giữ màn hình sáng để trình duyệt không tạm dừng việc gửi vị trí
    let wakeLock = null;
    const keepAwake = async () => {
      try {
        wakeLock = await navigator.wakeLock?.request("screen");
      } catch {
        // thiết bị không hỗ trợ hoặc đang tiết kiệm pin
      }
    };
    const handleVisible = () => {
      if (document.visibilityState !== "visible") return;
      keepAwake();
      if (latest) send(latest);
    };
    keepAwake();
    document.addEventListener("visibilitychange", handleVisible);

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        latest = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setPosition(latest);
        if (Date.now() - lastSentRef.current >= SEND_INTERVAL_MS) send(latest);
      },
      (err) => {
        if (err.code === 1) {
          onError("Bạn chưa cho phép truy cập vị trí. Hãy bật quyền vị trí rồi thử lại.");
          setSharing(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    // Gửi lại định kỳ cả khi đứng yên (và cho đơn vừa nhận)
    const timer = setInterval(() => latest && send(latest), 20000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
      wakeLock?.release().catch(() => {});
    };
  }, [sharing]);

  return { sharing, setSharing, position };
};

const ShipperOrders = () => {
  const [tab, setTab] = useState("available");
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState(null);
  const [openMapId, setOpenMapId] = useState(null);
  const [account, setAccount] = useState({ blocked_reason: null, active_count: 0, max_active: 0 });
  const { sharing, setSharing, position } = useLocationSharing(setError);
  const requestRef = useRef(0);

  const fetchData = async ({ silent = false } = {}) => {
    const requestId = ++requestRef.current;
    if (!silent) setLoading(true);
    try {
      const res = tab === "available" ? await listAvailableShipments({ limit: 50 }) : await listMyShipments({ limit: 50 });
      if (requestId === requestRef.current) {
        setShipments(res.shipments);
        if (tab === "available") setAccount(res);
      }
    } catch {
      if (!silent) setError("Không tải được danh sách đơn");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    setError("");
    setShipments([]);
    fetchData();
  }, [tab]);

  useLiveRefresh(() => fetchData({ silent: true }), ["order", "shipments"], 30000);

  const handleClaim = async (id) => {
    setActionLoading(id); setError("");
    try { await claimShipment(id); setTab("mine"); }
    catch (err) { setError(err.response?.data?.message || "Đơn này đã có người nhận"); fetchData({ silent: true }); }
    finally { setActionLoading(null); }
  };

  const handleAction = async (fn, id) => {
    setActionLoading(id); setError("");
    try { await fn(id); }
    catch (err) { setError(err.response?.data?.message || "Thao tác thất bại"); }
    finally { await fetchData({ silent: true }); setActionLoading(null); }
  };

  const linkStyle = { padding: "3px 8px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 4 };

  return (
    <DashboardLayout
      title="Đơn giao hàng Shipper"
      subtitle={!loading ? `${shipments.length} đơn trong danh sách` : ""}
      actions={
        <button type="button" className={`btn ${sharing ? "btn-primary" : "btn-outline"} btn-sm`} aria-pressed={sharing}
          onClick={() => { setError(""); setSharing((v) => !v); }}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <LocateFixed size={14} /> {sharing ? "Đang chia sẻ vị trí" : "Bật chia sẻ vị trí"}
        </button>
      }
    >
      <div className="tab-bar" style={{ marginBottom: 20 }}>
        <button onClick={() => setTab("available")} className={`tab-btn ${tab === "available" ? "active" : ""}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <Package size={14} /> Đơn khả dụng
        </button>
        <button onClick={() => setTab("mine")} className={`tab-btn ${tab === "mine" ? "active" : ""}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <Truck size={14} /> Đơn của tôi
        </button>
      </div>

      {account.blocked_reason && (
        <div className="alert alert-warning" style={{ marginBottom: 14 }}>
          <strong>{account.blocked_reason}.</strong> Bạn sẽ nhận được thông báo khi tài khoản được mở.
        </div>
      )}
      {!account.blocked_reason && account.max_active > 0 && (
        <p className="text-muted" style={{ fontSize: 13, marginBottom: 12 }}>
          Đang giữ {account.active_count}/{account.max_active} đơn.
        </p>
      )}
      {sharing && (
        <p className="text-muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
          Giữ trang này mở để khách theo dõi được bạn; màn hình sẽ được giữ sáng nếu thiết bị hỗ trợ.
        </p>
      )}

      {loading && <div className="spinner-wrap"><div className="spinner" /><span>Đang tải đơn...</span></div>}
      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}

      {!loading && shipments.length === 0 && (
        <div className="empty-state card card-body" style={{ padding: 48 }}>
          <div style={{ marginBottom: 16 }}>
            {tab === "available"
              ? <Package size={40} style={{ opacity: 0.2, margin: "0 auto" }} />
              : <Truck size={40} style={{ opacity: 0.2, margin: "0 auto" }} />
            }
          </div>
          <div className="empty-state-title">
            {tab === "available" ? "Không có đơn khả dụng" : "Bạn chưa nhận đơn nào"}
          </div>
          <p className="empty-state-desc">
            {tab === "available"
              ? "Đơn hàng sẵn sàng giao sẽ xuất hiện ở đây."
              : "Nhận đơn từ tab \"Đơn khả dụng\" để bắt đầu giao hàng."}
          </p>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {shipments.map((s) => {
          const cfg = STATUS_CONFIG[s.status] || { label: s.status, badge: "", Icon: Package };
          const StatusIcon = cfg.Icon;
          const o = s.shop_order;
          const isCOD = o?.payment_method === "COD";
          const delivered = s.status === "DELIVERED";
          const cancelled = s.status === "CANCELLED";
          const needCollect = isCOD && !delivered && !cancelled;
          const toShop = position && o?.shop_location ? haversineKm(position, o.shop_location) : null;
          const shopReady = o?.status === "HANDED_TO_SHIPPER";
          const mapOpen = openMapId === s.shipment_id;

          return (
            <div key={s.shipment_id} className="card card-body" style={{ padding: 20 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, marginBottom: 14, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className={`badge ${cfg.badge}`} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <StatusIcon size={11} /> {cfg.label}
                  </span>
                  <span style={{ fontSize: 12, color: "var(--color-muted)", fontFamily: "monospace" }}>
                    {orderCode(o?.order_id || s.shipment_id)}
                  </span>
                </div>
                {o && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {o.distance_km != null && (
                      <span className="badge badge-gold" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11 }}>
                        <Navigation size={11} /> Quán → khách: {o.distance_km} km
                      </span>
                    )}
                    {toShop != null && !cancelled && !delivered && (
                      <span className="badge badge-primary" style={{ fontSize: 11 }}>Cách quán {toShop.toFixed(1)} km</span>
                    )}
                    <span className="text-price" style={{ fontSize: 15, fontWeight: 700 }}>{money(o.shipping_fee)} phí giao</span>
                  </div>
                )}
              </div>

              {o && o.ready_at && o.status === "PREPARING" && !cancelled && (
                <div className="alert alert-success" style={{ fontSize: 13, marginBottom: 12, fontWeight: 700 }}>
                  🍜 Quán đã làm xong món, hãy đến lấy.
                </div>
              )}

              {o && (
                <div style={{ marginBottom: 14 }}>
                  {/* Shop Info */}
                  <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 4, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Store size={15} color="var(--color-primary)" /> {o.shop_name}
                    </span>
                    <a href={directionsUrl(o.shop_location, o.shop_address)} target="_blank" rel="noopener noreferrer"
                      className="btn btn-outline btn-sm" style={linkStyle}>
                      <Navigation size={12} /> Dẫn đường tới Quán
                    </a>
                  </div>
                  <div className="text-muted" style={{ fontSize: 13, marginBottom: 10, display: "flex", alignItems: "center", gap: 5 }}>
                    <MapPin size={13} color="var(--color-primary)" style={{ flexShrink: 0 }} /> {o.shop_address || "Chưa cập nhật địa chỉ quán"}
                  </div>

                  {/* Customer / Recipient Info & Navigation */}
                  <div style={{ padding: "12px 14px", background: "var(--color-cream-mid)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", marginBottom: 10, fontSize: 13 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6, gap: 10, flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 700, color: "var(--color-ink)", display: "flex", alignItems: "center", gap: 5 }}>
                        <Phone size={14} color="var(--color-primary)" /> {o.recipient_name} (
                        {tab === "mine" ? <a href={`tel:${o.recipient_phone}`}>{o.recipient_phone}</a> : o.recipient_phone})
                      </span>
                      <a href={directionsUrl(o.delivery_location, o.shipping_address)} target="_blank" rel="noopener noreferrer"
                        className="btn btn-gold btn-sm" style={linkStyle}>
                        <Navigation size={12} /> Dẫn đường tới Khách
                      </a>
                    </div>
                    <div style={{ color: "var(--color-ink)", display: "flex", alignItems: "flex-start", gap: 5 }}>
                      <MapPin size={13} color="var(--color-gold)" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span><strong>Địa chỉ giao:</strong> {o.shipping_address}</span>
                    </div>
                  </div>

                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpenMapId(mapOpen ? null : s.shipment_id)}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 10, fontSize: 12 }}>
                    <MapIcon size={13} /> {mapOpen ? "Ẩn bản đồ" : "Xem bản đồ lộ trình"}
                  </button>
                  {mapOpen && (
                    <div style={{ marginBottom: 12 }}>
                      <DeliveryMap
                        shop={{ name: o.shop_name, address: o.shop_address, location: o.shop_location }}
                        destination={{ name: o.recipient_name, address: o.shipping_address, location: o.delivery_location }}
                        myLocation={position}
                        height={280}
                        showDirections={false}
                      />
                    </div>
                  )}

                  {/* Payment / COD Collection Status Banner for Shipper */}
                  {!cancelled && (
                    <div style={{
                      padding: "12px 14px", marginBottom: 12, borderRadius: "var(--radius-sm)",
                      background: needCollect ? "rgba(239, 68, 68, 0.08)" : "rgba(34, 197, 94, 0.08)",
                      border: `1px solid ${needCollect ? "rgba(239, 68, 68, 0.35)" : "rgba(34, 197, 94, 0.3)"}`,
                      display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10,
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, color: needCollect ? "var(--color-danger)" : "var(--color-success)" }}>
                        {isCOD ? <Banknote size={22} /> : <CreditCard size={22} />}
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                          {isCOD
                            ? delivered ? "✓ ĐÃ THU TIỀN COD" : "⚠️ THU TIỀN MẶT KHI GIAO (COD)"
                            : "✓ ĐÃ THANH TOÁN VNPAY - KHÔNG THU TIỀN"}
                        </div>
                      </div>
                      <div style={{ textAlign: "right", marginLeft: "auto" }}>
                        <div style={{ fontSize: 11, color: "var(--color-muted)" }}>{needCollect ? "Cần thu của khách:" : "Giá trị đơn:"}</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: needCollect ? "var(--color-danger)" : "var(--color-success)" }}>
                          {money(needCollect ? o.amount_to_collect : orderTotal(o))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Delivery Note for Shipper */}
                  {o.delivery_note && (
                    <div style={{ padding: "10px 14px", background: "var(--color-cream-pale)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", marginBottom: 12, fontSize: 13 }}>
                      <div style={{ fontWeight: 700, fontSize: 12, color: "var(--color-warning)", marginBottom: 3, display: "flex", alignItems: "center", gap: 5 }}>
                        <FileText size={13} /> Ghi chú từ Khách hàng:
                      </div>
                      <div>{o.delivery_note}</div>
                    </div>
                  )}

                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {o.items?.map((item) => (
                      <p key={item._id} style={{ margin: 0, fontSize: 13, color: "var(--color-ink)" }}>
                        • {item.product_name_snapshot} ×{item.quantity} ({item.variant_name_snapshot})
                        {item.note && <span style={{ color: "var(--color-warning)", fontWeight: 600 }}> — {item.note}</span>}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
                {tab === "available" && (
                  <button onClick={() => handleClaim(s.shipment_id)}
                    disabled={actionLoading === s.shipment_id} className="btn btn-primary btn-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {actionLoading === s.shipment_id
                      ? <><Loader2 size={13} className="spin" />Đang nhận...</>
                      : <><Package size={13} />Nhận đơn này</>
                    }
                  </button>
                )}
                {tab === "mine" && s.status === "ASSIGNED" && (
                  <>
                    <button onClick={() => handleAction(confirmPickup, s.shipment_id)}
                      disabled={!shopReady || actionLoading === s.shipment_id} className="btn btn-primary btn-sm"
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      {actionLoading === s.shipment_id
                        ? <><Loader2 size={13} className="spin" />Xử lý...</>
                        : <><Truck size={13} />Đã lấy hàng tại quán</>
                      }
                    </button>
                    {!shopReady && (
                      <>
                        <button onClick={() => handleAction(releaseShipment, s.shipment_id)}
                          disabled={actionLoading === s.shipment_id} className="btn btn-ghost btn-sm" style={{ color: "var(--color-danger)" }}>
                          Trả đơn
                        </button>
                        <span className="text-muted" style={{ fontSize: 12.5 }}>
                          {o?.ready_at ? "Món đã xong, đến quán để nhận" : "Chờ quán làm món và bàn giao"}
                        </span>
                      </>
                    )}
                  </>
                )}
                {tab === "mine" && s.status === "HANDED_TO_SHIPPER" && (
                  <button onClick={() => handleAction(markDelivered, s.shipment_id)}
                    disabled={actionLoading === s.shipment_id} className="btn btn-primary btn-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {actionLoading === s.shipment_id
                      ? <><Loader2 size={13} className="spin" />Xử lý...</>
                      : <><CheckCircle2 size={13} />Xác nhận giao thành công</>
                    }
                  </button>
                )}
                {tab === "mine" && delivered && (
                  <span className="badge badge-success" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <CheckCircle2 size={12} /> Hoàn tất giao hàng
                  </span>
                )}
                {tab === "mine" && cancelled && (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 12px", background: "rgba(239, 68, 68, 0.1)", border: "1px solid rgba(239, 68, 68, 0.25)", borderRadius: "var(--radius-sm)", color: "var(--color-danger)", fontSize: 12.5, fontWeight: 600 }}>
                    <XCircle size={14} /> Đơn đã hủy: {o?.cancel_reason || "Không rõ lý do"} (Bạn không cần tới quán)
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </DashboardLayout>
  );
};

export default ShipperOrders;
