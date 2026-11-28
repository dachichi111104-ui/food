import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { getCart, updateCartItem, removeCartItem } from "../../services/cart.service";
import { useCart } from "../../context/CartContext";
import { ShoppingCart, Trash2, ChevronRight, UtensilsCrossed, Loader2, Store, CheckSquare, Square, Info } from "lucide-react";

const shopKey = (item) => item.shop?.id || "unavailable";

const Cart = () => {
  const navigate = useNavigate();
  const { refreshCartCount } = useCart();
  const [cart, setCart] = useState(null);
  // Chỉ chọn món của MỘT quán tại một thời điểm (1 đơn = 1 quán)
  const [selection, setSelection] = useState({ shopId: null, itemIds: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  const selectWholeShop = (items, shopId) => ({
    shopId,
    itemIds: items.filter((i) => shopKey(i) === shopId && i.is_available).map((i) => i.item_id),
  });

  const fetchCart = async () => {
    try {
      const cartData = await getCart();
      setCart(cartData);
      const items = cartData.items || [];
      setSelection((prev) => {
        // Giữ lựa chọn hiện tại, bỏ những món đã xoá hoặc không còn mua được
        const kept = prev.itemIds.filter((id) => items.some((i) => i.item_id === id && i.is_available));
        if (kept.length) return { ...prev, itemIds: kept };
        if (prev.shopId && items.some((i) => shopKey(i) === prev.shopId)) return { ...prev, itemIds: [] };
        const first = items.find((i) => i.is_available);
        return first ? selectWholeShop(items, shopKey(first)) : { shopId: null, itemIds: [] };
      });
    } catch {
      setError("Không tải được giỏ hàng. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCart();
  }, []);

  const runItemAction = async (itemId, action, fallbackMessage) => {
    setUpdatingId(itemId);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.response?.data?.message || fallbackMessage);
    } finally {
      await fetchCart();
      refreshCartCount();
      setUpdatingId(null);
    }
  };

  const handleUpdateQuantity = (itemId, quantity) => {
    if (quantity < 1) return;
    runItemAction(itemId, () => updateCartItem(itemId, quantity), "Cập nhật thất bại");
  };

  const handleRemove = (itemId) => runItemAction(itemId, () => removeCartItem(itemId), "Xoá thất bại");

  const toggleItem = (item) => {
    const shopId = shopKey(item);
    setSelection((prev) => {
      if (prev.shopId !== shopId) return { shopId, itemIds: [item.item_id] };
      const has = prev.itemIds.includes(item.item_id);
      return {
        shopId,
        itemIds: has ? prev.itemIds.filter((id) => id !== item.item_id) : [...prev.itemIds, item.item_id],
      };
    });
  };

  const goCheckout = (shopId, itemIds) =>
    navigate(`/checkout?shop_id=${shopId}&items=${itemIds.join(",")}`);

  if (loading) return (
    <div className="container" style={{ padding: "40px 32px" }}>
      <div className="spinner-wrap"><div className="spinner" /><span>Đang tải giỏ hàng...</span></div>
    </div>
  );

  if (error && !cart) return (
    <div className="container" style={{ padding: "60px 32px" }}>
      <div className="alert alert-error">{error}</div>
    </div>
  );

  const items = cart?.items || [];
  const groups = [];
  items.forEach((item) => {
    const id = shopKey(item);
    let group = groups.find((g) => g.id === id);
    if (!group) {
      group = { id, name: item.shop?.name || "Món không còn bán", items: [] };
      groups.push(group);
    }
    group.items.push(item);
  });

  const selectedItems = items.filter((i) => selection.itemIds.includes(i.item_id));
  const selectedSubtotal = selectedItems.reduce((sum, i) => sum + (i.line_total || 0), 0);
  const selectedShopName = groups.find((g) => g.id === selection.shopId)?.name;
  const selectedClosed = selectedItems[0]?.shop?.is_open === false;

  return (
    <div style={{ background: "var(--color-bg)", minHeight: "60vh", padding: "40px 0 64px" }}>
      <div className="container">
        <h1 style={{ fontSize: "clamp(22px, 4vw, 28px)", marginBottom: 28, display: "flex", alignItems: "center", gap: 12 }}>
          <ShoppingCart size={26} color="var(--color-primary)" />
          Giỏ hàng của bạn
        </h1>

        {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

        {items.length === 0 ? (
          <div style={{ maxWidth: 480, margin: "0 auto" }}>
            <div className="card card-body" style={{ textAlign: "center", padding: 56 }}>
              <UtensilsCrossed size={52} style={{ margin: "0 auto 20px", opacity: 0.25, color: "var(--color-muted)" }} />
              <h2 style={{ fontSize: 20, marginBottom: 10 }}>Giỏ hàng đang trống</h2>
              <p className="text-muted" style={{ marginBottom: 28, fontSize: 14 }}>
                Khám phá các quán ăn ngon và thêm món vào giỏ hàng nhé!
              </p>
              <button className="btn btn-primary" onClick={() => navigate("/")}>
                Khám phá quán ăn
              </button>
            </div>
          </div>
        ) : (
          <div className="layout-cart">

            {/* ── Cart items grouped by Shop ── */}
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <div className="alert alert-warning" style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13.5, margin: 0 }}>
                <Info size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  <strong>Mỗi đơn hàng chỉ gồm món của 1 quán.</strong>
                  {groups.length > 1 && " Chọn quán bạn muốn đặt trước, món của quán khác vẫn được giữ trong giỏ."}
                </span>
              </div>

              {groups.map((group) => {
                const availableIds = group.items.filter((i) => i.is_available).map((i) => i.item_id);
                const isActive = selection.shopId === group.id && selection.itemIds.length > 0;
                const allSelected = isActive && availableIds.every((id) => selection.itemIds.includes(id));
                const closed = group.items[0].shop?.is_open === false;
                const orderable = availableIds.length > 0 && !closed;

                return (
                  <div key={group.id} className={`card card-body cart-shop${isActive ? " is-selected" : ""}`} style={{ padding: 20 }}>
                    {/* Shop Header */}
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", paddingBottom: 14, borderBottom: "1px solid var(--color-border-light)", marginBottom: 16 }}>
                      <button
                        type="button"
                        className="check-btn"
                        disabled={!orderable}
                        aria-pressed={allSelected}
                        aria-label={`Chọn tất cả món của ${group.name}`}
                        onClick={() =>
                          setSelection(allSelected ? { shopId: group.id, itemIds: [] } : selectWholeShop(items, group.id))
                        }
                      >
                        {allSelected
                          ? <CheckSquare size={20} color="var(--color-primary)" />
                          : <Square size={20} color="var(--color-muted)" />}
                      </button>
                      <Store size={18} color="var(--color-primary)" />
                      {group.id === "unavailable" ? (
                        <span style={{ fontWeight: 700, fontSize: 15 }}>{group.name}</span>
                      ) : (
                        <Link to={`/shops/${group.id}`} style={{ fontWeight: 700, fontSize: 15, color: "var(--color-ink)", textDecoration: "none" }}>
                          {group.name}
                        </Link>
                      )}
                      <span className="text-muted" style={{ fontSize: 12 }}>({group.items.length} món)</span>
                      {isActive && <span className="badge badge-primary" style={{ fontSize: 11 }}>Đang chọn</span>}
                      {closed && <span className="badge badge-danger" style={{ fontSize: 11 }}>{group.items[0].shop.closed_reason}</span>}
                      {orderable && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => goCheckout(group.id, availableIds)}
                          style={{ marginLeft: "auto", fontSize: 12, padding: "5px 12px" }}
                        >
                          Đặt quán này →
                        </button>
                      )}
                    </div>

                    {/* Shop Items List */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                      {group.items.map((item) => {
                        const checked = selection.itemIds.includes(item.item_id);
                        const maxReached = item.quantity >= (item.variant?.available ?? 0);
                        return (
                          <div key={item.item_id} className="cart-row"
                            style={{ opacity: updatingId === item.item_id ? 0.55 : 1, transition: "opacity 0.2s" }}>
                            <button type="button" className="check-btn" disabled={!item.is_available} aria-pressed={checked}
                              aria-label={`Chọn ${item.product?.name || "món"}`} onClick={() => toggleItem(item)}>
                              {checked
                                ? <CheckSquare size={18} color="var(--color-primary)" />
                                : <Square size={18} color="var(--color-muted)" />}
                            </button>

                            <div style={{ width: 56, height: 56, borderRadius: "var(--radius-sm)", background: "var(--color-cream-mid)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }}>
                              {item.product?.image_url ? (
                                <img src={item.product.image_url} alt={item.product.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                              ) : (
                                <UtensilsCrossed size={20} color="var(--color-muted)" style={{ opacity: 0.5 }} />
                              )}
                            </div>

                            <div style={{ flex: 1, minWidth: 140 }}>
                              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{item.product?.name || "Món đã bị gỡ"}</div>
                              <div style={{ fontSize: 12, color: "var(--color-muted)", marginBottom: 4 }}>
                                {item.variant?.name && `Khẩu phần: ${item.variant.name}`}
                                {item.note && ` · Ghi chú: ${item.note}`}
                              </div>
                              {item.is_available ? (
                                <div className="text-price" style={{ fontSize: 13 }}>
                                  {item.variant?.price?.toLocaleString()}đ / phần
                                </div>
                              ) : (
                                <span className="badge badge-danger" style={{ fontSize: 11 }}>{item.unavailable_reason}</span>
                              )}
                            </div>

                            <div className="cart-row-actions">
                              <div className="qty-control">
                                <button className="qty-btn" aria-label="Giảm số lượng" onClick={() => handleUpdateQuantity(item.item_id, item.quantity - 1)} disabled={item.quantity <= 1 || updatingId === item.item_id}>−</button>
                                <span className="qty-num">{item.quantity}</span>
                                <button className="qty-btn" aria-label="Tăng số lượng" onClick={() => handleUpdateQuantity(item.item_id, item.quantity + 1)} disabled={maxReached || updatingId === item.item_id}>+</button>
                              </div>
                              <div style={{ minWidth: 76, textAlign: "right" }}>
                                <div className="text-price" style={{ fontSize: 14.5 }}>{item.line_total?.toLocaleString()}đ</div>
                              </div>
                              <button
                                onClick={() => handleRemove(item.item_id)}
                                disabled={updatingId === item.item_id}
                                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-muted)", padding: 4 }}
                                title="Xóa món này"
                                aria-label="Xóa món này"
                              >
                                {updatingId === item.item_id ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ── Order Summary Box ── */}
            <div className="card card-body sticky-side">
              <h3 style={{ fontSize: 16, marginBottom: 18 }}>Tóm tắt đơn hàng</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
                {selectedItems.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700 }}>
                    <Store size={15} color="var(--color-primary)" /> {selectedShopName}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                  <span className="text-muted">Đã chọn ({selectedItems.length} món)</span>
                  <span>{selectedSubtotal.toLocaleString()}đ</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                  <span className="text-muted">Phí giao hàng</span>
                  <span style={{ fontSize: 12.5, color: "var(--color-muted)" }}>Tính theo địa chỉ giao</span>
                </div>
              </div>
              <div className="divider-dashed" />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>Tổng tạm tính</span>
                <span className="text-price" style={{ fontSize: 22 }}>{selectedSubtotal.toLocaleString()}đ</span>
              </div>
              <button
                className="btn btn-primary btn-block btn-lg"
                disabled={selectedItems.length === 0 || selectedClosed || updatingId !== null}
                onClick={() => goCheckout(selection.shopId, selection.itemIds)}
                style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
              >
                {selectedClosed ? "Quán đang đóng cửa" : <>Tiến hành thanh toán ({selectedItems.length}) <ChevronRight size={17} /></>}
              </button>
              <Link to="/" style={{ display: "block", textAlign: "center", marginTop: 14, fontSize: 13, color: "var(--color-muted)", textDecoration: "none" }}>
                ← Tiếp tục mua sắm
              </Link>
            </div>

          </div>
        )}
      </div>
    </div>
  );
};

export default Cart;
