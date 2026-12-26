import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Clock, LogOut, Menu, Navigation, User, X } from 'lucide-react';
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

export const UserPortalPage: React.FC = () => {
  const [token, setToken] = useState<string>(() => localStorage.getItem('fp_cust_token') || '');
  const [user, setUser] = useState<any>(() => {
    try { return JSON.parse(localStorage.getItem('fp_cust_user') || 'null'); } catch { return null; }
  });
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [mobile, setMobile] = useState('+15550000003');
  const [password, setPassword] = useState('Customer@1234');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('1996-04-12');
  const [prefPickup, setPrefPickup] = useState('');
  const [prefDrop, setPrefDrop] = useState('');
  const [desiredTime, setDesiredTime] = useState('');
  const [prefCarType, setPrefCarType] = useState('Sedan');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [authErr, setAuthErr] = useState('');

  const [rides, setRides] = useState<any[]>([]);
  const [schedMatches, setSchedMatches] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [userTab, setUserTab] = useState<'ACTIVE' | 'HISTORY' | 'PROFILE'>(
    () => (localStorage.getItem('fp_user_tab') as 'ACTIVE' | 'HISTORY' | 'PROFILE') || 'ACTIVE'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profForm, setProfForm] = useState({
    fullName: '',
    email: '',
    homeAddress: '',
    officeAddress: '',
    preferredPickup: '',
    preferredDrop: '',
    preferredCarType: 'Sedan',
    preferredTime: '',
    preferredDropTime: '',
    sosNumber: '',
    sosMessage: 'SOS! I need immediate help. Please track my ride.',
  });
  const [profMsg, setProfMsg] = useState('');
  const [sosAlertMsg, setSosAlertMsg] = useState('');
  const [sosTrackUrl, setSosTrackUrl] = useState('');
  const [selectedSeat, setSelectedSeat] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<Record<string, string>>({});
  const [switchTarget, setSwitchTarget] = useState<Record<string, string>>({});
  const [switchReason, setSwitchReason] = useState<Record<string, string>>({});
  const [switchPending, setSwitchPending] = useState<Record<string, string>>({});
  const [switchLoading, setSwitchLoading] = useState<Record<string, boolean>>({});
  const [reschedBookingId, setReschedBookingId] = useState<string | null>(null);
  const [reschedTime, setReschedTime] = useState('09:00');
  const [reschedReason, setReschedReason] = useState('');
  const [reschedDaily, setReschedDaily] = useState(true);
  const [reschedSeat, setReschedSeat] = useState<Record<string, string>>({});
  const [selectedReschedCar, setSelectedReschedCar] = useState<string | null>(null);
  const [reschedReqs, setReschedReqs] = useState<any[]>([]);
  const [reqReschedForm, setReqReschedForm] = useState({ pickupTime: '', dropTime: '', effectiveDate: new Date().toISOString().slice(0, 10), reason: '' });
  const [myComplaints, setMyComplaints] = useState<any[]>([]);
  const [compForm, setCompForm] = useState({ category: 'Route / Delay', subject: '', description: '' });
  const [compMsg, setCompMsg] = useState('');

  const loadData = async (tok = token) => {
    if (!tok) return;
    const headers = { Authorization: `Bearer ${tok}` };
    const [mRes, bRes, pRes, cRes, rrRes] = await Promise.all([
      api.get('/customer/rides/match', { headers, params: { pickup: prefPickup || undefined, drop: prefDrop || undefined, time: desiredTime || undefined } }),
      api.get('/customer/bookings', { headers }),
      api.get('/customers/me', { headers }),
      api.get('/complaints', { headers }).catch(() => ({ data: { data: [] } })),
      api.get('/customer/reschedule-requests', { headers }).catch(() => ({ data: { data: [] } })),
    ]);
    setRides(mRes.data?.data || []);
    setSchedMatches(mRes.data?.scheduledRides || []);
    setBookings(bRes.data?.data || []);
    setMyComplaints(cRes.data?.data || []);
    setReschedReqs(rrRes.data?.data || []);
    const p = pRes.data?.data;
    if (p) {
      setUser((prev: any) => ({ ...(prev || {}), ...p }));
      localStorage.setItem('fp_cust_user', JSON.stringify({ ...(user || {}), ...p }));
      setProfForm({
        fullName: p.fullName || '',
        email: p.email || '',
        homeAddress: p.homeAddress || '',
        officeAddress: p.officeAddress || '',
        preferredPickup: p.preferredPickup || '',
        preferredDrop: p.preferredDrop || '',
        preferredCarType: p.preferredCarType || 'Sedan',
        preferredTime: p.preferredTime || '',
        preferredDropTime: p.preferredDropTime || '',
        sosNumber: p.sosNumber || '',
        sosMessage: p.sosMessage || 'SOS! I need immediate help. Please track my ride.',
      });
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfMsg('');
    await api.patch('/customers/me', {
      fullName: profForm.fullName.trim(),
      email: profForm.email.trim() || null,
      homeAddress: profForm.homeAddress.trim() || null,
      officeAddress: profForm.officeAddress.trim() || null,
      preferredPickup: profForm.preferredPickup.trim() || null,
      preferredDrop: profForm.preferredDrop.trim() || null,
      preferredCarType: profForm.preferredCarType,
      preferredTime: profForm.preferredTime.trim() || null,
      preferredDropTime: profForm.preferredDropTime.trim() || null,
      sosNumber: profForm.sosNumber.trim() || null,
      sosMessage: profForm.sosMessage.trim() || null,
    }, { headers: { Authorization: `Bearer ${token}` } });
    setPrefPickup(profForm.preferredPickup.trim());
    setPrefDrop(profForm.preferredDrop.trim());
    setEditingProfile(false);
    setProfMsg('Profile updated!');
    toast('Profile updated!');
    loadData();
  };

  useEffect(() => {
    if (token) {
      if (user) {
        setPrefPickup(user.preferredPickup || '');
        setPrefDrop(user.preferredDrop || '');
      }
      loadData(token);
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            localStorage.setItem('fp_last_user_gps', JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              capturedAt: new Date(pos.timestamp).toISOString(),
            }));
          },
          () => {},
          { enableHighAccuracy: true, timeout: 6000 }
        );
      }
      const flushPendingSos = async () => {
        const raw = localStorage.getItem('fp_pending_sos');
        if (!raw) return;
        try {
          const payload = JSON.parse(raw);
          await api.post('/customer/sos', payload, { headers: { Authorization: `Bearer ${token}` } });
          localStorage.removeItem('fp_pending_sos');
          loadData(token);
        } catch {
          // keep queued until network returns
        }
      };
      flushPendingSos();
      window.addEventListener('online', flushPendingSos);
      return () => window.removeEventListener('online', flushPendingSos);
    }
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    try {
      const res = await api.post('/auth/login', { mobileNumber: mobile.trim(), password, role: 'CUSTOMER' });
      const { token: t, user: u } = res.data.data;
      localStorage.setItem('fp_cust_token', t);
      localStorage.setItem('fp_cust_user', JSON.stringify(u));
      setUser(u);
      setToken(t);
    } catch (err: any) {
      setAuthErr(err?.response?.data?.message || 'Login failed');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    if (!acceptedTerms) { setAuthErr('Accept Terms & Privacy Policy first.'); return; }
    try {
      const res = await api.post('/auth/register', {
        role: 'CUSTOMER', fullName: fullName.trim(), mobileNumber: mobile.trim(), email: email.trim() || undefined, password,
        dateOfBirth: dob, acceptedTerms: true, preferredPickup: prefPickup || undefined,
        preferredDrop: prefDrop || undefined, preferredCarType: prefCarType,
      });
      const { token: t, user: u } = res.data.data;
      localStorage.setItem('fp_cust_token', t);
      localStorage.setItem('fp_cust_user', JSON.stringify(u));
      setUser(u);
      setToken(t);
    } catch (err: any) {
      setAuthErr(err?.response?.data?.message || 'Registration failed');
    }
  };

  const confirmSeat = async (ride: any) => {
    const seatNumber = selectedSeat[ride.rideId];
    if (!seatNumber) return toast('Select an open seat first', 'error');
    const stops = ride.stops || [];
    const first = stops[0] || { stopOrder: 1, stopName: ride.pickupAddress || 'Start' };
    const last = stops[stops.length - 1] || { stopOrder: 2, stopName: ride.destinationAddress || 'End' };
    await api.post('/customer/bookings', {
      rideId: ride.rideId, pickupStop: prefPickup || first.stopName, dropStop: prefDrop || last.stopName,
      pickupStopOrder: first.stopOrder, dropStopOrder: last.stopOrder, seatNumber,
      paymentMethod: paymentMethod[ride.rideId] || 'UPI',
    }, { headers: { Authorization: `Bearer ${token}` } });
    toast(`Seat ${seatNumber} confirmed!`);
    loadData();
  };

  const submitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompMsg('');
    if (!compForm.subject.trim() || !compForm.description.trim()) return;
    await api.post('/complaints', compForm, { headers: { Authorization: `Bearer ${token}` } });
    setCompForm({ category: 'Route / Delay', subject: '', description: '' });
    setCompMsg('Complaint submitted to Admin!');
    toast('Complaint submitted to Admin!');
    loadData();
  };

  const handleSos = async () => {
    const num = (profForm.sosNumber || user?.sosNumber || '').trim();
    const baseMsg = (profForm.sosMessage || user?.sosMessage || 'SOS! I need immediate help.').trim();
    if (!num) {
      setUserTab('PROFILE');
      localStorage.setItem('fp_user_tab', 'PROFILE');
      setEditingProfile(true);
      setSosAlertMsg('Please add your SOS Contact Number in Profile first.');
      return;
    }
    const activeBk = activeBookings[0];
    const rideSummary = activeBk
      ? `[Ride: ${activeBk.pickupStop} -> ${activeBk.dropStop}, Driver: ${activeBk.driverName} (${activeBk.driverMobile}), Cab: ${activeBk.vehicleRegistration || 'N/A'}, Seat: ${activeBk.seatNumber}]`
      : '';
    const getCachedGps = (): { lat: number; lng: number } | undefined => {
      try {
        const c = JSON.parse(localStorage.getItem('fp_last_user_gps') || 'null');
        if (c && typeof c.lat === 'number' && typeof c.lng === 'number') return { lat: c.lat, lng: c.lng };
      } catch {}
      return undefined;
    };
    const sendWithCoords = async (coords?: { lat: number; lng: number }) => {
      const usedCoords = coords || getCachedGps();
      if (coords) {
        localStorage.setItem('fp_last_user_gps', JSON.stringify({ ...coords, capturedAt: new Date().toISOString() }));
      }
      const coordsText = usedCoords ? `Location: https://maps.google.com/?q=${usedCoords.lat.toFixed(5)},${usedCoords.lng.toFixed(5)}` : '';
      const fullRideInfo = `${rideSummary} ${coordsText}`.trim();
      const payload = {
        sosNumber: num,
        sosMessage: baseMsg,
        rideId: activeBk?.rideId || undefined,
        latitude: usedCoords?.lat,
        longitude: usedCoords?.lng,
        origin: window.location.origin,
        rideInfo: fullRideInfo,
      };
      try {
        const res = await api.post('/customer/sos', payload, { headers: { Authorization: `Bearer ${token}` } });
        const d = res.data?.data || {};
        setSosTrackUrl(d.trackUrl || '');
        setSosAlertMsg(
          d.smsSent
            ? `SOS SMS sent automatically to ${num}! Live link: ${d.trackUrl}`
            : `SOS Alert logged for ${num}! Live link: ${d.trackUrl || ''}${d.smsDetail ? ` (SMS: ${d.smsDetail})` : ''}`
        );
        loadData();
      } catch (err: any) {
        if (!navigator.onLine || !err?.response) {
          localStorage.setItem('fp_pending_sos', JSON.stringify(payload));
          setSosTrackUrl('');
          setSosAlertMsg(`Offline: preserved last location & queued SOS for ${num}. Will auto-send when internet returns!`);
        } else {
          setSosAlertMsg(err?.response?.data?.message || 'Failed to send SOS alert');
        }
      }
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => sendWithCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => sendWithCoords(),
        { enableHighAccuracy: true, timeout: 4000 }
      );
    } else {
      sendWithCoords();
    }
  };

  const reportDelay = async (id: string, mins: number) => {
    await api.patch(`/customer/bookings/${id}`, { action: 'DELAY', delayMinutes: mins, reason: `Delayed ${mins}m` }, { headers: { Authorization: `Bearer ${token}` } });
    toast(`Reported +${mins}m delay`);
    loadData();
  };

  const markNotComing = async (id: string) => {
    await api.patch(`/customer/bookings/${id}`, { action: 'NOT_COMING' }, { headers: { Authorization: `Bearer ${token}` } });
    toast('Marked as Not Coming & released seat', 'info');
    loadData();
  };

  const requestSwitch = async (b: any) => {
    if (switchLoading[b.id] || switchPending[b.id]) return;
    const reason = (switchReason[b.id] || '').trim();
    if (reason.length < 3) {
      toast('Enter a reason for switching seats (min 3 chars)', 'error');
      return;
    }
    const seats = SEATS_BY_TYPE[b.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
    const defaultSeat = seats.find((s) => s !== b.seatNumber) || '1A';
    const toSeat = switchTarget[b.id] || defaultSeat;
    setSwitchLoading((p) => ({ ...p, [b.id]: true }));
    try {
      const res = await api.post(`/customer/bookings/${b.id}/switch-seat`, { toSeat, reason }, { headers: { Authorization: `Bearer ${token}` } });
      const targetName = res.data?.data?.targetCustomerName;
      setSwitchReason((p) => ({ ...p, [b.id]: '' }));
      setSwitchPending((p) => ({ ...p, [b.id]: toSeat }));
      toast(targetName ? `Seat switch to ${toSeat} requested to ${targetName} (driver notified)!` : `Seat switch to ${toSeat} requested to driver!`);
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to request seat switch', 'error');
    } finally {
      setSwitchLoading((p) => ({ ...p, [b.id]: false }));
    }
  };

  const respondIncomingSwitch = async (swId: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await api.patch(`/rides/seat-switch/${swId}`, { decision }, { headers: { Authorization: `Bearer ${token}` } });
      toast(decision === 'APPROVED' ? 'Seat swap approved! Driver notified.' : 'Seat swap declined.');
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to respond to seat switch', 'error');
    }
  };

  const submitReschedule = async (bookingId: string) => {
    if (!reschedTime.trim()) {
      toast('Please select a new time', 'error');
      return;
    }
    try {
      await api.patch(
        `/customer/bookings/${bookingId}`,
        { action: 'RESCHEDULE', rescheduledTime: reschedTime.trim(), reason: reschedReason.trim() || 'Daily ride time change', updateDailyPreferred: reschedDaily },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast(`Seat freed! Rescheduled to ${reschedTime.trim()} — showing available cars.`);
      setDesiredTime(reschedTime.trim());
      setReschedBookingId(null);
      setReschedReason('');
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to reschedule ride', 'error');
    }
  };

  const rescheduleAndConfirmCar = async (
    oldBookingId: string | null,
    target: { rideId?: string; scheduleId?: string },
    seatNumber: string,
    pickupStop: string,
    dropStop: string
  ) => {
    if (!seatNumber) {
      toast('Select a seat first', 'error');
      return;
    }
    try {
      if (oldBookingId) {
        await api.patch(
          `/customer/bookings/${oldBookingId}`,
          {
            action: 'RESCHEDULE',
            rescheduledTime: reschedTime.trim() || desiredTime || '09:00',
            reason: reschedReason.trim() || 'Switched to another car/time',
            updateDailyPreferred: reschedDaily,
          },
          { headers: { Authorization: `Bearer ${token}` } }
        );
      }
      const res = await api.post(
        '/customer/bookings',
        {
          ...target,
          seatNumber,
          pickupStop: pickupStop || prefPickup || 'Origin',
          dropStop: dropStop || prefDrop || 'Destination',
          paymentMethod: 'UPI',
          fareAmount: 250,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const otp = res.data?.data?.bookingOtp;
      toast(otp ? `Seat ${seatNumber} confirmed! Boarding OTP: ${otp}` : `Seat ${seatNumber} confirmed!`);
      setReschedBookingId(null);
      setReschedReason('');
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to confirm seat on selected car', 'error');
    }
  };

  if (!token) {
    return (
      <div style={st.wrap}>
        <div style={st.card}>
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={st.logoBadge}>FP</div>
            <h2 style={{ margin: '10px 0 4px', fontSize: 22, fontWeight: 800, color: '#0f172a' }}>FleetPulse</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Multi-stop carpool &amp; live seat booking</p>
          </div>
          <div style={st.tabTrack}>
            <button type="button" onClick={() => setMode('LOGIN')} style={{ ...st.tabBtn, ...(mode === 'LOGIN' ? st.tabBtnActive : {}) }}>User Sign In</button>
            <button type="button" onClick={() => setMode('REGISTER')} style={{ ...st.tabBtn, ...(mode === 'REGISTER' ? st.tabBtnActive : {}) }}>New Register</button>
          </div>
          {mode === 'LOGIN' ? (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={st.lbl}>Mobile Number</label>
                <input style={st.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="+15550000003" />
              </div>
              <div>
                <label style={st.lbl}>Password</label>
                <input style={st.inp} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" />
              </div>
              <button type="submit" style={{ ...st.btnDark, width: '100%', marginTop: 4 }}>Sign In</button>
            </form>
          ) : (
            <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div><label style={st.lbl}>Full Name</label><input style={st.inp} placeholder="Your Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
              <div><label style={st.lbl}>Mobile Number</label><input style={st.inp} placeholder="+91..." value={mobile} onChange={(e) => setMobile(e.target.value)} /></div>
              <div><label style={st.lbl}>Email (Optional)</label><input style={st.inp} type="email" placeholder="user@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div><label style={st.lbl}>Password (min 6 chars)</label><input style={st.inp} type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              <div><label style={st.lbl}>Date of Birth</label><DateInputDMY style={st.inp} value={dob} onChange={setDob} /></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={st.lbl}>Preferred Pickup</label><input style={st.inp} placeholder="e.g. Kharadi" value={prefPickup} onChange={(e) => setPrefPickup(e.target.value)} /></div>
                <div><label style={st.lbl}>Preferred Drop</label><input style={st.inp} placeholder="e.g. Hinjewadi" value={prefDrop} onChange={(e) => setPrefDrop(e.target.value)} /></div>
              </div>
              <div>
                <label style={st.lbl}>Preferred Car Type</label>
                <select style={st.inp} value={prefCarType} onChange={(e) => setPrefCarType(e.target.value)}><option value="Sedan">Sedan (4 Seats)</option><option value="SUV">SUV (6 Seats)</option><option value="Hatchback">Hatchback (4 Seats)</option><option value="7 Seater">7 Seater (6 Seats)</option></select>
              </div>
              <label style={{ fontSize: 12, color: '#475569', display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                <input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} />
                <span>I accept the Terms &amp; Privacy Policy</span>
              </label>
              <button type="submit" style={{ ...st.btnDark, width: '100%', marginTop: 4 }}>Create User Account</button>
            </form>
          )}
          {authErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10, textAlign: 'center', fontWeight: 600 }}>{authErr}</div> : null}
        </div>
      </div>
    );
  }

  const activeBookings = bookings.filter((b) => b.rideStatus !== 'RIDE_ENDED' && b.status !== 'NOT_COMING' && b.status !== 'RESCHEDULED_RELEASED');
  const historyBookings = bookings.filter((b) => b.rideStatus === 'RIDE_ENDED' || b.status === 'NOT_COMING');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <header className="fp-admin-header" style={{ background: '#0f172a' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button type="button" onClick={() => setMobileNavOpen((o) => !o)} style={{ background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', display: 'inline-flex' }} aria-label="Toggle sidebar">
            {mobileNavOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
          <strong style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            FleetPulse User • {user?.fullName}
          </strong>
        </div>
        <div className="fp-admin-header-actions">
          <ThemeToggle />
          <button type="button" onClick={() => { localStorage.removeItem('fp_cust_token'); localStorage.removeItem('fp_cust_user'); localStorage.removeItem('fp_user_tab'); setToken(''); }} title="Sign Out" aria-label="Sign Out" style={{ background: '#27272a', color: '#fff', border: '1px solid #3f3f46', borderRadius: 6, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <LogOut size={14} />
            <span className="fp-btn-label">Sign Out</span>
          </button>
          <button
            type="button"
            onClick={handleSos}
            style={{
              background: '#dc2626',
              color: '#fff',
              border: '1px solid #ef4444',
              borderRadius: 6,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            SOS
          </button>
        </div>
      </header>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div className={`fp-admin-backdrop ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />
        <aside className={`fp-admin-sidebar ${mobileNavOpen ? 'open' : ''}`}>
          <nav style={{ flex: 1, padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {([
              { id: 'ACTIVE' as const, label: `Active (${activeBookings.length})`, icon: Navigation },
              { id: 'HISTORY' as const, label: `Ride History (${historyBookings.length})`, icon: Clock },
              { id: 'PROFILE' as const, label: 'Profile', icon: User },
            ]).map(({ id, label, icon: Icon }) => {
              const active = userTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setUserTab(id);
                    localStorage.setItem('fp_user_tab', id);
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
          <div style={{ maxWidth: 920, margin: '0 auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {sosAlertMsg ? (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: 12, padding: '12px 16px', fontSize: 13, fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{sosAlertMsg}</span>
              <button type="button" onClick={() => { setSosAlertMsg(''); setSosTrackUrl(''); }} style={{ background: 'none', border: 'none', color: '#991b1b', fontWeight: 800, cursor: 'pointer' }}>✕</button>
            </div>
            {sosTrackUrl && (
              <div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(sosTrackUrl)}
                  style={{ background: '#fff', color: '#991b1b', border: '1px solid #fca5a5', borderRadius: 8, padding: '7px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Copy Tracking Link
                </button>
              </div>
            )}
          </div>
        ) : null}

        {userTab === 'PROFILE' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', color: '#fff', borderRadius: 18, padding: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, boxShadow: '0 10px 28px rgba(15,23,42,0.18)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                <div style={{ width: 58, height: 58, borderRadius: 29, flexShrink: 0, background: '#10b981', color: '#052e16', fontWeight: 900, fontSize: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid rgba(255,255,255,0.2)' }}>
                  {(user?.fullName || 'US').slice(0, 2).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 19, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.fullName || 'User'}</div>
                  <div style={{ fontSize: 13, color: '#cbd5e1', marginTop: 2 }}>{user?.mobileNumber || '—'}{user?.email ? ` • ${user.email}` : ''}</div>
                  <span style={{ display: 'inline-block', marginTop: 6, padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', background: 'rgba(16,185,129,0.18)', color: '#34d399', border: '1px solid rgba(16,185,129,0.35)' }}>
                    FleetPulse Member • {bookings.length} Bookings
                  </span>
                </div>
              </div>
              {!editingProfile && (
                <button type="button" className="fp-profile-edit-btn" onClick={() => setEditingProfile(true)} style={{ background: '#fff', color: '#0f172a', border: 'none', borderRadius: 10, padding: '10px 18px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  Edit Profile
                </button>
              )}
            </div>

            {editingProfile ? (
              <div style={st.panel}>
                <h3 style={{ margin: '0 0 12px' }}>Update Profile &amp; Preferences</h3>
                <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                    <div><label style={st.lbl}>Full Name</label><input style={st.inp} value={profForm.fullName} onChange={(e) => setProfForm({ ...profForm, fullName: e.target.value })} required /></div>
                    <div><label style={st.lbl}>Email (Optional)</label><input style={st.inp} type="email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} placeholder="user@example.com" /></div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                    <div><label style={st.lbl}>Home Address</label><PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} value={profForm.homeAddress} onChange={(v) => setProfForm({ ...profForm, homeAddress: v })} placeholder="Home address" /></div>
                    <div><label style={st.lbl}>Office Address</label><PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} value={profForm.officeAddress} onChange={(v) => setProfForm({ ...profForm, officeAddress: v })} placeholder="Office address" /></div>
                    <div><label style={st.lbl}>Preferred Pickup</label><PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} value={profForm.preferredPickup} onChange={(v) => setProfForm({ ...profForm, preferredPickup: v })} placeholder="e.g. Kharadi" /></div>
                    <div><label style={st.lbl}>Preferred Drop</label><PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} value={profForm.preferredDrop} onChange={(v) => setProfForm({ ...profForm, preferredDrop: v })} placeholder="e.g. Hinjewadi" /></div>
                    <div><label style={st.lbl}>Preferred Car Type</label><select style={st.inp} value={profForm.preferredCarType} onChange={(e) => setProfForm({ ...profForm, preferredCarType: e.target.value })}><option value="Sedan">Sedan</option><option value="SUV">SUV</option><option value="Hatchback">Hatchback</option><option value="7 Seater">7 Seater</option></select></div>
                    <div><label style={st.lbl}>Preferred Pickup Time</label><input style={st.inp} type="time" value={profForm.preferredTime} onChange={(e) => setProfForm({ ...profForm, preferredTime: e.target.value })} /></div>
                    <div><label style={st.lbl}>Preferred Drop Time</label><input style={st.inp} type="time" value={profForm.preferredDropTime} onChange={(e) => setProfForm({ ...profForm, preferredDropTime: e.target.value })} /></div>
                    <div><label style={st.lbl}>SOS Emergency Number</label><input style={st.inp} value={profForm.sosNumber} onChange={(e) => setProfForm({ ...profForm, sosNumber: e.target.value })} placeholder="+919876543210" /></div>
                    <div><label style={st.lbl}>SOS Emergency Message</label><input style={st.inp} value={profForm.sosMessage} onChange={(e) => setProfForm({ ...profForm, sosMessage: e.target.value })} placeholder="SOS! I need help." /></div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                    <button type="submit" style={st.btnDark}>Save Changes</button>
                    <button type="button" onClick={() => setEditingProfile(false)} style={st.btnLight}>Cancel</button>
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
                      <strong style={{ fontSize: 13 }}>{user?.homeAddress || 'Not set'}</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Office Address</div>
                      <strong style={{ fontSize: 13 }}>{user?.officeAddress || 'Not set'}</strong>
                    </div>
                  </div>
                </div>
                <div style={st.panel}>
                  <h4 style={{ margin: '0 0 12px', fontSize: 15, color: '#0f172a' }}>Ride Preferences</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Pickup Stop</div>
                      <strong style={{ fontSize: 13 }}>{user?.preferredPickup || 'Not set'}</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Drop Stop</div>
                      <strong style={{ fontSize: 13 }}>{user?.preferredDrop || 'Not set'}</strong>
                    </div>
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={st.lbl}>Car Type</div>
                      <strong style={{ fontSize: 13 }}>{user?.preferredCarType || 'Sedan'}</strong>
                    </div>
                    <div style={{ background: '#eef2ff', padding: 12, borderRadius: 10, border: '1px solid #c7d2fe' }}>
                      <div style={st.lbl}>Pickup / Drop Time</div>
                      <strong style={{ fontSize: 13, color: '#4338ca' }}>
                        {user?.preferredTime || '—'} → {user?.preferredDropTime || '—'}
                      </strong>
                    </div>
                    <div style={{ background: '#fef2f2', padding: 12, borderRadius: 10, border: '1px solid #fecaca', gridColumn: '1 / -1' }}>
                      <div style={st.lbl}>SOS Emergency Contact &amp; Message</div>
                      <strong style={{ fontSize: 13, color: '#991b1b' }}>{user?.sosNumber || 'Not set'}</strong>
                      <div style={{ fontSize: 12, color: '#7f1d1d', marginTop: 4 }}>{user?.sosMessage || 'Default SOS message'}</div>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {profMsg ? <div style={{ color: '#16a34a', fontSize: 13, fontWeight: 700 }}>{profMsg}</div> : null}

            <div style={st.panel}>
              <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>Request Daily Ride Reschedule</h4>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!reqReschedForm.pickupTime) {
                    toast('Select new pickup time', 'error');
                    return;
                  }
                  try {
                    await api.post('/customer/reschedule-requests', reqReschedForm, { headers: { Authorization: `Bearer ${token}` } });
                    toast('Reschedule request sent to Admin & Driver!');
                    setReqReschedForm({ pickupTime: '', dropTime: '', effectiveDate: new Date().toISOString().slice(0, 10), reason: '' });
                    loadData();
                  } catch (err: any) {
                    toast(err?.response?.data?.message || 'Failed to send request', 'error');
                  }
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                  <div><label style={st.lbl}>New Pickup Time</label><input type="time" style={st.inp} value={reqReschedForm.pickupTime} onChange={(e) => setReqReschedForm({ ...reqReschedForm, pickupTime: e.target.value })} required /></div>
                  <div><label style={st.lbl}>New Drop Time</label><input type="time" style={st.inp} value={reqReschedForm.dropTime} onChange={(e) => setReqReschedForm({ ...reqReschedForm, dropTime: e.target.value })} /></div>
                  <div><label style={st.lbl}>Effective Date</label><DateInputDMY style={st.inp} value={reqReschedForm.effectiveDate} onChange={(v) => setReqReschedForm({ ...reqReschedForm, effectiveDate: v })} /></div>
                  <div><label style={st.lbl}>Reason</label><input style={st.inp} value={reqReschedForm.reason} onChange={(e) => setReqReschedForm({ ...reqReschedForm, reason: e.target.value })} placeholder="e.g. Office shift changed" /></div>
                </div>
                <div>
                  <button type="submit" style={{ ...st.btnDark, background: '#d97706' }}>Request Reschedule</button>
                </div>
              </form>
              {reschedReqs.length > 0 && (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {reschedReqs.slice(0, 5).map((rr) => (
                    <div key={rr.id} style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                      <span>
                        <strong>{rr.pickupTime}{rr.dropTime ? ` → ${rr.dropTime}` : ''}</strong>
                        {rr.effectiveDate ? ` (from ${new Date(rr.effectiveDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })})` : ''} — {rr.reason}
                      </span>
                      <span style={{ fontWeight: 700, color: rr.status === 'APPROVED' ? '#16a34a' : rr.status === 'REJECTED' ? '#dc2626' : '#d97706' }}>{rr.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={st.panel}>
              <h4 style={{ margin: '0 0 10px', fontSize: 15, color: '#0f172a' }}>Report Issue / Support Complaint</h4>
              <form onSubmit={submitComplaint} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={st.lbl}>Category</label>
                    <select style={st.inp} value={compForm.category} onChange={(e) => setCompForm({ ...compForm, category: e.target.value })}>
                      <option value="Route / Delay">Route / Delay</option>
                      <option value="Driver Behavior">Driver Behavior</option>
                      <option value="Vehicle Condition">Vehicle Condition</option>
                      <option value="Payment / Fare">Payment / Fare</option>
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
                  <input style={st.inp} value={compForm.description} onChange={(e) => setCompForm({ ...compForm, description: e.target.value })} placeholder="Describe what happened..." required />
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
        ) : userTab === 'HISTORY' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18 }}>Ride History ({historyBookings.length})</h3>
                <div style={{ fontSize: 12, color: '#64748b' }}>Past completed and cancelled bookings</div>
              </div>
              <button type="button" onClick={() => loadData()} style={st.btnLight}>Refresh</button>
            </div>
            {historyBookings.length === 0 ? (
              <div style={st.panel}>No past rides yet.</div>
            ) : (
              historyBookings.map((b) => (
                <div key={b.id} style={st.panel}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                    <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: '#eef2ff', color: '#4338ca' }}>
                      Seat {b.seatNumber}
                    </span>
                    <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: b.status === 'NOT_COMING' ? '#fee2e2' : '#e0f2fe', color: b.status === 'NOT_COMING' ? '#b91c1c' : '#0369a1' }}>
                      {b.rideStatus === 'RIDE_ENDED' ? 'Ride Ended' : b.status}
                    </span>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{b.pickupStop} → {b.dropStop}</div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                    Driver: {b.driverName} ({b.driverMobile}) • {b.vehicleRegistration || '—'} • {b.paymentMethod || 'UPI'} (₹{b.fareAmount || 250})
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
            <div style={st.panel}>
              <h3 style={{ marginTop: 0 }}>Find Best Matching Rides</h3>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <PlaceAutocompleteInput tokenKey="fp_cust_token" containerStyle={{ flex: 1, minWidth: 160 }} style={st.inp} placeholder="Boarding Stop" value={prefPickup} onChange={setPrefPickup} />
                <PlaceAutocompleteInput tokenKey="fp_cust_token" containerStyle={{ flex: 1, minWidth: 160 }} style={st.inp} placeholder="Drop Stop" value={prefDrop} onChange={setPrefDrop} />
                <input type="time" style={{ ...st.inp, width: 130 }} value={desiredTime || user?.preferredTime || ''} onChange={(e) => setDesiredTime(e.target.value)} title="Desired Time" />
                <button type="button" onClick={() => loadData()} style={st.btnDark}>Search Rides</button>
              </div>
            </div>
        {rides.map((r) => {
          const seats = SEATS_BY_TYPE[r.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
          const occ: string[] = Array.isArray(r.occupiedSeats) ? r.occupiedSeats : [];
          const existingBooking = bookings.find((b) => b.rideId === r.rideId && b.status !== 'NOT_COMING' && b.status !== 'RESCHEDULED_RELEASED');
          const renderSeatBtn = (sid: string) => {
            const isMine = existingBooking?.seatNumber === sid;
            const taken = occ.includes(sid) && !isMine;
            const sel = existingBooking ? switchTarget[existingBooking.id] === sid : selectedSeat[r.rideId] === sid;
            return (
              <button
                key={sid}
                type="button"
                disabled={isMine || (!existingBooking && taken)}
                onClick={() => {
                  if (existingBooking) {
                    setSwitchTarget((p) => ({ ...p, [existingBooking.id]: sid }));
                  } else {
                    setSelectedSeat((p) => ({ ...p, [r.rideId]: sid }));
                  }
                }}
                style={{
                  minWidth: 64,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px solid ' + (isMine ? '#16a34a' : sel ? '#4f46e5' : '#cbd5e1'),
                  background: isMine ? '#dcfce7' : taken ? '#e2e8f0' : sel ? '#5b21b6' : '#fff',
                  color: isMine ? '#15803d' : taken ? '#64748b' : sel ? '#fff' : '#0f172a',
                  fontWeight: 700,
                  cursor: isMine || (!existingBooking && taken) ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  fontSize: 12,
                }}
              >
                <span>{sid}</span>
                <span style={{ fontSize: 10, fontWeight: 600 }}>
                  {isMine ? 'Your Seat' : sel ? 'Selected' : taken ? 'Taken' : 'Open'}
                </span>
              </button>
            );
          };
          return (
            <div key={r.rideId} style={st.panel}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <strong>{r.driverName} • {r.carType} ({r.availableSeats?.length}/{r.totalSeats} free)</strong>
                {existingBooking && (
                  <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: '#dcfce7', color: '#15803d' }}>
                    Booked: Seat {existingBooking.seatNumber}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: '#52525b', margin: '6px 0' }}>{(r.stops || []).map((s: any) => `${s.stopOrder}. ${s.stopName}`).join(' → ') || `${r.pickupAddress} → ${r.destinationAddress || ''}`}</div>
              <div style={{ background: '#f5f3ff', border: '1px solid #e9d5ff', borderRadius: 14, padding: 14, margin: '10px 0', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
                  {renderSeatBtn('1A')}
                  <div style={{ minWidth: 64, padding: '8px 10px', borderRadius: 10, background: '#e2e8f0', color: '#334155', fontWeight: 700, fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Driver</div>
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                  {['2A', '2B', '2C'].map(renderSeatBtn)}
                </div>
                {seats.includes('3A') && (
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                    {['3A', '3B'].map(renderSeatBtn)}
                  </div>
                )}
              </div>
              {existingBooking ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    style={{ ...st.inp, width: 130 }}
                    value={switchTarget[existingBooking.id] || seats.find((s) => s !== existingBooking.seatNumber) || ''}
                    onChange={(e) => setSwitchTarget((p) => ({ ...p, [existingBooking.id]: e.target.value }))}
                  >
                    {seats.filter((s) => s !== existingBooking.seatNumber).map((s) => (
                      <option key={s} value={s}>{s} {occ.includes(s) ? '(Taken)' : '(Open)'}</option>
                    ))}
                  </select>
                  <input
                    style={{ ...st.inp, flex: 1, minWidth: 160 }}
                    placeholder="Reason to switch seat"
                    value={switchReason[existingBooking.id] || ''}
                    onChange={(e) => setSwitchReason((p) => ({ ...p, [existingBooking.id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    disabled={!!switchLoading[existingBooking.id] || !!switchPending[existingBooking.id]}
                    onClick={() => requestSwitch(existingBooking)}
                    style={{
                      ...st.btnDark,
                      background: '#5b21b6',
                      opacity: switchLoading[existingBooking.id] || switchPending[existingBooking.id] ? 0.65 : 1,
                      cursor: switchLoading[existingBooking.id] || switchPending[existingBooking.id] ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {switchLoading[existingBooking.id]
                      ? 'Requesting...'
                      : switchPending[existingBooking.id]
                      ? `Requested to Driver (${switchPending[existingBooking.id]})`
                      : 'Switch Seat'}
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    style={{ ...st.inp, width: 150 }}
                    value={paymentMethod[r.rideId] || 'UPI'}
                    onChange={(e) => setPaymentMethod((p) => ({ ...p, [r.rideId]: e.target.value }))}
                    aria-label="Payment Method"
                  >
                    <option value="UPI">UPI (₹250)</option>
                    <option value="Cash">Cash (₹250)</option>
                    <option value="Card">Card (₹250)</option>
                    <option value="Corporate Pass">Corporate Pass</option>
                  </select>
                  <button type="button" onClick={() => confirmSeat(r)} style={st.btnDark}>Accept Ride &amp; Confirm Seat</button>
                </div>
              )}
            </div>
          );
        })}
        <h3>My Active Bookings ({activeBookings.length})</h3>
        {activeBookings.map((b) => (
          <div key={b.id} style={st.panel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>Seat {b.seatNumber} • {b.status}</strong> — {b.pickupStop} → {b.dropStop} <span style={{ fontSize: 12, color: '#64748b' }}>({b.paymentMethod || 'UPI'} • ₹{b.fareAmount || 250})</span>
                {b.rescheduledTime && (
                  <span style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: 'rgba(245,158,11,0.16)', color: '#d97706' }}>
                    New Time: {b.rescheduledTime}
                  </span>
                )}
              </div>
              {b.bookingOtp && b.status !== 'NOT_COMING' && (
                <span style={{ padding: '4px 12px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: b.otpVerified ? '#dcfce7' : '#eef2ff', color: b.otpVerified ? '#15803d' : '#4338ca' }}>
                  {b.otpVerified ? `OTP Verified ✓ (${b.bookingOtp})` : `Boarding OTP: ${b.bookingOtp} (Share with Driver)`}
                </span>
              )}
            </div>
            {b.status !== 'NOT_COMING' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <button type="button" onClick={() => reportDelay(b.id, 10)} style={st.btnLight}>+10m Delay</button>
                <button
                  type="button"
                  onClick={() => {
                    if (reschedBookingId === b.id) {
                      setReschedBookingId(null);
                    } else {
                      setReschedBookingId(b.id);
                      setReschedTime(b.rescheduledTime || user?.preferredTime || '09:00');
                      setReschedReason('');
                    }
                  }}
                  style={{ ...st.btnLight, borderColor: '#f59e0b', color: '#d97706' }}
                >
                  Reschedule Time
                </button>
                <button type="button" onClick={() => markNotComing(b.id)} style={{ ...st.btnDark, background: '#dc2626' }}>Not Coming</button>
                <select
                  style={{ ...st.inp, width: 130 }}
                  value={switchTarget[b.id] || (SEATS_BY_TYPE[b.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan).find((s) => s !== b.seatNumber) || ''}
                  onChange={(e) => setSwitchTarget((p) => ({ ...p, [b.id]: e.target.value }))}
                >
                  {(SEATS_BY_TYPE[b.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan)
                    .filter((s) => s !== b.seatNumber)
                    .map((s) => {
                      const taken = Array.isArray(b.occupiedSeats) && b.occupiedSeats.includes(s);
                      return (
                        <option key={s} value={s}>
                          {s} {taken ? '(Taken)' : '(Open)'}
                        </option>
                      );
                    })}
                </select>
                <input style={{ ...st.inp, flex: 1 }} placeholder="Reason to switch seat" value={switchReason[b.id] || ''} onChange={(e) => setSwitchReason((p) => ({ ...p, [b.id]: e.target.value }))} />
                <button
                  type="button"
                  disabled={!!switchLoading[b.id] || !!switchPending[b.id]}
                  onClick={() => requestSwitch(b)}
                  style={{
                    ...st.btnDark,
                    background: '#5b21b6',
                    opacity: switchLoading[b.id] || switchPending[b.id] ? 0.65 : 1,
                    cursor: switchLoading[b.id] || switchPending[b.id] ? 'not-allowed' : 'pointer',
                  }}
                >
                  {switchLoading[b.id] ? 'Requesting...' : switchPending[b.id] ? `Requested to Driver (${switchPending[b.id]})` : 'Request Switch'}
                </button>
              </div>
            )}
            {reschedBookingId === b.id && (
              <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Reschedule Daily Ride Time</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input type="time" style={{ ...st.inp, width: 130 }} value={reschedTime} onChange={(e) => setReschedTime(e.target.value)} />
                  <input style={{ ...st.inp, flex: 1, minWidth: 160 }} placeholder="Reason (e.g. Shift timing changed)" value={reschedReason} onChange={(e) => setReschedReason(e.target.value)} />
                  <button type="button" onClick={() => submitReschedule(b.id)} style={{ ...st.btnDark, background: '#d97706' }}>Save New Time</button>
                  <button type="button" onClick={() => setReschedBookingId(null)} style={st.btnLight}>Cancel</button>
                </div>
                <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={reschedDaily} onChange={(e) => setReschedDaily(e.target.checked)} />
                  <span>Also update my daily preferred pickup time (current seat will be freed)</span>
                </label>
                <div style={{ fontSize: 12, paddingTop: 6, borderTop: '1px solid rgba(245,158,11,0.25)' }}>
                  <strong>Available Cars for {reschedTime || 'New Time'}:</strong>
                  {(() => {
                    const toMins = (t?: string) => {
                      if (!t || !t.includes(':')) return null;
                      const [hh, mm] = t.slice(0, 5).split(':').map(Number);
                      return Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : null;
                    };
                    const targetM = toMins(reschedTime);
                    const withinWindow = (dep?: string) => {
                      if (targetM === null) return true;
                      const dm = toMins(dep);
                      if (dm === null) return true;
                      return Math.abs(dm - targetM) <= 120;
                    };
                    const availLive = rides
                      .filter((rr) => rr.rideId !== b.rideId && (rr.availableSeats?.length || 0) > 0 && withinWindow(rr.departureTime))
                      .sort((a, c) => Math.abs((toMins(a.departureTime) ?? 0) - (targetM ?? 0)) - Math.abs((toMins(c.departureTime) ?? 0) - (targetM ?? 0)));
                    const availSched = schedMatches
                      .filter((sr) => (sr.availableSeats?.length || 0) > 0 && withinWindow(sr.departureTime))
                      .sort((a, c) => Math.abs((toMins(a.departureTime) ?? 0) - (targetM ?? 0)) - Math.abs((toMins(c.departureTime) ?? 0) - (targetM ?? 0)));
                    if (availLive.length === 0 && availSched.length === 0) {
                      return <div style={{ color: '#94a3b8', marginTop: 4 }}>No cars available within ±2 hours of {reschedTime || 'selected time'}. Try another time or save to request a schedule change.</div>;
                    }
                    const allAvail = [
                      ...availLive.map((rr) => ({ ...rr, _key: `live-${rr.rideId}`, _target: { rideId: rr.rideId }, _icon: '🚕', _timeLabel: rr.departureTime || 'Live' })),
                      ...availSched.map((sr) => ({ ...sr, _key: `sched-${sr.scheduleId}`, _target: { scheduleId: sr.scheduleId }, _icon: '🗓️', _timeLabel: sr.departureTime || 'Scheduled' })),
                    ];
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                        {allAvail.map((car) => {
                          const isOpen = selectedReschedCar === car._key;
                          const carSeats = SEATS_BY_TYPE[car.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
                          const carOcc: string[] = Array.isArray(car.occupiedSeats) ? car.occupiedSeats : [];
                          const chosenSeat = reschedSeat[car._key] || car.availableSeats[0] || '';
                          const renderMiniSeat = (sid: string) => {
                            const taken = carOcc.includes(sid);
                            const sel = chosenSeat === sid;
                            return (
                              <button
                                key={sid}
                                type="button"
                                disabled={taken}
                                onClick={() => setReschedSeat((p) => ({ ...p, [car._key]: sid }))}
                                style={{
                                  minWidth: 56,
                                  padding: '6px 8px',
                                  borderRadius: 8,
                                  border: sel ? '2px solid #16a34a' : '1px solid #475569',
                                  background: taken ? '#e2e8f0' : sel ? '#dcfce7' : '#1e293b',
                                  color: taken ? '#64748b' : sel ? '#15803d' : '#f8fafc',
                                  fontWeight: 700,
                                  fontSize: 11,
                                  cursor: taken ? 'not-allowed' : 'pointer',
                                  textAlign: 'center',
                                }}
                              >
                                <div>{sid}</div>
                                <div style={{ fontSize: 10 }}>{taken ? 'Taken' : sel ? 'Selected' : 'Open'}</div>
                              </button>
                            );
                          };
                          return (
                            <div key={car._key} style={{ padding: 10, borderRadius: 10, border: isOpen ? '1.5px solid #f59e0b' : '1px solid rgba(245,158,11,0.3)' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                <span>{car._icon} <strong>{car.driverName}</strong> • {car.vehicleRegistration || car.carType} ({car.availableSeats.length} seats free) • {car._timeLabel} ({car.pickupAddress} → {car.destinationAddress})</span>
                                <button
                                  type="button"
                                  onClick={() => setSelectedReschedCar(isOpen ? null : car._key)}
                                  style={{ ...st.btnLight, height: 30, padding: '0 12px', fontSize: 12 }}
                                >
                                  {isOpen ? 'Hide Seats' : 'Select Car'}
                                </button>
                              </div>
                              {isOpen && (
                                <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: 'rgba(15,23,42,0.45)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                                    {carSeats.includes('1A') && renderMiniSeat('1A')}
                                    <div style={{ minWidth: 56, padding: '6px 8px', borderRadius: 8, background: '#e2e8f0', color: '#475569', fontWeight: 700, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Driver</div>
                                  </div>
                                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                                    {['2A', '2B', '2C'].filter((s) => carSeats.includes(s)).map(renderMiniSeat)}
                                  </div>
                                  {carSeats.some((s) => s.startsWith('3')) && (
                                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                                      {['3A', '3B'].filter((s) => carSeats.includes(s)).map(renderMiniSeat)}
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => rescheduleAndConfirmCar(b.id, car._target, chosenSeat, car.pickupAddress, car.destinationAddress)}
                                    style={{ ...st.btnDark, background: '#16a34a', marginTop: 4, padding: '8px 18px', fontSize: 12 }}
                                  >
                                    Confirm Seat {chosenSeat}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
            {Array.isArray(b.incomingSwitchRequests) && b.incomingSwitchRequests.length > 0 && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {b.incomingSwitchRequests.map((sw: any) => (
                  <div key={sw.id} style={{ padding: 12, borderRadius: 10, background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.35)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ fontSize: 13 }}>
                      <strong>{sw.requesterName}</strong> wants to swap seats with you (<strong>{sw.fromSeat} ↔ {sw.toSeat}</strong>) — &ldquo;{sw.reason}&rdquo;
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" onClick={() => respondIncomingSwitch(sw.id, 'APPROVED')} style={{ ...st.btnDark, background: '#16a34a', padding: '6px 12px' }}>Accept Swap</button>
                      <button type="button" onClick={() => respondIncomingSwitch(sw.id, 'REJECTED')} style={{ ...st.btnDark, background: '#dc2626', padding: '6px 12px' }}>Decline</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
          </>
        )}
          </div>
        </main>
      </div>
    </div>
  );
};

const st: Record<string, React.CSSProperties> = {
  wrap: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)', padding: 20, fontFamily: 'system-ui, -apple-system, sans-serif' },
  card: { width: '100%', maxWidth: 430, background: '#fff', borderRadius: 20, padding: 28, boxShadow: '0 20px 50px rgba(0,0,0,0.28)' },
  logoBadge: { width: 44, height: 44, borderRadius: 12, background: '#10b981', color: '#052e16', fontWeight: 900, fontSize: 16, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  tabTrack: { display: 'flex', background: '#f1f5f9', borderRadius: 12, padding: 4, gap: 4, marginBottom: 18 },
  tabBtn: { flex: 1, height: 38, border: 'none', borderRadius: 9, background: 'transparent', color: '#64748b', fontWeight: 700, fontSize: 13, cursor: 'pointer' },
  tabBtnActive: { background: '#0f172a', color: '#fff', boxShadow: '0 2px 6px rgba(15,23,42,0.18)' },
  panel: { background: '#fff', borderRadius: 14, padding: 18, border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(15,23,42,0.04)' },
  lbl: { display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 5 },
  inp: { width: '100%', height: 42, padding: '0 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 14, color: '#0f172a', background: '#f8fafc', boxSizing: 'border-box' },
  btnDark: { height: 44, padding: '0 18px', borderRadius: 10, border: 'none', background: '#0f172a', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' },
  btnLight: { height: 40, padding: '0 16px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontWeight: 700, fontSize: 13, cursor: 'pointer' },
};
