import { useEffect, useMemo, useState } from "react";
import { Navigation } from "lucide-react";
import LeafletMap from "./LeafletMap";
import { toPoint, geocodeAddress, fetchRoute, directionsUrl } from "../utils/map";

/** Toạ độ đã lưu; nếu chưa có thì dò theo địa chỉ chữ (vị trí gần đúng). */
const useResolvedPoint = (location, address) => {
  const saved = toPoint(location);
  const savedKey = saved ? `${saved.lat},${saved.lng}` : "";
  const [state, setState] = useState({ point: saved, approximate: false, pending: !saved && Boolean(address) });

  useEffect(() => {
    let cancelled = false;
    if (saved) {
      setState({ point: saved, approximate: false, pending: false });
    } else if (address) {
      setState({ point: null, approximate: false, pending: true });
      geocodeAddress(address).then((hit) => {
        if (!cancelled) {
          setState({ point: hit ? { lat: hit.lat, lng: hit.lng } : null, approximate: true, pending: false });
        }
      });
    } else {
      setState({ point: null, approximate: false, pending: false });
    }
    return () => {
      cancelled = true;
    };
  }, [savedKey, address]);

  return state;
};

/**
 * Bản đồ giao hàng: quán -> địa chỉ nhận, kèm vị trí tài xế nếu có.
 * shop / destination: { location, address, name }
 */
const DeliveryMap = ({ shop, destination, shipperLocation, myLocation, height = 280, showDirections = true }) => {
  const from = useResolvedPoint(shop?.location, shop?.address);
  const to = useResolvedPoint(destination?.location, destination?.address);
  const [route, setRoute] = useState(null);

  const routeKey = from.point && to.point ? `${from.point.lat},${from.point.lng}|${to.point.lat},${to.point.lng}` : "";

  useEffect(() => {
    let cancelled = false;
    setRoute(null);
    if (routeKey) {
      fetchRoute([from.point, to.point]).then((result) => !cancelled && setRoute(result));
    }
    return () => {
      cancelled = true;
    };
  }, [routeKey]);

  const shipper = toPoint(shipperLocation);
  const me = toPoint(myLocation);
  const markerKey = [from.point, to.point, shipper, me].map((p) => (p ? `${p.lat},${p.lng}` : "")).join("|");

  const markers = useMemo(() => {
    const list = [];
    if (from.point) list.push({ id: "shop", type: "shop", ...from.point, label: shop?.name || "Quán ăn" });
    if (to.point) list.push({ id: "customer", type: "customer", ...to.point, label: destination?.name || "Địa chỉ giao" });
    if (shipper) list.push({ id: "shipper", type: "shipper", ...shipper, label: "Tài xế đang ở đây" });
    if (me) list.push({ id: "me", type: "me", ...me, label: "Vị trí của bạn" });
    return list;
  }, [markerKey]);

  const straightLine = useMemo(
    () => (from.point && to.point ? [[from.point.lat, from.point.lng], [to.point.lat, to.point.lng]] : null),
    [routeKey]
  );

  const pending = from.pending || to.pending;

  return (
    <div>
      <LeafletMap
        markers={markers}
        route={route?.path || straightLine}
        routeDashed={!route}
        height={height}
        // Giữ nguyên khung nhìn khi chỉ có tài xế di chuyển
        fitKey={`${routeKey || markerKey}|${shipper ? 1 : 0}`}
      />
      <div className="map-legend">
        {shop && <span>🍜 Quán ăn</span>}
        {destination && <span>🏠 Điểm giao</span>}
        {shipper && <span>🛵 Tài xế</span>}
        {me && <span>📍 Bạn</span>}
        {route && (
          <span style={{ fontWeight: 700, color: "var(--color-ink)" }}>
            Lộ trình {route.distanceKm} km · khoảng {route.durationMin} phút
          </span>
        )}
        {pending && <span>Đang định vị địa chỉ...</span>}
        {!pending && (from.approximate || to.approximate) && <span>* Một số vị trí là gần đúng theo địa chỉ</span>}
        {!pending && ((shop && !from.point) || (destination && !to.point)) && (
          <span style={{ color: "var(--color-danger)" }}>Không định vị được một địa chỉ trên bản đồ</span>
        )}
      </div>
      {showDirections && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          {shop && (
            <a className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer"
              href={directionsUrl(toPoint(shop.location), shop.address)}
              style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
              <Navigation size={12} /> Chỉ đường tới quán
            </a>
          )}
          {destination && (
            <a className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer"
              href={directionsUrl(toPoint(destination.location), destination.address)}
              style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
              <Navigation size={12} /> Chỉ đường tới điểm giao
            </a>
          )}
        </div>
      )}
    </div>
  );
};

export default DeliveryMap;
