import React, { useEffect, useRef, useState } from 'react';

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

function getAuthToken(): string {
  return (
    localStorage.getItem('fp_admin_token') ||
    localStorage.getItem('fp_driver_token') ||
    localStorage.getItem('fp_cust_token') ||
    ''
  );
}

function resolveStopCoordsLocal(st: FleetPassengerStop): [number, number] | null {
  if (st.lat != null && st.lng != null && !Number.isNaN(Number(st.lat)) && !Number.isNaN(Number(st.lng))) {
    return [Number(st.lat), Number(st.lng)];
  }
  const low = (st.label || '').toLowerCase();
  for (const [kw, lat, lng] of PUNE_LOCALITY_COORDS) {
    if (low.includes(kw)) return [lat, lng];
  }
  return null;
}

function dedupeRouteWaypoints(pts: Array<{ lat: number; lng: number }>): Array<{ lat: number; lng: number }> {
  const out: Array<{ lat: number; lng: number }> = [];
  for (const pt of pts) {
    if (out.length === 0) {
      out.push(pt);
      continue;
    }
    const prev = out[out.length - 1];
    if (Math.abs(prev.lat - pt.lat) > 0.0002 || Math.abs(prev.lng - pt.lng) > 0.0002) {
      out.push(pt);
    }
  }
  return out;
}

const ROUTE_SRC_ID = 'fp-live-route';
const ROUTE_CASING_ID = 'fp-live-route-casing';
const ROUTE_LAYER_ID = 'fp-live-route-line';

export const LiveFleetMap: React.FC<{
  drivers: DriverItem[];
  selectedDriverId: string | null;
  stops?: FleetPassengerStop[];
}> = ({ drivers, selectedDriverId, stops = [] }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<Record<string, any>>({});
  const stopMarkersRef = useRef<any[]>([]);
  const pendingLineRef = useRef<[number, number][]>([]);
  const lastRouteKeyRef = useRef<string>('');
  const lastRoadCoordsRef = useRef<[number, number][]>([]);
  const [routeSummary, setRouteSummary] = useState<{ totalKm: number; totalMin: number; provider: string } | null>(null);

  const syncRouteLine = (map: any, lngLatPts: [number, number][]) => {
    pendingLineRef.current = lngLatPts;
    if (!map) return;
    if (!styleReadyRef.current && map.isStyleLoaded?.()) {
      styleReadyRef.current = true;
    }
    if (!styleReadyRef.current) return;
    const geojson = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: lngLatPts.length >= 2 ? lngLatPts : [],
      },
    };
    const existing = map.getSource(ROUTE_SRC_ID);
    if (existing) {
      existing.setData(geojson);
    } else {
      map.addSource(ROUTE_SRC_ID, { type: 'geojson', data: geojson });
      map.addLayer({
        id: ROUTE_CASING_ID,
        type: 'line',
        source: ROUTE_SRC_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#1e3a8a',
          'line-width': 8,
          'line-opacity': 0.32,
        },
      });
      map.addLayer({
        id: ROUTE_LAYER_ID,
        type: 'line',
        source: ROUTE_SRC_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#2563eb',
          'line-width': 5,
          'line-opacity': 0.96,
        },
      });
    }
  };

  useEffect(() => {
    const maplibregl = (window as any).maplibregl;
    if (!maplibregl || !containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: '/api/places/ola-style.json',
      center: [73.8567, 18.5204],
      zoom: 12,
      attributionControl: true,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    map.on('load', () => {
      styleReadyRef.current = true;
      syncRouteLine(map, pendingLineRef.current);
      map.resize();
    });
    mapRef.current = map;
    const t = setTimeout(() => map.resize(), 180);
    return () => {
      clearTimeout(t);
      styleReadyRef.current = false;
      Object.values(markersRef.current).forEach((m: any) => m?.remove?.());
      stopMarkersRef.current.forEach((m: any) => m?.remove?.());
      markersRef.current = {};
      stopMarkersRef.current = [];
      lastRouteKeyRef.current = '';
      lastRoadCoordsRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const maplibregl = (window as any).maplibregl;
    const map = mapRef.current;
    if (!maplibregl || !map) return;

    let cancelled = false;

    const activeIds = new Set<string>();
    drivers.forEach((d) => {
      if (d.latitude == null || d.longitude == null) return;
      activeIds.add(d.id);
      const label = `<div style="font-size:12px;line-height:1.4"><b>${d.fullName}</b><br/>${d.vehicleRegistration || ''} (${
        d.carType || 'Sedan'
      })<br/>Updated: ${d.capturedAt ? new Date(d.capturedAt).toLocaleTimeString() : 'Live'}</div>`;
      if (markersRef.current[d.id]) {
        markersRef.current[d.id].setLngLat([Number(d.longitude), Number(d.latitude)]);
        markersRef.current[d.id].getPopup()?.setHTML(label);
      } else {
        const el = document.createElement('div');
        el.innerHTML =
          '<div style="background:#0f172a;color:#fff;width:36px;height:36px;border-radius:50%;border:3px solid #10b981;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 3px 10px rgba(0,0,0,0.35);cursor:pointer">🚕</div>';
        const popup = new maplibregl.Popup({ offset: 20 }).setHTML(label);
        markersRef.current[d.id] = new maplibregl.Marker({ element: el })
          .setLngLat([Number(d.longitude), Number(d.latitude)])
          .setPopup(popup)
          .addTo(map);
      }
    });

    Object.keys(markersRef.current).forEach((id) => {
      if (!activeIds.has(id)) {
        markersRef.current[id]?.remove?.();
        delete markersRef.current[id];
      }
    });

    stopMarkersRef.current.forEach((m) => m?.remove?.());
    stopMarkersRef.current = [];

    const drawStopsAndRoadRoute = async () => {
      const tok = getAuthToken();
      const sel = drivers.find((d) => d.id === selectedDriverId);

      // Resolve stops (prefer exact coords, else local table, else Ola Maps search)
      const resolvedStops: Array<{ st: FleetPassengerStop; coords: [number, number] }> = [];
      for (const st of stops) {
        let coords = resolveStopCoordsLocal(st);
        if (!coords && st.label && tok) {
          try {
            const resp = await fetch(`/api/places/search?q=${encodeURIComponent(st.label)}`, {
              headers: { Authorization: `Bearer ${tok}` },
            });
            if (resp.ok) {
              const payload = await resp.json();
              const first = (payload?.data || [])[0];
              const fLat = first?.lat ?? first?.latitude;
              const fLng = first?.lng ?? first?.longitude;
              if (fLat != null && fLng != null) coords = [Number(fLat), Number(fLng)];
            }
          } catch {
            // ignore
          }
        }
        if (coords) resolvedStops.push({ st, coords });
      }
      if (cancelled) return;

      const rawWaypoints: Array<{ lat: number; lng: number }> = [];
      const markerBoundsPts: [number, number][] = [];
      const coordUsage: Record<string, number> = {};

      if (sel && sel.latitude != null && sel.longitude != null) {
        const cLat = Number(sel.latitude);
        const cLng = Number(sel.longitude);
        rawWaypoints.push({ lat: cLat, lng: cLng });
        markerBoundsPts.push([cLng, cLat]);
        coordUsage[`${cLat.toFixed(3)},${cLng.toFixed(3)}`] = 1;
      }

      let pickupIdx = 0;
      let dropIdx = 0;
      resolvedStops.forEach(({ st, coords }) => {
        const [baseLat, baseLng] = coords;
        // Send exact un-fanned coordinates to Ola Maps Directions
        rawWaypoints.push({ lat: baseLat, lng: baseLng });

        // Only fan out the visual marker pin if overlapping another pin
        const bucket = `${baseLat.toFixed(3)},${baseLng.toFixed(3)}`;
        const seen = coordUsage[bucket] || 0;
        coordUsage[bucket] = seen + 1;
        const angle = seen * 2.2;
        const offset = seen === 0 ? 0 : 0.00045 * Math.ceil(seen / 2);
        const pinLat = baseLat + Math.cos(angle) * offset;
        const pinLng = baseLng + Math.sin(angle) * offset;
        markerBoundsPts.push([pinLng, pinLat]);

        const isPickup = st.kind === 'PICKUP';
        const badgeTxt = st.badgeText || (isPickup ? `P${++pickupIdx}` : `D${++dropIdx}`);
        const bg = isPickup ? '#10b981' : '#ef4444';
        const el = document.createElement('div');
        el.innerHTML = `<div style="background:${bg};color:#fff;min-width:28px;height:28px;padding:0 6px;border-radius:999px;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:800;box-shadow:0 2px 8px rgba(15,23,42,0.35);cursor:pointer">${badgeTxt}</div>`;
        const seatStr = st.seats && st.seats.length > 0 ? ` • Seat ${st.seats.join(', ')}` : '';
        const popupHtml = `<div style="font-size:12px;line-height:1.4"><b>${isPickup ? 'Pickup' : 'Drop'} (${badgeTxt})</b><br/>${
          st.customerName
        }${seatStr}<br/><span style="color:#475569">${st.label}</span></div>`;
        const m = new maplibregl.Marker({ element: el })
          .setLngLat([pinLng, pinLat])
          .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(popupHtml))
          .addTo(map);
        stopMarkersRef.current.push(m);
      });

      const waypoints = dedupeRouteWaypoints(rawWaypoints);
      if (waypoints.length >= 2) {
        const routeKey = waypoints.map((w) => `${w.lat.toFixed(4)},${w.lng.toFixed(4)}`).join('|');
        if (routeKey === lastRouteKeyRef.current && lastRoadCoordsRef.current.length > 1) {
          syncRouteLine(map, lastRoadCoordsRef.current);
          return;
        }
        let roadLngLats: [number, number][] = [];
        if (tok) {
          try {
            const resp = await fetch('/api/places/route', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${tok}`,
              },
              body: JSON.stringify({ points: waypoints }),
            });
            if (resp.ok) {
              const payload = await resp.json();
              const d = payload?.data;
              if (Array.isArray(d?.coordinates) && d.coordinates.length > 1 && !cancelled) {
                roadLngLats = d.coordinates.map((c: [number, number]) => [Number(c[1]), Number(c[0])] as [number, number]);
                setRouteSummary({
                  totalKm: Number(d.totalKm || 0),
                  totalMin: Math.max(1, Number(d.totalMin || 1)),
                  provider: String(d.provider || 'ola'),
                });
              }
            }
          } catch {
            // ignore
          }
        }
        if (cancelled) return;

        if (roadLngLats.length > 1) {
          lastRouteKeyRef.current = routeKey;
          lastRoadCoordsRef.current = roadLngLats;
          syncRouteLine(map, roadLngLats);
          const bounds = new maplibregl.LngLatBounds();
          roadLngLats.forEach((pt) => bounds.extend(pt));
          markerBoundsPts.forEach((pt) => bounds.extend(pt));
          map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
        } else {
          lastRoadCoordsRef.current = [];
          syncRouteLine(map, []);
          setRouteSummary(null);
          if (markerBoundsPts.length >= 2 && routeKey !== lastRouteKeyRef.current) {
            lastRouteKeyRef.current = routeKey;
            const bounds = new maplibregl.LngLatBounds();
            markerBoundsPts.forEach((pt) => bounds.extend(pt));
            map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
          }
        }
      } else {
        lastRouteKeyRef.current = '';
        lastRoadCoordsRef.current = [];
        syncRouteLine(map, []);
        setRouteSummary(null);
        if (sel && sel.latitude != null && sel.longitude != null) {
          map.flyTo({ center: [Number(sel.longitude), Number(sel.latitude)], zoom: 15, duration: 500 });
          const mk = markersRef.current[sel.id];
          if (mk && !mk.getPopup()?.isOpen?.()) mk.togglePopup();
        }
      }
    };

    drawStopsAndRoadRoute();
    return () => {
      cancelled = true;
    };
  }, [drivers, selectedDriverId, stops]);

  return (
    <div style={{ position: 'relative', width: '100%', height: 420, borderRadius: 14, overflow: 'hidden', border: '1px solid #e2e8f0' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div
        style={{
          position: 'absolute',
          right: 10,
          top: 10,
          background: 'rgba(15,23,42,0.85)',
          color: '#fff',
          fontSize: 10.5,
          fontWeight: 700,
          padding: '4px 10px',
          borderRadius: 999,
          pointerEvents: 'none',
          letterSpacing: 0.3,
        }}
      >
        Ola Maps
      </div>
      {routeSummary && (
        <div
          style={{
            position: 'absolute',
            left: 10,
            bottom: 10,
            background: 'rgba(15,23,42,0.9)',
            color: '#fff',
            fontSize: 11.5,
            fontWeight: 700,
            padding: '6px 12px',
            borderRadius: 10,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            boxShadow: '0 4px 12px rgba(0,0,0,0.28)',
          }}
        >
          <span style={{ color: '#34D399' }}>● Road Route</span>
          <span>{routeSummary.totalKm} km</span>
          <span>·</span>
          <span>~{routeSummary.totalMin} min</span>
        </div>
      )}
    </div>
  );
};
