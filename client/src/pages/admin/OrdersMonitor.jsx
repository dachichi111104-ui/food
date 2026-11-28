import { useState, useEffect } from "react";
import { listAllOrders } from "../../services/admin.service";
import DashboardLayout from "../../components/DashboardLayout";
import RefundActions from "../../components/RefundActions";
import { statusOf, orderCode, money, isPaid } from "../../utils/order";
import { LayoutDashboard } from "lucide-react";

const FILTER_TABS = [
  { value: "",                label: "Tất cả" },
  { value: "UNPAID_COD",      label: "COD đang giao" },
  { value: "PENDING_PAYMENT", label: "Chờ TT VNPay" },
  { value: "PAID",            label: "Đã thanh toán" },
  { value: "COMPLETED",       label: "Hoàn tất" },
  { value: "CANCELLED",       label: "Đã hủy" },
  { value: "REFUND",          label: "Chờ hoàn tiền" },
];

const PAGE_SIZE = 20;

const OrdersMonitor = () => {
  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [filterStatus, setFilterStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchOrders = () =>
    listAllOrders({ limit, ...(filterStatus ? { status: filterStatus } : {}) })
      .then((data) => {
        setOrders(data.orders);
        setTotal(data.total);
      })
      .catch(() => setError("Không tải được danh sách đơn hàng"))
      .finally(() => setLoading(false));

  useEffect(() => {
    setError("");
    fetchOrders();
  }, [filterStatus, limit]);

  const changeFilter = (value) => {
    if (value === filterStatus) return;
    setLoading(true);
    setOrders([]);
    setLimit(PAGE_SIZE);
    setFilterStatus(value);
  };

  return (
    <DashboardLayout title="Giám sát đơn hàng" subtitle={!loading ? `${total} đơn hàng` : ""}>
      <div className="tab-bar" style={{ marginBottom: 20, overflowX: "auto", maxWidth: "100%" }}>
        {FILTER_TABS.map((tab) => (
          <button key={tab.value} onClick={() => changeFilter(tab.value)}
            className={`tab-btn ${filterStatus === tab.value ? "active" : ""}`}>{tab.label}</button>
        ))}
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}
      {loading && <div className="spinner-wrap"><div className="spinner" /><span>Đang tải...</span></div>}

      {!loading && orders.length === 0 && (
        <div className="empty-state card card-body" style={{ padding: 48 }}>
          <div style={{ marginBottom: 16 }}><LayoutDashboard size={40} style={{ opacity: 0.2, margin: "0 auto" }} /></div>
          <div className="empty-state-title">Không có đơn hàng</div>
        </div>
      )}

      {!loading && orders.length > 0 && (
        <div className="card table-scroll">
          <table className="simple-table">
            <thead>
              <tr><th>Mã đơn</th><th>Quán / Khách</th><th>Thanh toán</th><th>Trạng thái</th><th>Tổng tiền</th><th>Ngày tạo</th><th>Hoàn tiền</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const status = o.shop_order?.status || o.status;
                const cfg = statusOf(status);
                return (
                  <tr key={o._id}>
                    <td><span style={{ fontFamily: "monospace", fontWeight: 700, fontSize: 13 }}>{orderCode(o._id)}</span></td>
                    <td>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{o.shop_name || "—"}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>{o.recipient_name || o.buyer_name}</div>
                    </td>
                    <td>
                      <span className={`badge ${o.payment_method === "COD" ? "badge-gold" : "badge-outline"}`} style={{ fontSize: 11 }}>
                        {o.payment_method === "COD" ? "COD" : "VNPAY"}
                      </span>
                      <div className="text-muted" style={{ fontSize: 11, marginTop: 3 }}>
                        {isPaid(o) ? "Đã trả" : o.payment_status === "REFUNDED" ? "Đã hoàn" : "Chưa trả"}
                      </div>
                    </td>
                    <td><span className={`badge ${cfg.badge}`}>{cfg.label}</span></td>
                    <td><span className="text-price" style={{ fontSize: 14 }}>{money(o.total_amount)}</span></td>
                    <td className="text-muted" style={{ fontSize: 13 }}>{new Date(o.createdAt).toLocaleDateString("vi-VN")}</td>
                    <td>
                      {o.shop_order && (
                        <RefundActions shopOrderId={o.shop_order.id} status={o.shop_order.status} paymentMethod={o.payment_method}
                          onDone={fetchOrders} onError={setError} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && orders.length < total && (
        <div style={{ textAlign: "center", marginTop: 16 }}>
          <button className="btn btn-outline" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
            Xem thêm ({total - orders.length})
          </button>
        </div>
      )}
    </DashboardLayout>
  );
};

export default OrdersMonitor;
