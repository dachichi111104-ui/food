import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import LeafletMap from "../../components/LeafletMap";
import { toPoint, haversineKm, getCurrentPosition } from "../../utils/map";
import { listShops, listPublicCategories } from "../../services/shop.service";
import { toggleFavorite } from "../../services/favorite.service";
import BannerCarousel from "../../components/BannerCarousel";
import FoodShowcaseSection from "../../components/FoodShowcaseSection";
import { useAuth } from "../../context/AuthContext";
import {
  Search, MapPin, Star, ChevronRight, Utensils,
  Zap, Shield, Store, ArrowRight, LayoutGrid, Heart, SlidersHorizontal,
  Coffee, Soup, Cake, Flame, Briefcase, Leaf, X, Map as MapIcon, Navigation, Loader2
} from "lucide-react";

/* ── Gradients cho shop card placeholder ── */
const COVER_GRADIENTS = [
  "linear-gradient(135deg, #3D1A0E 0%, #7A3020 100%)",
  "linear-gradient(135deg, #1A2E1A 0%, #2E5A2E 100%)",
  "linear-gradient(135deg, #1A1A3D 0%, #2E2E7A 100%)",
  "linear-gradient(135deg, #3D2E1A 0%, #7A5A20 100%)",
  "linear-gradient(135deg, #3D1A2E 0%, #7A2050 100%)",
];
const pickCover = (id) =>
  COVER_GRADIENTS[id.charCodeAt(id.length - 1) % COVER_GRADIENTS.length];

const getCategoryIcon = (name) => {
  const n = (name || "").toLowerCase();
  if (n.includes("cơm văn phòng")) return <Briefcase size={16} />;
  if (n.includes("cơm")) return <Utensils size={16} />;
  if (n.includes("phở") || n.includes("bún")) return <Soup size={16} />;
  if (n.includes("nhanh")) return <Zap size={16} />;
  if (n.includes("trà") || n.includes("uống")) return <Coffee size={16} />;
  if (n.includes("bánh") || n.includes("tráng miệng")) return <Cake size={16} />;
  if (n.includes("gà") || n.includes("bbq")) return <Flame size={16} />;
  if (n.includes("salad") || n.includes("healthy")) return <Leaf size={16} />;
  return <Utensils size={16} />;
};

/* ── Skeleton card ── */
const ShopCardSkeleton = () => (
  <div className="restaurant-card" style={{ pointerEvents: "none" }}>
    <div className="skeleton" style={{ height: 148 }} />
    <div className="restaurant-card-body">
      <div className="skeleton skeleton-text-lg" style={{ width: "70%", marginBottom: 8 }} />
      <div className="skeleton skeleton-text" style={{ width: "55%", marginBottom: 12 }} />
      <div className="skeleton skeleton-text-sm" style={{ width: "30%" }} />
    </div>
  </div>
);

const CITIES = [
  { value: "", label: "Tất cả vị trí" },
  { value: "TP. Hồ Chí Minh", label: "TP. Hồ Chí Minh" },
  { value: "Hà Nội", label: "Hà Nội" },
  { value: "Đà Nẵng", label: "Đà Nẵng" },
  { value: "Cần Thơ", label: "Cần Thơ" },
];

const PRICE_FILTERS = {
  all: () => true,
  under50: (p) => p > 0 && p < 50000,
  "50to100": (p) => p >= 50000 && p <= 100000,
  above100: (p) => p > 100000,
};

const Home = () => {
  const navigate = useNavigate();
  const [showMap, setShowMap] = useState(false);
  const [myLocation, setMyLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const { user } = useAuth();
  const [shops, setShops]               = useState([]);
  const [categories, setCategories]     = useState([]);
  const [search, setSearch]             = useState("");
  const [cityFilter, setCityFilter]     = useState("");
  const [activeCategory, setActiveCategory] = useState(null);
  const [loading, setLoading]           = useState(true);
  const [catLoading, setCatLoading]     = useState(true);
  const [error, setError]               = useState("");

  /* Advanced Filter State */
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [priceRange, setPriceRange] = useState("all");

  useEffect(() => {
    listPublicCategories()
      .then((data) => setCategories(data.categories || []))
      .catch(() => setCategories([]))
      .finally(() => setCatLoading(false));
  }, []);

  const fetchShops = async (searchTerm = "", categoryId = null, city = "") => {
    setLoading(true);
    setError("");
    try {
      const params = { limit: 60 };
      if (searchTerm) params.search = searchTerm;
      if (categoryId) params.category_id = categoryId;
      if (city) params.city = city;
      const data = await listShops(params);

      setShops(data.shops || []);
    } catch {
      setError("Không tải được danh sách quán ăn. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchShops(search, activeCategory?._id || null, cityFilter);
  }, [activeCategory, cityFilter]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchShops(search, activeCategory?._id || null, cityFilter);
  };

  const handleSelectCategory = (cat) => {
    setActiveCategory((prev) => (prev?._id === cat._id ? null : cat));
    setSearch("");
  };

  const handleReset = () => {
    setActiveCategory(null);
    setSearch("");
    setCityFilter("");
    setMinRating(0);
    setPriceRange("all");
    setMyLocation(null);
    fetchShops("", null, "");
  };

  const handleNearMe = async () => {
    if (myLocation) {
      setMyLocation(null);
      return;
    }
    setLocating(true);
    setLocationError("");
    try {
      setMyLocation(await getCurrentPosition());
    } catch (err) {
      setLocationError(err.message);
    } finally {
      setLocating(false);
    }
  };

  // Lọc theo sao / giá và sắp xếp theo khoảng cách ngay trên dữ liệu đã tải
  let visibleShops = shops
    .filter((s) => (minRating ? s.rating >= minRating : true))
    .filter((s) => PRICE_FILTERS[priceRange](s.avg_price))
    .map((s) => {
      const point = toPoint(s);
      return { ...s, point, distance: myLocation && point ? haversineKm(myLocation, point) : null };
    });
  if (myLocation) {
    visibleShops = [...visibleShops].sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  }

  const mapMarkers = [
    ...visibleShops.filter((s) => s.point).map((s) => ({ id: s._id, type: "shop", ...s.point, label: s.name })),
    ...(myLocation ? [{ id: "me", type: "me", ...myLocation, label: "Vị trí của bạn" }] : []),
  ];

  return (
    <div>
      {/* ── Advanced Filter Modal ── */}
      {showFilterModal && (
        <div className="logout-modal-overlay" onClick={() => setShowFilterModal(false)}>
          <div className="logout-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440, textAlign: "left" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h3 style={{ fontSize: 18, margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                <SlidersHorizontal size={18} color="var(--color-primary)" /> Bộ lọc nâng cao
              </h3>
              <button onClick={() => setShowFilterModal(false)} style={{ background: "none", border: "none", cursor: "pointer" }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div>
                <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 8 }}>Xếp hạng đánh giá sao:</label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {[
                    { label: "Tất cả", val: 0 },
                    { label: "Từ 4.0 ★", val: 4.0 },
                    { label: "Từ 4.5 ★", val: 4.5 },
                  ].map((r) => (
                    <button
                      key={r.val}
                      type="button"
                      className={`btn ${minRating === r.val ? "btn-primary" : "btn-outline"} btn-sm`}
                      onClick={() => setMinRating(r.val)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 8 }}>Khoảng giá bình quân:</label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {[
                    { label: "Tất cả giá", val: "all" },
                    { label: "Dưới 50k", val: "under50" },
                    { label: "50k - 100k", val: "50to100" },
                    { label: "Trên 100k", val: "above100" },
                  ].map((p) => (
                    <button
                      key={p.val}
                      type="button"
                      className={`btn ${priceRange === p.val ? "btn-primary" : "btn-outline"} btn-sm`}
                      onClick={() => setPriceRange(p.val)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ marginTop: 24, display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button className="btn btn-outline" onClick={handleReset}>Xóa bộ lọc</button>
              <button className="btn btn-primary" onClick={() => setShowFilterModal(false)}>
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          HERO (KHUNG ĐỎ TÌM KIẾM & LỌC)
      ══════════════════════════════ */}
      <section className="panel-hero" style={{ padding: "64px 0 72px" }}>
        <div className="container" style={{ position: "relative", zIndex: 1 }}>
          <div style={{ maxWidth: 640 }}>
            <p style={{
              color: "var(--color-gold)", fontWeight: 700, fontSize: 12,
              letterSpacing: "2px", textTransform: "uppercase", marginBottom: 16,
              display: "flex", alignItems: "center", gap: 8,
            }}>
              <span style={{ width: 24, height: 1, background: "var(--color-gold)", display: "inline-block" }} />
              Giao hàng tận nơi · Nhanh chóng · Tiện lợi
            </p>

            <h1 style={{
              fontSize: "clamp(32px, 5vw, 50px)", fontWeight: 700, color: "#fff",
              lineHeight: 1.15, marginBottom: 16,
            }}>
              Thèm món gì?<br />
              <em style={{ color: "var(--color-gold)", fontStyle: "italic" }}>FoodGo lo.</em>
            </h1>

            <p style={{
              color: "rgba(255,255,255,0.80)", fontSize: 16, lineHeight: 1.65,
              marginBottom: 32, maxWidth: 460,
            }}>
              Khám phá hàng trăm quán ăn ngon quanh bạn — đặt món trong vài giây, giao tận cửa.
            </p>

            {/* City, Search & Advanced Filter Bar */}
            <form onSubmit={handleSearch}>
              <div style={{
                display: "flex", gap: 8,
                background: "#fff", borderRadius: "var(--radius-pill)",
                padding: "6px 6px 6px 16px",
                boxShadow: "0 8px 32px rgba(0,0,0,0.22)",
                alignItems: "center", flexWrap: "wrap",
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, borderRight: "1px solid var(--color-border-light)", paddingRight: 10 }}>
                  <MapPin size={16} color="var(--color-primary)" />
                  <select
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    style={{
                      border: "none", outline: "none", background: "transparent",
                      fontSize: 13, fontWeight: 600, color: "var(--color-ink)", cursor: "pointer",
                    }}
                  >
                    {CITIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>

                <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8 }}>
                  <Search size={17} style={{ color: "var(--color-muted)", flexShrink: 0 }} />
                  <input
                    type="text"
                    placeholder="Tìm quán ăn, món ăn..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{
                      width: "100%", border: "none", outline: "none", fontSize: 14.5,
                      color: "var(--color-ink)", background: "transparent", padding: "4px 0",
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setShowFilterModal(true)}
                  className="btn btn-outline"
                  style={{ borderRadius: "var(--radius-pill)", padding: "10px 14px", fontSize: 13, display: "flex", alignItems: "center", gap: 5 }}
                  title="Lọc nâng cao"
                >
                  <SlidersHorizontal size={14} /> Lọc
                </button>

                <button type="submit" className="btn btn-primary" style={{ borderRadius: "var(--radius-pill)", padding: "10px 22px", fontSize: 14 }}>
                  Tìm kiếm
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* Banner Carousel */}
      <BannerCarousel />

      {/* Interactive Food Showcase Section (matching ui.mp4) */}
      <FoodShowcaseSection />

      {/* ══════════════════════════════
          CATEGORY PILLS WITH ICONS
      ══════════════════════════════ */}
      {!catLoading && categories.length > 0 && (
        <section style={{
          background: "var(--color-white)", padding: "18px 0",
          borderBottom: "1px solid var(--color-border-light)",
          position: "sticky", top: 64, zIndex: 90,
          boxShadow: "0 2px 12px rgba(0,0,0,0.04)",
        }}>
          <div className="container">
            <div className="category-scroll">
              <button
                className={`category-pill${!activeCategory ? " active" : ""}`}
                onClick={handleReset}
                style={{ display: "flex", alignItems: "center", gap: 7 }}
              >
                <span className="category-pill-icon">
                  <LayoutGrid size={16} />
                </span>
                <span>Tất cả</span>
              </button>

              {categories.map((cat) => (
                <button
                  key={cat._id}
                  className={`category-pill${activeCategory?._id === cat._id ? " active" : ""}`}
                  onClick={() => handleSelectCategory(cat)}
                  style={{ display: "flex", alignItems: "center", gap: 7 }}
                >
                  <span className="category-pill-icon">
                    {getCategoryIcon(cat.name)}
                  </span>
                  <span>{cat.name}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* RESTAURANT GRID (THE LINEUP) */}
      <section id="lineup-section" style={{ padding: "40px 0 72px" }}>
        <div className="container">
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            marginBottom: 24, flexWrap: "wrap", gap: 12,
          }}>
            <div>
              <h2>
                {activeCategory
                  ? activeCategory.name
                  : search
                  ? `Kết quả cho "${search}"`
                  : cityFilter
                  ? `Quán ăn tại ${cityFilter}`
                  : "Quán ăn nổi bật"}
              </h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {!loading && <span className="text-muted text-sm">{visibleShops.length} quán</span>}
              <button type="button" className={`btn ${myLocation ? "btn-primary" : "btn-outline"} btn-sm`} onClick={handleNearMe} disabled={locating}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {locating ? <Loader2 size={14} className="spin" /> : <Navigation size={14} />} Gần tôi
              </button>
              <button type="button" className={`btn ${showMap ? "btn-primary" : "btn-outline"} btn-sm`} onClick={() => setShowMap((v) => !v)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <MapIcon size={14} /> {showMap ? "Ẩn bản đồ" : "Bản đồ quán"}
              </button>
            </div>
          </div>

          {locationError && <div className="alert alert-error" style={{ marginBottom: 16 }}>{locationError}</div>}
          {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

          {showMap && !loading && (
            <div style={{ marginBottom: 24 }}>
              <LeafletMap markers={mapMarkers} height={380}
                onMarkerClick={(m) => m.type === "shop" && navigate(`/shops/${m.id}`)} />
              <p className="text-muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                Bấm vào ghim 🍜 để mở quán.
                {visibleShops.some((s) => !s.point) && ` ${visibleShops.filter((s) => !s.point).length} quán chưa có vị trí trên bản đồ.`}
              </p>
            </div>
          )}

          {!loading && !error && visibleShops.length === 0 && (
            <div className="empty-state card card-body" style={{ padding: 48 }}>
              <div style={{ marginBottom: 16 }}><Search size={40} style={{ opacity: 0.25, margin: "0 auto" }} /></div>
              <div className="empty-state-title">Không tìm thấy quán phù hợp</div>
              <p className="empty-state-desc" style={{ marginBottom: 16 }}>Thử từ khóa khác hoặc xóa bớt bộ lọc.</p>
              <button className="btn btn-outline btn-sm" onClick={handleReset}>Xóa bộ lọc</button>
            </div>
          )}

          {loading && (
            <div className="grid-restaurants">
              {Array.from({ length: 8 }).map((_, i) => <ShopCardSkeleton key={i} />)}
            </div>
          )}

          {!loading && !error && visibleShops.length > 0 && (
            <div className="grid-restaurants">
              {visibleShops.map((shop) => (
                <Link key={shop._id} to={`/shops/${shop._id}`} className="restaurant-card">
                  <div className="restaurant-card-cover" style={{
                    background: shop.cover_url ? undefined : pickCover(shop._id),
                    position: "relative", overflow: "hidden",
                  }}>
                    {shop.cover_url ? (
                      <img src={shop.cover_url} alt={shop.name}
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    ) : (
                      <Store size={38} color="rgba(255,255,255,0.25)" style={{ margin: "auto" }} />
                    )}
                    {shop.is_open === false && <span className="shop-closed">Đóng cửa</span>}
                  </div>

                  <div className="restaurant-card-body">
                    <div className="restaurant-card-name">{shop.name}</div>
                    {shop.address && (
                      <div className="restaurant-card-meta" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <MapPin size={11} style={{ flexShrink: 0 }} />
                        {shop.address}
                      </div>
                    )}
                    <div className="restaurant-card-footer">
                      {shop.rating > 0 ? (
                        <span className="badge badge-rating" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <Star size={11} fill="currentColor" />
                          {shop.rating.toFixed(1)}
                        </span>
                      ) : (
                        <span className="badge" style={{ background: "var(--color-cream-mid)", color: "var(--color-muted)", fontSize: 11 }}>
                          Mới
                        </span>
                      )}
                      {shop.distance != null && (
                        <span style={{ fontSize: 12, color: "var(--color-primary)", fontWeight: 700 }}>
                          {shop.distance.toFixed(1)} km
                        </span>
                      )}
                      {shop.order_count > 0 && (
                        <span style={{ fontSize: 12, color: "var(--color-muted)" }}>
                          {shop.order_count}+ đơn
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default Home;