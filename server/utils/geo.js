/**
 * Tiện ích bản đồ: kiểm tra toạ độ, ước tính quãng đường và phí giao hàng.
 * Tính hoàn toàn trên server, không gọi dịch vụ ngoài.
 */
const FLAT_SHIPPING_FEE = 15000; // dùng khi quán hoặc địa chỉ giao chưa có toạ độ
const BASE_FEE = 12000; // phí cho 2km đầu
const BASE_KM = 2;
const FEE_PER_EXTRA_KM = 3000;
const ROAD_FACTOR = 1.3; // hệ số quy đổi đường chim bay -> đường đi thực tế
const MAX_DELIVERY_KM = 30;

const toNumber = (value) =>
  value === null || value === undefined || value === "" ? NaN : Number(value);

/** Trả về { lat, lng } hợp lệ hoặc null. Nhận {lat,lng} hoặc {latitude,longitude}. */
const parseLocation = (input) => {
  if (!input) return null;
  const lat = toNumber(input.lat ?? input.latitude);
  const lng = toNumber(input.lng ?? input.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
};

const haversineKm = (a, b) => {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

const quoteShipping = (shopLocation, destination) => {
  if (!shopLocation || !destination) {
    return { shipping_fee: FLAT_SHIPPING_FEE, distance_km: null, out_of_range: false };
  }
  const distance = Math.round(haversineKm(shopLocation, destination) * ROAD_FACTOR * 10) / 10;
  const extraKm = Math.ceil(Math.max(0, distance - BASE_KM));
  return {
    shipping_fee: BASE_FEE + extraKm * FEE_PER_EXTRA_KM,
    distance_km: distance,
    out_of_range: distance > MAX_DELIVERY_KM,
  };
};

module.exports = { parseLocation, haversineKm, quoteShipping, FLAT_SHIPPING_FEE, MAX_DELIVERY_KM };
