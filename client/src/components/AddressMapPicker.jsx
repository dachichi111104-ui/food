import { useState, useEffect, useRef } from "react";
import { MapPin, Navigation, Check, X, Loader2, Search } from "lucide-react";
import LeafletMap from "./LeafletMap";
import { DEFAULT_CENTER, toPoint, geocodeAddress, reverseGeocode, getCurrentPosition } from "../utils/map";

/**
 * Hộp thoại ghim vị trí trên bản đồ: bấm bản đồ, kéo ghim, tìm theo địa chỉ hoặc dùng GPS.
 * onSelectLocation({ latitude, longitude, fullAddress, parsedLocation })
 */
const AddressMapPicker = ({ initialLocation, initialQuery = "", title = "Ghim vị trí giao hàng", onSelectLocation, onClose }) => {
  const start = toPoint(initialLocation);
  const [point, setPoint] = useState(start || DEFAULT_CENTER);
  const [chosen, setChosen] = useState(Boolean(start));
  const [address, setAddress] = useState("");
  const [parsedLocation, setParsedLocation] = useState(null);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(""); // "gps" | "search" | ""
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestRef = useRef(0);

  const choose = async (next) => {
    setPoint(next);
    setChosen(true);
    setError("");
    setNotice("");
    setLoading(true);
    const requestId = ++requestRef.current;
    try {
      const result = await reverseGeocode(next);
      if (requestId !== requestRef.current) return;
      setAddress(result?.fullAddress || `Toạ độ: ${next.lat.toFixed(5)}, ${next.lng.toFixed(5)}`);
      setParsedLocation(result?.parsed || null);
    } catch {
      if (requestId !== requestRef.current) return;
      setAddress(`Toạ độ: ${next.lat.toFixed(5)}, ${next.lng.toFixed(5)}`);
      setParsedLocation(null);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  const handleSearch = async (text = query) => {
    if (!text.trim()) return;
    setBusy("search");
    setError("");
    const hit = await geocodeAddress(text);
    setBusy("");
    if (hit) {
      choose({ lat: hit.lat, lng: hit.lng });
      if (hit.approximate) setNotice("Chỉ tìm được vị trí gần đúng. Hãy kéo ghim hoặc bấm bản đồ để chỉnh đúng chỗ.");
    } else {
      setError("Không tìm thấy địa chỉ. Hãy bấm trực tiếp lên bản đồ để ghim.");
    }
  };

  const handleGps = async () => {
    setBusy("gps");
    setError("");
    try {
      choose(await getCurrentPosition());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    if (start) choose(start);
    else if (initialQuery) handleSearch(initialQuery);
  }, []);

  const handleConfirm = () => {
    onSelectLocation({
      latitude: point.lat,
      longitude: point.lng,
      fullAddress: address,
      parsedLocation: parsedLocation || {},
    });
    onClose();
  };

  return (
    <div className="logout-modal-overlay" onClick={(e) => { e.stopPropagation(); onClose(); }} style={{ zIndex: 2100 }}>
      <div
        className="logout-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 620, width: "92vw", padding: 0, textAlign: "left", borderRadius: 20 }}
      >
        <div style={{ padding: "14px 20px", background: "linear-gradient(135deg, #1A365D 0%, #2B6CB0 100%)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <MapPin size={20} color="var(--color-gold)" />
            <span style={{ fontWeight: 700, fontSize: 16 }}>{title}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", opacity: 0.8 }}>
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              className="input"
              placeholder="Nhập địa chỉ để tìm trên bản đồ..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              style={{ flex: 1, minWidth: 180, fontSize: 13 }}
            />
            <button type="button" className="btn btn-outline btn-sm" onClick={() => handleSearch()} disabled={busy === "search"}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              {busy === "search" ? <Loader2 size={14} className="spin" /> : <Search size={14} />} Tìm
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleGps} disabled={busy === "gps"}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              {busy === "gps" ? <Loader2 size={14} className="spin" /> : <Navigation size={14} />} Vị trí của tôi
            </button>
          </div>

          <LeafletMap
            height={300}
            onPick={choose}
            markers={chosen ? [{ id: "pin", type: "me", ...point, draggable: true, label: "Vị trí đã chọn" }] : []}
          />

          {error && <div className="alert alert-error" style={{ fontSize: 13 }}>{error}</div>}
          {notice && <div className="alert alert-warning" style={{ fontSize: 13 }}>{notice}</div>}

          <div style={{ padding: "10px 14px", background: "var(--color-cream-pale)", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", fontSize: 13.5, lineHeight: 1.5, minHeight: 44 }}>
            {loading ? (
              <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--color-muted)" }}>
                <Loader2 size={16} className="spin" /> Đang đọc địa chỉ từ bản đồ...
              </span>
            ) : chosen ? (
              address
            ) : (
              <span style={{ color: "var(--color-muted)" }}>Bấm lên bản đồ để ghim vị trí.</span>
            )}
          </div>

          <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>Hủy</button>
            <button type="button" className="btn btn-primary" onClick={handleConfirm} disabled={loading || !chosen}>
              <Check size={16} /> Chọn vị trí này
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AddressMapPicker;
