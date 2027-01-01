import React, { useEffect, useRef, useState } from 'react';
import waqtLogo from '../assets/waqt-logo.png';
import axios from 'axios';
import { motion } from 'framer-motion';
import { Eye, EyeOff, History, MapPin, Menu, Navigation, User, X } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { RouteStopsMap, RouteMapStop } from '../components/RouteStopsMap';
import { VRCallButton } from '../components/VRCallButton';
import { VRVoiceCallHost } from '../components/VRVoiceCallManager';
import { VehicleSvg } from '../components/VehicleSvg';
import { NotificationBell } from '../components/NotificationBell';
import { CapacityProgress, EmptyState, GuardBadge, RouteTimeline, StatusBadge, calcRouteEst, needsNightGuard } from '../components/MobilityUI';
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
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [authErr, setAuthErr] = useState('');

  const [driverTab, setDriverTab] = useState<'ASSIGNED' | 'HISTORY' | 'PROFILE'>(() => {
    const saved = localStorage.getItem('fp_driver_tab');
    return saved === 'HISTORY' || saved === 'PROFILE' ? saved : 'ASSIGNED';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);

  const [driverInfo, setDriverInfo] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [carStops, setCarStops] = useState<any[]>([]);
  const [filledSeats, setFilledSeats] = useState(0);
  const [totalSeats, setTotalSeats] = useState(4);
  const [history, setHistory] = useState<any[]>([]);
  const [histFilter, setHistFilter] = useState<'ALL' | 'COMPLETED' | 'ASSIGNED' | 'IN_PROGRESS' | 'PENDING' | 'CANCELLED' | 'NOT_COMING'>('ALL');
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});

  const [editingProf, setEditingProf] = useState(false);
  const editingProfRef = useRef(false);
  useEffect(() => {
    editingProfRef.current = editingProf;
  }, [editingProf]);
  const [profForm, setProfForm] = useState({ fullName: '', email: '', homeAddress: '', officeAddress: '' });
  const [kycDocs, setKycDocs] = useState<Record<string, { url?: string; status?: string }>>({});
  const [kycStatus, setKycStatus] = useState<string>('PENDING');
  const [uploadingDoc, setUploadingDoc] = useState<string | null>(null);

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
        setKycDocs(d.kycDocs && typeof d.kycDocs === 'object' ? d.kycDocs : {});
        setKycStatus(d.kycStatus || 'PENDING');
      }
      if (d && !editingProfRef.current) {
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
    setLiveSocket(s);
    s.on('dispatch:updated', () => {
      loadDriverData(token, user);
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    s.on('notification:new', () => {
      loadDriverData(token, user);
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    const id = setInterval(() => loadDriverData(token, user), 5000);
    return () => {
      clearInterval(id);
      setLiveSocket(null);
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
      await api.patch(
        `/dispatch/requests/${id}/status`,
        { status },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast(status === 'IN_PROGRESS' ? 'Trip started! Vehicle is now live.' : 'Trip completed & seat freed!');
      loadDriverData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to update status', 'error');
    }
  };

  const acceptAssignedRide = async (id: string) => {
    try {
      await api.patch(
        `/dispatch/requests/${id}/status`,
        { action: 'ACCEPT_RIDE' },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast('Ride accepted! Admin & employee have been notified.');
      loadDriverData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to accept ride', 'error');
    }
  };

  const verifyPassengerOtp = async (id: string) => {
    const code = (otpInputs[id] || '').trim();
    if (code.length !== 4) {
      toast('Enter the 4-digit OTP shown on the passenger screen', 'error');
      return;
    }
    try {
      await api.patch(
        `/dispatch/requests/${id}/status`,
        { action: 'VERIFY_OTP', otp: code },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast('Passenger OTP verified! Admin notified that passenger boarded.');
      setOtpInputs((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      loadDriverData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Invalid OTP', 'error');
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
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setEditingProf(false);
      editingProfRef.current = false;
      toast('Profile updated!');
      loadDriverData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Failed to update profile', 'error');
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
      <div style={{ ...st.wrap, background: 'radial-gradient(circle at top right, rgba(16,185,129,0.12), transparent 45%), var(--fp-canvas, #f8fafc)' }}>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="fp-floating-card" style={st.card}>
          <div style={{ textAlign: 'center', marginBottom: 22 }}>
            <img
              src={waqtLogo}
              alt="WAQT Ride Logo"
              style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'contain', background: '#fff', border: '2px solid #EAB308', boxShadow: '0 8px 20px rgba(234,179,8,0.22)' }}
            />
            <h2 style={{ margin: '12px 0 4px', fontSize: 24, fontWeight: 800 }}>Driver Sign In</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fp-muted, #64748b)' }}>WAQT Ride Cockpit · Assigned Rides &amp; Stop Map</p>
          </div>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={st.lbl}>Driver Mobile</label>
              <input style={st.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} />
            </div>
            <div>
              <label style={st.lbl}>Password</label>
              <div style={{ position: 'relative' }}>
                <input style={{ ...st.inp, paddingRight: 40 }} type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                <button
                  type="button"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPw((v) => !v)}
                  style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: 4 }}
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <button type="submit" style={{ ...st.btnPrimary, width: '100%' }}>Sign In as Driver</button>
          </form>
          {authErr ? <div style={{ color: '#EF4444', fontSize: 12.5, marginTop: 12, textAlign: 'center', fontWeight: 600 }}>{authErr}</div> : null}
        </motion.div>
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
    ...(gpsCoords
      ? [{
          label: `${driverInfo?.fullName || 'Driver'} (Live)`,
          kind: 'DRIVER' as const,
          lat: gpsCoords.lat,
          lng: gpsCoords.lng,
          carType: driverInfo?.carType || 'Sedan',
          markerColor: '#2563EB',
        }]
      : []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--fp-canvas, #f8fafc)', fontFamily: 'var(--fp-font-body)' }}>
      <header className="fp-admin-header" style={{ background: '#090D16', color: '#fff', padding: '0 18px', height: 56, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button type="button" className="fp-menu-btn" onClick={() => setMobileNavOpen((v) => !v)} style={st.menuBtn} aria-label="Menu">
            {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <img src={waqtLogo} alt="WAQT Ride" style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'contain', background: '#fff', border: '1.5px solid #EAB308', flexShrink: 0 }} />
          <strong className="fp-heading" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 15 }}>WAQT Ride · {user?.fullName}</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <NotificationBell
            tokenKey="fp_driver_token"
            onSelectNotification={(n) => {
              const txt = `${n.title || ''} ${n.message || ''}`.toLowerCase();
              const nextTab: 'ASSIGNED' | 'HISTORY' =
                txt.includes('cancel') || txt.includes('completed') || txt.includes('not coming') || txt.includes('no show')
                  ? 'HISTORY'
                  : 'ASSIGNED';
              setDriverTab(nextTab);
              localStorage.setItem('fp_driver_tab', nextTab);
            }}
          />
          <ThemeToggle />
          <button
            type="button"
            onClick={toggleLiveGps}
            style={{
              ...st.btnOutlineDark,
              background: gpsActive ? 'rgba(16,185,129,0.2)' : '#1e293b',
              borderColor: gpsActive ? '#10B981' : '#334155',
              color: gpsActive ? '#34d399' : '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
            }}
          >
            {gpsActive && <span className="fp-pulse-dot" />}
            <span>{gpsActive ? 'GPS Live' : 'Share GPS'}</span>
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
          <div className="fp-admin-page" style={{ maxWidth: 1020, margin: '0 auto', padding: '20px 18px 40px', display: 'flex', flexDirection: 'column', gap: 18 }}>
            {driverTab === 'PROFILE' ? (
              <div className="fp-floating-card" style={st.panel}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 18 }}>{profForm.fullName || user?.fullName}</h3>
                    <div style={{ fontSize: 13, color: 'var(--fp-muted, #64748b)', marginTop: 2 }}>{profForm.email || 'VR Call Privacy Enabled'}</div>
                  </div>
                  {!editingProf && <button type="button" onClick={() => setEditingProf(true)} style={st.btnPrimary}>Edit Profile</button>}
                </div>
                {editingProf ? (
                  <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                      <div><label style={st.lbl}>Full Name</label><input style={st.inp} value={profForm.fullName} onChange={(e) => setProfForm({ ...profForm, fullName: e.target.value })} required /></div>
                      <div><label style={st.lbl}>Email</label><input style={st.inp} type="email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} /></div>
                      <div>
                        <label style={st.lbl}>Home Address (Assigned by Admin)</label>
                        <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} value={profForm.homeAddress} placeholder="Assigned by Admin" disabled readOnly />
                      </div>
                      <div>
                        <label style={st.lbl}>Office Address (Assigned by Admin)</label>
                        <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} value={profForm.officeAddress} placeholder="Assigned by Admin" disabled readOnly />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button type="submit" style={st.btnPrimary}>Save Changes</button>
                      <button type="button" onClick={() => setEditingProf(false)} style={st.btnLight}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, fontSize: 13 }}>
                    <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}>
                      <div style={st.lbl}>Assigned Car</div>
                      <span className="fp-plate-badge">{driverInfo?.vehicleRegistration || 'Not Assigned'}</span>
                      <div style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)', marginTop: 4 }}>{driverInfo?.carType || 'Sedan'}</div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}>
                      <div style={st.lbl}>Seat Capacity</div>
                      <CapacityProgress filled={filledSeats} total={totalSeats} />
                    </div>
                    <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}><div style={st.lbl}>Home Address</div><strong>{profForm.homeAddress || 'Not set'}</strong></div>
                    <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}><div style={st.lbl}>Office Address</div><strong>{profForm.officeAddress || 'Not set'}</strong></div>
                  </div>
                )}

                <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--fp-border, #e2e8f0)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: 15 }}>KYC Documents</h4>
                      <div style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)', marginTop: 2 }}>
                        Upload your documents (JPG, PNG, WebP, or PDF) for Admin verification.
                      </div>
                    </div>
                    <StatusBadge status={kycStatus} label={`KYC: ${kycStatus}`} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {([
                      { key: 'drivingLicense', label: 'Driving Licence' },
                      { key: 'medicalCertificate', label: 'Medical Certificate' },
                      { key: 'panCard', label: 'PAN Card' },
                      { key: 'aadharCard', label: 'Aadhaar Card' },
                      { key: 'vehicleRc', label: 'Vehicle RC' },
                      { key: 'insurance', label: 'Insurance' },
                      { key: 'profilePhoto', label: 'Profile Photo' },
                    ]).map((doc) => {
                      const info = kycDocs[doc.key] || {};
                      const dst = info.status || 'PENDING';
                      const busy = uploadingDoc === doc.key;
                      return (
                        <div key={doc.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--fp-border, #e2e8f0)', background: 'var(--fp-surface-2, #f8fafc)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 13 }}>{doc.label}</strong>
                            {info.url ? (
                              <a href={info.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700, color: '#0369a1' }}>
                                View
                              </a>
                            ) : (
                              <span style={{ fontSize: 11.5, color: '#94a3b8' }}>Not uploaded</span>
                            )}
                            <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 800, background: dst === 'VERIFIED' ? '#dcfce7' : dst === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: dst === 'VERIFIED' ? '#15803d' : dst === 'REJECTED' ? '#b91c1c' : '#92400e' }}>
                              {dst}
                            </span>
                          </div>
                          <label style={{ ...st.btnLight, minHeight: 34, padding: '0 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}>
                            <span>{busy ? 'Uploading...' : info.url ? 'Re-upload' : 'Upload Doc'}</span>
                            <input
                              type="file"
                              accept=".png,.jpg,.jpeg,.webp,.pdf"
                              disabled={busy}
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file || !user?.id) return;
                                setUploadingDoc(doc.key);
                                try {
                                  const fd = new FormData();
                                  fd.append('docKey', doc.key);
                                  fd.append('file', file);
                                  await api.post(`/drivers/${user.id}/kyc-upload`, fd, {
                                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
                                  });
                                  toast(`${doc.label} uploaded for verification!`);
                                  loadDriverData();
                                } catch (err: any) {
                                  toast(err?.response?.data?.message || `Failed to upload ${doc.label}`, 'error');
                                } finally {
                                  setUploadingDoc(null);
                                }
                              }}
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : driverTab === 'HISTORY' ? (() => {
              const allDriverRides = [...requests, ...history];
              const filteredHist = histFilter === 'ALL' ? allDriverRides : allDriverRides.filter((h) => (h.status || '').toUpperCase() === histFilter);
              const filterOpts = ['ALL', 'COMPLETED', 'ASSIGNED', 'IN_PROGRESS', 'PENDING', 'CANCELLED', 'NOT_COMING'] as const;
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 18 }}>Ride History ({filteredHist.length})</h3>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {filterOpts.map((f) => {
                      const cnt = f === 'ALL' ? allDriverRides.length : allDriverRides.filter((h) => (h.status || '').toUpperCase() === f).length;
                      const active = histFilter === f;
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setHistFilter(f)}
                          style={{
                            padding: '6px 11px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: 700,
                            border: '1px solid ' + (active ? '#10B981' : 'var(--fp-border, #cbd5e1)'),
                            background: active ? '#10B981' : 'var(--fp-surface, #fff)',
                            color: active ? '#052E16' : 'var(--fp-text, #0f172a)',
                            cursor: 'pointer',
                          }}
                        >
                          {f === 'NOT_COMING' ? 'NO SHOW' : f.replace('_', ' ')} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                  {filteredHist.length === 0 ? (
                    <EmptyState icon={<History size={22} />} title="No rides found" subtitle={`No ${histFilter === 'ALL' ? '' : histFilter.toLowerCase().replace('_', ' ') + ' '}rides to display.`} />
                  ) : (
                    filteredHist.map((h) => (
                      <div key={h.id} className="fp-floating-card" style={st.panel}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: 14.5 }}>{h.customerName}</strong>
                            <VRCallButton tokenKey="fp_driver_token" targetRole="CUSTOMER" targetId={h.customerId} targetName={h.customerName} title="VR Call Passenger" />
                          </span>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            {needsNightGuard(h.customerGender, h.scheduledAt || h.updatedAt || h.createdAt) && <GuardBadge />}
                            {(h.assignedSeats || []).length > 0 && (
                              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--fp-muted, #64748b)' }}>Seats: {(h.assignedSeats || []).join(', ')}</span>
                            )}
                            <StatusBadge status={h.status || 'COMPLETED'} />
                          </div>
                        </div>
                        <RouteTimeline pickup={h.pickupAddress} drop={h.dropAddress} />
                      </div>
                    ))
                  )}
                </div>
              );
            })() : (
              <>
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="fp-floating-card" style={{ ...st.panel, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <VehicleSvg carType={driverInfo?.carType} size={54} />
                    <div>
                      <div style={st.lbl}>Assigned Car &amp; Capacity</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="fp-plate-badge">{driverInfo?.vehicleRegistration || 'No Car'}</span>
                        <strong style={{ fontSize: 15 }}>{driverInfo?.carType || 'Sedan'}</strong>
                        <span style={{ fontSize: 13, color: 'var(--fp-muted, #64748b)' }}>{driverInfo?.vehicleModel || ''}</span>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                    <CapacityProgress filled={filledSeats} total={totalSeats} />
                    <button type="button" onClick={() => loadDriverData()} style={st.btnLight}>Refresh</button>
                  </div>
                </motion.div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
                  <div className="fp-floating-card" style={st.panel}>
                    <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Stop-Wise Route Map ({carStops.length} Stops)</h3>
                    {mapStops.length === 0 ? (
                      <EmptyState icon={<MapPin size={22} />} title="No stops assigned yet" subtitle="When Admin assigns user rides to your car, all pickup and drop stops appear here." />
                    ) : (
                      <div style={{ borderRadius: 18, overflow: 'hidden', border: '1px solid var(--fp-border, #e2e8f0)' }}>
                        <RouteStopsMap stops={mapStops} height={360} />
                      </div>
                    )}
                  </div>

                  <div className="fp-floating-card" style={st.panel}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                      <h3 style={{ margin: 0, fontSize: 16 }}>Assigned Passenger Stops ({requests.length})</h3>
                      {requests.length > 0 && (
                        requests.some((r) => r.status === 'IN_PROGRESS') ? (
                          <span style={{ padding: '5px 12px', borderRadius: 999, background: 'rgba(16,185,129,0.14)', color: '#059669', fontSize: 12, fontWeight: 800 }}>
                            ● Trip Live
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => updateReqStatus(requests[0].id, 'IN_PROGRESS')}
                            style={{ ...st.btnPrimary, background: '#2563EB', minHeight: 38, padding: '0 16px' }}
                          >
                            Start Trip
                          </button>
                        )
                      )}
                    </div>
                    {requests.length === 0 ? (
                      <EmptyState icon={<Navigation size={22} />} title="Waiting for dispatch" subtitle="Admin will assign passenger ride requests to your vehicle based on seat capacity." />
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {requests.map((r, idx) => (
                          <motion.div
                            key={r.id}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.18, delay: Math.min(idx * 0.04, 0.2) }}
                            style={{ padding: 14, borderRadius: 16, border: '1px solid var(--fp-border, #e2e8f0)', background: 'var(--fp-surface-2, #f8fafc)', display: 'flex', flexDirection: 'column', gap: 10 }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span style={{ width: 24, height: 24, borderRadius: 8, background: '#0F172A', color: '#fff', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{idx + 1}</span>
                                <strong style={{ fontSize: 14.5 }}>{r.customerName}</strong>
                                <VRCallButton tokenKey="fp_driver_token" targetRole="CUSTOMER" targetId={r.customerId} targetName={r.customerName} title="VR Call Passenger" />
                                <span style={{ fontSize: 12, fontWeight: 700, color: '#10B981' }}>Seat(s): {(r.assignedSeats || []).join(', ')}</span>
                                {needsNightGuard(r.customerGender, r.scheduledAt || r.createdAt) && <GuardBadge />}
                              </div>
                              <StatusBadge
                                status={r.status}
                                label={`${r.status}${r.requestType === 'SCHEDULED' && r.scheduledAt ? ` • ${fmtDate(r.scheduledAt)} ${r.scheduledAt.slice(11, 16)}` : ''}`}
                              />
                            </div>

                            <RouteTimeline pickup={r.pickupAddress} drop={r.dropAddress} />
                            {(() => {
                              const tripEst = calcRouteEst(r.pickupLat, r.pickupLng, r.dropLat, r.dropLng);
                              const toPickupEst = calcRouteEst(driverInfo?.latitude, driverInfo?.longitude, r.pickupLat, r.pickupLng);
                              if (!tripEst && !toPickupEst) return null;
                              return (
                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5, fontWeight: 700 }}>
                                  {toPickupEst && (
                                    <span style={{ padding: '3px 9px', borderRadius: 999, background: 'rgba(16,185,129,0.14)', color: '#059669' }}>
                                      To Pickup: {toPickupEst.label}
                                    </span>
                                  )}
                                  {tripEst && (
                                    <span style={{ padding: '3px 9px', borderRadius: 999, background: 'rgba(59,130,246,0.14)', color: '#2563EB' }}>
                                      Pickup → Drop: {tripEst.label}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                            {r.notes && <div style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)' }}>Note: {r.notes}</div>}

                            {r.status === 'ASSIGNED' && !r.driverAccepted ? (
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 2 }}>
                                <button
                                  type="button"
                                  onClick={() => acceptAssignedRide(r.id)}
                                  style={{ ...st.btnEmerald, flex: 1, minHeight: 42 }}
                                >
                                  ✓ Accept Ride
                                </button>
                              </div>
                            ) : r.otpRequired && !r.otpVerified ? (
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={4}
                                  placeholder="4-digit Passenger OTP"
                                  value={otpInputs[r.id] || ''}
                                  onChange={(e) => setOtpInputs((prev) => ({ ...prev, [r.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                                  style={{ ...st.inp, flex: 1, minWidth: 145, fontFamily: 'monospace', fontWeight: 800, letterSpacing: 3, textAlign: 'center' }}
                                />
                                <button
                                  type="button"
                                  onClick={() => verifyPassengerOtp(r.id)}
                                  style={{ ...st.btnPrimary, background: '#2563EB', minHeight: 42, padding: '0 18px' }}
                                >
                                  Verify OTP
                                </button>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                                {r.otpVerified ? (
                                  <span style={{ padding: '5px 10px', borderRadius: 999, background: 'rgba(16,185,129,0.14)', color: '#059669', fontSize: 12, fontWeight: 800 }}>
                                    ✓ Boarded (OTP Verified)
                                  </span>
                                ) : null}
                                <button type="button" onClick={() => updateReqStatus(r.id, 'COMPLETED')} style={{ ...st.btnEmerald, flex: 1 }}>
                                  Complete &amp; Free Seat
                                </button>
                              </div>
                            )}
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      <nav className="fp-mobile-bottom-nav" aria-label="Quick Actions">
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${driverTab === 'ASSIGNED' ? 'active' : ''}`}
          onClick={() => { setDriverTab('ASSIGNED'); localStorage.setItem('fp_driver_tab', 'ASSIGNED'); setMobileNavOpen(false); }}
        >
          <Navigation size={19} />
          <span>Roster</span>
          {requests.length > 0 && <span className="fp-mobile-bottom-badge">{requests.length}</span>}
        </button>
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${driverTab === 'HISTORY' ? 'active' : ''}`}
          onClick={() => { setDriverTab('HISTORY'); localStorage.setItem('fp_driver_tab', 'HISTORY'); setMobileNavOpen(false); }}
        >
          <History size={19} />
          <span>History</span>
        </button>
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${driverTab === 'PROFILE' ? 'active' : ''}`}
          onClick={() => { setDriverTab('PROFILE'); localStorage.setItem('fp_driver_tab', 'PROFILE'); setMobileNavOpen(false); }}
        >
          <User size={19} />
          <span>Profile</span>
        </button>
      </nav>
      <VRVoiceCallHost socket={liveSocket} />
    </div>
  );
};

const st: Record<string, React.CSSProperties> = {
  wrap: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 410, padding: 28, borderRadius: 22 },
  logoBadge: { width: 48, height: 48, borderRadius: 14, background: '#10B981', color: '#052E16', fontWeight: 900, fontSize: 17, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px rgba(16,185,129,0.28)' },
  lbl: { display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--fp-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 5 },
  inp: { width: '100%', height: 42, padding: '0 12px', border: '1px solid var(--fp-border, #cbd5e1)', borderRadius: 12, fontSize: 13.5, boxSizing: 'border-box' },
  panel: { padding: 18 },
  btnPrimary: { background: '#0F172A', color: '#fff', border: 'none', borderRadius: 12, padding: '0 18px', minHeight: 44, fontSize: 13.5, fontWeight: 700, cursor: 'pointer' },
  btnEmerald: { background: '#10B981', color: '#052E16', border: 'none', borderRadius: 12, padding: '0 18px', minHeight: 44, fontSize: 13.5, fontWeight: 800, cursor: 'pointer' },
  btnLight: { background: 'var(--fp-surface, #fff)', color: 'var(--fp-text, #0f172a)', border: '1px solid var(--fp-border, #cbd5e1)', borderRadius: 12, padding: '0 14px', minHeight: 42, fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  btnOutlineDark: { background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 10, padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' },
  menuBtn: { background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 10, padding: '7px 9px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' },
  sidebar: { width: 236, background: '#090D16', color: '#cbd5e1', display: 'flex', flexDirection: 'column', flexShrink: 0, overflowY: 'auto' },
  sbNav: { flex: 1, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 },
  sbItem: { display: 'flex', alignItems: 'center', gap: 11, padding: '11px 14px', borderRadius: 12, border: '1px solid transparent', background: 'transparent', color: '#94a3b8', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', textAlign: 'left', width: '100%' },
  sbItemActive: { background: 'rgba(16,185,129,0.14)', borderColor: 'rgba(16,185,129,0.35)', color: '#34d399' },
};
