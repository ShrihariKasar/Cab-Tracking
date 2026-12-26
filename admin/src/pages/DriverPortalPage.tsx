import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { History, Menu, Navigation, User, X } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { PlaceAutocompleteInput } from '../components/PlaceAutocompleteInput';
import { RouteStopsMap, RouteMapStop } from '../components/RouteStopsMap';
import { VRCallButton } from '../components/VRCallButton';
import { ThemeToggle, toast } from '../components/AppControls';

const api = axios.create({ baseURL: '/api' });

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const DriverPortalPage: React.FC = () => {
  const [token, setToken] = useState(() => localStorage.getItem('fp_driver_token') || '');
  const [user, setUser] = useState<any>(() => {
    try {
      return JSON.parse(localStorage.getItem('fp_driver_user') || 'null');
    } catch {
      return null;
    }
  });
  const [mobile, setMobile] = useState('+15550000002');
  const [password, setPassword] = useState('Driver@1234');
  const [authErr, setAuthErr] = useState('');

  const [driverTab, setDriverTab] = useState<'ASSIGNED' | 'HISTORY' | 'PROFILE'>(
    () => {
      const saved = localStorage.getItem('fp_driver_tab');
      return saved === 'HISTORY' || saved === 'PROFILE' ? saved : 'ASSIGNED';
    }
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [driverInfo, setDriverInfo] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [carStops, setCarStops] = useState<any[]>([]);
  const [filledSeats, setFilledSeats] = useState(0);
  const [totalSeats, setTotalSeats] = useState(4);
  const [history, setHistory] = useState<any[]>([]);
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [editingProf, setEditingProf] = useState(false);
  const [profForm, setProfForm] = useState({ fullName: '', email: '', homeAddress: '', officeAddress: '' });

  const watchRef = useRef<number | null>(null);
  const sockRef = useRef<Socket | null>(null);

  const loadDriverData = async (tok = token, u = user) => {
    if (!tok || !u) return;
    const headers = { Authorization: `Bearer ${tok}` };
    try {
      const [dispRes, drvRes] = await Promise.all([
        api.get('/dispatch/requests', { headers }),
        api.get(`/drivers/${u.id}`, { headers }),
      ]);
      const dd = dispRes.data?.data || {};
      setDriverInfo(dd.driver || null);
      setRequests(dd.requests || []);
      setCarStops(dd.carStops || []);
      setFilledSeats(dd.filledSeats || 0);
      setTotalSeats(dd.totalSeats || 4);
      setHistory(dd.history || []);
      if (dd.driver?.latitude != null && dd.driver?.longitude != null) {
        setGpsCoords({ lat: Number(dd.driver.latitude), lng: Number(dd.driver.longitude) });
      }
      const d = drvRes.data?.data;
      if (d) {
        setProfForm({
          fullName: d.fullName || '',
          email: d.email || '',
          homeAddress: d.homeAddress || '',
          officeAddress: d.officeAddress || '',
        });
      }
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    if (!token || !user) return;
    loadDriverData(token, user);
    const s = io('/', { auth: { token } });
    sockRef.current = s;
    const id = setInterval(() => loadDriverData(token, user), 5000);
    return () => {
      clearInterval(id);
      s.disconnect();
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    };
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    try {
      const res = await api.post('/auth/login', { mobileNumber: mobile.trim(), password, role: 'DRIVER' });
      const { token: t, user: u } = res.data.data;
      localStorage.setItem('fp_driver_token', t);
      localStorage.setItem('fp_driver_user', JSON.stringify(u));
      setUser(u);
      setToken(t);
    } catch (err: any) {
      setAuthErr(err?.response?.data?.message || 'Driver login failed');
    }
  };

  const toggleLiveGps = () => {
    if (gpsActive) {
      if (watchRef.current !== null) {
        navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
      }
      setGpsActive(false);
      toast('Live GPS stopped', 'info');
      return;
    }
    if (!navigator.geolocation) {
      toast('Geolocation not supported', 'error');
      return;
    }
    setGpsActive(true);
    toast('Live GPS sharing started!');
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pt = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy || 10,
          capturedAt: new Date(pos.timestamp).toISOString(),
        };
        setGpsCoords({ lat: pt.latitude, lng: pt.longitude });
        if (sockRef.current?.connected) {
          sockRef.current.emit('driver:location:update', pt);
        }
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const updateReqStatus = async (id: string, status: 'IN_PROGRESS' | 'COMPLETED') => {
    try {
      await api.patch(`/dispatch/requests/${id}/status`, { status }, { headers: { Authorization: `Bearer ${token}` } });
      toast(status === 'IN_PROGRESS' ? 'Trip started!' : 'Trip completed & seat freed!');
      loadDriverData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to update status', 'error');
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.patch(
        `/drivers/${user.id}`,
        {
          fullName: profForm.fullName.trim(),
          email: profForm.email.trim() || null,
          homeAddress: profForm.homeAddress.trim() || null,
          officeAddress: profForm.officeAddress.trim() || null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setEditingProf(false);
      toast('Profile updated!');
      loadDriverData();
    } catch {
      toast('Failed to update profile', 'error');
    }
  };

  const logout = () => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    localStorage.removeItem('fp_driver_token');
    localStorage.removeItem('fp_driver_user');
    localStorage.removeItem('fp_driver_tab');
    setToken('');
    setUser(null);
  };

  if (!token) {
    return (
      <div style={st.wrap}>
        <div style={st.card}>
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={st.logoBadge}>FP</div>
            <h2 style={{ margin: '10px 0 4px', fontSize: 22, fontWeight: 800, color: '#0f172a' }}>Driver Sign In</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>FleetPulse Assigned Rides &amp; Stop Map</p>
          </div>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div><label style={st.lbl}>Driver Mobile</label><input style={st.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} /></div>
            <div><label style={st.lbl}>Password</label><input style={st.inp} type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <button type="submit" style={{ ...st.btnDark, width: '100%' }}>Sign In as Driver</button>
          </form>
          {authErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10, textAlign: 'center', fontWeight: 600 }}>{authErr}</div> : null}
        </div>
      </div>
    );
  }

  const mapStops: RouteMapStop[] = [
    ...carStops.map((cs) => ({
      label: cs.label,
      kind: cs.kind as 'PICKUP' | 'DROP',
      lat: cs.lat,
      lng: cs.lng,
      sublabel: `${cs.customerName} (${(cs.seats || []).join(', ')})`,
    })),
    ...(gpsCoords ? [{ label: `${driverInfo?.fullName || 'Driver'} (Live)`, kind: 'DRIVER' as const, lat: gpsCoords.lat, lng: gpsCoords.lng }] : []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <header className="fp-admin-header" style={{ background: '#0f172a', color: '#fff', padding: '0 16px', height: 54, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button type="button" className="fp-menu-btn" onClick={() => setMobileNavOpen((v) => !v)} style={st.menuBtn} aria-label="Menu">
            {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>FleetPulse Driver • {user?.fullName}</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ThemeToggle />
          <button type="button" onClick={toggleLiveGps} style={{ ...st.btnOutlineDark, background: gpsActive ? '#16a34a' : '#1e293b', borderColor: gpsActive ? '#16a34a' : '#334155' }}>
            {gpsActive ? 'GPS Live' : 'Share GPS'}
          </button>
          <button type="button" onClick={logout} style={st.btnOutlineDark}>Sign Out</button>
        </div>
      </header>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div className={`fp-admin-backdrop ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />
        <aside className={`fp-admin-sidebar ${mobileNavOpen ? 'open' : ''}`} style={st.sidebar}>
          <div style={st.sbNav}>
            {([
              { id: 'ASSIGNED' as const, label: `Assigned Rides (${requests.length})`, icon: Navigation },
              { id: 'HISTORY' as const, label: `History (${history.length})`, icon: History },
              { id: 'PROFILE' as const, label: 'Profile', icon: User },
            ]).map((t) => {
              const Icon = t.icon;
              const active = driverTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setDriverTab(t.id);
                    localStorage.setItem('fp_driver_tab', t.id);
                    setMobileNavOpen(false);
                  }}
                  style={{ ...st.sbItem, ...(active ? st.sbItemActive : {}) }}
                >
                  <Icon size={17} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </aside>

        <main style={{ flex: 1, overflowY: 'auto', minWidth: 0 }}>
          <div style={{ maxWidth: 960, margin: '0 auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {driverTab === 'PROFILE' ? (
              <div style={st.panel}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div>
                    <h3 style={{ margin: 0 }}>{profForm.fullName || user?.fullName}</h3>
                    <div style={{ fontSize: 13, color: '#64748b' }}>{profForm.email || 'VR Call Privacy Enabled'}</div>
                  </div>
                  {!editingProf && <button type="button" onClick={() => setEditingProf(true)} style={st.btnDark}>Edit Profile</button>}
                </div>
                {editingProf ? (
                  <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                      <div><label style={st.lbl}>Full Name</label><input style={st.inp} value={profForm.fullName} onChange={(e) => setProfForm({ ...profForm, fullName: e.target.value })} required /></div>
                      <div><label style={st.lbl}>Email</label><input style={st.inp} type="email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} /></div>
                      <div><label style={st.lbl}>Home Address</label><PlaceAutocompleteInput tokenKey="fp_driver_token" style={st.inp} value={profForm.homeAddress} onChange={(v) => setProfForm({ ...profForm, homeAddress: v })} /></div>
                      <div><label style={st.lbl}>Office Address</label><PlaceAutocompleteInput tokenKey="fp_driver_token" style={st.inp} value={profForm.officeAddress} onChange={(v) => setProfForm({ ...profForm, officeAddress: v })} /></div>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button type="submit" style={st.btnDark}>Save Changes</button>
                      <button type="button" onClick={() => setEditingProf(false)} style={st.btnLight}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, fontSize: 13 }}>
                    <div><div style={st.lbl}>Car</div><strong>{driverInfo?.vehicleRegistration || 'Not Assigned'} ({driverInfo?.carType || 'Sedan'})</strong></div>
                    <div><div style={st.lbl}>Seat Capacity</div><strong>{filledSeats} / {totalSeats} seats filled</strong></div>
                    <div><div style={st.lbl}>Home Address</div><span>{profForm.homeAddress || 'Not set'}</span></div>
                    <div><div style={st.lbl}>Office Address</div><span>{profForm.officeAddress || 'Not set'}</span></div>
                  </div>
                )}
              </div>
            ) : driverTab === 'HISTORY' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h3 style={{ margin: 0 }}>Completed Trips ({history.length})</h3>
                {history.length === 0 ? (
                  <div style={st.panel}>No completed trips yet.</div>
                ) : (
                  history.map((h) => (
                    <div key={h.id} style={st.panel}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, alignItems: 'center' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <strong>{h.customerName}</strong>
                          <VRCallButton tokenKey="fp_driver_token" targetRole="CUSTOMER" targetId={h.customerId} targetName={h.customerName} title="VR Call Passenger" />
                        </span>
                        <span style={{ fontWeight: 700, color: '#16a34a' }}>COMPLETED • Seats: {(h.assignedSeats || []).join(', ')}</span>
                      </div>
                      <div style={{ fontSize: 13, marginTop: 4 }}>{h.pickupAddress} → {h.dropAddress}</div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <>
                <div style={{ ...st.panel, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={st.lbl}>Your Car &amp; Seat Capacity</div>
                    <strong style={{ fontSize: 16 }}>
                      {driverInfo?.vehicleRegistration || 'No Car'} • {driverInfo?.carType || 'Sedan'} ({driverInfo?.vehicleModel || '—'})
                    </strong>
                  </div>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <span style={{ padding: '6px 14px', borderRadius: 999, fontSize: 13, fontWeight: 800, background: '#dcfce7', color: '#15803d' }}>
                      {filledSeats} / {totalSeats} Seats Filled
                    </span>
                    <button type="button" onClick={() => loadDriverData()} style={st.btnLight}>Refresh</button>
                  </div>
                </div>

                <div style={st.panel}>
                  <h3 style={{ margin: '0 0 10px' }}>Stop-Wise Route Map ({carStops.length} Stops)</h3>
                  {mapStops.length === 0 ? (
                    <div style={{ fontSize: 13, color: '#64748b' }}>No stops assigned yet. When Admin assigns a user ride to your car, all stops will appear on the map.</div>
                  ) : (
                    <RouteStopsMap stops={mapStops} height={340} />
                  )}
                </div>

                <div style={st.panel}>
                  <h3 style={{ margin: '0 0 10px' }}>Assigned Passenger Stops ({requests.length})</h3>
                  {requests.length === 0 ? (
                    <div style={{ fontSize: 13, color: '#64748b' }}>Waiting for Admin to assign ride requests to your car.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {requests.map((r) => (
                        <div key={r.id} style={{ padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                            <div style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong>{r.customerName}</strong>
                              <VRCallButton tokenKey="fp_driver_token" targetRole="CUSTOMER" targetId={r.customerId} targetName={r.customerName} title="VR Call Passenger" />
                              • Seat(s): <strong>{(r.assignedSeats || []).join(', ')}</strong>
                            </div>
                            <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, background: r.status === 'IN_PROGRESS' ? '#dcfce7' : '#eef2ff', color: r.status === 'IN_PROGRESS' ? '#15803d' : '#4338ca' }}>
                              {r.status}{r.requestType === 'SCHEDULED' && r.scheduledAt ? ` • ${fmtDate(r.scheduledAt)} ${r.scheduledAt.slice(11, 16)}` : ''}
                            </span>
                          </div>
                          <div style={{ fontSize: 13 }}><strong>Pickup:</strong> {r.pickupAddress}</div>
                          <div style={{ fontSize: 13 }}><strong>Drop:</strong> {r.dropAddress}</div>
                          {r.notes && <div style={{ fontSize: 12, color: '#64748b' }}>Note: {r.notes}</div>}
                          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                            {r.status === 'ASSIGNED' && (
                              <button type="button" onClick={() => updateReqStatus(r.id, 'IN_PROGRESS')} style={{ ...st.btnDark, background: '#2563eb' }}>
                                Start Trip
                              </button>
                            )}
                            <button type="button" onClick={() => updateReqStatus(r.id, 'COMPLETED')} style={{ ...st.btnDark, background: '#16a34a' }}>
                              Complete &amp; Free Seat
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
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
  wrap: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 20, fontFamily: 'system-ui, sans-serif' },
  card: { width: '100%', maxWidth: 400, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 26, boxShadow: '0 8px 30px rgba(15,23,42,0.06)' },
  logoBadge: { width: 44, height: 44, borderRadius: 12, background: '#10b981', color: '#052e16', fontWeight: 900, fontSize: 16, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  lbl: { display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 4 },
  inp: { width: '100%', height: 38, padding: '0 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13, boxSizing: 'border-box' },
  panel: { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 16 },
  btnDark: { background: '#0f172a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  btnLight: { background: '#fff', color: '#0f172a', border: '1px solid #cbd5e1', borderRadius: 8, padding: '8px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  btnOutlineDark: { background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  menuBtn: { background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 8, padding: '6px 8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' },
  sidebar: { width: 224, background: '#0b1120', color: '#cbd5e1', display: 'flex', flexDirection: 'column', flexShrink: 0, overflowY: 'auto' },
  sbNav: { flex: 1, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 },
  sbItem: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid transparent', background: 'transparent', color: '#94a3b8', fontSize: 13, fontWeight: 600, cursor: 'pointer', textAlign: 'left', width: '100%' },
  sbItemActive: { background: 'rgba(16,185,129,0.14)', borderColor: 'rgba(16,185,129,0.35)', color: '#34d399' },
};
