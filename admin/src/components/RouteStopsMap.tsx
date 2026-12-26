import React, { useEffect, useRef } from 'react';
import { adminApi } from '../services/api';

declare const L: any;

export interface RouteMapStop {
  label: string;
  kind: 'ORIGIN' | 'STOP' | 'DEST' | 'PICKUP' | 'DROP' | 'DRIVER';
  lat?: number | null;
  lng?: number | null;
  sublabel?: string;
}

export const RouteStopsMap: React.FC<{ stops: RouteMapStop[]; height?: number | string }> = ({ stops, height = 520 }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);

  useEffect(() => {
    if (!boxRef.current || mapRef.current) return;
    const m = L.map(boxRef.current, { center: [18.5204, 73.8567], zoom: 12 });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles © Esri',
      maxZoom: 19,
    }).addTo(m);
    layerRef.current = L.layerGroup().addTo(m);
    mapRef.current = m;
    setTimeout(() => m.invalidateSize(), 150);
    return () => {
      m.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const m = mapRef.current;
    const lg = layerRef.current;
    if (!m || !lg) return;
    let cancelled = false;
    lg.clearLayers();

    const draw = async () => {
      const resolved: Array<RouteMapStop & { lat: number; lng: number }> = [];
      for (const st of stops) {
        if (st.lat != null && st.lng != null) {
          resolved.push({ ...st, lat: Number(st.lat), lng: Number(st.lng) });
          continue;
        }
        const q = (st.label || '').trim();
        if (!q) continue;
        try {
          const res = await adminApi.get('/places/search', { params: { q } });
          const first = (res.data?.data || [])[0];
          if (first && first.lat != null && first.lng != null) {
            resolved.push({ ...st, lat: Number(first.lat), lng: Number(first.lng) });
          }
        } catch {
          // skip unresolvable stop
        }
      }
      if (cancelled) return;

      const routePts = resolved.filter((p) => p.kind !== 'DRIVER');
      let stopIdx = 0;
      const bounds: Array<[number, number]> = [];

      resolved.forEach((pt) => {
        bounds.push([pt.lat, pt.lng]);
        if (pt.kind === 'DRIVER') {
          const icon = L.divIcon({
            className: '',
            html: `<div style="width:28px;height:28px;border-radius:999px;background:#10b981;color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">🚕</div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14],
          });
          L.marker([pt.lat, pt.lng], { icon }).bindPopup(`<strong>Live Driver</strong><br/>${pt.label}`).addTo(lg);
        } else {
          stopIdx += 1;
          const bg =
            pt.kind === 'ORIGIN' || pt.kind === 'PICKUP'
              ? '#16a34a'
              : pt.kind === 'DEST' || pt.kind === 'DROP'
              ? '#dc2626'
              : '#2563eb';
          const icon = L.divIcon({
            className: '',
            html: `<div style="width:26px;height:26px;border-radius:999px;background:${bg};color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${stopIdx}</div>`,
            iconSize: [26, 26],
            iconAnchor: [13, 13],
          });
          L.marker([pt.lat, pt.lng], { icon })
            .bindPopup(`<strong>Stop ${stopIdx} (${pt.kind})</strong><br/>${pt.label}${pt.sublabel ? `<br/><small>${pt.sublabel}</small>` : ''}`)
            .addTo(lg);
        }
      });

      if (routePts.length >= 2) {
        const coordsStr = routePts.map((p) => `${p.lng},${p.lat}`).join(';');
        let drewOsrm = false;
        try {
          const resp = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`);
          const data = await resp.json();
          const coords = data?.routes?.[0]?.geometry?.coordinates;
          if (Array.isArray(coords) && coords.length > 1 && !cancelled) {
            const latlngs = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
            L.polyline(latlngs, { color: '#10b981', weight: 5, opacity: 0.85 }).addTo(lg);
            drewOsrm = true;
          }
        } catch {
          // fallback below
        }
        if (!drewOsrm && !cancelled) {
          L.polyline(routePts.map((p) => [p.lat, p.lng]), { color: '#2563eb', weight: 4, dashArray: '6 6' }).addTo(lg);
        }
      }

      if (bounds.length > 0 && !cancelled) {
        m.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      }
      setTimeout(() => m.invalidateSize(), 120);
    };

    draw();
    return () => {
      cancelled = true;
    };
  }, [stops]);

  return <div ref={boxRef} style={{ width: '100%', height, borderRadius: 12, overflow: 'hidden', border: '1px solid #e5e7eb' }} />;
};
