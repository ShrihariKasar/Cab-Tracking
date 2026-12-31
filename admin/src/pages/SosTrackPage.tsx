import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';

declare global {
  interface Window {
    maplibregl?: any;
  }
}

const api = axios.create({ baseURL: '/api', headers: { 'Content-Type': 'application/json' } });

export const SosTrackPage: React.FC = () => {
  const token = window.location.pathname.split('/sos/')[1]?.split('/')[0] || '';
  const storageKey = `fp_sos_view_${token}`;
  const cacheKey = `fp_sos_last_${token}`;
  const [viewToken, setViewToken] = useState<string>(() => sessionStorage.getItem(storageKey) || '');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState('');
  const [offlineCache, setOfflineCache] = useState(false);
  const [data, setData] = useState<{ alert: any; ride: any } | null>(() => {
    try { return JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch { return null; }
  });

  const mapBoxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);

  const verifyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await api.post(`/sos/${token}/verify`, { phone: phone.trim() });
      const vt = res.data?.data?.viewToken;
      if (vt) {
        sessionStorage.setItem(storageKey, vt);
        setViewToken(vt);
      }
    } catch (e2: any) {
      setErr(e2?.response?.data?.message || 'Verification failed');
    }
  };

  useEffect(() => {
    if (!viewToken || !token) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await api.get(`/sos/${token}/live`, { headers: { Authorization: `Bearer ${viewToken}` } });
        if (!cancelled && res.data?.data) {
          setData(res.data.data);
          setOfflineCache(false);
          localStorage.setItem(cacheKey, JSON.stringify(res.data.data));
        }
      } catch (e2: any) {
        if (e2?.response?.status === 401 || e2?.response?.status === 403) {
          sessionStorage.removeItem(storageKey);
          if (!cancelled) setViewToken('');
        } else if (!cancelled) {
          setOfflineCache(true);
        }
      }
    };
    load();
    const t = window.setInterval(load, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [viewToken, token]);

  useEffect(() => {
    if (!data || !mapBoxRef.current || !window.maplibregl) return;
    const maplibregl = window.maplibregl;
    const lat = Number(data.ride?.latitude ?? data.alert?.customerLat ?? data.ride?.startLatitude ?? 18.5204);
    const lng = Number(data.ride?.longitude ?? data.alert?.customerLng ?? data.ride?.startLongitude ?? 73.8567);

    if (!mapRef.current) {
      const m = new maplibregl.Map({
        container: mapBoxRef.current,
        style: '/api/places/ola-style.json',
        center: [lng, lat],
        zoom: 14,
      });
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
      mapRef.current = m;
    }

    const popupHtml = `<strong>${data.ride?.driverName || data.alert?.customerName || 'SOS Location'}</strong><br/>${
      data.ride?.vehicleRegistration || ''
    }`;
    if (markerRef.current) {
      markerRef.current.setLngLat([lng, lat]);
      markerRef.current.getPopup()?.setHTML(popupHtml);
    } else {
      const el = document.createElement('div');
      el.innerHTML = `<div style="width:32px;height:32px;border-radius:16px;background:#dc2626;color:#fff;font-weight:900;font-size:11px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.4);">SOS</div>`;
      const popup = new maplibregl.Popup({ offset: 18 }).setHTML(popupHtml);
      markerRef.current = new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).setPopup(popup).addTo(mapRef.current);
      markerRef.current.togglePopup();
    }
    mapRef.current.easeTo({ center: [lng, lat], duration: 400 });
  }, [data]);

  if (!viewToken) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 20, fontFamily: 'system-ui, sans-serif' }}>
        <form onSubmit={verifyPhone} style={{ width: '100%', maxWidth: 400, background: '#fff', border: '1px solid #fecaca', borderRadius: 16, padding: 24, boxShadow: '0 8px 24px rgba(220,38,38,0.08)' }}>
          <div style={{ display: 'inline-block', padding: '4px 10px', borderRadius: 999, background: '#fee2e2', color: '#991b1b', fontSize: 11, fontWeight: 800, marginBottom: 10 }}>
            ISOLATED SOS TRACKING
          </div>
          <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>Verify Emergency Contact</h2>
          <p style={{ margin: '0 0 16px', fontSize: 13, color: '#64748b' }}>
            Only the authorized emergency contact number added by the passenger can view this live ride.
          </p>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: 4 }}>
            Your Mobile Number
          </label>
          <input
            style={{ width: '100%', height: 40, padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14, boxSizing: 'border-box' }}
            placeholder="e.g. 8605662671"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <button type="submit" style={{ width: '100%', marginTop: 14, height: 40, background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
            Verify &amp; View Live Ride
          </button>
          {err ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10, fontWeight: 600 }}>{err}</div> : null}
        </form>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ background: '#7f1d1d', color: '#fff', padding: '12px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <strong>FleetPulse SOS Live Tracker</strong>
        <span style={{ fontSize: 12, background: offlineCache ? '#d97706' : 'rgba(255,255,255,0.18)', padding: '4px 10px', borderRadius: 999, fontWeight: 700 }}>
          {offlineCache ? 'Offline — Last Preserved Location' : 'Auto-refreshing every 4s'}
        </span>
      </header>
      <div style={{ maxWidth: 920, margin: '0 auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 14, padding: 16, color: '#991b1b' }}>
          <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>SOS Alert from {data?.alert?.customerName || 'Passenger'}</div>
          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4 }}>{data?.alert?.sosMessage}</div>
        </div>

        <div ref={mapBoxRef} style={{ width: '100%', height: 380, borderRadius: 14, border: '1px solid #e2e8f0', background: '#e2e8f0' }} />

        {data?.ride ? (
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 16 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>Ride &amp; Driver Details</h3>
            <div style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div><strong>Driver:</strong> {data.ride.driverName} ({data.ride.driverMobile})</div>
              <div><strong>Vehicle:</strong> {data.ride.vehicleRegistration || '—'} • {data.ride.vehicleModel} ({data.ride.carType || 'Sedan'})</div>
              <div><strong>Route:</strong> {data.ride.pickupAddress || 'Start'} → {data.ride.destinationAddress || 'Destination'}</div>
              {data.ride.stops?.length > 0 && (
                <div><strong>Stops:</strong> {data.ride.stops.map((s: any) => `${s.stopOrder}. ${s.stopName}`).join(' → ')}</div>
              )}
              <div><strong>GPS:</strong> {data.ride.latitude != null ? `${Number(data.ride.latitude).toFixed(5)}, ${Number(data.ride.longitude).toFixed(5)}` : 'Waiting for GPS...'}</div>
            </div>
          </div>
        ) : (
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 16, fontSize: 13, color: '#64748b' }}>
            Passenger is not currently linked to an active ride; showing their SOS GPS coordinates.
          </div>
        )}
      </div>
    </div>
  );
};
