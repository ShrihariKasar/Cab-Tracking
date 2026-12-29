import React, { useEffect, useRef } from 'react';

interface DriverItem {
  id: string;
  fullName: string;
  vehicleRegistration?: string;
  carType?: string;
  latitude?: number;
  longitude?: number;
  capturedAt?: string;
  rideStatus?: string;
  pickupAddress?: string;
  destinationAddress?: string;
}

export interface FleetPassengerStop {
  id: string;
  kind: 'PICKUP' | 'DROP';
  badgeText?: string;
  customerName: string;
  seats?: string[];
  label: string;
  lat?: number | null;
  lng?: number | null;
  status?: string;
}

const PUNE_LOCALITY_COORDS: Array<[string, number, number]> = [
  ['hinjawadi', 18.5913, 73.7389],
  ['hinjewadi', 18.5913, 73.7389],
  ['kharadi', 18.5515, 73.9417],
  ['eon', 18.5515, 73.9510],
  ['lohegaon', 18.5993, 73.9242],
  ['viman nagar', 18.5679, 73.9143],
  ['kalyani nagar', 18.5463, 73.9033],
  ['yerawada', 18.5529, 73.8797],
  ['koregaon park', 18.5362, 73.8940],
  ['hadapsar', 18.5089, 73.9260],
  ['magarpatta', 18.5158, 73.9272],
  ['wagholi', 18.5808, 73.9787],
  ['baner', 18.5590, 73.7868],
  ['balewadi', 18.5760, 73.7798],
  ['wakad', 18.5987, 73.7611],
  ['aundh', 18.5580, 73.8075],
  ['kothrud', 18.5074, 73.8077],
  ['vanaz', 18.5106, 73.8042],
  ['shivajinagar', 18.5308, 73.8475],
  ['deccan', 18.5167, 73.8414],
  ['swargate', 18.5018, 73.8636],
  ['katraj', 18.4575, 73.8677],
  ['pimpri', 18.6298, 73.7997],
  ['chinchwad', 18.6279, 73.7868],
  ['ravet', 18.6492, 73.7453],
  ['tathawade', 18.6186, 73.7489],
  ['bavdhan', 18.5135, 73.7795],
  ['pashan', 18.5415, 73.7925],
  ['warje', 18.4865, 73.7968],
  ['kondhwa', 18.4695, 73.8890],
  ['undri', 18.4526, 73.9136],
  ['ghorpuri', 18.5236, 73.8902],
  ['camp', 18.5122, 73.8800],
  ['airport', 18.5822, 73.9197],
];

function resolveStopCoords(st: FleetPassengerStop): [number, number] | null {
  if (st.lat != null && st.lng != null && !Number.isNaN(Number(st.lat)) && !Number.isNaN(Number(st.lng))) {
    return [Number(st.lat), Number(st.lng)];
  }
  const low = (st.label || '').toLowerCase();
  for (const [kw, lat, lng] of PUNE_LOCALITY_COORDS) {
    if (low.includes(kw)) return [lat, lng];
  }
  return null;
}

export const LiveFleetMap: React.FC<{
  drivers: DriverItem[];
  selectedDriverId: string | null;
  stops?: FleetPassengerStop[];
}> = ({ drivers, selectedDriverId, stops = [] }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<Record<string, any>>({});
  const stopLayersRef = useRef<any[]>([]);

  useEffect(() => {
    const L = (window as any).L;
    if (!L || !containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current).setView([18.5204, 73.8567], 12);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles © Esri',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 100);
    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current = {};
      stopLayersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const L = (window as any).L;
    const map = mapRef.current;
    if (!L || !map) return;

    const carIcon = L.divIcon({
      className: '',
      html: '<div style="background:#0f172a;color:#fff;width:36px;height:36px;border-radius:50%;border:3px solid #10b981;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 3px 10px rgba(0,0,0,0.35)">🚕</div>',
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    drivers.forEach((d) => {
      if (d.latitude == null || d.longitude == null) return;
      const label = `<b>${d.fullName}</b><br/>${d.vehicleRegistration || ''} (${d.carType || 'Sedan'})<br/>Updated: ${
        d.capturedAt ? new Date(d.capturedAt).toLocaleTimeString() : 'Live'
      }`;
      if (markersRef.current[d.id]) {
        markersRef.current[d.id].setLatLng([d.latitude, d.longitude]).setPopupContent(label);
      } else {
        markersRef.current[d.id] = L.marker([d.latitude, d.longitude], { icon: carIcon, zIndexOffset: 1000 }).addTo(map).bindPopup(label);
      }
    });

    // Clear previous passenger stop markers & route polyline
    stopLayersRef.current.forEach((layer) => {
      try {
        map.removeLayer(layer);
      } catch {
        // ignore
      }
    });
    stopLayersRef.current = [];

    const sel = drivers.find((d) => d.id === selectedDriverId);
    const resolvedStops = stops
      .map((st) => ({ st, coords: resolveStopCoords(st) }))
      .filter((x): x is { st: FleetPassengerStop; coords: [number, number] } => x.coords !== null);

    const routePts: [number, number][] = [];
    const coordUsage: Record<string, number> = {};
    if (sel && sel.latitude != null && sel.longitude != null) {
      const cLat = Number(sel.latitude);
      const cLng = Number(sel.longitude);
      routePts.push([cLat, cLng]);
      coordUsage[`${cLat.toFixed(3)},${cLng.toFixed(3)}`] = 1;
    }

    let pickupIdx = 0;
    let dropIdx = 0;
    resolvedStops.forEach(({ st, coords }) => {
      const [baseLat, baseLng] = coords;
      const bucket = `${baseLat.toFixed(3)},${baseLng.toFixed(3)}`;
      const seen = coordUsage[bucket] || 0;
      coordUsage[bucket] = seen + 1;
      // Slightly fan out overlapping pins so P1, P2, and the live cab are all visible
      const angle = seen * 2.2;
      const offset = seen === 0 ? 0 : 0.00055 * Math.ceil(seen / 2);
      const lat = baseLat + Math.cos(angle) * offset;
      const lng = baseLng + Math.sin(angle) * offset;
      routePts.push([lat, lng]);

      const isPickup = st.kind === 'PICKUP';
      const badgeTxt = st.badgeText || (isPickup ? `P${++pickupIdx}` : `D${++dropIdx}`);
      const bg = isPickup ? '#10b981' : '#ef4444';
      const icon = L.divIcon({
        className: '',
        html: `<div style="background:${bg};color:#fff;min-width:28px;height:28px;padding:0 6px;border-radius:999px;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:800;box-shadow:0 2px 8px rgba(15,23,42,0.35)">${badgeTxt}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const seatStr = st.seats && st.seats.length > 0 ? ` • Seat ${st.seats.join(', ')}` : '';
      const popup = `<b>${isPickup ? 'Pickup' : 'Drop'} (${badgeTxt})</b><br/>${st.customerName}${seatStr}<br/><span style="color:#475569">${st.label}</span>`;
      const m = L.marker([lat, lng], { icon, zIndexOffset: isPickup ? 500 : 600 }).addTo(map).bindPopup(popup);
      stopLayersRef.current.push(m);
    });

    if (routePts.length >= 2) {
      const poly = L.polyline(routePts, {
        color: '#2563eb',
        weight: 3.5,
        opacity: 0.78,
        dashArray: '8 6',
      }).addTo(map);
      stopLayersRef.current.push(poly);
      map.fitBounds(L.latLngBounds(routePts), { padding: [40, 40], maxZoom: 15 });
    } else if (sel && sel.latitude != null && sel.longitude != null) {
      map.setView([sel.latitude, sel.longitude], 15, { animate: true });
      markersRef.current[sel.id]?.openPopup();
    }
  }, [drivers, selectedDriverId, stops]);

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: 420, borderRadius: 14, overflow: 'hidden', border: '1px solid #e2e8f0' }}
    />
  );
};
