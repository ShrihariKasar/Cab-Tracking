import React, { useEffect, useRef, useState } from 'react';
import { calcRouteEst } from './MobilityUI';
import { getTopDownCarSvgHtml } from './VehicleSvg';

export interface RouteMapStop {
  id?: string;
  label: string;
  kind: 'ORIGIN' | 'STOP' | 'DEST' | 'PICKUP' | 'DROP' | 'DRIVER';
  lat?: number | null;
  lng?: number | null;
  sublabel?: string;
  ownerId?: string;
  ownerName?: string;
  badge?: string;
  markerColor?: string;
  carType?: string;
  headingDeg?: number;
  etaText?: string;
  timeText?: string;
}

export interface RouteTripMetrics {
  totalKm: number;
  totalMin: number;
  legs: Array<{ from: number; to: number; km: number; min: number }>;
}

const ROUTE_SRC_ID = 'fp-stops-route';
const ROUTE_CASING_ID = 'fp-stops-route-casing';
const ROUTE_LAYER_ID = 'fp-stops-route-line';
const HL_ROUTE_SRC_ID = 'fp-stops-hl-route';
const HL_ROUTE_CASING_ID = 'fp-stops-hl-casing';
const HL_ROUTE_LAYER_ID = 'fp-stops-hl-line';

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

export const RouteStopsMap: React.FC<{
  stops: RouteMapStop[];
  height?: number | string;
  highlightedOwnerId?: string | null;
  onHoverOwner?: (ownerId: string | null) => void;
  hideSummaryBar?: boolean;
  onMetrics?: (metrics: RouteTripMetrics | null) => void;
}> = ({
  stops,
  height = 520,
  highlightedOwnerId = null,
  onHoverOwner,
  hideSummaryBar = false,
  onMetrics,
}) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<Array<{ mk: any; el: HTMLElement; tip?: HTMLElement | null; ownerId?: string }>>([]);
  const pendingLineRef = useRef<[number, number][]>([]);
  const pendingHlLineRef = useRef<[number, number][]>([]);
  const resolvedStopsRef = useRef<Array<RouteMapStop & { lat: number; lng: number }>>([]);
  const ownerRouteCacheRef = useRef<Record<string, [number, number][]>>({});
  const onHoverOwnerRef = useRef(onHoverOwner);
  onHoverOwnerRef.current = onHoverOwner;
  const onMetricsRef = useRef(onMetrics);
  onMetricsRef.current = onMetrics;
  const [tripMetrics, setTripMetrics] = useState<RouteTripMetrics | null>(null);

  const syncLineSource = (
    map: any,
    srcId: string,
    casingId: string,
    layerId: string,
    coords: [number, number][],
    casingColor: string,
    lineColor: string,
    casingWidth: number,
    lineWidth: number,
    lineOpacity: number
  ) => {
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
    const existing = map.getSource(srcId);
    if (existing) {
      existing.setData(geojson);
    } else {
      map.addSource(srcId, { type: 'geojson', data: geojson });
      map.addLayer({
        id: casingId,
        type: 'line',
        source: srcId,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': casingColor,
          'line-width': casingWidth,
          'line-opacity': 0.35,
        },
      });
      map.addLayer({
        id: layerId,
        type: 'line',
        source: srcId,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': lineColor,
          'line-width': lineWidth,
          'line-opacity': lineOpacity,
        },
      });
    }
  };

  const syncRouteLine = (map: any, coords: [number, number][]) => {
    pendingLineRef.current = coords;
    syncLineSource(map, ROUTE_SRC_ID, ROUTE_CASING_ID, ROUTE_LAYER_ID, coords, '#064e3b', '#10b981', 8, 5, 0.96);
  };

  const syncHighlightLine = (map: any, coords: [number, number][]) => {
    pendingHlLineRef.current = coords;
    syncLineSource(map, HL_ROUTE_SRC_ID, HL_ROUTE_CASING_ID, HL_ROUTE_LAYER_ID, coords, '#1e3a8a', '#2563eb', 10, 6, 0.98);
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
      syncHighlightLine(m, pendingHlLineRef.current);
      m.resize();
    });
    mapRef.current = m;
    const t = setTimeout(() => m.resize(), 180);
    return () => {
      clearTimeout(t);
      styleReadyRef.current = false;
      markersRef.current.forEach((item) => item?.mk?.remove?.());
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
    markersRef.current.forEach((item) => item?.mk?.remove?.());
    markersRef.current = [];
    ownerRouteCacheRef.current = {};
    syncRouteLine(m, []);
    syncHighlightLine(m, []);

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
      resolvedStopsRef.current = resolved;
      let stopIdx = 0;
      const bounds = new maplibregl.LngLatBounds();
      let hasBounds = false;

      resolved.forEach((pt) => {
        bounds.extend([pt.lng, pt.lat]);
        hasBounds = true;
        if (pt.kind === 'DRIVER') {
          const el = document.createElement('div');
          const pillBg = pt.markerColor || '#059669';
          el.style.cssText = 'position:relative;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;';
          const inner = document.createElement('div');
          inner.style.cssText = 'display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform 0.16s ease, opacity 0.16s ease;';
          inner.innerHTML = getTopDownCarSvgHtml(pt.carType || 'Sedan', pillBg, 40, pt.headingDeg ?? 0);
          el.appendChild(inner);

          let tip: HTMLDivElement | null = null;
          if (pt.badge) {
            tip = document.createElement('div');
            tip.textContent = `${pt.badge} · ${pt.carType || 'Sedan'}`;
            tip.style.cssText = `position:absolute;bottom:calc(100% + 4px);left:50%;transform:translateX(-50%) translateY(4px);padding:2px 7px;border-radius:6px;background:${pillBg};color:#fff;font-family:monospace;font-size:10.5px;font-weight:800;letter-spacing:0.02em;white-space:nowrap;border:1.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.28);opacity:0;pointer-events:none;transition:opacity 0.14s ease, transform 0.14s ease;z-index:60;`;
            el.appendChild(tip);
          }

          el.addEventListener('mouseenter', () => {
            if (tip) {
              tip.style.opacity = '1';
              tip.style.transform = 'translateX(-50%) translateY(0)';
            }
            if (pt.ownerId) onHoverOwnerRef.current?.(pt.ownerId || null);
          });
          el.addEventListener('mouseleave', () => {
            if (tip) {
              tip.style.opacity = '0';
              tip.style.transform = 'translateX(-50%) translateY(4px)';
            }
            if (pt.ownerId) onHoverOwnerRef.current?.(null);
          });

          const popupHtml = [
            `<strong>${pt.badge ? `${pt.badge} · ` : ''}${pt.ownerName || 'Live Driver'}</strong>`,
            `<div style="margin-top:2px;font-size:12px;">${pt.label}</div>`,
            pt.etaText ? `<div style="margin-top:4px;font-size:11.5px;font-weight:700;color:${pillBg};">${pt.etaText}</div>` : '',
            pt.sublabel ? `<div style="font-size:11px;color:#475569;margin-top:1px;">${pt.sublabel}</div>` : '',
          ].join('');
          const mk = new maplibregl.Marker({ element: el })
            .setLngLat([pt.lng, pt.lat])
            .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(popupHtml))
            .addTo(m);
          markersRef.current.push({ mk, el: inner, tip, ownerId: pt.ownerId });
        } else {
          stopIdx += 1;
          const badgeText = pt.badge || String(stopIdx);
          const bg =
            pt.kind === 'ORIGIN' || pt.kind === 'PICKUP'
              ? '#16a34a'
              : pt.kind === 'DEST' || pt.kind === 'DROP'
              ? '#dc2626'
              : '#2563eb';
          const el = document.createElement('div');
          const inner = document.createElement('div');
          inner.style.cssText = `min-width:28px;height:28px;padding:0 6px;border-radius:999px;background:${bg};color:#fff;font-weight:800;font-size:11.5px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.32);cursor:pointer;transition:transform 0.16s ease, opacity 0.16s ease, box-shadow 0.16s ease;`;
          inner.textContent = badgeText;
          el.appendChild(inner);
          if (pt.ownerId) {
            el.addEventListener('mouseenter', () => onHoverOwnerRef.current?.(pt.ownerId || null));
            el.addEventListener('mouseleave', () => onHoverOwnerRef.current?.(null));
          }
          const popupHtml = [
            `<strong>${pt.ownerName ? `${pt.ownerName} · ` : ''}${pt.kind === 'PICKUP' ? 'Pickup' : pt.kind === 'DROP' ? 'Drop-off' : `Stop ${badgeText}`}</strong>`,
            `<div style="margin-top:2px;font-size:12px;">${pt.label}</div>`,
            pt.etaText ? `<div style="margin-top:4px;font-size:11.5px;font-weight:700;color:#2563EB;">${pt.etaText}</div>` : '',
            pt.timeText ? `<div style="font-size:11px;color:#475569;">${pt.timeText}</div>` : '',
            !pt.etaText && pt.sublabel ? `<small>${pt.sublabel}</small>` : '',
          ].join('');
          const mk = new maplibregl.Marker({ element: el })
            .setLngLat([pt.lng, pt.lat])
            .setPopup(new maplibregl.Popup({ offset: 18 }).setHTML(popupHtml))
            .addTo(m);
          markersRef.current.push({ mk, el: inner, ownerId: pt.ownerId });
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
                const nextMetrics = {
                  totalKm: Number(d.totalKm || 0),
                  totalMin: Math.max(1, Number(d.totalMin || 1)),
                  legs: Array.isArray(d.legs) ? d.legs : [],
                };
                setTripMetrics(nextMetrics);
                onMetricsRef.current?.(nextMetrics);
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
          const nextMetrics =
            fallbackLegs.length > 0
              ? { totalKm: Number(sumKm.toFixed(1)), totalMin: Math.max(1, sumMin), legs: fallbackLegs }
              : null;
          setTripMetrics(nextMetrics);
          onMetricsRef.current?.(nextMetrics);
        }
      } else if (!cancelled) {
        setTripMetrics(null);
        onMetricsRef.current?.(null);
      }

      if (hasBounds && !cancelled) {
        m.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
      }
      setTimeout(() => m.resize(), 120);
    };

    draw();
    return () => {
      cancelled = true;
    };
  }, [stops]);

  // Highlight hovered/selected person's markers and road route
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const activeId = highlightedOwnerId || null;

    markersRef.current.forEach(({ el, tip, ownerId, mk }) => {
      if (!ownerId) return;
      const isCarPin = ownerId.startsWith('car:');
      const wrapper = mk.getElement?.();
      if (!activeId) {
        el.style.opacity = '1';
        el.style.transform = 'scale(1)';
        if (isCarPin) {
          el.style.boxShadow = 'none';
          el.style.filter = 'none';
        } else {
          el.style.boxShadow = '0 3px 10px rgba(0,0,0,0.32)';
        }
        if (tip) {
          tip.style.opacity = '0';
          tip.style.transform = 'translateX(-50%) translateY(4px)';
        }
        if (wrapper) wrapper.style.zIndex = '1';
      } else if (ownerId === activeId) {
        el.style.opacity = '1';
        el.style.transform = 'scale(1.24)';
        if (isCarPin) {
          el.style.boxShadow = 'none';
          el.style.filter = 'drop-shadow(0 0 6px rgba(37,99,235,0.65))';
        } else {
          el.style.boxShadow = '0 0 0 5px rgba(37,99,235,0.34), 0 6px 18px rgba(0,0,0,0.38)';
        }
        if (tip) {
          tip.style.opacity = '1';
          tip.style.transform = 'translateX(-50%) translateY(0)';
        }
        if (wrapper) wrapper.style.zIndex = '40';
      } else {
        el.style.opacity = '0.32';
        el.style.transform = 'scale(0.9)';
        if (isCarPin) {
          el.style.boxShadow = 'none';
          el.style.filter = 'none';
        } else {
          el.style.boxShadow = '0 2px 6px rgba(0,0,0,0.18)';
        }
        if (tip) {
          tip.style.opacity = '0';
          tip.style.transform = 'translateX(-50%) translateY(4px)';
        }
        if (wrapper) wrapper.style.zIndex = '1';
      }
    });

    let cancelled = false;
    if (!activeId) {
      syncHighlightLine(m, []);
      return;
    }

    const ownerPts = resolvedStopsRef.current.filter((p) => p.ownerId === activeId);
    const waypoints = dedupeRouteWaypoints(ownerPts.map((p) => ({ lat: p.lat, lng: p.lng })));
    if (waypoints.length < 2) {
      syncHighlightLine(m, []);
      return;
    }

    const cached = ownerRouteCacheRef.current[activeId];
    if (cached) {
      syncHighlightLine(m, cached);
      return;
    }

    const tok = getAuthToken();
    if (!tok) return;
    (async () => {
      try {
        const resp = await fetch('/api/places/route', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({ points: waypoints }),
        });
        if (!resp.ok || cancelled) return;
        const payload = await resp.json();
        const coords = payload?.data?.coordinates;
        if (Array.isArray(coords) && coords.length > 1 && !cancelled) {
          const lngLats = coords.map((c: [number, number]) => [Number(c[1]), Number(c[0])] as [number, number]);
          ownerRouteCacheRef.current[activeId] = lngLats;
          syncHighlightLine(m, lngLats);
        }
      } catch {
        // leave base route visible
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [highlightedOwnerId]);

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
      {!hideSummaryBar && tripMetrics && (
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
