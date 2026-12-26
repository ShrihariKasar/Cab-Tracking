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

export const LiveFleetMap: React.FC<{
  drivers: DriverItem[];
  selectedDriverId: string | null;
}> = ({ drivers, selectedDriverId }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<Record<string, any>>({});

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

    const sel = drivers.find((d) => d.id === selectedDriverId);
    if (sel && sel.latitude != null && sel.longitude != null) {
      map.setView([sel.latitude, sel.longitude], 15, { animate: true });
      markersRef.current[sel.id]?.openPopup();
    }
  }, [drivers, selectedDriverId]);

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: 420, borderRadius: 14, overflow: 'hidden', border: '1px solid #e2e8f0' }}
    />
  );
};
