import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { io, Socket } from 'socket.io-client';
import { CalendarClock, Clock, LogOut, Menu, Navigation, User, X } from 'lucide-react';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { PlaceAutocompleteInput } from '../components/PlaceAutocompleteInput';
import { DateInputDMY } from '../components/DateInputDMY';
import { ThemeToggle, toast } from '../components/AppControls';

const SEATS_BY_TYPE: Record<string, string[]> = {
  Sedan: ['1A', '2A', '2B', '2C'],
  Hatchback: ['1A', '2A', '2B', '2C'],
  SUV: ['1A', '2A', '2B', '2C', '3A', '3B'],
  '7 Seater': ['1A', '2A', '2B', '2C', '3A', '3B'],
};

const api = axios.create({ baseURL: '/api', headers: { 'Content-Type': 'application/json' } });

export const DriverPortalPage: React.FC = () => {
  const [token, setToken] = useState<string>(() => localStorage.getItem('fp_driver_token') || '');
  const [user, setUser] = useState<any>(() => {
    try { return JSON.parse(localStorage.getItem('fp_driver_user') || 'null'); } catch { return null; }
  });
  const [mobile, setMobile] = useState('+15550000002');
  const [password, setPassword] = useState('Driver@1234');
  const [err, setErr] = useState('');

  const [pickup, setPickup] = useState('');
  const [dest, setDest] = useState('');
  const [middleStops, setMiddleStops] = useState<Array<{ stopName: string; latitude?: number; longitude?: number }>>([]);
  const [homeAddress, setHomeAddress] = useState<string | null>(null);
  const [officeAddress, setOfficeAddress] = useState<string | null>(null);
  const [destCoords, setDestCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [activeField, setActiveField] = useState<'pickup' | 'dest' | number | null>(null);
  const [suggestions, setSuggestions] = useState<Array<{ placeId: string; displayName: string; latitude: number; longitude: number; distanceKm?: number }>>([]);
  const searchTimerRef = useRef<number | null>(null);
  const lastCoordsRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const [rideActive, setRideActive] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('Waiting');
  const [bookings, setBookings] = useState<any[]>([]);
  const [switches, setSwitches] = useState<any[]>([]);
  const [stops, setStops] = useState<any[]>([]);
  const [carType, setCarType] = useState('Sedan');
  const [occupiedSeats, setOccupiedSeats] = useState<string[]>([]);
  const [driverTab, setDriverTab] = useState<'ACTIVE' | 'SCHEDULED' | 'HISTORY' | 'PROFILE'>(
    () => (localStorage.getItem('fp_driver_tab') as 'ACTIVE' | 'SCHEDULED' | 'HISTORY' | 'PROFILE') || 'ACTIVE'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [rideHistory, setRideHistory] = useState<any[]>([]);
  const [editingProf, setEditingProf] = useState(false);
  const [profForm, setProfForm] = useState({ fullName: '', email: '', homeAddress: '', officeAddress: '', licenseNumber: '', aadharNumber: '', panNumber: '', rcNumber: '', kycDocUrl: '', kycDocs: {} as Record<string, any>, kycStatus: 'PENDING', kycNotes: '', regNo: '', model: '', colour: '', carType: 'Sedan' });
  const [profMsg, setProfMsg] = useState('');
  const [myComplaints, setMyComplaints] = useState<any[]>([]);
  const [compForm, setCompForm] = useState({ category: 'Vehicle Condition', subject: '', description: '' });
  const [compMsg, setCompMsg] = useState('');
  const [scheduledRides, setScheduledRides] = useState<any[]>([]);
  const [reschedReqs, setReschedReqs] = useState<any[]>([]);
  const [previewSched, setPreviewSched] = useState<any | null>(null);
  const previewMapBoxRef = useRef<HTMLDivElement>(null);
  const previewMapRef = useRef<any>(null);
  const [selectedCalDate, setSelectedCalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [showAllSched, setShowAllSched] = useState(true);
  const [schedForm, setSchedForm] = useState({ pickupAddress: '', destinationAddress: '', date: new Date().toISOString().slice(0, 10), time: '09:00', notes: '' });
  const [reschedId, setReschedId] = useState<string | null>(null);
  const [reschedForm, setReschedForm] = useState({ date: new Date().toISOString().slice(0, 10), time: '09:00' });
  const [otpInput, setOtpInput] = useState<Record<string, string>>({});
  const [otpMsg, setOtpMsg] = useState<Record<string, string>>({});

  const watchRef = useRef<number | null>(null);
  const sockRef = useRef<Socket | null>(null);

  const loadDriverState = async (tok = token, u = user) => {
    if (!tok || !u) return;
    const headers = { Authorization: `Bearer ${tok}` };
    try {
      const [dRes, bRes, hRes, cRes, srRes, rrRes] = await Promise.all([
        api.get(`/drivers/${u.id}`, { headers }),
        api.get('/rides/active/bookings', { headers }),
        api.get('/rides/history', { headers }),
        api.get('/complaints', { headers }).catch(() => ({ data: { data: [] } })),
        api.get('/scheduled-rides', { headers }).catch(() => ({ data: { data: [] } })),
        api.get('/customer/reschedule-requests', { headers }).catch(() => ({ data: { data: [] } })),
      ]);
      const d = dRes.data?.data;
      if (d) {
        setCarType(d.carType || 'Sedan');
        setOccupiedSeats(Array.isArray(d.occupiedSeats) ? d.occupiedSeats : []);
        setHomeAddress(d.homeAddress || null);
        setOfficeAddress(d.officeAddress || null);
        setRideActive(d.rideStatus === 'RIDE_STARTED');
        if (d.pickupAddress) setPickup(d.pickupAddress);
        if (d.destinationAddress) setDest(d.destinationAddress);
        setProfForm({
          fullName: d.fullName || '',
          email: d.email || '',
          homeAddress: d.homeAddress || '',
          officeAddress: d.officeAddress || '',
          licenseNumber: d.licenseNumber || '',
          aadharNumber: d.aadharNumber || '',
          panNumber: d.panNumber || '',
          rcNumber: d.rcNumber || '',
          kycDocUrl: d.kycDocUrl || '',
          kycDocs: d.kycDocs || {},
          kycStatus: d.kycStatus || 'PENDING',
          kycNotes: d.kycNotes || '',
          regNo: d.vehicleRegistration || '',
          model: d.vehicleModel || '',
          colour: d.vehicleColour || '',
          carType: d.carType || 'Sedan',
        });
      }
      setStops(bRes.data?.data?.stops || []);
      setBookings(bRes.data?.data?.bookings || []);
      setSwitches(bRes.data?.data?.switchRequests || []);
      setRideHistory(hRes.data?.data || []);
      setMyComplaints(cRes.data?.data || []);
      setScheduledRides(srRes.data?.data || []);
      setReschedReqs(rrRes.data?.data || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!token || !user) return;
    loadDriverState(token, user);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastCoordsRef.current = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setGpsStatus(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
    const s = io('/', { auth: { token } });
    sockRef.current = s;
    const flushOfflineGps = async () => {
      try {
        const raw = localStorage.getItem('fp_offline_gps_queue');
        if (!raw) return;
        const pts = JSON.parse(raw);
        if (Array.isArray(pts) && pts.length > 0) {
          await api.post(`/drivers/${user.id}/location`, { locations: pts }, { headers: { Authorization: `Bearer ${token}` } });
          localStorage.removeItem('fp_offline_gps_queue');
        }
      } catch {
        // retry when online
      }
    };
    s.on('connect', flushOfflineGps);
    window.addEventListener('online', flushOfflineGps);
    return () => {
      s.disconnect();
      window.removeEventListener('online', flushOfflineGps);
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    };
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await api.post('/auth/login', { mobileNumber: mobile.trim(), password, role: 'DRIVER' });
      const { token: t, user: u } = res.data.data;
      localStorage.setItem('fp_driver_token', t);
      localStorage.setItem('fp_driver_user', JSON.stringify(u));
      setUser(u);
      setToken(t);
    } catch (e2: any) {
      setErr(e2?.response?.data?.message || 'Login failed');
    }
  };

  const searchPlaces = (field: 'pickup' | 'dest' | number, q: string) => {
    setActiveField(field);
    if (field === 'pickup') setPickup(q);
    else if (field === 'dest') { setDest(q); setDestCoords(null); }
    else {
      setMiddleStops((prev) => prev.map((s, idx) => (idx === field ? { ...s, stopName: q } : s)));
    }
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    if (q.trim().length < 2) { setSuggestions([]); return; }
    searchTimerRef.current = window.setTimeout(async () => {
      try {
        const params: any = { q: q.trim() };
        if (lastCoordsRef.current) {
          params.lat = lastCoordsRef.current.latitude;
          params.lon = lastCoordsRef.current.longitude;
        }
        const res = await api.get('/places/search', { params, headers: { Authorization: `Bearer ${token}` } });
        setSuggestions(res.data?.data || []);
      } catch {
        setSuggestions([]);
      }
    }, 220);
  };

  const selectSuggestion = (item: { displayName: string; latitude: number; longitude: number }) => {
    if (activeField === 'pickup') setPickup(item.displayName);
    else if (activeField === 'dest') {
      setDest(item.displayName);
      setDestCoords({ lat: item.latitude, lng: item.longitude });
    } else if (typeof activeField === 'number') {
      setMiddleStops((prev) =>
        prev.map((s, idx) =>
          idx === activeField ? { stopName: item.displayName, latitude: item.latitude, longitude: item.longitude } : s
        )
      );
    }
    setSuggestions([]);
  };

  const useMyLocation = () => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        lastCoordsRef.current = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setGpsStatus(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
          const j = await r.json();
          setPickup(j.display_name || `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
        } catch {
          setPickup(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
        }
        setSuggestions([]);
      },
      () => setErr('Allow location access to fetch current GPS.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const startRide = () => {
    setErr('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const pt = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy || 10,
          capturedAt: new Date(pos.timestamp).toISOString(),
        };
        setGpsStatus(`${pt.latitude.toFixed(4)}, ${pt.longitude.toFixed(4)}`);
        const parsedStops = middleStops.filter((s) => s.stopName.trim());
        try {
          await api.post(
            '/rides/start',
            {
              ...pt,
              pickupAddress: pickup.trim() || 'Current GPS Location',
              destinationAddress: dest.trim() || undefined,
              destinationLatitude: destCoords?.lat,
              destinationLongitude: destCoords?.lng,
              stops: parsedStops,
            },
            { headers: { Authorization: `Bearer ${token}` } }
          );
          setRideActive(true);
          toast('Ride started! Live GPS tracking active');
          loadDriverState();
          watchRef.current = navigator.geolocation.watchPosition((p) => {
            const np = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy || 10, capturedAt: new Date(p.timestamp).toISOString() };
            lastCoordsRef.current = { latitude: np.latitude, longitude: np.longitude };
            localStorage.setItem('fp_last_driver_gps', JSON.stringify(np));
            setGpsStatus(`${np.latitude.toFixed(4)}, ${np.longitude.toFixed(4)}`);
            if (navigator.onLine && sockRef.current?.connected) {
              sockRef.current.emit('driver:location:update', np);
            } else {
              try {
                const q = JSON.parse(localStorage.getItem('fp_offline_gps_queue') || '[]');
                q.push(np);
                localStorage.setItem('fp_offline_gps_queue', JSON.stringify(q.slice(-100)));
              } catch {}
            }
          });
        } catch (e2: any) {
          setErr(e2?.response?.data?.message || 'Unable to start ride');
        }
      },
      () => setErr('Please allow GPS location access in browser settings.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const endRide = async () => {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    await api.post('/rides/end', {}, { headers: { Authorization: `Bearer ${token}` } });
    setRideActive(false);
    toast('Ride ended & saved to history');
    loadDriverState();
  };

  const toggleSeat = async (sid: string) => {
    const next = occupiedSeats.includes(sid) ? occupiedSeats.filter((x) => x !== sid) : [...occupiedSeats, sid];
    setOccupiedSeats(next);
    await api.patch(`/drivers/${user.id}`, { occupiedSeats: next }, { headers: { Authorization: `Bearer ${token}` } });
    toast(`Seat ${sid} updated`);
  };

  const resolveSwitch = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    await api.patch(`/rides/seat-switch/${id}`, { decision }, { headers: { Authorization: `Bearer ${token}` } });
    toast(`Seat switch ${decision.toLowerCase()}`);
    loadDriverState();
  };

  const verifyOtp = async (bookingId: string) => {
    setOtpMsg((p) => ({ ...p, [bookingId]: '' }));
    try {
      await api.post(`/rides/bookings/${bookingId}/verify-otp`, { otp: (otpInput[bookingId] || '').trim() }, { headers: { Authorization: `Bearer ${token}` } });
      loadDriverState();
    } catch (e2: any) {
      setOtpMsg((p) => ({ ...p, [bookingId]: e2?.response?.data?.message || 'Invalid OTP' }));
    }
  };

  const saveDriverProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfMsg('');
    const payload: any = {
      fullName: profForm.fullName.trim(),
      email: profForm.email.trim() || null,
      homeAddress: profForm.homeAddress.trim() || null,
      officeAddress: profForm.officeAddress.trim() || null,
      licenseNumber: profForm.licenseNumber.trim() || null,
      aadharNumber: profForm.aadharNumber.trim() || null,
      panNumber: profForm.panNumber.trim() || null,
      rcNumber: profForm.rcNumber.trim() || null,
      kycDocUrl: profForm.kycDocUrl || null,
    };
    if (profForm.regNo.trim() && profForm.model.trim() && profForm.colour.trim()) {
      payload.vehicle = {
        registrationNumber: profForm.regNo.trim(),
        model: profForm.model.trim(),
        colour: profForm.colour.trim(),
        carType: profForm.carType,
        totalSeats: profForm.carType === 'SUV' || profForm.carType === '7 Seater' ? 6 : 4,
      };
    }
    await api.patch(`/drivers/${user.id}`, payload, { headers: { Authorization: `Bearer ${token}` } });
    setEditingProf(false);
    setProfMsg('Profile updated!');
    toast('Profile & KYC updated!');
    loadDriverState();
  };

  const submitDriverComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompMsg('');
    if (!compForm.subject.trim() || !compForm.description.trim()) return;
    await api.post('/complaints', compForm, { headers: { Authorization: `Bearer ${token}` } });
    setCompForm({ category: 'Vehicle Condition', subject: '', description: '' });
    setCompMsg('Complaint submitted to Admin!');
    toast('Complaint submitted to Admin!');
    loadDriverState();
  };

  const createDriverSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedForm.pickupAddress.trim() || !schedForm.destinationAddress.trim() || !schedForm.date || !schedForm.time) return;
    await api.post('/scheduled-rides', {
      pickupAddress: schedForm.pickupAddress.trim(),
      destinationAddress: schedForm.destinationAddress.trim(),
      scheduledAt: `${schedForm.date}T${schedForm.time}`,
      notes: schedForm.notes.trim() || undefined,
    }, { headers: { Authorization: `Bearer ${token}` } });
    setSchedForm((p) => ({ ...p, pickupAddress: '', destinationAddress: '', notes: '' }));
    toast('Ride scheduled!');
    loadDriverState();
  };

  const loadScheduledIntoRide = async (sr: any) => {
    setPickup(sr.pickupAddress || '');
    setDest(sr.destinationAddress || '');
    if (Array.isArray(sr.stops) && sr.stops.length > 0) {
      setMiddleStops(sr.stops.map((name: string) => ({ stopName: name })));
    } else {
      setMiddleStops([]);
    }
    if (sr.status === 'SCHEDULED') {
      await api.patch(`/scheduled-rides/${sr.id}`, { status: 'STARTED' }, { headers: { Authorization: `Bearer ${token}` } });
    }
    setPreviewSched(null);
    setDriverTab('ACTIVE');
    localStorage.setItem('fp_driver_tab', 'ACTIVE');
    loadDriverState();
  };

  useEffect(() => {
    if (!previewSched || !previewMapBoxRef.current || !(window as any).L) return;
    const L = (window as any).L;
    let cancelled = false;
    if (previewMapRef.current) {
      previewMapRef.current.remove();
      previewMapRef.current = null;
    }
    const map = L.map(previewMapBoxRef.current).setView([18.5204, 73.8567], 12);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }).addTo(map);
    previewMapRef.current = map;

    const geocode = async (q: string): Promise<[number, number] | null> => {
      try {
        const res = await api.get('/places/search', { params: { q }, headers: { Authorization: `Bearer ${token}` } });
        const first = (res.data?.data || [])[0];
        if (first && typeof first.latitude === 'number') return [first.latitude, first.longitude];
      } catch {}
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
        const j = await r.json();
        if (j?.[0]) return [Number(j[0].lat), Number(j[0].lon)];
      } catch {}
      return null;
    };

    (async () => {
      const names = [
        previewSched.pickupAddress,
        ...(Array.isArray(previewSched.stops) ? previewSched.stops : []),
        previewSched.destinationAddress,
      ].filter(Boolean);
      const pts: Array<{ name: string; coords: [number, number] }> = [];
      for (const nm of names) {
        const c = await geocode(nm);
        if (c) {
          const prev = pts[pts.length - 1];
          if (!prev || Math.abs(prev.coords[0] - c[0]) > 0.0005 || Math.abs(prev.coords[1] - c[1]) > 0.0005) {
            pts.push({ name: nm, coords: c });
          }
        }
      }
      if (cancelled || pts.length === 0) return;
      pts.forEach((pt, idx) => {
        const isStart = idx === 0;
        const isEnd = idx === pts.length - 1;
        const badgeText = isStart ? 'A' : isEnd ? 'B' : `S${idx}`;
        const bg = isStart ? '#16a34a' : isEnd ? '#dc2626' : '#0f172a';
        const lbl = isStart ? `Start: ${pt.name}` : isEnd ? `End: ${pt.name}` : `Stop ${idx}: ${pt.name}`;
        const icon = L.divIcon({
          className: '',
          html: `<div style="width:26px;height:26px;border-radius:13px;background:${bg};color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${badgeText}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        L.marker(pt.coords, { icon }).addTo(map).bindPopup(lbl);
      });
      if (pts.length >= 2) {
        try {
          const coordStr = pts.map((p) => `${p.coords[1]},${p.coords[0]}`).join(';');
          const osrm = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&alternatives=false&continue_straight=true`);
          const oj = await osrm.json();
          const coords = oj?.routes?.[0]?.geometry?.coordinates;
          if (Array.isArray(coords) && coords.length > 0) {
            const latlngs = coords.map((c: [number, number]) => [c[1], c[0]]);
            const poly = L.polyline(latlngs, { color: '#10b981', weight: 5 }).addTo(map);
            map.fitBounds(poly.getBounds(), { padding: [30, 30] });
            return;
          }
        } catch {}
        const poly = L.polyline(pts.map((p) => p.coords), { color: '#10b981', weight: 4, dashArray: '6,6' }).addTo(map);
        map.fitBounds(poly.getBounds(), { padding: [30, 30] });
      } else {
        map.setView(pts[0].coords, 14);
      }
    })();

    return () => {
      cancelled = true;
      if (previewMapRef.current) {
        previewMapRef.current.remove();
        previewMapRef.current = null;
      }
    };
  }, [previewSched, token]);

  if (!token) {
    return (
      <div style={st.wrap}>
        <form onSubmit={handleLogin} style={st.card}>
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <div style={st.logoBadge}>FP</div>
            <h2 style={{ margin: '10px 0 4px', fontSize: 22, fontWeight: 800 }}>Driver Sign In</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>FleetPulse Live GPS &amp; Seat Dispatch</p>
          </div>
          <label style={st.lbl}>Driver Mobile</label>
          <input style={st.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} />
          <label style={{ ...st.lbl, marginTop: 12 }}>Password</label>
          <input style={st.inp} type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="submit" style={{ ...st.btnDark, width: '100%', marginTop: 16 }}>Sign In as Driver</button>
          {err ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10, textAlign: 'center' }}>{err}</div> : null}
        </form>
      </div>
    );
  }

  const seats = SEATS_BY_TYPE[carType] || SEATS_BY_TYPE.Sedan;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <header className="fp-admin-header" style={{ background: '#0f172a' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button type="button" onClick={() => setMobileNavOpen((o) => !o)} style={{ background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', display: 'inline-flex' }} aria-label="Toggle sidebar">
            {mobileNavOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
          <strong style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            FleetPulse Driver • {profForm.fullName || user?.fullName}
          </strong>
        </div>
        <div className="fp-admin-header-actions">
          <ThemeToggle />
          <span style={{ padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: rideActive ? '#16a34a' : '#334155' }}>
            {rideActive ? 'Live Ride' : 'Idle'}
          </span>
          <button type="button" onClick={() => { localStorage.removeItem('fp_driver_token'); localStorage.removeItem('fp_driver_user'); localStorage.removeItem('fp_driver_tab'); setToken(''); }} title="Sign Out" aria-label="Sign Out" style={{ background: '#27272a', color: '#fff', border: '1px solid #3f3f46', borderRadius: 6, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <LogOut size={14} />
            <span className="fp-btn-label">Sign Out</span>
          </button>
        </div>
      </header>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div className={`fp-admin-backdrop ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />
        <aside className={`fp-admin-sidebar ${mobileNavOpen ? 'open' : ''}`}>
          <nav style={{ flex: 1, padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {([
              { id: 'ACTIVE' as const, label: 'Active Ride', icon: Navigation },
              { id: 'SCHEDULED' as const, label: `Scheduled (${scheduledRides.filter((x) => x.status === 'SCHEDULED').length})`, icon: CalendarClock },
              { id: 'HISTORY' as const, label: `Ride History (${rideHistory.length})`, icon: Clock },
              { id: 'PROFILE' as const, label: 'Profile', icon: User },
            ]).map(({ id, label, icon: Icon }) => {
              const active = driverTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setDriverTab(id);
                    localStorage.setItem('fp_driver_tab', id);
                    setMobileNavOpen(false);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid ' + (active ? 'rgba(16,185,129,0.35)' : 'transparent'),
                    background: active ? 'rgba(16,185,129,0.14)' : 'transparent',
                    color: active ? '#34d399' : '#94a3b8',
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <main style={{ flex: 1, overflowY: 'auto', minWidth: 0 }}>
          <div style={{ maxWidth: 860, margin: '0 auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {driverTab === 'PROFILE' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', color: '#fff', borderRadius: 18, padding: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, boxShadow: '0 10px 28px rgba(15,23,42,0.18)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                <div style={{ width: 58, height: 58, borderRadius: 29, flexShrink: 0, background: '#10b981', color: '#052e16', fontWeight: 900, fontSize: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid rgba(255,255,255,0.2)' }}>
                  {(profForm.fullName || 'DR').slice(0, 2).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 19, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{profForm.fullName || 'Driver'}</div>
                  <div style={{ fontSize: 13, color: '#cbd5e1', marginTop: 2 }}>{user?.mobileNumber || '—'}{profForm.email ? ` • ${profForm.email}` : ''}</div>
                  <span style={{ display: 'inline-block', marginTop: 6, padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', background: 'rgba(16,185,129,0.18)', color: '#34d399', border: '1px solid rgba(16,185,129,0.35)' }}>
                    Verified Driver • {rideHistory.length} Rides
                  </span>
                </div>
              </div>
              {!editingProf && (
                <button type="button" className="fp-profile-edit-btn" onClick={() => setEditingProf(true)} style={{ background: '#fff', color: '#0f172a', border: 'none', borderRadius: 10, padding: '10px 18px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  Edit Profile &amp; Vehicle
                </button>
              )}
            </div>

            {editingProf ? (
              <div style={st.panel}>
                <h3 style={{ margin: '0 0 12px' }}>Update Profile &amp; Vehicle</h3>
                <form onSubmit={saveDriverProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                    <div><label style={st.lbl}>Full Name</label><input style={st.inp} value={profForm.fullName} onChange={(e) => setProfForm({ ...profForm, fullName: e.target.value })} required /></div>
                    <div><label style={st.lbl}>Email (Optional)</label><input style={st.inp} type="email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} placeholder="driver@example.com" /></div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                    <div><label style={st.lbl}>Home Address</label><PlaceAutocompleteInput tokenKey="fp_driver_token" style={st.inp} value={profForm.homeAddress} onChange={(v) => setProfForm({ ...profForm, homeAddress: v })} placeholder="Home address" /></div>
                    <div><label style={st.lbl}>Office Address</label><PlaceAutocompleteInput tokenKey="fp_driver_token" style={st.inp} value={profForm.officeAddress} onChange={(v) => setProfForm({ ...profForm, officeAddress: v })} placeholder="Office address" /></div>
                    <div><label style={st.lbl}>Driving License No</label><input style={st.inp} value={profForm.licenseNumber} onChange={(e) => setProfForm({ ...profForm, licenseNumber: e.target.value })} placeholder="MH12-20200012345" /></div>
                    <div><label style={st.lbl}>Aadhaar Number</label><input style={st.inp} value={profForm.aadharNumber} onChange={(e) => setProfForm({ ...profForm, aadharNumber: e.target.value })} placeholder="1234 5678 9012" /></div>
                    <div><label style={st.lbl}>PAN Number</label><input style={st.inp} value={profForm.panNumber} onChange={(e) => setProfForm({ ...profForm, panNumber: e.target.value })} placeholder="ABCDE1234F" /></div>
                    <div><label style={st.lbl}>Vehicle RC No</label><input style={st.inp} value={profForm.rcNumber} onChange={(e) => setProfForm({ ...profForm, rcNumber: e.target.value })} placeholder="MH12AB1234" /></div>
                    <div>
                      <label style={st.lbl}>Upload KYC Document Photo</label>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ fontSize: 12 }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => setProfForm((p) => ({ ...p, kycDocUrl: String(reader.result || '') }));
                          reader.readAsDataURL(file);
                        }}
                      />
                    </div>
                    <div><label style={st.lbl}>Car Type</label><select style={st.inp} value={profForm.carType} onChange={(e) => setProfForm({ ...profForm, carType: e.target.value })}><option value="Sedan">Sedan (4 Seats)</option><option value="SUV">SUV (6 Seats)</option><option value="Hatchback">Hatchback (4 Seats)</option><option value="7 Seater">7 Seater (6 Seats)</option></select></div>
                    <div><label style={st.lbl}>Vehicle Registration</label><input style={st.inp} value={profForm.regNo} onChange={(e) => setProfForm({ ...profForm, regNo: e.target.value })} placeholder="MH-12-AB-1234" /></div>
                    <div><label style={st.lbl}>Model</label><input style={st.inp} value={profForm.model} onChange={(e) => setProfForm({ ...profForm, model: e.target.value })} placeholder="Swift Dzire" /></div>
                    <div><label style={st.lbl}>Colour</label><input style={st.inp} value={profForm.colour} onChange={(e) => setProfForm({ ...profForm, colour: e.target.value })} placeholder="White" /></div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                    <button type="submit" style={st.btnDark}>Save Changes</button>
                    <button type="button" onClick={() => setEditingProf(false)} style={st.btnLight}>Cancel</button>
                  </div>
                </form>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
                <div style={st.panel}>
                  <h4 style={{ margin: '0 0 12px', fontSize: 15, color: '#0f172a' }}>Saved Addresses</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Home Address</div>
                      <strong style={{ fontSize: 13 }}>{profForm.homeAddress || 'Not set'}</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Office Address</div>
                      <strong style={{ fontSize: 13 }}>{profForm.officeAddress || 'Not set'}</strong>
                    </div>
                  </div>
                </div>
                <div style={st.panel}>
                  <h4 style={{ margin: '0 0 12px', fontSize: 15, color: '#0f172a' }}>Assigned Vehicle</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Registration</div>
                      <strong style={{ fontSize: 13 }}>{profForm.regNo || 'Not Assigned'}</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Car Type</div>
                      <strong style={{ fontSize: 13 }}>{profForm.carType}</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Model &amp; Colour</div>
                      <strong style={{ fontSize: 13 }}>{profForm.model || '—'} ({profForm.colour || '—'})</strong>
                    </div>
                    <div style={{ background: '#f0fdf4', padding: 12, borderRadius: 10, border: '1px solid #bbf7d0' }}>
                      <div style={st.lbl}>Seats Free</div>
                      <strong style={{ fontSize: 13, color: '#15803d' }}>{Math.max(0, seats.length - occupiedSeats.length)} / {seats.length} Free</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', gridColumn: '1 / -1' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={st.lbl}>KYC Documents Verification</span>
                        <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: profForm.kycStatus === 'VERIFIED' ? '#dcfce7' : profForm.kycStatus === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: profForm.kycStatus === 'VERIFIED' ? '#15803d' : profForm.kycStatus === 'REJECTED' ? '#b91c1c' : '#92400e' }}>
                          {profForm.kycStatus}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: '#334155', display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div><strong>DL:</strong> {profForm.licenseNumber || 'Not submitted'} • <strong>RC:</strong> {profForm.rcNumber || 'Not submitted'}</div>
                        <div><strong>Aadhaar:</strong> {profForm.aadharNumber || 'Not submitted'} • <strong>PAN:</strong> {profForm.panNumber || 'Not submitted'}</div>
                        {profForm.kycNotes && <div style={{ color: '#b91c1c', marginTop: 4 }}>Admin Note: {profForm.kycNotes}</div>}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div style={st.panel}>
              <h4 style={{ margin: '0 0 10px', fontSize: 15, color: '#0f172a' }}>Upload KYC Documents</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[
                  { key: 'drivingLicense', label: 'Driving Licence' },
                  { key: 'medicalCertificate', label: 'Medical Certificate' },
                  { key: 'panCard', label: 'PAN Card' },
                  { key: 'aadharCard', label: 'Aadhaar Card' },
                  { key: 'vehicleRc', label: 'Vehicle RC' },
                  { key: 'insurance', label: 'Insurance' },
                  { key: 'profilePhoto', label: 'Profile Photo' },
                ].map((doc) => {
                  const info = (profForm.kycDocs || {})[doc.key] || {};
                  const stVal = info.status || 'PENDING';
                  return (
                    <div key={doc.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 12px', background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, minWidth: 0, flex: 1 }}>
                        <strong style={{ fontSize: 13 }}>{doc.label}</strong>
                        <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: stVal === 'VERIFIED' ? '#dcfce7' : stVal === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: stVal === 'VERIFIED' ? '#15803d' : stVal === 'REJECTED' ? '#b91c1c' : '#92400e' }}>
                          {stVal}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        {info.url && (
                          <a href={info.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700, color: '#0369a1' }}>View</a>
                        )}
                        <label style={{ ...st.btnLight, padding: '6px 12px', height: 'auto', fontSize: 12, display: 'inline-block', whiteSpace: 'nowrap' }}>
                        {info.url ? 'Re-upload' : 'Upload File'}
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          style={{ display: 'none' }}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f || !user?.id) return;
                            const fd = new FormData();
                            fd.append('docKey', doc.key);
                            fd.append('file', f);
                            await api.post(`/drivers/${user.id}/kyc-upload`, fd, {
                              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
                            });
                            toast(`${doc.label} uploaded & saved!`);
                            loadDriverState();
                          }}
                        />
                      </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={st.panel}>
              <h4 style={{ margin: '0 0 10px', fontSize: 15, color: '#0f172a' }}>Report Issue / Support Complaint</h4>
              <form onSubmit={submitDriverComplaint} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={st.lbl}>Category</label>
                    <select style={st.inp} value={compForm.category} onChange={(e) => setCompForm({ ...compForm, category: e.target.value })}>
                      <option value="Vehicle Condition">Vehicle Condition</option>
                      <option value="Route / Delay">Route / Delay</option>
                      <option value="Payment / Fare">Payment / Fare</option>
                      <option value="Passenger Issue">Passenger Issue</option>
                      <option value="Safety">Safety</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label style={st.lbl}>Subject</label>
                    <input style={st.inp} value={compForm.subject} onChange={(e) => setCompForm({ ...compForm, subject: e.target.value })} placeholder="Brief issue title" required />
                  </div>
                </div>
                <div>
                  <label style={st.lbl}>Description</label>
                  <input style={st.inp} value={compForm.description} onChange={(e) => setCompForm({ ...compForm, description: e.target.value })} placeholder="Describe the issue for Admin..." required />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button type="submit" style={st.btnDark}>Submit Complaint</button>
                </div>
              </form>
              {myComplaints.length > 0 && (
                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {myComplaints.map((c) => (
                    <div key={c.id} style={{ background: '#f8fafc', padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{c.subject} ({c.category})</strong>
                        <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: c.status === 'RESOLVED' ? '#dcfce7' : '#fef3c7', color: c.status === 'RESOLVED' ? '#15803d' : '#92400e' }}>{c.status}</span>
                      </div>
                      <div style={{ color: '#475569', marginTop: 4, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{c.description}</div>
                      {c.adminNote && <div style={{ color: '#0f766e', marginTop: 4 }}>Admin: {c.adminNote}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : driverTab === 'SCHEDULED' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={st.panel}>
              <h3 style={{ marginTop: 0 }}>Schedule a Ride ({scheduledRides.filter((x) => x.status === 'SCHEDULED').length})</h3>
              <form onSubmit={createDriverSchedule} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                <PlaceAutocompleteInput tokenKey="fp_driver_token" style={st.inp} placeholder="Pickup address" value={schedForm.pickupAddress} onChange={(v) => setSchedForm({ ...schedForm, pickupAddress: v })} required />
                <PlaceAutocompleteInput tokenKey="fp_driver_token" style={st.inp} placeholder="Destination address" value={schedForm.destinationAddress} onChange={(v) => setSchedForm({ ...schedForm, destinationAddress: v })} required />
                <DateInputDMY style={st.inp} value={schedForm.date} onChange={(val) => { setSchedForm({ ...schedForm, date: val }); setSelectedCalDate(val); }} required />
                <input type="time" style={st.inp} value={schedForm.time} onChange={(e) => setSchedForm({ ...schedForm, time: e.target.value })} required />
                <button type="submit" style={st.btnDark}>+ Schedule Ride</button>
              </form>
            </div>

            <ScheduleCalendar
              schedules={scheduledRides}
              selectedDate={selectedCalDate}
              onSelectDate={(d) => {
                setSelectedCalDate(d);
                setSchedForm((p) => ({ ...p, date: d }));
                setShowAllSched(false);
              }}
            />

            {previewSched && (
              <div style={st.panel}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 16 }}>Route Preview: {previewSched.pickupAddress} → {previewSched.destinationAddress}</h4>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                      Scheduled: {new Date(previewSched.scheduledAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      {previewSched.stops?.length > 0 ? ` • Stops: ${previewSched.stops.join(' → ')}` : ''}
                    </div>
                  </div>
                  <button type="button" onClick={() => setPreviewSched(null)} style={st.btnLight}>Close</button>
                </div>
                <div ref={previewMapBoxRef} style={{ width: '100%', height: 260, borderRadius: 12, border: '1px solid #e2e8f0', background: '#e2e8f0', marginBottom: 12 }} />
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => loadScheduledIntoRide(previewSched)} style={{ ...st.btnDark, background: '#16a34a' }}>
                    Confirm &amp; Start Ride
                  </button>
                </div>
              </div>
            )}

            <div style={st.panel}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <h4 style={{ margin: 0 }}>{showAllSched ? 'All Scheduled Rides' : `Rides on ${selectedCalDate}`}</h4>
                {!showAllSched && (
                  <button type="button" onClick={() => setShowAllSched(true)} style={st.btnLight}>Show All</button>
                )}
              </div>
              {(() => {
                const list = showAllSched ? scheduledRides : scheduledRides.filter((sr) => String(sr.scheduledAt || '').slice(0, 10) === selectedCalDate);
                if (list.length === 0) return <div style={{ fontSize: 13, color: '#64748b' }}>No scheduled rides {showAllSched ? 'assigned yet' : `on ${selectedCalDate}`}.</div>;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {list.map((sr) => (
                      <div key={sr.id} style={{ padding: 10, background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ fontSize: 13 }}>
                            <strong>{sr.pickupAddress} → {sr.destinationAddress}</strong>
                            <div style={{ fontSize: 12, color: '#64748b' }}>{new Date(sr.scheduledAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} • {sr.status}{sr.notes ? ` • ${sr.notes}` : ''}</div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {sr.status !== 'CANCELLED' && (
                              <button type="button" onClick={() => setPreviewSched(sr)} style={{ ...st.btnLight, background: '#0f172a', color: '#fff', border: 'none' }}>Load Route</button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const dtStr = String(sr.scheduledAt || '');
                                setReschedId(sr.id);
                                setReschedForm({
                                  date: dtStr.slice(0, 10) || new Date().toISOString().slice(0, 10),
                                  time: dtStr.slice(11, 16) || '09:00',
                                });
                              }}
                              style={st.btnLight}
                            >
                              Reschedule
                            </button>
                            {sr.status === 'SCHEDULED' && (
                              <button type="button" onClick={async () => { await api.patch(`/scheduled-rides/${sr.id}`, { status: 'CANCELLED' }, { headers: { Authorization: `Bearer ${token}` } }); loadDriverState(); }} style={st.btnLight}>Cancel</button>
                            )}
                          </div>
                        </div>
                        {reschedId === sr.id && (
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', paddingTop: 8, borderTop: '1px solid #e2e8f0' }}>
                            <div style={{ width: 150 }}>
                              <DateInputDMY style={st.inp} value={reschedForm.date} onChange={(val) => setReschedForm((p) => ({ ...p, date: val }))} />
                            </div>
                            <input type="time" style={{ ...st.inp, width: 120 }} value={reschedForm.time} onChange={(e) => setReschedForm((p) => ({ ...p, time: e.target.value }))} />
                            <button
                              type="button"
                              style={st.btnDark}
                              onClick={async () => {
                                await api.patch(`/scheduled-rides/${sr.id}`, { scheduledAt: `${reschedForm.date}T${reschedForm.time}`, status: 'SCHEDULED' }, { headers: { Authorization: `Bearer ${token}` } });
                                setReschedId(null);
                                loadDriverState();
                              }}
                            >
                              Save New Time
                            </button>
                            <button type="button" style={st.btnLight} onClick={() => setReschedId(null)}>Close</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {reschedReqs.length > 0 && (
              <div style={st.panel}>
                <h4 style={{ margin: '0 0 10px' }}>Passenger Reschedule Requests ({reschedReqs.filter((r) => r.status === 'PENDING').length} pending)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {reschedReqs.map((rr) => (
                    <div key={rr.id} style={{ padding: 10, borderRadius: 8, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ fontSize: 13 }}>
                        <strong>{rr.customerName}</strong> ({rr.customerMobile}) → <strong>{rr.pickupTime}{rr.dropTime ? ` / Drop ${rr.dropTime}` : ''}</strong>
                        {rr.effectiveDate ? ` from ${new Date(rr.effectiveDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''} • {rr.reason}
                      </div>
                      {rr.status === 'PENDING' ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" style={{ ...st.btnLight, background: '#16a34a', color: '#fff', border: 'none' }} onClick={async () => { await api.patch(`/reschedule-requests/${rr.id}`, { decision: 'APPROVED' }, { headers: { Authorization: `Bearer ${token}` } }); toast('Reschedule approved!'); loadDriverState(); }}>Approve</button>
                          <button type="button" style={{ ...st.btnLight, background: '#dc2626', color: '#fff', border: 'none' }} onClick={async () => { await api.patch(`/reschedule-requests/${rr.id}`, { decision: 'REJECTED' }, { headers: { Authorization: `Bearer ${token}` } }); toast('Reschedule rejected', 'info'); loadDriverState(); }}>Reject</button>
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, fontWeight: 700, color: rr.status === 'APPROVED' ? '#16a34a' : '#dc2626' }}>{rr.status}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : driverTab === 'HISTORY' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18 }}>Ride History ({rideHistory.length})</h3>
                <div style={{ fontSize: 12, color: '#64748b' }}>Your completed and active trips</div>
              </div>
              <button type="button" onClick={() => loadDriverState()} style={st.btnLight}>Refresh</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div style={st.panel}>
                <div style={st.lbl}>Completed Rides</div>
                <strong style={{ fontSize: 20 }}>{rideHistory.filter((r) => r.status === 'RIDE_ENDED').length}</strong>
              </div>
              <div style={st.panel}>
                <div style={st.lbl}>Active Fare / Seat</div>
                <strong style={{ fontSize: 20, color: '#16a34a' }}>₹{bookings.filter((b) => b.status !== 'NOT_COMING').reduce((acc, b) => acc + Number(b.fareAmount || 250), 0)}</strong>
              </div>
            </div>
            {rideHistory.length === 0 ? (
              <div style={st.panel}>No rides recorded yet.</div>
            ) : (
              rideHistory.map((r) => {
                const isLive = r.status === 'RIDE_STARTED';
                return (
                  <div key={r.id} style={st.panel}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>
                        {new Date(r.startTime).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} • {new Date(r.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        {r.endTime ? ` – ${new Date(r.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                      </span>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: isLive ? '#dcfce7' : '#e0f2fe', color: isLive ? '#15803d' : '#0369a1' }}>
                        {isLive ? 'Active Ride' : 'Completed'}
                      </span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
                      {r.pickupAddress || 'GPS Start'}
                    </div>
                    {r.destinationAddress && (
                      <div style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>
                        → {r.destinationAddress}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <>
        <div style={st.panel}>
          <h3 style={{ marginTop: 0 }}>Ride Dispatch (GPS: {gpsStatus})</h3>
          {!rideActive ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input style={{ ...st.inp, flex: 1 }} placeholder="From (type location or click GPS)" value={pickup} onFocus={() => setActiveField('pickup')} onChange={(e) => searchPlaces('pickup', e.target.value)} />
                <button type="button" onClick={useMyLocation} title="Use My Current Location" style={{ ...st.btnLight, height: 42, padding: '0 14px' }}>⌖ GPS</button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {homeAddress && <button type="button" onClick={() => setPickup(homeAddress)} style={st.chip}>From: Home</button>}
                {officeAddress && <button type="button" onClick={() => setPickup(officeAddress)} style={st.chip}>From: Office</button>}
                <button type="button" onClick={() => { const t = pickup; setPickup(dest); setDest(t); }} style={st.chip}>Swap ⇅</button>
                {homeAddress && <button type="button" onClick={() => setDest(homeAddress)} style={st.chip}>To: Home</button>}
                {officeAddress && <button type="button" onClick={() => setDest(officeAddress)} style={st.chip}>To: Office</button>}
              </div>
              <input style={st.inp} placeholder="To (type destination e.g. Pune, Kharadi)" value={dest} onFocus={() => setActiveField('dest')} onChange={(e) => searchPlaces('dest', e.target.value)} />
              {middleStops.map((stItem, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    style={{ ...st.inp, flex: 1 }}
                    placeholder={`Stop ${idx + 2} (search location)`}
                    value={stItem.stopName}
                    onFocus={() => setActiveField(idx)}
                    onChange={(e) => searchPlaces(idx, e.target.value)}
                  />
                  <button type="button" onClick={() => setMiddleStops((p) => p.filter((_, i) => i !== idx))} style={{ ...st.btnLight, height: 42 }}>✕</button>
                </div>
              ))}
              {suggestions.length > 0 && (
                <div style={st.suggBox}>
                  {suggestions.slice(0, 8).map((item) => (
                    <button key={item.placeId} type="button" onClick={() => selectSuggestion(item)} style={st.suggItem}>
                      {item.displayName}{item.distanceKm != null ? ` (${item.distanceKm} km)` : ''}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => setMiddleStops((p) => [...p, { stopName: '' }])} style={{ ...st.btnLight, height: 38, alignSelf: 'flex-start' }}>
                + Add Stop
              </button>
              <button type="button" onClick={startRide} style={st.btnDark}>START RIDE</button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div><strong>Route:</strong> {pickup || 'GPS'} → {dest || 'Destination'}</div>
              {stops.length > 0 && <div style={{ fontSize: 13, color: '#475569' }}>{stops.map((s) => `${s.stopOrder}. ${s.stopName}`).join(' → ')}</div>}
              <button type="button" onClick={endRide} style={{ ...st.btnDark, background: '#dc2626' }}>END RIDE</button>
            </div>
          )}
          {err ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{err}</div> : null}
        </div>

        <div style={st.panel}>
          <h3 style={{ marginTop: 0 }}>Seat Availability ({carType} • {Math.max(0, seats.length - occupiedSeats.length)}/{seats.length} Free)</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {seats.map((sid) => {
              const taken = occupiedSeats.includes(sid);
              return (
                <button key={sid} type="button" onClick={() => toggleSeat(sid)} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid #cbd5e1', background: taken ? '#5b21b6' : '#fff', color: taken ? '#fff' : '#0f172a', fontWeight: 700, cursor: 'pointer' }}>
                  {sid} ({taken ? 'Taken' : 'Open'})
                </button>
              );
            })}
          </div>
        </div>

        <div style={st.panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ marginTop: 0 }}>Passenger Bookings &amp; Seat Switches</h3>
            <button type="button" onClick={() => loadDriverState()} style={st.btnLight}>Refresh</button>
          </div>
          {bookings.map((b) => (
            <div key={b.id} style={{ padding: '10px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>{b.customerName}</strong> • Seat {b.seatNumber} ({b.pickupStop} → {b.dropStop}) • <strong>{b.status}</strong> <span style={{ fontSize: 12, color: '#64748b' }}>• {b.paymentMethod || 'UPI'} (₹{b.fareAmount || 250})</span>
                {b.rescheduledTime && (
                  <span style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: 'rgba(245,158,11,0.16)', color: '#d97706' }}>
                    Rescheduled → {b.rescheduledTime}{b.delayReason ? ` (${b.delayReason})` : ''}
                  </span>
                )}
                {otpMsg[b.id] ? <div style={{ color: '#dc2626', fontSize: 11 }}>{otpMsg[b.id]}</div> : null}
              </div>
              {b.otpVerified ? (
                <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: '#dcfce7', color: '#15803d' }}>OTP Verified ✓</span>
              ) : (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    style={{ ...st.inp, width: 96, height: 32, fontSize: 12 }}
                    placeholder="4-digit OTP"
                    value={otpInput[b.id] || ''}
                    onChange={(e) => setOtpInput((p) => ({ ...p, [b.id]: e.target.value }))}
                  />
                  <button type="button" onClick={() => verifyOtp(b.id)} style={{ ...st.btnLight, height: 32 }}>Verify OTP</button>
                </div>
              )}
            </div>
          ))}
          {switches.filter((sw) => sw.status === 'PENDING').map((sw) => (
            <div key={sw.id} style={{ marginTop: 8, padding: 10, background: '#f8fafc', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 13 }}>
                <strong>{sw.customerName}</strong>{sw.targetCustomerName ? ` ↔ ${sw.targetCustomerName}` : ''}: {sw.fromSeat} → {sw.toSeat} (&ldquo;{sw.reason}&rdquo;)
                {sw.targetCustomerName && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: '#6366f1' }}>(Sent to {sw.targetCustomerName})</span>}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" onClick={() => resolveSwitch(sw.id, 'APPROVED')} style={{ ...st.btnLight, background: '#16a34a', color: '#fff', border: 'none' }}>Approve</button>
                <button type="button" onClick={() => resolveSwitch(sw.id, 'REJECTED')} style={{ ...st.btnLight, background: '#dc2626', color: '#fff', border: 'none' }}>Reject</button>
              </div>
            </div>
          ))}
          {switches.filter((sw) => sw.status !== 'PENDING').slice(0, 5).map((sw) => (
            <div key={sw.id} style={{ marginTop: 6, padding: '8px 10px', background: '#f8fafc', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <span><strong>{sw.customerName}</strong>{sw.targetCustomerName ? ` ↔ ${sw.targetCustomerName}` : ''}: {sw.fromSeat} → {sw.toSeat}</span>
              <span style={{ fontWeight: 700, color: sw.status === 'APPROVED' ? '#16a34a' : '#dc2626' }}>{sw.status}{sw.resolvedBy ? ` (${sw.resolvedBy})` : ''}</span>
            </div>
          ))}
        </div>
          </>
        )}
          </div>
        </main>
      </div>
    </div>
  );
};

const st: Record<string, React.CSSProperties> = {
  wrap: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)', padding: 20, fontFamily: 'system-ui, sans-serif' },
  card: { width: '100%', maxWidth: 420, background: '#fff', borderRadius: 20, padding: 28, boxShadow: '0 20px 50px rgba(0,0,0,0.28)' },
  logoBadge: { width: 44, height: 44, borderRadius: 12, background: '#10b981', color: '#052e16', fontWeight: 900, fontSize: 16, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  panel: { background: '#fff', borderRadius: 14, padding: 18, border: '1px solid #e2e8f0' },
  lbl: { display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: 5 },
  inp: { width: '100%', height: 42, padding: '0 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 14, background: '#f8fafc', boxSizing: 'border-box' },
  btnDark: { height: 44, padding: '0 18px', borderRadius: 10, border: 'none', background: '#0f172a', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' },
  btnLight: { height: 34, padding: '0 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 700, fontSize: 12, cursor: 'pointer' },
  chip: { padding: '5px 10px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 11, fontWeight: 700, cursor: 'pointer', color: '#0f172a' },
  suggBox: { maxHeight: 190, overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 10, background: '#fff', display: 'flex', flexDirection: 'column' },
  suggItem: { textAlign: 'left', padding: '10px 12px', border: 'none', borderBottom: '1px solid #f1f5f9', background: '#fff', cursor: 'pointer', fontSize: 13, color: '#0f172a' },
};
