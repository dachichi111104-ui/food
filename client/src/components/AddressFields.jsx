import { useId, useState } from "react";
import { MapPin, CheckCircle2 } from "lucide-react";
import { VIETNAM_LOCATIONS } from "../data/vietnamLocations";
import AddressMapPicker from "./AddressMapPicker";
import { toPoint } from "../utils/map";

export const EMPTY_ADDRESS = {
  city: "TP. Hồ Chí Minh",
  district: "",
  ward: "",
  street: "",
  house_number: "",
  latitude: null,
  longitude: null,
};

export const joinAddress = (a) =>
  [a.house_number, a.street, a.ward, a.district, a.city].map((p) => (p || "").trim()).filter(Boolean).join(", ");

const normalize = (text) =>
  (text || "").toLowerCase().replace(/^(thành phố|tp\.?|quận|huyện|phường|xã|đường)\s+/i, "").trim();

/** Ưu tiên tên chuẩn trong danh sách gợi ý, không khớp thì giữ nguyên tên lấy từ bản đồ */
const matchName = (name, options) => options.find((o) => normalize(o) === normalize(name)) || name;

/**
 * Nhập địa chỉ (có gợi ý, vẫn gõ tự do được) + ghim vị trí trên bản đồ.
 * value: { city, district, ward, street, house_number, latitude, longitude }
 */
const AddressFields = ({ value, onChange, mapTitle }) => {
  const id = useId();
  const [showMap, setShowMap] = useState(false);

  const cityObj = VIETNAM_LOCATIONS.find((c) => c.city === value.city);
  const districts = cityObj?.districts || [];
  const districtObj = districts.find((d) => d.name === value.district);

  const set = (field, next) => onChange({ ...value, [field]: next });

  const handleMapSelect = ({ latitude, longitude, parsedLocation }) => {
    const p = parsedLocation || {};
    // Không đọc được địa chỉ chữ: chỉ lưu toạ độ, giữ nguyên phần người dùng đã nhập
    if (!p.city && !p.ward && !p.road) {
      onChange({ ...value, latitude, longitude });
      return;
    }
    const city = matchName(p.city, VIETNAM_LOCATIONS.map((c) => c.city)) || value.city;
    const cityDistricts = VIETNAM_LOCATIONS.find((c) => c.city === city)?.districts || [];
    const district = matchName(p.district, cityDistricts.map((d) => d.name));
    const found = cityDistricts.find((d) => d.name === district);
    onChange({
      ...value,
      city,
      district,
      ward: matchName(p.ward, found?.wards || []),
      street: matchName(p.road, found?.streets || []),
      house_number: p.houseNumber || value.house_number,
      latitude,
      longitude,
    });
  };

  const field = (name, label, options, placeholder, required = true) => (
    <div className="field">
      <label htmlFor={`${id}-${name}`}>{label} {required ? "*" : "(nếu có)"}</label>
      <input
        id={`${id}-${name}`}
        className="input"
        list={`${id}-${name}-list`}
        value={value[name] || ""}
        onChange={(e) => set(name, e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        required={required}
      />
      <datalist id={`${id}-${name}-list`}>
        {options.map((o) => <option key={o} value={o} />)}
      </datalist>
    </div>
  );

  const pinned = toPoint(value);

  return (
    <>
      <div style={{ padding: "10px 12px", background: "var(--color-cream-mid)", borderRadius: "var(--radius-sm)", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowMap(true)}
          style={{ background: "#fff", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
          <MapPin size={13} color="var(--color-primary)" /> {pinned ? "Đổi vị trí trên bản đồ" : "Ghim vị trí trên bản đồ"}
        </button>
        {pinned ? (
          <span style={{ fontSize: 12.5, color: "var(--color-success)", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4 }}>
            <CheckCircle2 size={14} /> Đã ghim vị trí
          </span>
        ) : (
          <span className="text-muted" style={{ fontSize: 12 }}>Chưa ghim (phí giao tính cố định)</span>
        )}
      </div>

      <div className="form-row">
        <div className="field">
          <label htmlFor={`${id}-city`}>Tỉnh / Thành phố *</label>
          <input id={`${id}-city`} className="input" list={`${id}-city-list`} value={value.city || ""}
            onChange={(e) => set("city", e.target.value)} autoComplete="off" required />
          <datalist id={`${id}-city-list`}>
            {VIETNAM_LOCATIONS.map((c) => <option key={c.city} value={c.city} />)}
          </datalist>
        </div>
        {field("district", "Quận / Huyện", districts.map((d) => d.name), "VD: Quận 1", false)}
      </div>

      <div className="form-row">
        {field("ward", "Phường / Xã", districtObj?.wards || [], "VD: Phường Bến Nghé")}
        {field("street", "Tên đường", districtObj?.streets || [], "VD: Nguyễn Huệ")}
      </div>

      <div className="field">
        <label htmlFor={`${id}-house`}>Số nhà / Chi tiết *</label>
        <input id={`${id}-house`} className="input" placeholder="VD: 45A, Tòa nhà B tầng 5" value={value.house_number || ""}
          onChange={(e) => set("house_number", e.target.value)} required />
      </div>

      {showMap && (
        <AddressMapPicker
          title={mapTitle}
          initialLocation={pinned}
          initialQuery={pinned || !value.street ? "" : joinAddress(value)}
          onSelectLocation={handleMapSelect}
          onClose={() => setShowMap(false)}
        />
      )}
    </>
  );
};

export default AddressFields;
