import { useState, useEffect } from "react";
import { listReports, resolveReport } from "../../services/admin.service";
import DashboardLayout from "../../components/DashboardLayout";
import RefundActions from "../../components/RefundActions";
import { statusOf, orderCode, money } from "../../utils/order";
import { Flag, CheckCircle2, AlertCircle, Store, Bike, X } from "lucide-react";

const FILTER_TABS = [
  { value: "OPEN",     label: "Chưa xử lý" },
  { value: "RESOLVED", label: "Đã xử lý" },
  { value: "",         label: "Tất cả" },
];

const ReportManagement = () => {
  const [reports, setReports] = useState([]);
  const [filterStatus, setFilterStatus] = useState("OPEN");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [resolving, setResolving] = useState(null);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState(null);

  const fetchReports = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try { setReports((await listReports({ limit: 100, ...(filterStatus ? { status: filterStatus } : {}) })).reports); }
    catch { setError("Không tải được danh sách khiếu nại"); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchReports(); }, [filterStatus]);

  const handleResolve = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await resolveReport(resolving, note.trim());
      setResolving(null);
      setNote("");
      fetchReports({ silent: true });
    } catch (err) {
      setError(err.response?.data?.message || "Xử lý thất bại");
    }
  };

  return (
    <DashboardLayout title="Quản lý khiếu nại" subtitle="Xem và xử lý các khiếu nại từ người dùng">
      {preview && (
        <div className="logout-modal-overlay" onClick={() => setPreview(null)}>
          <div style={{ position: "relative", maxWidth: "92vw" }} onClick={(e) => e.stopPropagation()}>
            <img src={preview} alt="Ảnh minh chứng" style={{ maxWidth: "92vw", maxHeight: "85vh", borderRadius: 12 }} />
            <button onClick={() => setPreview(null)} aria-label="Đóng"
              style={{ position: "absolute", top: 8, right: 8, width: 32, height: 32, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.65)", color: "#fff", cursor: "pointer" }}>
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      <div className="tab-bar" style={{ marginBottom: 20 }}>
        {FILTER_TABS.map((tab) => (
          <button key={tab.value} onClick={() => setFilterStatus(tab.value)}
            className={`tab-btn ${filterStatus === tab.value ? "active" : ""}`}>{tab.label}</button>
        ))}
      </div>

      {loading && <div className="spinner-wrap"><div className="spinner" /><span>Đang tải...</span></div>}
      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}

      {!loading && reports.length === 0 && (
        <div className="empty-state card card-body" style={{ padding: 48 }}>
          <div style={{ marginBottom: 16 }}><Flag size={40} style={{ opacity: 0.2, margin: "0 auto" }} /></div>
          <div className="empty-state-title">Không có khiếu nại nào</div>
          <p className="empty-state-desc">Không có khiếu nại trong trạng thái này.</p>
        </div>
      )}

      {!loading && reports.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {reports.map((r) => (
            <div key={r._id} className="card card-body">
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{r.reason}</div>
                <span className={`badge ${r.status === "OPEN" ? "badge-warning" : "badge-success"}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                  {r.status === "OPEN" ? <AlertCircle size={11} /> : <CheckCircle2 size={11} />}
                  {r.status === "OPEN" ? "Chưa xử lý" : "Đã xử lý"}
                </span>
              </div>

              <div style={{ fontSize: 13, display: "flex", flexWrap: "wrap", gap: "4px 16px", marginBottom: 8 }}>
                <span><strong>Người gửi:</strong> {r.user_name} {r.user_phone && `(${r.user_phone})`}</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {r.target_type === "shipper" ? <Bike size={13} /> : <Store size={13} />}
                  <strong>Khiếu nại:</strong> {r.target_type === "shipper" ? r.shipper_name : r.shop_name}
                </span>
                {r.shop_order_id && (
                  <span>
                    <strong>Đơn:</strong> {orderCode(r.order_id || r.shop_order_id)}
                    {r.order_total != null && ` · ${money(r.order_total)} · ${r.payment_method} · ${statusOf(r.order_status).label}`}
                  </span>
                )}
                <span className="text-muted">{new Date(r.createdAt).toLocaleString("vi-VN")}</span>
              </div>

              {r.description && (
                <p className="text-muted" style={{ fontSize: 14, lineHeight: 1.7, marginBottom: 10 }}>{r.description}</p>
              )}

              {r.images?.length > 0 && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                  {r.images.map((src, i) => (
                    <button key={i} type="button" onClick={() => setPreview(src)}
                      style={{ width: 72, height: 72, padding: 0, borderRadius: 8, overflow: "hidden", border: "1px solid var(--color-border)", cursor: "zoom-in" }}>
                      <img src={src} alt={`Minh chứng ${i + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    </button>
                  ))}
                </div>
              )}

              {r.resolution_note && (
                <div style={{ padding: "10px 14px", background: "var(--color-success-bg)", borderRadius: "var(--radius-xs)", fontSize: 13, color: "var(--color-success)", marginBottom: 10, display: "flex", alignItems: "flex-start", gap: 7 }}>
                  <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  Ghi chú xử lý: {r.resolution_note}
                </div>
              )}

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {r.status === "OPEN" && resolving !== r._id && (
                  <button onClick={() => { setResolving(r._id); setNote(""); }} className="btn btn-primary btn-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <CheckCircle2 size={14} /> Đánh dấu đã xử lý
                  </button>
                )}
                {r.shop_order_id && r.order_status && (
                  <RefundActions shopOrderId={r.shop_order_id} status={r.order_status} paymentMethod={r.payment_method}
                    onDone={() => fetchReports({ silent: true })} onError={setError} />
                )}
              </div>

              {resolving === r._id && (
                <form onSubmit={handleResolve} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                  <input className="input" autoFocus required placeholder="Ghi chú xử lý..." value={note}
                    onChange={(e) => setNote(e.target.value)} style={{ flex: 1, minWidth: 220, fontSize: 13 }} />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!note.trim()}>Lưu kết quả</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResolving(null)}>Hủy</button>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
};

export default ReportManagement;
