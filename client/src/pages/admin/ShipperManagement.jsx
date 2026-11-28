import { useState, useEffect } from "react";
import DashboardLayout from "../../components/DashboardLayout";
import { listShippers, setShipperStatus } from "../../services/admin.service";
import useLiveRefresh from "../../hooks/useLiveRefresh";
import { Bike, CheckCircle2, Lock, Star } from "lucide-react";

const STATUS = {
  pending: { label: "Chờ duyệt", badge: "badge-warning" },
  approved: { label: "Đang hoạt động", badge: "badge-success" },
  suspended: { label: "Tạm khóa", badge: "badge-danger" },
};

const TABS = [
  { value: "pending", label: "Chờ duyệt" },
  { value: "approved", label: "Hoạt động" },
  { value: "suspended", label: "Tạm khóa" },
  { value: "", label: "Tất cả" },
];

const ShipperManagement = () => {
  const [shippers, setShippers] = useState([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const fetchShippers = () =>
    listShippers(filter ? { status: filter } : {})
      .then((data) => setShippers(data.shippers))
      .catch(() => setError("Không tải được danh sách tài xế"))
      .finally(() => setLoading(false));

  useEffect(() => {
    setError("");
    fetchShippers();
  }, [filter]);

  useLiveRefresh(fetchShippers, ["notification"], 60000);

  const change = async (shipper, status) => {
    setBusy(shipper._id);
    setError("");
    setMessage("");
    try {
      const { shipper: result } = await setShipperStatus(shipper._id, status);
      setMessage(
        status === "approved"
          ? `Đã duyệt tài xế ${shipper.name}.`
          : `Đã khóa tài xế ${shipper.name}${result.released ? `, ${result.released} đơn chưa lấy hàng được trả lại` : ""}.`
      );
      await fetchShippers();
    } catch (err) {
      setError(err.response?.data?.message || "Thao tác thất bại");
    } finally {
      setBusy(null);
    }
  };

  return (
    <DashboardLayout title="Quản lý tài xế" subtitle="Duyệt tài xế mới và tạm khóa khi cần">
      <div className="tab-bar" style={{ marginBottom: 20, overflowX: "auto", maxWidth: "100%" }}>
        {TABS.map((tab) => (
          <button key={tab.value} className={`tab-btn ${filter === tab.value ? "active" : ""}`} onClick={() => setFilter(tab.value)}>
            {tab.label}
          </button>
        ))}
      </div>

      {message && <div className="alert alert-success" style={{ marginBottom: 14 }}>{message}</div>}
      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}
      {loading && <div className="spinner-wrap"><div className="spinner" /><span>Đang tải...</span></div>}

      {!loading && shippers.length === 0 && (
        <div className="empty-state card card-body" style={{ padding: 48 }}>
          <div style={{ marginBottom: 16 }}><Bike size={40} style={{ opacity: 0.2, margin: "0 auto" }} /></div>
          <div className="empty-state-title">Không có tài xế nào</div>
        </div>
      )}

      {!loading && shippers.length > 0 && (
        <div className="card table-scroll">
          <table className="simple-table">
            <thead>
              <tr><th>Tài xế</th><th>Trạng thái</th><th>Đang giữ</th><th>Đã giao</th><th>Đánh giá</th><th style={{ textAlign: "right" }}>Thao tác</th></tr>
            </thead>
            <tbody>
              {shippers.map((s) => (
                <tr key={s._id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{s.name}</div>
                    <div className="text-muted" style={{ fontSize: 12 }}>{s.email}{s.phone && ` · ${s.phone}`}</div>
                  </td>
                  <td><span className={`badge ${STATUS[s.shipper_status].badge}`}>{STATUS[s.shipper_status].label}</span></td>
                  <td>{s.active_count}/{s.max_active}</td>
                  <td>{s.delivered_count}</td>
                  <td>
                    {s.rating ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <Star size={12} fill="var(--color-gold)" color="var(--color-gold)" /> {s.rating} ({s.review_count})
                      </span>
                    ) : "—"}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                      {s.shipper_status !== "approved" && (
                        <button className="btn btn-primary btn-sm" disabled={busy === s._id} onClick={() => change(s, "approved")}
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>
                          <CheckCircle2 size={13} /> {s.shipper_status === "pending" ? "Duyệt" : "Mở khóa"}
                        </button>
                      )}
                      {s.shipper_status !== "suspended" && (
                        <button className="btn btn-outline btn-sm" disabled={busy === s._id} onClick={() => change(s, "suspended")}
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--color-danger)", borderColor: "var(--color-danger)", whiteSpace: "nowrap" }}>
                          <Lock size={13} /> {s.shipper_status === "pending" ? "Từ chối" : "Tạm khóa"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardLayout>
  );
};

export default ShipperManagement;
