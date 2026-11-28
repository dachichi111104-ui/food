import { useState, useEffect } from "react";
import { X, ShoppingCart, Plus, Minus, Star, Utensils, Loader2, Info } from "lucide-react";
import { addToCart } from "../services/cart.service";
import { useCart } from "../context/CartContext";
import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";

const availableOf = (v) => v?.available ?? Math.max(0, (v?.stock || 0) - (v?.reserved_quantity || 0));

const ProductCustomizationModal = ({ product, shop, isOpen, onClose, initialVariantId, initialQuantity = 1 }) => {
  const { user } = useAuth();
  const { cartShops, refreshCartCount } = useCart();
  const navigate = useNavigate();

  const [selectedVariant, setSelectedVariant] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const productId = product?._id;

  useEffect(() => {
    if (!isOpen || !product?.variants?.length) return;
    const preferred = product.variants.find((v) => v._id === initialVariantId);
    const variant = preferred || product.variants.find((v) => availableOf(v) > 0) || product.variants[0];
    setSelectedVariant(variant);
    setQuantity(Math.max(1, Math.min(initialQuantity, availableOf(variant) || 1)));
    setNote("");
    setError("");
    setSuccessMsg("");
  }, [productId, isOpen]);

  if (!isOpen || !product) return null;

  const currentPrice = selectedVariant ? selectedVariant.price : 0;
  const totalPrice = currentPrice * quantity;
  const stock = availableOf(selectedVariant);
  const otherShops = cartShops.filter((s) => s.id !== shop?._id);
  const notBuyer = user && user.role !== "buyer";

  const pickVariant = (variant) => {
    setSelectedVariant(variant);
    setQuantity((q) => Math.max(1, Math.min(q, availableOf(variant))));
    setError("");
  };

  const handleAddToCart = async () => {
    if (!user) {
      onClose();
      navigate("/login");
      return;
    }

    if (!selectedVariant) {
      setError("Vui lòng chọn khẩu phần món ăn");
      return;
    }

    setLoading(true);
    setError("");
    setSuccessMsg("");

    try {
      await addToCart(selectedVariant._id || selectedVariant.id, quantity, note.trim());
      setSuccessMsg("Đã thêm vào giỏ hàng!");
      refreshCartCount();
      setTimeout(() => {
        setSuccessMsg("");
        onClose();
      }, 1200);
    } catch (err) {
      setError(err.response?.data?.message || "Thêm vào giỏ hàng thất bại");
    } finally {
      setLoading(false);
    }
  };

  const stepperStyle = {
    width: 32, height: 32, borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)",
    background: "var(--color-cream-mid)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
  };

  return (
    <div className="logout-modal-overlay" onClick={onClose}>
      <div
        className="logout-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 460, maxHeight: "88vh", textAlign: "left", padding: 0, borderRadius: 20 }}
      >
        {/* Header Image */}
        <div style={{ position: "relative", height: 180, background: "#f5f5f5" }}>
          {product.image_url ? (
            <img src={product.image_url} alt={product.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-cream-mid)" }}>
              <Utensils size={48} color="var(--color-muted)" opacity={0.4} />
            </div>
          )}
          <button
            onClick={onClose}
            aria-label="Đóng"
            style={{ position: "absolute", top: 12, right: 12, width: 32, height: 32, borderRadius: "50%", background: "rgba(0,0,0,0.5)", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: "20px 24px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 8 }}>
            <h3 style={{ fontSize: 20, margin: 0, fontWeight: 700 }}>{product.name}</h3>
            {product.average_rating && (
              <span style={{ fontSize: 12, color: "var(--color-gold)", fontWeight: 700, display: "flex", alignItems: "center", gap: 3 }}>
                <Star size={12} fill="currentColor" /> {product.average_rating}
              </span>
            )}
          </div>

          {product.description && (
            <p className="text-muted" style={{ fontSize: 13, lineHeight: 1.6, marginBottom: 16 }}>
              {product.description}
            </p>
          )}

          {/* Variants Selection */}
          {product.variants?.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 10 }}>
                Chọn khẩu phần:
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {product.variants.map((v) => {
                  const isSelected = selectedVariant?._id === v._id;
                  const soldOut = availableOf(v) <= 0;
                  return (
                    <button
                      type="button"
                      key={v._id}
                      disabled={soldOut}
                      aria-pressed={isSelected}
                      onClick={() => pickVariant(v)}
                      style={{
                        display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px",
                        borderRadius: "var(--radius-sm)",
                        border: isSelected ? "2px solid var(--color-primary)" : "1px solid var(--color-border)",
                        background: isSelected ? "var(--color-primary-pale)" : "var(--color-white)",
                        cursor: soldOut ? "not-allowed" : "pointer", opacity: soldOut ? 0.5 : 1,
                        transition: "all 0.15s ease", textAlign: "left",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ width: 18, height: 18, borderRadius: "50%", border: isSelected ? "5px solid var(--color-primary)" : "2px solid var(--color-border)", background: "var(--color-white)" }} />
                        <span style={{ fontSize: 14, fontWeight: isSelected ? 700 : 500 }}>
                          {v.name}{soldOut && " (Hết hàng)"}
                        </span>
                      </span>
                      <span style={{ fontSize: 14, fontWeight: 700, color: "var(--color-ink)" }}>
                        {v.price?.toLocaleString()}đ
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Food Note Input */}
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>
              Ghi chú cho món ăn (Tùy chọn):
            </label>
            <input
              className="input"
              placeholder="VD: Ít cay, không hành, xin thêm đá, ngọt vừa..."
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              style={{ fontSize: 13 }}
            />
          </div>

          {/* Quantity Selector */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
            <span style={{ fontSize: 14, fontWeight: 700 }}>Số lượng:</span>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button type="button" aria-label="Giảm số lượng" onClick={() => setQuantity((q) => Math.max(1, q - 1))} style={stepperStyle}>
                <Minus size={14} />
              </button>
              <span style={{ fontSize: 15, fontWeight: 700, minWidth: 20, textAlign: "center" }}>{quantity}</span>
              <button type="button" aria-label="Tăng số lượng" onClick={() => setQuantity((q) => Math.min(q + 1, Math.max(stock, 1)))}
                disabled={quantity >= stock} style={{ ...stepperStyle, opacity: quantity >= stock ? 0.4 : 1 }}>
                <Plus size={14} />
              </button>
            </div>
          </div>

          {otherShops.length > 0 && (
            <div className="alert alert-warning" style={{ marginBottom: 12, fontSize: 12.5, display: "flex", gap: 8, alignItems: "flex-start" }}>
              <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                Giỏ hàng đang có món của <strong>{otherShops.map((s) => s.name).join(", ")}</strong>. Mỗi đơn chỉ đặt 1 quán,
                các quán sẽ được thanh toán riêng.
              </span>
            </div>
          )}

          {error && <div className="alert alert-error" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
          {successMsg && <div className="alert alert-success" style={{ marginBottom: 12, fontSize: 13 }}>{successMsg}</div>}

          {/* Add Button */}
          <button
            onClick={handleAddToCart}
            disabled={loading || notBuyer || stock <= 0}
            className="btn btn-primary btn-block"
            style={{ padding: "12px 20px", fontSize: 15, display: "flex", alignItems: "center", justifyContent: "space-between" }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {loading ? <Loader2 size={18} className="spin" /> : <ShoppingCart size={18} />}
              {notBuyer ? "Chỉ tài khoản người mua đặt được" : stock <= 0 ? "Hết hàng" : "Thêm vào giỏ hàng"}
            </span>
            <span style={{ fontWeight: 800 }}>{totalPrice.toLocaleString()}đ</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProductCustomizationModal;
