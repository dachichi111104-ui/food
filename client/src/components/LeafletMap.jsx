import { useEffect, useRef, useState } from "react";
import { loadLeaflet, DEFAULT_CENTER } from "../utils/map";

const ICONS = { shop: "🍜", customer: "🏠", shipper: "🛵", me: "📍" };

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const pinIcon = (L, type) =>
  L.divIcon({
    className: "",
    html: `<div class="map-pin map-pin-${type}"><span>${ICONS[type] || "📍"}</span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 40],
    popupAnchor: [0, -38],
  });

/**
 * Bản đồ OpenStreetMap.
 * markers: [{ id, type: "shop"|"customer"|"shipper"|"me", lat, lng, label, draggable }]
 * route:   [[lat, lng], ...]
 */
const LeafletMap = ({ markers = [], route = null, routeDashed = false, height = 300, onPick, onMarkerClick, fitKey }) => {
  const nodeRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const fittedRef = useRef("");
  const handlersRef = useRef({});
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    handlersRef.current = { onPick, onMarkerClick };
  }, [onPick, onMarkerClick]);

  useEffect(() => {
    let cancelled = false;
    let observer;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !nodeRef.current) return;
        const map = L.map(nodeRef.current).setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 13);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "© OpenStreetMap",
        }).addTo(map);
        map.on("click", (e) => handlersRef.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
        mapRef.current = map;
        layerRef.current = L.layerGroup().addTo(map);
        // Bản đồ nằm trong hộp thoại / tab cần tính lại kích thước khi khung thay đổi
        observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(nodeRef.current);
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      fittedRef.current = "";
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const L = window.L;
    if (!ready || !map || !L) return;

    layerRef.current.clearLayers();
    markers.forEach((m) => {
      const marker = L.marker([m.lat, m.lng], { icon: pinIcon(L, m.type), draggable: Boolean(m.draggable) });
      if (m.label) marker.bindPopup(escapeHtml(m.label));
      if (m.draggable) {
        marker.on("dragend", () => {
          const p = marker.getLatLng();
          handlersRef.current.onPick?.({ lat: p.lat, lng: p.lng });
        });
      }
      marker.on("click", () => handlersRef.current.onMarkerClick?.(m));
      marker.addTo(layerRef.current);
    });

    if (route?.length > 1) {
      L.polyline(route, {
        color: "#2B6CB0",
        weight: 5,
        opacity: 0.75,
        dashArray: routeDashed ? "8 8" : null,
      }).addTo(layerRef.current);
    }

    // Chỉ căn lại khung nhìn khi tập điểm cần hiển thị thay đổi (không giật khi tài xế di chuyển)
    const key = fitKey ?? markers.map((m) => `${m.id}:${m.lat.toFixed(4)},${m.lng.toFixed(4)}`).join("|");
    if (markers.length && key !== fittedRef.current) {
      fittedRef.current = key;
      if (markers.length === 1) {
        map.setView([markers[0].lat, markers[0].lng], Math.max(map.getZoom(), 15));
      } else {
        map.fitBounds(L.latLngBounds(markers.map((m) => [m.lat, m.lng])), { padding: [48, 48], maxZoom: 16 });
      }
    }
  }, [ready, markers, route, routeDashed, fitKey]);

  return (
    <div className="map-box" style={{ height }}>
      <div ref={nodeRef} className="map-canvas" role="application" aria-label="Bản đồ" />
      {!ready && (
        <div className="map-message">
          {failed ? "Không tải được bản đồ. Vui lòng kiểm tra kết nối mạng." : "Đang tải bản đồ..."}
        </div>
      )}
    </div>
  );
};

export default LeafletMap;
