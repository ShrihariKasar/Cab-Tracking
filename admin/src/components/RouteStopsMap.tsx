import React, { useEffect, useRef, useState } from 'react';
import { calcRouteEst } from './MobilityUI';

export interface RouteMapStop {
  label: string;
  kind: 'ORIGIN' | 'STOP' | 'DEST' | 'PICKUP' | 'DROP' | 'DRIVER';
  lat?: number | null;
  lng?: number | null;
  sublabel?: string;
}

const ROUTE_SRC_ID = 'fp-stops-route';
const ROUTE_CASING_ID = 'fp-stops-route-casing';
const ROUTE_LAYER_ID = 'fp-stops-route-line';

function getAuthToken(): string {
  return (
    localStorage.getItem('fp_admin_token') ||
    localStorage.getItem('fp_driver_token') ||
    localStorage.getItem('fp_cust_token') ||
    ''
  );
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

export const RouteStopsMap: React.FC<{ stops: RouteMapStop[]; height?: number | string }> = ({ stops, height = 520 }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<any[]>([]);
  const pendingLineRef = useRef<[number, number][]>([]);
  const [tripMetrics, setTripMetrics] = useState<{
    totalKm: number;
    totalMin: number;
    legs: Array<{ from: number; to: number; km: number; min: number }>;
  } | null>(null);

  const syncRouteLine = (map: any, coords: [number, number][]) => {
    pendingLineRef.current = coords;
    if (!map) return;
    if (!styleReadyRef.current && map.isStyleLoaded?.()) {
      styleReadyRef.current = true;
    }
    if (!styleReadyRef.current) return;
    const geojson = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: coords.length > 1 ? coords : [] },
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
          'line-color': '#064e3b',
          'line-width': 8,
          'line-opacity': 0.35,
        },
      });
      map.addLayer({
        id: ROUTE_LAYER_ID,
        type: 'line',
        source: ROUTE_SRC_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#10b981',
          'line-width': 5,
          'line-opacity': 0.96,
        },
      });
    }
  };

  useEffect(() => {
    const maplibregl = (window as any).maplibregl;
    if (!maplibregl || !boxRef.current || mapRef.current) return;
    const m = new maplibregl.Map({
      container: boxRef.current,
      style: '/api/places/ola-style.json',
      center: [73.8567, 18.5204],
      zoom: 12,
      attributionControl: true,
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    m.on('load', () => {
      styleReadyRef.current = true;
      syncRouteLine(m, pendingLineRef.current);
      m.resize();
    });
    mapRef.current = m;
    const t = setTimeout(() => m.resize(), 180);
    return () => {
      clearTimeout(t);
      styleReadyRef.current = false;
      markersRef.current.forEach((mk) => mk?.remove?.());
      markersRef.current = [];
      m.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const maplibregl = (window as any).maplibregl;
    const m = mapRef.current;
    if (!maplibregl || !m) return;
    let cancelled = false;
    markersRef.current.forEach((mk) => mk?.remove?.());
    markersRef.current = [];
    syncRouteLine(m, []);

    const draw = async () => {
      const tok = getAuthToken();
      const resolved: Array<RouteMapStop & { lat: number; lng: number }> = [];
      for (const st of stops) {
        if (st.lat != null && st.lng != null) {
          resolved.push({ ...st, lat: Number(st.lat), lng: Number(st.lng) });
          continue;
        }
        const q = (st.label || '').trim();
        if (!q || !tok) continue;
        try {
          const resp = await fetch(`/api/places/search?q=${encodeURIComponent(q)}`, {
            headers: { Authorization: `Bearer ${tok}` },
          });
          if (resp.ok) {
            const payload = await resp.json();
            const first = (payload?.data || [])[0];
            const fLat = first?.lat ?? first?.latitude;
            const fLng = first?.lng ?? first?.longitude;
            if (fLat != null && fLng != null) {
              resolved.push({ ...st, lat: Number(fLat), lng: Number(fLng) });
            }
          }
        } catch {
          // skip unresolvable stop
        }
      }
      if (cancelled) return;

      const routePts = resolved.filter((p) => p.kind !== 'DRIVER');
      let stopIdx = 0;
      const bounds = new maplibregl.LngLatBounds();
      let hasBounds = false;

      resolved.forEach((pt) => {
        bounds.extend([pt.lng, pt.lat]);
        hasBounds = true;
        if (pt.kind === 'DRIVER') {
          const el = document.createElement('div');
          el.innerHTML = `<div style="width:28px;height:28px;border-radius:999px;background:#10b981;color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:pointer;">🚕</div>`;
          const mk = new maplibregl.Marker({ element: el })
            .setLngLat([pt.lng, pt.lat])
            .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(`<strong>Live Driver</strong><br/>${pt.label}`))
            .addTo(m);
          markersRef.current.push(mk);
        } else {
          stopIdx += 1;
          const bg =
            pt.kind === 'ORIGIN' || pt.kind === 'PICKUP'
              ? '#16a34a'
              : pt.kind === 'DEST' || pt.kind === 'DROP'
              ? '#dc2626'
              : '#2563eb';
          const el = document.createElement('div');
          el.innerHTML = `<div style="width:26px;height:26px;border-radius:999px;background:${bg};color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:pointer;">${stopIdx}</div>`;
          const mk = new maplibregl.Marker({ element: el })
            .setLngLat([pt.lng, pt.lat])
            .setPopup(
              new maplibregl.Popup({ offset: 16 }).setHTML(
                `<strong>Stop ${stopIdx} (${pt.kind})</strong><br/>${pt.label}${pt.sublabel ? `<br/><small>${pt.sublabel}</small>` : ''}`
              )
            )
            .addTo(m);
          markersRef.current.push(mk);
        }
      });

      const waypoints = dedupeRouteWaypoints(routePts.map((p) => ({ lat: p.lat, lng: p.lng })));
      if (waypoints.length >= 2) {
        let drewRoute = false;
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
                const lngLats = d.coordinates.map((c: [number, number]) => [Number(c[1]), Number(c[0])] as [number, number]);
                syncRouteLine(m, lngLats);
                lngLats.forEach((pt: [number, number]) => bounds.extend(pt));
                setTripMetrics({
                  totalKm: Number(d.totalKm || 0),
                  totalMin: Math.max(1, Number(d.totalMin || 1)),
                  legs: Array.isArray(d.legs) ? d.legs : [],
                });
                drewRoute = true;
              }
            }
          } catch {
            // fallback below
          }
        }
        if (!drewRoute && !cancelled) {
          const fallbackLegs: Array<{ from: number; to: number; km: number; min: number }> = [];
          let sumKm = 0;
          let sumMin = 0;
          for (let i = 0; i < routePts.length - 1; i++) {
            const est = calcRouteEst(routePts[i].lat, routePts[i].lng, routePts[i + 1].lat, routePts[i + 1].lng);
            if (est) {
              sumKm += est.km;
              sumMin += est.mins;
              fallbackLegs.push({ from: i + 1, to: i + 2, km: Number(est.km.toFixed(1)), min: est.mins });
            }
          }
          setTripMetrics(fallbackLegs.length > 0 ? { totalKm: Number(sumKm.toFixed(1)), totalMin: Math.max(1, sumMin), legs: fallbackLegs } : null);
        }
      } else if (!cancelled) {
        setTripMetrics(null);
      }

      if (hasBounds && !cancelled) {
        m.fitBounds(bounds, { padding: 44, maxZoom: 15, duration: 500 });
      }
      setTimeout(() => m.resize(), 120);
    };

    draw();
    return () => {
      cancelled = true;
    };
  }, [stops]);

  const isFullHeight = height === '100%';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: isFullHeight ? 0 : 8, height: isFullHeight ? '100%' : undefined, width: '100%' }}>
      <div style={{ position: 'relative', width: '100%', height: isFullHeight ? undefined : height, flex: isFullHeight ? 1 : undefined, minHeight: isFullHeight ? 300 : undefined, borderRadius: isFullHeight ? 0 : 12, overflow: 'hidden', border: isFullHeight ? 'none' : '1px solid #e5e7eb' }}>
        <div ref={boxRef} style={{ width: '100%', height: '100%' }} />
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
      </div>
      {tripMetrics && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12, padding: '8px 10px', borderRadius: 10, background: 'var(--fp-surface-2, #f8fafc)', border: '1px solid var(--fp-border, #e2e8f0)' }}>
          <span style={{ fontWeight: 800, color: '#059669' }}>
            Start → End: {tripMetrics.totalKm} km · ~{tripMetrics.totalMin} min
          </span>
          {tripMetrics.legs.map((lgItem) => (
            <span
              key={`${lgItem.from}-${lgItem.to}`}
              style={{
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(59,130,246,0.12)',
                color: '#2563EB',
                fontWeight: 700,
                fontSize: 11,
              }}
            >
              Stop {lgItem.from} → {lgItem.to}: {lgItem.km} km · ~{lgItem.min}m
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
