/** Nhãn trạng thái đơn của quán (ShopOrder) dùng chung cho các trang */
export const ORDER_STATUS = {
  PENDING_PAYMENT: { label: "Chờ thanh toán", badge: "badge-warning" },
  CONFIRMED: { label: "Đã xác nhận", badge: "badge-primary" },
  PREPARING: { label: "Đang chuẩn bị", badge: "badge-warning" },
  HANDED_TO_SHIPPER: { label: "Đang giao", badge: "badge-primary" },
  DELIVERED: { label: "Đã giao", badge: "badge-success" },
  COMPLETED: { label: "Hoàn tất", badge: "badge-success" },
  CANCELLED: { label: "Đã hủy", badge: "badge-danger" },
  REFUNDING: { label: "Đang hoàn tiền", badge: "badge-warning" },
  REFUNDED: { label: "Đã hoàn tiền", badge: "badge-success" },
};

export const statusOf = (status) => ORDER_STATUS[status] || { label: status || "—", badge: "" };

export const orderCode = (id) => `#${String(id || "").slice(-8).toUpperCase()}`;

/** Tổng khách phải trả của một đơn: món + phí giao - giảm giá */
export const orderTotal = (o) =>
  Math.max(0, (o.subtotal_amount || 0) + (o.shipping_fee || 0) - (o.discount_amount || 0));

/** Đã thu tiền chưa (kể cả dữ liệu cũ thiếu payment_status) */
export const isPaid = (o) =>
  o?.payment_status === "PAID" ||
  (o?.payment_status !== "REFUNDED" && ["PAID", "DELIVERED", "COMPLETED"].includes(o?.status));

export const money = (value) => `${(value || 0).toLocaleString("vi-VN")}đ`;
