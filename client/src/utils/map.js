/**
 * Tiện ích bản đồ dùng chung: nạp Leaflet, tìm địa chỉ (Nominatim) và tìm đường (OSRM).
 * Đều là dịch vụ miễn phí của cộng đồng OpenStreetMap, không cần API key.
 */
const LEAFLET_BASE = "https://unpkg.com/leaflet@1.9.4/dist";

export const DEFAULT_CENTER = { lat: 10.7769, lng: 106.7009 }; // trung tâm TP.HCM

let leafletPromise = null;

export const loadLeaflet = () => {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${LEAFLET_BASE}/leaflet.css`;
    css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
    css.crossOrigin = "";
    document.head.appendChild(css);

    const script = document.createElement("script");
    script.src = `${LEAFLET_BASE}/leaflet.js`;
    script.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
    script.crossOrigin = "";
    script.onload = () => resolve(window.L);
    script.onerror = () => {
      leafletPromise = null; // cho phép thử lại
      script.remove();
      css.remove();
      reject(new Error("Không tải được thư viện bản đồ"));
    };
    document.head.appendChild(script);
  });
  return leafletPromise;
};

/** { latitude, longitude } | { lat, lng } -> { lat, lng } hoặc null */
export const toPoint = (value) => {
  if (!value) return null;
  const lat = value.lat ?? value.latitude;
  const lng = value.lng ?? value.longitude;
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

const NOMINATIM = "https://nominatim.openstreetmap.org";
const geocodeCache = new Map();

const searchOnce = async (query) => {
  const res = await fetch(
    `${NOMINATIM}/search?format=json&limit=1&countrycodes=vn&accept-language=vi&q=${encodeURIComponent(query)}`
  );
  if (!res.ok) return null;
  const [hit] = await res.json();
  return hit ? { lat: Number(hit.lat), lng: Number(hit.lon), label: hit.display_name } : null;
};

/**
 * Đổi địa chỉ chữ thành toạ độ. Nếu không thấy địa chỉ đầy đủ thì thử bỏ dần phần đầu
 * (số nhà, phường) và đánh dấu kết quả là "gần đúng".
 */
export const geocodeAddress = async (address) => {
  const key = (address || "").trim();
  if (!key) return null;
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const parts = key.split(",").map((p) => p.trim()).filter(Boolean);
  const without = (pattern) => parts.filter((p) => !pattern.test(p)).join(", ");
  const queries = [
    ...new Set([
      key,
      without(/^(phường|p\.|xã)/i),
      without(/^(phường|p\.|xã|quận|q\.|huyện)/i), // OpenStreetMap theo địa giới mới có thể không còn quận
      parts.slice(-2).join(", "),
    ]),
  ];

  let result = null;
  try {
    for (let i = 0; i < queries.length && !result; i++) {
      const hit = await searchOnce(queries[i]);
      if (hit) result = { ...hit, approximate: i > 0 };
    }
  } catch {
    return null; // lỗi mạng: không lưu cache
  }
  geocodeCache.set(key, result);
  return result;
};

export const reverseGeocode = async ({ lat, lng }) => {
  const res = await fetch(
    `${NOMINATIM}/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=vi`
  );
  if (!res.ok) throw new Error("reverse geocode failed");
  const data = await res.json();
  if (!data?.display_name) return null;
  const a = data.address || {};
  // Tên cấp hành chính ở Việt Nam nằm rải rác ở nhiều trường -> nhận theo tiền tố
  const areas = [a.city_district, a.district, a.county, a.suburb, a.town, a.village, a.quarter, a.neighbourhood].filter(Boolean);
  return {
    fullAddress: data.display_name,
    parsed: {
      city: a.city || a.state || a.province || "",
      district: areas.find((n) => /^(quận|huyện|thị xã|thành phố thủ đức)/i.test(n)) || "",
      ward: areas.find((n) => /^(phường|xã|thị trấn)/i.test(n)) || "",
      road: a.road || "",
      houseNumber: a.house_number || "",
    },
  };
};

/** Đường đi theo xe máy/ô tô giữa các điểm. Trả về null nếu dịch vụ không phản hồi. */
export const fetchRoute = async (points) => {
  if (points.length < 2) return null;
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(";");
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const route = data.routes?.[0];
    if (!route) return null;
    return {
      path: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      distanceKm: Math.round(route.distance / 100) / 10,
      durationMin: Math.max(1, Math.round(route.duration / 60)),
    };
  } catch {
    return null;
  }
};

export const haversineKm = (a, b) => {
  const rad = (deg) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

/** Liên kết mở chỉ đường trên Google Maps (ưu tiên toạ độ, không có thì dùng địa chỉ) */
export const directionsUrl = (point, address) => {
  const destination = point ? `${point.lat},${point.lng}` : address || "TP. Hồ Chí Minh";
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
};

export const getCurrentPosition = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Trình duyệt không hỗ trợ định vị"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) =>
        reject(
          new Error(
            err.code === 1
              ? "Bạn chưa cho phép truy cập vị trí. Hãy bật quyền vị trí cho trang web."
              : "Không lấy được vị trí hiện tại. Vui lòng thử lại."
          )
        ),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
