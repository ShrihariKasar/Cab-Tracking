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
  customerName: string;
  seats?: string[];
  label: string;
  lat?: number | null;
  lng?: number | null;
  status?: string;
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
      html: '<div style="background:#0f172a;color:#fff;width:34px;height:34px;border-radius:50%;border:3px solid #10b981;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 3px 10px rgba(0,0,0,0.35)">🚕</div>',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    });

    drivers.forEach((d) => {
      if (d.latitude == null || d.longitude == null) return;
      const label = `<b>${d.fullName}</b><br/>${d.vehicleRegistration || ''} (${d.carType || 'Sedan'})<br/>Updated: ${
        d.capturedAt ? new Date(d.capturedAt).toLocaleTimeString() : 'Live'
      }`;
      if (markersRef.current[d.id]) {
        markersRef.current[d.id].setLatLng([d.latitude, d.longitude]).setPopupContent(label);
      } else {
        markersRef.current[d.id] = L.marker([d.latitude, d.longitude], { icon: carIcon }).addTo(map).bindPopup(label);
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
    const validStops = stops.filter(
      (st) => st.lat != null && st.lng != null && !Number.isNaN(Number(st.lat)) && !Number.isNaN(Number(st.lng))
    );

    const routePts: [number, number][] = [];
    if (sel && sel.latitude != null && sel.longitude != null) {
      routePts.push([Number(sel.latitude), Number(sel.longitude)]);
    }

    let pickupIdx = 0;
    let dropIdx = 0;
    validStops.forEach((st) => {
      const lat = Number(st.lat);
      const lng = Number(st.lng);
      routePts.push([lat, lng]);
      const isPickup = st.kind === 'PICKUP';
      const badgeTxt = isPickup ? `P${++pickupIdx}` : `D${++dropIdx}`;
      const bg = isPickup ? '#10b981' : '#ef4444';
      const icon = L.divIcon({
        className: '',
        html: `<div style="background:${bg};color:#fff;min-width:26px;height:26px;padding:0 5px;border-radius:999px;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;box-shadow:0 2px 8px rgba(15,23,42,0.35)">${badgeTxt}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      const seatStr = st.seats && st.seats.length > 0 ? ` • Seat ${st.seats.join(', ')}` : '';
      const popup = `<b>${isPickup ? 'Pickup' : 'Drop'} (${badgeTxt})</b><br/>${st.customerName}${seatStr}<br/><span style="color:#475569">${st.label}</span>`;
      const m = L.marker([lat, lng], { icon }).addTo(map).bindPopup(popup);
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
      map.fitBounds(L.latLngBounds(routePts), { padding: [36, 36], maxZoom: 15 });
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
