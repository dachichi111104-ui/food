import { useState, useEffect } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { getCheckoutPreview } from "../../services/cart.service";
import { checkout } from "../../services/order.service";
import { createPayment } from "../../services/payment.service";
import { listAddresses, updateAddress } from "../../services/address.service";
import { applyVoucher, listPublicVouchers } from "../../services/voucher.service";
import {
  MapPin, Store, CreditCard, ArrowLeft, Lock, Loader2,
  Plus, Tag, Banknote, FileText, CheckCircle2, AlertCircle
} from "lucide-react";

import { useCart } from "../../context/CartContext";
import DeliveryMap from "../../components/DeliveryMap";
import AddressMapPicker from "../../components/AddressMapPicker";
import { toPoint } from "../../utils/map";

const Checkout = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const targetShopId = searchParams.get("shop_id");
  const itemsParam = searchParams.get("items");
  const { refreshCartCount } = useCart();
  const [preview, setPreview] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [selectedAddress, setSelectedAddress] = useState(null);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [deliveryNote, setDeliveryNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("VNPAY"); // 'VNPAY' | 'COD'
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [quoting, setQuoting] = useState(false);

  /* Vouchers */
  const [voucherCode, setVoucherCode] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState(null);
  const [publicVouchers, setPublicVouchers] = useState([]);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [voucherError, setVoucherError] = useState("");

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [previewError, setPreviewError] = useState("");

  const destination = toPoint(selectedAddress);
  const destinationKey = destination ? `${destination.lat},${destination.lng}` : "";

  useEffect(() => {
    listAddresses()
      .then((data) => {
        const list = data.addresses || [];
        setAddresses(list);
        setSelectedAddress(list.find((a) => a.is_default) || list[0] || null);
      })
      .catch(() => setError("Không tải được sổ địa chỉ"))
      .finally(() => setAddressesLoaded(true));
  }, []);

  // Báo giá lại (phí giao theo khoảng cách) mỗi khi đổi địa chỉ
  useEffect(() => {
    if (!addressesLoaded) return;
    let cancelled = false;
    const params = {};
    if (targetShopId) params.shop_id = targetShopId;
    if (itemsParam) params.item_ids = itemsParam;
    if (destination) Object.assign(params, destination);

    setQuoting(true);
    getCheckoutPreview(params)
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setPreviewError("");
      })
      .catch((err) => {
        if (!cancelled) setPreviewError(err.response?.data?.message || "Không tải được thông tin đơn hàng");
      })
      .finally(() => !cancelled && setQuoting(false));
    return () => {
      cancelled = true;
    };
  }, [addressesLoaded, targetShopId, itemsParam, destinationKey]);

  const group = preview?.shopOrders?.[0];

  useEffect(() => {
    if (!group?.shop_id) return;
    listPublicVouchers(group.shop_id)
      .then((data) => setPublicVouchers(data.vouchers || []))
      .catch(() => setPublicVouchers([]));
  }, [group?.shop_id]);

  const handleApplyVoucherCode = async (codeToApply) => {
    const code = codeToApply || voucherCode;
    if (!code || !group) return;

    setVoucherLoading(true);
    setVoucherError("");
    try {
      const res = await applyVoucher({ code, order_subtotal: group.subtotal_amount, shop_id: group.shop_id });
      setAppliedVoucher(res);
      setVoucherCode(res.code);
    } catch (err) {
      setVoucherError(err.response?.data?.message || "Mã ưu đãi không hợp lệ");
      setAppliedVoucher(null);
    } finally {
      setVoucherLoading(false);
    }
  };

  const handleRemoveVoucher = () => {
    setAppliedVoucher(null);
    setVoucherCode("");
    setVoucherError("");
  };

  const handlePinAddress = async ({ latitude, longitude }) => {
    setError("");
    try {
      const { address } = await updateAddress(selectedAddress._id, { latitude, longitude });
      setAddresses((list) => list.map((a) => (a._id === address._id ? address : a)));
      setSelectedAddress(address);
    } catch (err) {
      setError(err.response?.data?.message || "Không lưu được vị trí địa chỉ");
    }
  };

  const handleConfirmCheckout = async () => {
    setProcessing(true);
    setError("");

    let orderId = null;
    try {
      // 1. Tạo đơn hàng thuộc về 1 quán duy nhất
      const orderResult = await checkout({
        shop_id: group.shop_id,
        item_ids: group.items.map((i) => i.item_id),
        payment_method: paymentMethod,
        recipient_name: selectedAddress?.recipient_name || "",
        recipient_phone: selectedAddress?.recipient_phone || "",
        shipping_address: selectedAddress?.full_address || "",
        delivery_note: deliveryNote.trim(),
        delivery_location: destination,
        voucher_code: appliedVoucher?.code || "",
      });
      orderId = orderResult.order._id;
      refreshCartCount();

      // 2. COD hay VNPay
      if (paymentMethod === "COD") {
        navigate(`/payment-result?cod=true&order_id=${orderId}`);
      } else {
        const paymentResult = await createPayment(orderId);
        window.location.href = paymentResult.paymentUrl;
      }
    } catch (err) {
      // Đơn đã tạo nhưng chưa mở được cổng thanh toán: chuyển sang trang đơn để thanh toán lại
      if (orderId) {
        navigate(`/orders/${orderId}`);
        return;
      }
      setError(err.response?.data?.message || "Đặt hàng thất bại. Vui lòng thử lại.");
      setProcessing(false);
    }
  };

  if (previewError) return (
    <div className="container" style={{ padding: "60px 32px", maxWidth: 640 }}>
      <div className="alert alert-error">{previewError}</div>
      <button onClick={() => navigate("/cart")} className="btn btn-outline" style={{ marginTop: 16 }}>← Quay lại giỏ hàng</button>
    </div>
  );

  if (!group) return (
    <div className="container" style={{ padding: "40px 32px" }}>
      <div className="spinner-wrap"><div className="spinner" /><span>Đang tải thông tin đơn hàng...</span></div>
    </div>
  );

  // Vào /checkout mà giỏ có nhiều quán: bắt chọn một quán
  if (preview.shopOrders.length > 1) return (
    <div className="container" style={{ padding: "40px 24px", maxWidth: 640 }}>
      <h1 style={{ fontSize: 24, marginBottom: 12 }}>Chọn một quán để đặt</h1>
      <div className="alert alert-warning" style={{ marginBottom: 16, fontSize: 13.5 }}>
        Mỗi đơn hàng chỉ gồm món của 1 quán. Giỏ của bạn đang có món của {preview.shopOrders.length} quán.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {preview.shopOrders.map((g) => (
          <Link key={g.shop_id} to={`/checkout?shop_id=${g.shop_id}`} className="card card-body card-hoverable"
            style={{ display: "flex", alignItems: "center", gap: 12, textDecoration: "none", color: "var(--color-ink)" }}>
            <Store size={18} color="var(--color-primary)" />
            <span style={{ flex: 1, fontWeight: 700 }}>{g.shop_name}</span>
            <span className="text-muted" style={{ fontSize: 13 }}>{g.items.length} món</span>
            <span className="text-price">{g.subtotal_amount.toLocaleString()}đ</span>
          </Link>
        ))}
      </div>
      <button onClick={() => navigate("/cart")} className="btn btn-outline" style={{ marginTop: 16 }}>← Quay lại giỏ hàng</button>
    </div>
  );

  const subtotal = group.subtotal_amount;
  const shippingFee = group.shipping_fee;
  const discount = appliedVoucher ? appliedVoucher.discount_amount : 0;
  const finalTotal = Math.max(0, subtotal + shippingFee - discount);
  const canOrder = Boolean(selectedAddress) && !group.out_of_range && group.shop_open !== false && !quoting;

  const radio = (active) => ({
    width: 20, height: 20, borderRadius: "50%", flexShrink: 0, background: "#fff",
    border: active ? "6px solid var(--color-primary)" : "2px solid var(--color-border)",
  });
  const optionStyle = (active) => ({
    display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", borderRadius: "var(--radius-sm)",
    border: active ? "2px solid var(--color-primary)" : "1px solid var(--color-border)",
    background: active ? "var(--color-primary-pale)" : "var(--color-white)", cursor: "pointer",
  });

  return (
    <div style={{ background: "var(--color-bg)", minHeight: "60vh", padding: "40px 0 64px" }}>
      {showMapPicker && selectedAddress && (
        <AddressMapPicker
          initialLocation={destination}
          initialQuery={selectedAddress.full_address}
          onSelectLocation={handlePinAddress}
          onClose={() => setShowMapPicker(false)}
        />
      )}

      <div className="container">
        <h1 style={{ fontSize: "clamp(22px, 4vw, 28px)", marginBottom: 28, display: "flex", alignItems: "center", gap: 12 }}>
          <CreditCard size={26} color="var(--color-primary)" />
          Xác nhận & Thanh toán
        </h1>

        <div className="layout-checkout">

          {/* ── LEFT: Delivery Address, Notes, Items, Payment Method ── */}
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

            {/* 1. Address Selection */}
            <div className="card card-body">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, gap: 10, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: "var(--radius-xs)", background: "var(--color-primary-pale)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <MapPin size={18} color="var(--color-primary)" />
                  </div>
                  <h3 style={{ fontSize: 16, margin: 0 }}>Địa chỉ giao hàng</h3>
                </div>
                <Link to="/profile?tab=addresses" className="btn btn-ghost btn-sm" style={{ fontSize: 12.5 }}>
                  <Plus size={13} /> Quản lý địa chỉ
                </Link>
              </div>

              {addresses.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {addresses.map((addr) => {
                    const isSelected = selectedAddress?._id === addr._id;
                    return (
                      <button
                        type="button"
                        key={addr._id}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedAddress(addr)}
                        style={{ ...optionStyle(isSelected), display: "block", textAlign: "left", padding: "12px 16px", transition: "all 0.15s ease" }}
                      >
                        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4, gap: 8 }}>
                          <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span className="badge badge-gold" style={{ fontSize: 10 }}>{addr.label}</span>
                            <span style={{ fontWeight: 700, fontSize: 14 }}>{addr.recipient_name}</span>
                            <span className="text-muted" style={{ fontSize: 13 }}>({addr.recipient_phone})</span>
                          </span>
                          {isSelected && <CheckCircle2 size={16} color="var(--color-primary)" />}
                        </span>
                        <span style={{ display: "block", fontSize: 13, color: "var(--color-muted)", lineHeight: 1.5 }}>
                          {addr.full_address}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="alert alert-warning" style={{ fontSize: 13 }}>
                  Bạn cần có địa chỉ giao hàng để đặt món.{" "}
                  <Link to="/profile?tab=addresses&add=1" style={{ fontWeight: 700 }}>Thêm địa chỉ ngay</Link>
                </div>
              )}

              {/* Delivery map */}
              {selectedAddress && (
                <div style={{ marginTop: 16 }}>
                  <DeliveryMap
                    shop={{ name: group.shop_name, address: group.shop_address, location: group.shop_location }}
                    destination={{ name: selectedAddress.recipient_name, address: selectedAddress.full_address, location: destination }}
                    height={240}
                    showDirections={false}
                  />
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowMapPicker(true)}
                    style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                    <MapPin size={13} /> {destination ? "Chỉnh vị trí giao trên bản đồ" : "Ghim vị trí giao để tính phí theo km"}
                  </button>
                </div>
              )}

              {/* Delivery Note for Shipper */}
              <div style={{ marginTop: 16 }}>
                <label htmlFor="delivery-note" style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <FileText size={14} color="var(--color-muted)" />
                  Lưu ý cho tài xế giao hàng (Không bắt buộc)
                </label>
                <input
                  id="delivery-note"
                  className="input"
                  placeholder="VD: Hẻm nhỏ, gọi trước khi tới, tòa nhà A tầng 5..."
                  value={deliveryNote}
                  maxLength={300}
                  onChange={(e) => setDeliveryNote(e.target.value)}
                  style={{ fontSize: 13 }}
                />
              </div>
            </div>

            {/* 2. Payment Method Options */}
            <div className="card card-body">
              <h3 style={{ fontSize: 16, marginBottom: 16 }}>Phương thức thanh toán</h3>

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div>
                  <div onClick={() => setPaymentMethod("VNPAY")} role="radio" aria-checked={paymentMethod === "VNPAY"} tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && setPaymentMethod("VNPAY")} style={optionStyle(paymentMethod === "VNPAY")}>
                    <div style={radio(paymentMethod === "VNPAY")} />
                    <CreditCard size={20} color="#0055A5" />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14.5 }}>Thanh toán qua Ví / Thẻ VNPay (Sandbox)</div>
                      <div style={{ fontSize: 12, color: "var(--color-muted)" }}>Hỗ trợ thẻ ATM nội địa, QR Code, Visa/Mastercard</div>
                    </div>
                  </div>

                  {paymentMethod === "VNPAY" && (
                    <div style={{ marginTop: 8, padding: "12px 14px", background: "#EFF6FF", border: "1px dashed #3B82F6", borderRadius: "var(--radius-sm)", fontSize: 12.5, color: "#1E40AF", overflowWrap: "anywhere" }}>
                      <div style={{ fontWeight: 700, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                        <AlertCircle size={15} color="#2563EB" />
                        Lưu ý thử nghiệm cổng VNPay Sandbox:
                      </div>
                      <div style={{ lineHeight: 1.6, color: "#1E3A8A" }}>
                        • <strong>LƯU Ý:</strong> KHÔNG bấm vào mục đầu tiên <em>"App Ngân hàng và Ví điện tử (VNPAYQR)"</em> (môi trường Sandbox sẽ báo lỗi do không hỗ trợ QR).<br />
                        • Hãy chọn mục: <strong>"Thẻ nội địa và tài khoản ngân hàng"</strong> ➔ Click chọn ngân hàng <strong>NCB</strong>.<br />
                        • Số thẻ test: <code style={{ background: "#DBEAFE", padding: "1px 5px", borderRadius: 3, fontWeight: 700 }}>9704198526191432198</code><br />
                        • Tên chủ thẻ: <code style={{ background: "#DBEAFE", padding: "1px 5px", borderRadius: 3, fontWeight: 700 }}>NGUYEN VAN A</code> | Ngày phát hành: <code style={{ background: "#DBEAFE", padding: "1px 5px", borderRadius: 3, fontWeight: 700 }}>07/15</code> | OTP: <code style={{ background: "#DBEAFE", padding: "1px 5px", borderRadius: 3, fontWeight: 700 }}>123456</code>
                      </div>
                    </div>
                  )}
                </div>

                <div onClick={() => setPaymentMethod("COD")} role="radio" aria-checked={paymentMethod === "COD"} tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && setPaymentMethod("COD")} style={optionStyle(paymentMethod === "COD")}>
                  <div style={radio(paymentMethod === "COD")} />
                  <Banknote size={20} color="var(--color-success)" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14.5 }}>Thanh toán khi nhận hàng (COD)</div>
                    <div style={{ fontSize: 12, color: "var(--color-muted)" }}>Trả tiền mặt trực tiếp cho shipper khi nhận được đồ ăn</div>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Shop items review */}
            <div className="card card-body">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                <Store size={16} color="var(--color-primary)" />
                <h4 style={{ fontSize: 15, margin: 0 }}>{group.shop_name}</h4>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {group.items.map((item) => (
                  <div key={item.item_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", fontSize: 13.5, gap: 12 }}>
                    <div>
                      <span style={{ fontWeight: 600 }}>{item.product?.name}</span>
                      {item.variant?.name && <span className="text-muted"> · {item.variant.name}</span>}
                      <span className="text-muted"> ×{item.quantity}</span>
                      {item.note && <div className="text-muted" style={{ fontSize: 12 }}>Ghi chú: {item.note}</div>}
                    </div>
                    <span style={{ fontWeight: 700 }}>{item.line_total.toLocaleString()}đ</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* ── RIGHT: Voucher & Order Summary ── */}
          <div className="sticky-side" style={{ display: "flex", flexDirection: "column", gap: 16 }}>

            {/* Voucher Box */}
            <div className="card card-body">
              <h3 style={{ fontSize: 15, marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
                <Tag size={16} color="var(--color-gold)" /> Mã khuyến mãi / Voucher
              </h3>

              {appliedVoucher ? (
                <div style={{ padding: "10px 14px", background: "var(--color-gold-pale)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-gold-soft)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontWeight: 700, color: "var(--color-warning)", fontSize: 14 }}>{appliedVoucher.code}</div>
                    <div style={{ fontSize: 12, color: "var(--color-muted)" }}>Giảm -{appliedVoucher.discount_amount.toLocaleString()}đ</div>
                  </div>
                  <button onClick={handleRemoveVoucher} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-danger)", fontSize: 12, fontWeight: 700 }}>
                    Gỡ bỏ
                  </button>
                </div>
              ) : (
                <div>
                  <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Nhập mã voucher..."
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                      style={{ fontSize: 13, textTransform: "uppercase" }}
                    />
                    <button
                      onClick={() => handleApplyVoucherCode()}
                      disabled={voucherLoading || !voucherCode.trim()}
                      className="btn btn-gold btn-sm"
                      style={{ flexShrink: 0 }}
                    >
                      {voucherLoading ? <Loader2 size={14} className="spin" /> : "Áp dụng"}
                    </button>
                  </div>

                  {publicVouchers.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                      <span style={{ fontSize: 11, color: "var(--color-muted)", fontWeight: 700 }}>Voucher khả dụng:</span>
                      {publicVouchers.slice(0, 5).map((v) => (
                        <button
                          type="button"
                          key={v._id}
                          onClick={() => handleApplyVoucherCode(v.code)}
                          style={{ padding: "6px 10px", borderRadius: 4, background: "var(--color-cream-mid)", fontSize: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, cursor: "pointer", border: "1px dashed var(--color-border)" }}
                        >
                          <span style={{ fontWeight: 700, color: "var(--color-primary)" }}>{v.code}</span>
                          <span className="text-muted" style={{ fontSize: 11 }}>
                            Giảm {v.discount_type === "PERCENT" ? `${v.discount_value}%` : `${v.discount_value.toLocaleString()}đ`}
                            {v.min_order_amount > 0 && ` · đơn từ ${v.min_order_amount.toLocaleString()}đ`}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {voucherError && <div className="alert alert-error" style={{ marginTop: 10, fontSize: 12 }}>{voucherError}</div>}
            </div>

            {/* Summary Box */}
            <div className="card card-body">
              <h3 style={{ fontSize: 16, marginBottom: 16 }}>Tổng cộng đơn hàng</h3>

              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                  <span className="text-muted">Tạm tính</span>
                  <span>{subtotal.toLocaleString()}đ</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                  <span className="text-muted">
                    Phí giao hàng {group.distance_km != null ? `(${group.distance_km} km)` : "(cố định)"}
                  </span>
                  <span>{quoting ? "Đang tính..." : `${shippingFee.toLocaleString()}đ`}</span>
                </div>
                {discount > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: "var(--color-success)" }}>
                    <span>Giảm giá</span>
                    <span>-{discount.toLocaleString()}đ</span>
                  </div>
                )}
              </div>

              <div className="divider-dashed" />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>Thanh toán</span>
                <span className="text-price" style={{ fontSize: 24 }}>{finalTotal.toLocaleString()}đ</span>
              </div>

              {group.shop_open === false && (
                <div className="alert alert-error" style={{ marginBottom: 14, fontSize: 13 }}>
                  {group.closed_reason}. Món vẫn được giữ trong giỏ để bạn đặt sau.
                </div>
              )}
              {group.out_of_range && (
                <div className="alert alert-error" style={{ marginBottom: 14, fontSize: 13 }}>
                  Địa chỉ cách quán {group.distance_km} km, vượt phạm vi giao {group.max_delivery_km} km.
                </div>
              )}
              {error && <div className="alert alert-error" style={{ marginBottom: 14, fontSize: 13 }}>{error}</div>}

              <button
                className="btn btn-primary btn-block btn-lg"
                onClick={handleConfirmCheckout}
                disabled={processing || !canOrder}
                style={{ fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
              >
                {processing ? (
                  <><Loader2 size={18} className="spin" /> Đang tạo đơn...</>
                ) : !selectedAddress ? (
                  "Vui lòng thêm địa chỉ giao"
                ) : paymentMethod === "COD" ? (
                  <><Banknote size={18} /> Đặt đơn hàng (COD)</>
                ) : (
                  <><CreditCard size={18} /> Thanh toán VNPay</>
                )}
              </button>

              <button
                className="btn btn-ghost btn-block"
                onClick={() => navigate("/cart")}
                disabled={processing}
                style={{ marginTop: 10, fontSize: 13 }}
              >
                <ArrowLeft size={14} /> Quay lại giỏ hàng
              </button>
            </div>

            <div style={{ padding: "10px 14px", background: "var(--color-cream)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", fontSize: 12, color: "var(--color-muted)", lineHeight: 1.5, display: "flex", alignItems: "center", gap: 6 }}>
              <Lock size={13} color="var(--color-success)" /> Cam kết bảo mật & thông tin đơn hàng đầy đủ.
            </div>

          </div>

        </div>
      </div>
    </div>
  );
};

export default Checkout;
