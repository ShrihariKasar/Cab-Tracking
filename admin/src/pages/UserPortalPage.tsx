import React, { useEffect, useRef, useState } from 'react';
import waqtLogo from '../assets/waqt-logo.png';
import axios from 'axios';
import { motion } from 'framer-motion';
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Clock, Eye, EyeOff, History, MapPin, Menu, Navigation, User, X } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { DateInputDMY } from '../components/DateInputDMY';
import { RouteStopsMap, RouteMapStop } from '../components/RouteStopsMap';
import { VRCallButton } from '../components/VRCallButton';
import { VRVoiceCallHost } from '../components/VRVoiceCallManager';
import { ConfirmModal } from '../components/ConfirmModal';
import { NotificationBell } from '../components/NotificationBell';
import { VehicleSvg } from '../components/VehicleSvg';
import { CapacityProgress, EmptyState, GuardBadge, RouteTimeline, SegmentedControl, StatusBadge, needsNightGuard } from '../components/MobilityUI';
import { ThemeToggle, toast } from '../components/AppControls';

const api = axios.create({ baseURL: '/api' });

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const getIstNow = (offsetDays = 0) => {
  const d = new Date(Date.now() + 330 * 60 * 1000 + offsetDays * 86400 * 1000);
  const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return { iso, hour: d.getUTCHours() };
};

export const UserPortalPage: React.FC = () => {
  const [token, setToken] = useState(() => localStorage.getItem('fp_cust_token') || '');
  const [user, setUser] = useState<any>(() => {
    try {
      return JSON.parse(localStorage.getItem('fp_cust_user') || 'null');
    } catch {
      return null;
    }
  });
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [authErr, setAuthErr] = useState('');

  const [userTab, setUserTab] = useState<'REQUESTS' | 'SCHEDULE' | 'HISTORY' | 'PROFILE'>(
    () => {
      const saved = localStorage.getItem('fp_user_tab');
      return saved === 'PROFILE' || saved === 'SCHEDULE' || saved === 'HISTORY' ? saved : 'REQUESTS';
    }
  );
  const [histFilter, setHistFilter] = useState<'ALL' | 'PENDING' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NOT_COMING'>('ALL');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [calSelectedDate, setCalSelectedDate] = useState<string | null>(null);

  // Ride request / schedule form
  const [reqType, setReqType] = useState<'NOW' | 'SCHEDULED'>('NOW');
  const [pickupAddress, setPickupAddress] = useState('');
  const [dropAddress, setDropAddress] = useState('');
  const [schedDate, setSchedDate] = useState(() => (getIstNow(0).hour >= 18 ? getIstNow(1).iso : getIstNow(0).iso));
  const [schedTime, setSchedTime] = useState('09:00');
  const [schedDropTime, setSchedDropTime] = useState('18:00');
  const [seatsRequested, setSeatsRequested] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [reschedReqId, setReschedReqId] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reschedTime, setReschedTime] = useState('09:00');
  const [reschedNotes, setReschedNotes] = useState('');

  // Presentation-only confirmation state
  const [confirmDlg, setConfirmDlg] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'danger' | 'warning';
    action: (() => Promise<void>) | null;
  }>({ open: false, title: '', description: '', confirmLabel: 'Confirm', variant: 'danger', action: null });
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [cancelModal, setCancelModal] = useState<{ id: string; mode: 'CANCEL' | 'NO_SHOW'; reason: string } | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<Array<{ id: string; label: string; slotTime: string; slotType: string }>>([]);
  const formatSlotTime = (hhmm: string) => {
    const [hStr, mStr] = String(hhmm || '09:00').split(':');
    const h = Number(hStr || 0);
    return `${String(h % 12 || 12).padStart(2, '0')}:${mStr || '00'} ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const CANCEL_REASON_PRESETS = [
    'Change of plans',
    'Work from home / Leave',
    'Taking personal vehicle',
    'Booked by mistake',
    'Driver delay',
    'Emergency',
  ];

  // Profile
  const [editingProfile, setEditingProfile] = useState(false);
  const editingProfileRef = useRef(false);
  useEffect(() => {
    editingProfileRef.current = editingProfile;
  }, [editingProfile]);
  const [profForm, setProfForm] = useState({ fullName: '', email: '', gender: '', homeAddress: '', officeAddress: '', sosNumber: '', sosMessage: '' });
  const [sosOpen, setSosOpen] = useState(false);
  const [sosBusy, setSosBusy] = useState(false);
  const [sosNumInput, setSosNumInput] = useState('');
  const [sosMsgInput, setSosMsgInput] = useState('SOS! I need immediate help.');
  const [sosResult, setSosResult] = useState<{ trackUrl: string; sosNumber: string; message: string } | null>(null);

  const loadData = async (tok = token) => {
    if (!tok) return;
    const headers = { Authorization: `Bearer ${tok}` };
    try {
      const [rRes, pRes, slotsRes] = await Promise.all([
        api.get('/dispatch/requests', { headers }),
        api.get('/customers/me', { headers }),
        api.get('/time-slots', { headers }).catch(() => ({ data: { data: [] } })),
      ]);
      setRequests(rRes.data?.data || []);
      setAvailableSlots(Array.isArray(slotsRes.data?.data) ? slotsRes.data.data : []);
      const p = pRes.data?.data;
      if (p) {
        setUser((prev: any) => ({ ...(prev || {}), ...p }));
        localStorage.setItem('fp_cust_user', JSON.stringify({ ...(user || {}), ...p }));
        setPickupAddress(p.preferredPickup || p.homeAddress || '');
        setDropAddress(p.preferredDrop || p.officeAddress || '');
        if (p.preferredTime) setSchedTime(p.preferredTime);
        if (p.preferredDropTime) setSchedDropTime(p.preferredDropTime);
        if (!editingProfileRef.current) {
          setProfForm({
            fullName: p.fullName || '',
            email: p.email || '',
            gender: p.gender || '',
            homeAddress: p.homeAddress || '',
            officeAddress: p.officeAddress || '',
            sosNumber: p.sosNumber || '',
            sosMessage: p.sosMessage || 'SOS! I need immediate help.',
          });
        }
      }
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    if (!token) return;
    loadData(token);
    const s = io('/', {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    setLiveSocket(s);
    s.on('dispatch:updated', () => {
      loadData(token);
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    s.on('notification:new', () => {
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    // Reconnect promptly when returning from lock screen / switching apps on iPhone Chrome
    const wakeSocket = () => {
      if (document.visibilityState === 'visible' && !s.connected) {
        s.connect();
      }
    };
    document.addEventListener('visibilitychange', wakeSocket);
    window.addEventListener('pageshow', wakeSocket);
    window.addEventListener('focus', wakeSocket);
    const id = setInterval(() => loadData(token), 6000);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', wakeSocket);
      window.removeEventListener('pageshow', wakeSocket);
      window.removeEventListener('focus', wakeSocket);
      setLiveSocket(null);
      s.disconnect();
    };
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

  const findDuplicateActiveRide = (pickup: string, drop: string, type: 'NOW' | 'SCHEDULED', dateIso: string) => {
    const pNorm = pickup.trim().toLowerCase();
    const dNorm = drop.trim().toLowerCase();
    const todayIso = new Date().toISOString().slice(0, 10);
    const targetDay = type === 'SCHEDULED' ? dateIso.slice(0, 10) : todayIso;
    return requests.find((r) => {
      if (!['PENDING', 'ASSIGNED', 'IN_PROGRESS'].includes((r.status || '').toUpperCase())) return false;
      if ((r.pickupAddress || '').trim().toLowerCase() !== pNorm) return false;
      if ((r.dropAddress || '').trim().toLowerCase() !== dNorm) return false;
      const rDay = String(r.scheduledAt || r.createdAt || '').slice(0, 10);
      return (r.requestType === 'NOW' && type === 'NOW') || rDay === targetDay;
    });
  };

  const promptRescheduleExisting = (existing: any, message?: string) => {
    const reqId = existing?.id || existing?.existingRequestId;
    if (!reqId) {
      toast(message || 'You already have an active ride for this route.', 'error');
      return;
    }
    setConfirmDlg({
      open: true,
      title: 'Ride Already Exists',
      description: message || 'You already have an active ride for this route on this date. Would you like to reschedule it instead?',
      confirmLabel: 'Reschedule Existing Ride',
      variant: 'warning',
      action: async () => {
        const dt = String(existing.scheduledAt || '');
        setCalSelectedDate(null);
        setUserTab('REQUESTS');
        localStorage.setItem('fp_user_tab', 'REQUESTS');
        setReschedReqId(reqId);
        setReschedDate(dt.slice(0, 10) || new Date().toISOString().slice(0, 10));
        setReschedTime(dt.slice(11, 16) || schedTime || '09:00');
        setReschedNotes(existing.notes || '');
      },
    });
  };

  const submitRideRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickupAddress.trim() || !dropAddress.trim()) {
      toast('Enter both Pickup and Drop locations', 'error');
      return;
    }
    const dup = findDuplicateActiveRide(pickupAddress, dropAddress, reqType, schedDate);
    if (dup) {
      promptRescheduleExisting(dup);
      return;
    }
    setSubmitting(true);
    try {
      await api.post(
        '/dispatch/requests',
        {
          pickupAddress: pickupAddress.trim(),
          dropAddress: dropAddress.trim(),
          requestType: reqType,
          scheduledAt: reqType === 'SCHEDULED' ? `${schedDate}T${schedTime}` : null,
          seatsRequested,
          notes: notes.trim() || null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast(reqType === 'SCHEDULED' ? 'Scheduled ride request sent to Admin!' : 'Ride request sent to Admin!');
      setNotes('');
      setSeatsRequested(1);
      loadData();
    } catch (err: any) {
      if (err?.response?.status === 409 && err?.response?.data?.code === 'DUPLICATE_ROUTE_RIDE') {
        promptRescheduleExisting(err.response.data.data, err.response.data.message);
      } else {
        toast(err?.response?.data?.message || 'Unable to submit request', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const cancelRequest = async (id: string, reason: string) => {
    try {
      await api.patch(
        `/dispatch/requests/${id}/status`,
        { status: 'CANCELLED', cancelReason: reason.trim() },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast('Ride cancelled & seat freed', 'info');
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to cancel ride', 'error');
    }
  };

  const submitReschedule = async (id: string) => {
    if (!reschedDate || !reschedTime) {
      toast('Select new date and time', 'error');
      return;
    }
    try {
      await api.patch(
        `/dispatch/requests/${id}/status`,
        { action: 'RESCHEDULE', scheduledAt: `${reschedDate}T${reschedTime}`, notes: reschedNotes.trim() || undefined },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast('Ride rescheduled! Seat freed & Admin notified.');
      setReschedReqId(null);
      setReschedNotes('');
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to reschedule ride', 'error');
    }
  };

  const updateAttendance = async (id: string, attendance: 'COMING' | 'NOT_COMING', reason?: string) => {
    try {
      const res = await api.patch(
        `/dispatch/requests/${id}/status`,
        { action: 'ATTENDANCE', attendance, ...(reason ? { cancelReason: reason.trim() } : {}) },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const hidden = res.data?.data?.hiddenFromAdmin;
      if (attendance === 'COMING') {
        toast('Marked as Coming!');
      } else if (hidden) {
        toast('Marked No Show (2+ hrs before trip) — removed from Admin list & seat freed.', 'info');
      } else {
        toast('Marked No Show (within 2 hrs) — Admin notified with No Show tag.', 'info');
      }
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to update attendance', 'error');
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.patch(
        '/customers/me',
        {
          fullName: profForm.fullName.trim(),
          email: profForm.email.trim() || null,
          gender: profForm.gender || null,
          sosNumber: profForm.sosNumber.trim() || null,
          sosMessage: profForm.sosMessage.trim() || null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setEditingProfile(false);
      editingProfileRef.current = false;
      toast('Profile updated!');
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Failed to update profile', 'error');
    }
  };

  const logout = () => {
    localStorage.removeItem('fp_cust_token');
    localStorage.removeItem('fp_cust_user');
    localStorage.removeItem('fp_user_tab');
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
            <h2 style={{ margin: '12px 0 4px', fontSize: 24, fontWeight: 800 }}>User Sign In</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fp-muted, #64748b)' }}>WAQT Ride · Request &amp; schedule rides with live stop tracking</p>
          </div>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={st.lbl}>Mobile Number</label>
              <input style={st.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="+15550000003" />
            </div>
            <div>
              <label style={st.lbl}>Password</label>
              <div style={{ position: 'relative' }}>
                <input style={{ ...st.inp, paddingRight: 40 }} type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" />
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
            <button type="submit" style={{ ...st.btnPrimary, width: '100%', marginTop: 4 }}>Sign In</button>
          </form>
          {authErr ? <div style={{ color: '#EF4444', fontSize: 12.5, marginTop: 12, textAlign: 'center', fontWeight: 600 }}>{authErr}</div> : null}
        </motion.div>
      </div>
    );
  }

  const activeRequests = requests.filter((r) => r.status === 'PENDING' || r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS');
  const istNow = getIstNow(0);
  const isAfter6Pm = istNow.hour >= 18;
  const todayLocalIso = istNow.iso;
  const todayBookingClosed = isAfter6Pm && (reqType === 'NOW' || schedDate <= todayLocalIso);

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
          <button
            type="button"
            onClick={() => {
              setSosNumInput(user?.sosNumber || profForm.sosNumber || '');
              setSosMsgInput(user?.sosMessage || profForm.sosMessage || 'SOS! I need immediate help.');
              setSosResult(null);
              setSosOpen(true);
            }}
            style={{
              background: '#DC2626',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              padding: '6px 11px',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <AlertTriangle size={14} />
            <span>SOS</span>
          </button>
          <NotificationBell
            tokenKey="fp_cust_token"
            onSelectNotification={(n) => {
              const txt = `${n.title || ''} ${n.message || ''}`.toLowerCase();
              const nextTab: 'REQUESTS' | 'SCHEDULE' | 'HISTORY' =
                txt.includes('cancel') || txt.includes('completed') || txt.includes('not coming') || txt.includes('no show')
                  ? 'HISTORY'
                  : txt.includes('schedule')
                  ? 'SCHEDULE'
                  : 'REQUESTS';
              setUserTab(nextTab);
              localStorage.setItem('fp_user_tab', nextTab);
            }}
          />
          <ThemeToggle />
          <button type="button" onClick={logout} style={st.btnOutlineDark}>Sign Out</button>
        </div>
      </header>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div className={`fp-admin-backdrop ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />
        <aside className={`fp-admin-sidebar ${mobileNavOpen ? 'open' : ''}`} style={st.sidebar}>
          <div style={st.sbNav}>
            {([
              { id: 'REQUESTS' as const, label: `Ride Requests (${activeRequests.length})`, icon: Navigation },
              { id: 'SCHEDULE' as const, label: 'Schedule Ride', icon: CalendarClock },
              { id: 'HISTORY' as const, label: `Ride History (${requests.length})`, icon: History },
              { id: 'PROFILE' as const, label: 'Profile', icon: User },
            ]).map((t) => {
              const Icon = t.icon;
              const active = userTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setUserTab(t.id);
                    localStorage.setItem('fp_user_tab', t.id);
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
          <div className="fp-admin-page" style={{ maxWidth: 960, margin: '0 auto', padding: '20px 18px 40px', display: 'flex', flexDirection: 'column', gap: 18 }}>
            {userTab === 'SCHEDULE' ? (() => {
              const year = calMonth.getFullYear();
              const month = calMonth.getMonth();
              const firstDay = new Date(year, month, 1).getDay();
              const daysInMonth = new Date(year, month + 1, 0).getDate();
              const todayIso = getIstNow(0).iso;
              const monthLabel = calMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
              const scheduledDates = new Set(
                requests
                  .filter((r) => r.scheduledAt && r.status !== 'CANCELLED')
                  .map((r) => String(r.scheduledAt).slice(0, 10))
              );
              const cells: Array<number | null> = [
                ...Array.from({ length: firstDay }, () => null),
                ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
              ];
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div className="fp-floating-card" style={st.panel}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                      <div style={{ flex: '1 1 200px' }}>
                        <h3 style={{ margin: 0, fontSize: 18 }}>Schedule a Ride</h3>
                        <div style={{ fontSize: 12.5, color: 'var(--fp-muted, #64748b)', marginTop: 3 }}>
                          Tap a date on the calendar to choose pickup &amp; drop locations
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%', maxWidth: 260, background: 'var(--fp-surface-2, #f8fafc)', padding: '4px 6px', borderRadius: 12, border: '1px solid var(--fp-border, #e2e8f0)' }}>
                        <button
                          type="button"
                          style={{ ...st.btnLight, minHeight: 34, width: 34, padding: 0, justifyContent: 'center' }}
                          onClick={() => setCalMonth(new Date(year, month - 1, 1))}
                          aria-label="Previous month"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <strong style={{ fontSize: 13.5, textAlign: 'center', whiteSpace: 'nowrap' }}>{monthLabel}</strong>
                        <button
                          type="button"
                          style={{ ...st.btnLight, minHeight: 34, width: 34, padding: 0, justifyContent: 'center' }}
                          onClick={() => setCalMonth(new Date(year, month + 1, 1))}
                          aria-label="Next month"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, textAlign: 'center', marginBottom: 6 }}>
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                        <div key={d} style={{ fontSize: 11, fontWeight: 700, color: 'var(--fp-muted, #64748b)', padding: '4px 0' }}>{d}</div>
                      ))}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
                      {cells.map((day, idx) => {
                        if (!day) return <div key={`empty-${idx}`} />;
                        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                        const isPast = dateStr < todayLocalIso || (isAfter6Pm && dateStr === todayLocalIso);
                        const isSelected = calSelectedDate === dateStr;
                        const isToday = dateStr === todayIso;
                        const hasRide = scheduledDates.has(dateStr);
                        return (
                          <button
                            key={dateStr}
                            type="button"
                            disabled={isPast}
                            onClick={() => {
                              setCalSelectedDate(dateStr);
                              setSchedDate(dateStr);
                              setReqType('SCHEDULED');
                            }}
                            style={{
                              minHeight: 44,
                              borderRadius: 12,
                              border: isSelected ? '2px solid #10B981' : isToday ? '1px solid #3B82F6' : '1px solid var(--fp-border, #e2e8f0)',
                              background: isSelected ? '#10B981' : 'var(--fp-surface-2, #f8fafc)',
                              color: isSelected ? '#052E16' : isPast ? '#94a3b8' : 'var(--fp-text, #0f172a)',
                              fontWeight: isSelected || isToday ? 800 : 600,
                              fontSize: 13.5,
                              cursor: isPast ? 'not-allowed' : 'pointer',
                              opacity: isPast ? 0.45 : 1,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 2,
                            }}
                          >
                            <span>{day}</span>
                            {hasRide && (
                              <span style={{ width: 5, height: 5, borderRadius: '50%', background: isSelected ? '#052E16' : '#10B981' }} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(() => {
                    const scheduledRides = requests
                      .filter(
                        (r) =>
                          (r.requestType === 'SCHEDULED' || Boolean(r.scheduledAt)) &&
                          r.status !== 'CANCELLED' &&
                          r.status !== 'COMPLETED'
                      )
                      .sort((a, b) =>
                        String(a.scheduledAt || a.createdAt || '').localeCompare(String(b.scheduledAt || b.createdAt || ''))
                      );
                    return (
                      <div className="fp-floating-card" style={{ ...st.panel, display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <h3 style={{ margin: 0, fontSize: 16 }}>Scheduled Rides ({scheduledRides.length})</h3>
                          <span style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)' }}>Upcoming trips</span>
                        </div>
                        {scheduledRides.length === 0 ? (
                          <EmptyState icon={<CalendarClock size={22} />} title="No scheduled rides yet" subtitle="Tap any date on the calendar above to schedule a ride." />
                        ) : (
                          scheduledRides.map((r) => (
                            <div
                              key={r.id}
                              style={{
                                border: '1px solid var(--fp-border, #e2e8f0)',
                                borderRadius: 14,
                                padding: 14,
                                background: 'var(--fp-surface-2, #f8fafc)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 10,
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <StatusBadge status="SCHEDULED" label={`${fmtDate(r.scheduledAt)} ${String(r.scheduledAt || '').slice(11, 16)}`} />
                                  <span style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)', fontWeight: 600 }}>{r.seatsRequested} Seat(s)</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  {needsNightGuard(r.customerGender || user?.gender, r.scheduledAt || r.createdAt) && <GuardBadge />}
                                  {r.attendanceStatus === 'NOT_COMING' && <StatusBadge status="NOT_COMING" label="NO SHOW" />}
                                  <StatusBadge status={r.status} />
                                </div>
                              </div>
                              <RouteTimeline pickup={r.pickupAddress} drop={r.dropAddress} />
                              {r.driverId && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingTop: 6, borderTop: '1px solid var(--fp-border, #e2e8f0)' }}>
                                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                                    {r.driverName} {r.vehicleRegistration ? `· ${r.vehicleRegistration}` : ''}
                                    {(r.assignedSeats || []).length > 0 ? ` · Seat ${(r.assignedSeats || []).join(', ')}` : ''}
                                  </div>
                                  <VRCallButton tokenKey="fp_cust_token" targetRole="DRIVER" targetId={r.driverId} targetName={r.driverName} title="VR Call Driver" />
                                </div>
                              )}
                              {r.boardingOtp && (r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS') && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 12, background: r.otpVerified ? 'rgba(16,185,129,0.12)' : 'rgba(15,23,42,0.06)', border: r.otpVerified ? '1px solid rgba(16,185,129,0.35)' : '1px dashed rgba(15,23,42,0.28)' }}>
                                  <div>
                                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: r.otpVerified ? '#059669' : '#475569' }}>
                                      {r.otpVerified ? '✓ Boarding OTP Verified' : 'Boarding OTP — Show to Driver'}
                                    </div>
                                    {!r.otpVerified && <div style={{ fontSize: 11, color: '#64748b' }}>Share this 4-digit code to start your trip</div>}
                                  </div>
                                  <div style={{ fontFamily: 'monospace', fontSize: 20, fontWeight: 900, letterSpacing: 4, color: r.otpVerified ? '#059669' : '#0f172a', background: '#ffffff', padding: '4px 10px', borderRadius: 9, border: '1px solid #cbd5e1' }}>
                                    {r.boardingOtp}
                                  </div>
                                </div>
                              )}
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  style={{ ...st.btnLight, minHeight: 34, fontSize: 12, borderColor: '#FCD34D', color: '#B45309' }}
                                  onClick={() => {
                                    const dt = String(r.scheduledAt || '');
                                    setReschedReqId(reschedReqId === r.id ? null : r.id);
                                    setReschedDate(dt.slice(0, 10) || new Date().toISOString().slice(0, 10));
                                    setReschedTime(dt.slice(11, 16) || '09:00');
                                    setReschedNotes(r.notes || '');
                                  }}
                                >
                                  Reschedule
                                </button>
                                <button
                                  type="button"
                                  style={{ ...st.btnLight, minHeight: 34, fontSize: 12, borderColor: '#FECACA', color: '#DC2626' }}
                                  onClick={() => setCancelModal({ id: r.id, mode: 'CANCEL', reason: '' })}
                                >
                                  Cancel Ride
                                </button>
                              </div>
                              {reschedReqId === r.id && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--fp-border, #cbd5e1)' }}>
                                  {availableSlots.length > 0 && (
                                    <div>
                                      <div style={{ fontSize: 11.5, fontWeight: 700, color: '#92400E', marginBottom: 6 }}>Available Slots (tap to select):</div>
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                        {availableSlots.map((sl) => {
                                          const sel = reschedTime === sl.slotTime;
                                          return (
                                            <button
                                              key={sl.id}
                                              type="button"
                                              onClick={() => setReschedTime(sl.slotTime)}
                                              style={{
                                                padding: '5px 10px',
                                                borderRadius: 999,
                                                border: sel ? '1.5px solid #D97706' : '1px solid var(--fp-border, #cbd5e1)',
                                                background: sel ? '#D97706' : 'var(--fp-surface, #fff)',
                                                color: sel ? '#fff' : 'var(--fp-text, #0f172a)',
                                                fontSize: 11.5,
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                              }}
                                            >
                                              {formatSlotTime(sl.slotTime)} · {sl.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                    <DateInputDMY value={reschedDate} onChange={setReschedDate} style={st.inp} />
                                    <input type="time" value={reschedTime} onChange={(e) => setReschedTime(e.target.value)} style={st.inp} />
                                  </div>
                                  <input placeholder="Reason / note (optional)" value={reschedNotes} onChange={(e) => setReschedNotes(e.target.value)} style={st.inp} />
                                  <div style={{ display: 'flex', gap: 8 }}>
                                    <button type="button" style={{ ...st.btnEmerald, flex: 1, minHeight: 36, background: '#D97706', color: '#fff' }} onClick={() => submitReschedule(r.id)}>
                                      Save New Time
                                    </button>
                                    <button type="button" style={{ ...st.btnLight, minHeight: 36 }} onClick={() => setReschedReqId(null)}>
                                      Close
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    );
                  })()}

                  {calSelectedDate && (
                    <div
                      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.62)', backdropFilter: 'blur(4px)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
                      onClick={() => { if (!submitting) setCalSelectedDate(null); }}
                    >
                      <div
                        className="fp-floating-card"
                        style={{ ...st.panel, width: '100%', maxWidth: 460, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, gap: 10 }}>
                          <div>
                            <h3 style={{ margin: 0, fontSize: 17 }}>Schedule for {fmtDate(calSelectedDate)}</h3>
                            <div style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)', marginTop: 2 }}>Enter your pickup and drop locations</div>
                          </div>
                          <button type="button" style={{ ...st.btnLight, minHeight: 32, padding: '0 10px', fontSize: 13 }} onClick={() => setCalSelectedDate(null)} aria-label="Close">
                            ✕
                          </button>
                        </div>

                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!pickupAddress.trim() || !dropAddress.trim()) {
                            toast('Enter both Pickup and Drop locations', 'error');
                            return;
                          }
                          const dup = findDuplicateActiveRide(pickupAddress, dropAddress, 'SCHEDULED', calSelectedDate);
                          if (dup) {
                            promptRescheduleExisting(dup);
                            return;
                          }
                          setSubmitting(true);
                          try {
                            await api.post(
                              '/dispatch/requests',
                              {
                                pickupAddress: pickupAddress.trim(),
                                dropAddress: dropAddress.trim(),
                                requestType: 'SCHEDULED',
                                scheduledAt: `${calSelectedDate}T${schedTime}`,
                                seatsRequested,
                                notes: notes.trim() || null,
                              },
                              { headers: { Authorization: `Bearer ${token}` } }
                            );
                            toast('Scheduled ride request sent to Admin!');
                            setNotes('');
                            setSeatsRequested(1);
                            setCalSelectedDate(null);
                            setUserTab('REQUESTS');
                            localStorage.setItem('fp_user_tab', 'REQUESTS');
                            loadData();
                          } catch (err: any) {
                            if (err?.response?.status === 409 && err?.response?.data?.code === 'DUPLICATE_ROUTE_RIDE') {
                              promptRescheduleExisting(err.response.data.data, err.response.data.message);
                            } else {
                              toast(err?.response?.data?.message || 'Unable to submit scheduled ride', 'error');
                            }
                          } finally {
                            setSubmitting(false);
                          }
                        }}
                        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                      >
                        <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 26, paddingBottom: 14, width: 16, flexShrink: 0 }}>
                            <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#10B981', boxShadow: '0 0 0 3px rgba(16,185,129,0.22)' }} />
                            <span style={{ flex: 1, width: 2, borderLeft: '2px dashed #94A3B8', margin: '4px 0' }} />
                            <MapPin size={14} color="#EF4444" />
                          </div>
                          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                            <div>
                              <label style={st.lbl}>Pickup Location (Assigned by Admin)</label>
                              <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} placeholder="Assigned by Admin" value={pickupAddress} disabled readOnly />
                            </div>
                            <div>
                              <label style={st.lbl}>Drop Location (Assigned by Admin)</label>
                              <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} placeholder="Assigned by Admin" value={dropAddress} disabled readOnly />
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <label style={st.lbl}>Pickup Time (Admin)</label>
                            <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} type="time" value={schedTime} disabled readOnly />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <label style={st.lbl}>Drop Time (Admin)</label>
                            <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} type="time" value={schedDropTime} disabled readOnly />
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <label style={st.lbl}>Seats Needed</label>
                            <select style={st.inp} value={seatsRequested} onChange={(e) => setSeatsRequested(Number(e.target.value))}>
                              {[1, 2, 3, 4].map((n) => (
                                <option key={n} value={n}>{n} Seat{n > 1 ? 's' : ''}</option>
                              ))}
                            </select>
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <label style={st.lbl}>Note (Optional)</label>
                            <input style={st.inp} placeholder="Gate / landmark" value={notes} onChange={(e) => setNotes(e.target.value)} />
                          </div>
                        </div>

                        <button type="submit" disabled={submitting} style={{ ...st.btnEmerald, width: '100%', opacity: submitting ? 0.65 : 1 }}>
                          {submitting ? 'Scheduling...' : `Confirm Schedule (${fmtDate(calSelectedDate)} · ${schedTime})`}
                        </button>
                      </form>
                      </div>
                    </div>
                  )}
                </div>
              );
            })() : userTab === 'HISTORY' ? (() => {
              const filterOpts = ['ALL', 'COMPLETED', 'PENDING', 'ASSIGNED', 'IN_PROGRESS', 'CANCELLED', 'NOT_COMING'] as const;
              const filtered = histFilter === 'ALL' ? requests : requests.filter((r) => (r.status || '').toUpperCase() === histFilter);
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>Ride History ({filtered.length})</h3>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {filterOpts.map((f) => {
                      const cnt = f === 'ALL' ? requests.length : requests.filter((r) => (r.status || '').toUpperCase() === f).length;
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
                  {filtered.length === 0 ? (
                    <EmptyState
                      icon={<History size={22} />}
                      title="No rides found"
                      subtitle={`No ${histFilter === 'ALL' ? '' : histFilter.toLowerCase().replace('_', ' ') + ' '}rides in your history yet.`}
                    />
                  ) : (
                    filtered.map((r) => (
                      <div key={r.id} className="fp-floating-card" style={st.panel}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <StatusBadge
                              status={r.requestType === 'SCHEDULED' ? 'SCHEDULED' : 'PENDING'}
                              label={r.requestType === 'SCHEDULED' ? `SCHEDULED • ${r.scheduledAt ? `${fmtDate(r.scheduledAt)} ${r.scheduledAt.slice(11, 16)}` : ''}` : `IMMEDIATE • ${fmtDate(r.createdAt)}`}
                            />
                            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fp-muted, #64748b)' }}>{r.seatsRequested} Seat(s)</span>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            {needsNightGuard(r.customerGender || user?.gender, r.scheduledAt || r.createdAt) && <GuardBadge />}
                            <StatusBadge status={r.status} />
                          </div>
                        </div>
                        <RouteTimeline pickup={r.pickupAddress} drop={r.dropAddress} />
                        {r.driverName && (
                          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--fp-border, #e2e8f0)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
                            <strong>{r.driverName}</strong>
                            {r.vehicleRegistration && <span className="fp-plate-badge">{r.vehicleRegistration}</span>}
                            {r.driverId && <VRCallButton tokenKey="fp_cust_token" targetRole="DRIVER" targetId={r.driverId} targetName={r.driverName} title="VR Call Driver" />}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              );
            })() : userTab === 'PROFILE' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ background: 'linear-gradient(135deg, #090D16 0%, #1E293B 100%)', color: '#fff', borderRadius: 20, padding: 22, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, boxShadow: '0 12px 30px rgba(15,23,42,0.18)' }}>
                  <div>
                    <div className="fp-heading" style={{ fontSize: 20, fontWeight: 800 }}>{user?.fullName || 'User'}</div>
                    <div style={{ fontSize: 13, color: '#94A3B8', marginTop: 3 }}>{user?.email || 'VR Call Privacy Enabled'}</div>
                  </div>
                  {!editingProfile && (
                    <button type="button" onClick={() => setEditingProfile(true)} style={{ background: '#fff', color: '#0f172a', border: 'none', borderRadius: 12, padding: '10px 18px', fontWeight: 700, fontSize: 13, cursor: 'pointer', minHeight: 42 }}>
                      Edit Profile
                    </button>
                  )}
                </div>

                {editingProfile ? (
                  <div className="fp-floating-card" style={st.panel}>
                    <h3 style={{ margin: '0 0 14px', fontSize: 17 }}>Update Profile</h3>
                    <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                        <div><label style={st.lbl}>Full Name</label><input style={st.inp} value={profForm.fullName} onChange={(e) => setProfForm({ ...profForm, fullName: e.target.value })} required /></div>
                        <div><label style={st.lbl}>Email (Optional)</label><input style={st.inp} type="email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} /></div>
                        <div>
                          <label style={st.lbl}>Gender</label>
                          <select style={st.inp} value={profForm.gender} onChange={(e) => setProfForm({ ...profForm, gender: e.target.value })}>
                            <option value="">Prefer not to say</option>
                            <option value="Female">Female</option>
                            <option value="Male">Male</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div>
                          <label style={st.lbl}>Pickup / Home Location (Assigned by Admin)</label>
                          <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} value={user?.preferredPickup || user?.homeAddress || ''} placeholder="Assigned by Admin" disabled readOnly />
                        </div>
                        <div>
                          <label style={st.lbl}>Drop / Office Location (Assigned by Admin)</label>
                          <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} value={user?.preferredDrop || user?.officeAddress || ''} placeholder="Assigned by Admin" disabled readOnly />
                        </div>
                        <div><label style={st.lbl}>SOS Emergency Contact</label><input style={st.inp} placeholder="+919876543210" value={profForm.sosNumber} onChange={(e) => setProfForm({ ...profForm, sosNumber: e.target.value })} /></div>
                        <div><label style={st.lbl}>Default SOS Message</label><input style={st.inp} placeholder="SOS! I need immediate help." value={profForm.sosMessage} onChange={(e) => setProfForm({ ...profForm, sosMessage: e.target.value })} /></div>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button type="submit" style={st.btnPrimary}>Save Changes</button>
                        <button type="button" onClick={() => setEditingProfile(false)} style={st.btnLight}>Cancel</button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div className="fp-floating-card" style={st.panel}>
                    <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Saved Addresses</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                      <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}>
                        <div style={st.lbl}>Pickup / Home Location (Admin)</div>
                        <strong style={{ fontSize: 13.5 }}>{user?.preferredPickup || user?.homeAddress || 'Not assigned'}</strong>
                      </div>
                      <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}>
                        <div style={st.lbl}>Drop / Office Location (Admin)</div>
                        <strong style={{ fontSize: 13.5 }}>{user?.preferredDrop || user?.officeAddress || 'Not assigned'}</strong>
                      </div>
                      <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}>
                        <div style={st.lbl}>SOS Emergency Contact</div>
                        <strong style={{ fontSize: 13.5 }}>{user?.sosNumber || 'Not set'}</strong>
                      </div>
                      <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)' }}>
                        <div style={st.lbl}>SOS Message</div>
                        <strong style={{ fontSize: 13.5 }}>{user?.sosMessage || 'SOS! I need immediate help.'}</strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="fp-floating-card" style={st.panel}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 18 }}>Book a Ride</h3>
                      <div style={{ fontSize: 12.5, color: 'var(--fp-muted, #64748b)', marginTop: 2 }}>Request an immediate pickup or schedule in advance</div>
                    </div>
                    <SegmentedControl
                      layoutId="user-req-type"
                      value={reqType}
                      onChange={setReqType}
                      options={[
                        { id: 'NOW', label: 'Request Now', icon: <Navigation size={14} /> },
                        { id: 'SCHEDULED', label: 'Schedule Ride', icon: <CalendarClock size={14} /> },
                      ]}
                    />
                  </div>

                  <form onSubmit={submitRideRequest} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 26, paddingBottom: 14 }}>
                        <span style={{ width: 11, height: 11, borderRadius: 999, background: '#10B981', boxShadow: '0 0 0 4px rgba(16,185,129,0.2)' }} />
                        <span style={{ flex: 1, width: 0, borderLeft: '2px dashed #94A3B8', margin: '6px 0' }} />
                        <span style={{ width: 11, height: 11, borderRadius: 3, background: '#EF4444', boxShadow: '0 0 0 4px rgba(239,68,68,0.2)' }} />
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                        <div>
                          <label style={st.lbl}>Pickup Location (Assigned by Admin)</label>
                          <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} placeholder="Assigned by Admin" value={pickupAddress} disabled readOnly />
                        </div>
                        <div>
                          <label style={st.lbl}>Drop Location (Assigned by Admin)</label>
                          <input style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} placeholder="Assigned by Admin" value={dropAddress} disabled readOnly />
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                      {reqType === 'SCHEDULED' && (
                        <div>
                          <label style={st.lbl}>Date</label>
                          <DateInputDMY style={st.inp} value={schedDate} onChange={setSchedDate} />
                        </div>
                      )}
                      <div>
                        <label style={st.lbl}>Pickup Time (Admin)</label>
                        <input type="time" style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} value={schedTime} disabled readOnly />
                      </div>
                      <div>
                        <label style={st.lbl}>Drop Time (Admin)</label>
                        <input type="time" style={{ ...st.inp, opacity: 0.72, cursor: 'not-allowed' }} value={schedDropTime} disabled readOnly />
                      </div>
                      <div>
                        <label style={st.lbl}>Seats Needed</label>
                        <select style={st.inp} value={seatsRequested} onChange={(e) => setSeatsRequested(Number(e.target.value))}>
                          {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} Seat{n > 1 ? 's' : ''}</option>)}
                        </select>
                      </div>
                      <div>
                        <label style={st.lbl}>Notes (Optional)</label>
                        <input style={st.inp} placeholder="Landmark or timing note" value={notes} onChange={(e) => setNotes(e.target.value)} />
                      </div>
                    </div>

                    {todayBookingClosed && (
                      <div style={{ padding: '10px 12px', borderRadius: 12, background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)', color: '#D97706', fontSize: 12.5, fontWeight: 700 }}>
                        Same-day ride booking is disabled after 6:00 PM. Switch to Schedule Ride and pick tomorrow or a future date.
                      </div>
                    )}

                    <div>
                      <button type="submit" disabled={submitting || todayBookingClosed} style={{ ...st.btnEmerald, opacity: submitting || todayBookingClosed ? 0.5 : 1, cursor: submitting || todayBookingClosed ? 'not-allowed' : 'pointer' }}>
                        {submitting ? 'Submitting...' : todayBookingClosed ? 'Booking Closed After 6:00 PM' : reqType === 'SCHEDULED' ? 'Schedule Ride Request' : 'Request Ride Now'}
                      </button>
                    </div>
                  </form>
                </motion.div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0, fontSize: 17 }}>My Active Rides ({activeRequests.length})</h3>
                </div>

                {activeRequests.length === 0 ? (
                  <EmptyState
                    icon={<MapPin size={22} />}
                    title="No active rides"
                    subtitle="Enter your pickup and drop locations above to request an immediate or scheduled ride."
                  />
                ) : (
                  activeRequests.map((r, idx) => {
                    const mapStops: RouteMapStop[] = [
                      ...(r.carStops || []).map((cs: any) => ({
                        label: cs.label,
                        kind: cs.kind as 'PICKUP' | 'DROP',
                        lat: cs.lat,
                        lng: cs.lng,
                        sublabel: `${cs.customerName} (${(cs.seats || []).join(', ')})`,
                      })),
                      ...(r.driverLat != null && r.driverLng != null
                        ? [{
                            label: `${r.driverName} (${r.vehicleRegistration || r.carType})`,
                            kind: 'DRIVER' as const,
                            lat: r.driverLat,
                            lng: r.driverLng,
                            carType: r.carType || 'Sedan',
                            markerColor: r.status === 'IN_PROGRESS' ? '#2563EB' : '#059669',
                          }]
                        : []),
                    ];
                    return (
                      <motion.div
                        key={r.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: Math.min(idx * 0.04, 0.2) }}
                        className="fp-floating-card"
                        style={st.panel}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <StatusBadge
                              status={r.requestType === 'SCHEDULED' ? 'SCHEDULED' : 'PENDING'}
                              label={r.requestType === 'SCHEDULED' ? `SCHEDULED • ${r.scheduledAt ? `${fmtDate(r.scheduledAt)} ${r.scheduledAt.slice(11, 16)}` : ''}` : 'IMMEDIATE'}
                            />
                            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fp-muted, #64748b)' }}>{r.seatsRequested} Seat(s)</span>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            {needsNightGuard(r.customerGender || user?.gender, r.scheduledAt || r.createdAt) && <GuardBadge />}
                            {r.attendanceStatus === 'NOT_COMING' && <StatusBadge status="NOT_COMING" label="NO SHOW" />}
                            <StatusBadge status={r.status} />
                          </div>
                        </div>

                        <RouteTimeline pickup={r.pickupAddress} drop={r.dropAddress} />
                        {r.notes && <div style={{ fontSize: 12.5, color: 'var(--fp-muted, #64748b)', marginTop: 8 }}>Note: {r.notes}</div>}

                        {(r.status === 'PENDING' || r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS') && (
                          <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => updateAttendance(r.id, 'COMING')}
                              style={{ ...st.btnLight, minHeight: 40, color: '#059669', borderColor: '#86efac', background: r.attendanceStatus === 'COMING' ? 'rgba(16,185,129,0.14)' : 'var(--fp-surface, #fff)' }}
                            >
                              I am Coming
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelModal({ id: r.id, mode: 'NO_SHOW', reason: '' })}
                              style={{ ...st.btnLight, minHeight: 40, color: '#DC2626', borderColor: '#fca5a5' }}
                            >
                              No Show
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (reschedReqId === r.id) {
                                  setReschedReqId(null);
                                } else {
                                  const dt = String(r.scheduledAt || '');
                                  setReschedReqId(r.id);
                                  setReschedDate(dt.slice(0, 10) || new Date().toISOString().slice(0, 10));
                                  setReschedTime(dt.slice(11, 16) || '09:00');
                                  setReschedNotes(r.notes || '');
                                }
                              }}
                              style={{ ...st.btnLight, minHeight: 40, color: '#D97706', borderColor: '#fcd34d' }}
                            >
                              <Clock size={14} style={{ marginRight: 5, verticalAlign: 'middle' }} />
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelModal({ id: r.id, mode: 'CANCEL', reason: '' })}
                              style={{ ...st.btnLight, minHeight: 40, color: '#DC2626', borderColor: '#fecaca' }}
                            >
                              Cancel Ride
                            </button>
                          </div>
                        )}

                        {reschedReqId === r.id && (
                          <div style={{ marginTop: 12, padding: 14, borderRadius: 14, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700 }}>Reschedule Ride (frees current seat &amp; notifies Admin)</div>
                            {availableSlots.length > 0 && (
                              <div>
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#92400E', marginBottom: 6 }}>Available Slots (tap to select):</div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                  {availableSlots.map((sl) => {
                                    const sel = reschedTime === sl.slotTime;
                                    return (
                                      <button
                                        key={sl.id}
                                        type="button"
                                        onClick={() => setReschedTime(sl.slotTime)}
                                        style={{
                                          padding: '6px 11px',
                                          borderRadius: 999,
                                          border: sel ? '1.5px solid #D97706' : '1px solid rgba(217,119,6,0.35)',
                                          background: sel ? '#D97706' : 'var(--fp-surface, #fff)',
                                          color: sel ? '#fff' : 'var(--fp-text, #0f172a)',
                                          fontSize: 12,
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        {formatSlotTime(sl.slotTime)} · {sl.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                              <div style={{ width: 150 }}><DateInputDMY style={st.inp} value={reschedDate} onChange={setReschedDate} /></div>
                              <input type="time" style={{ ...st.inp, width: 125 }} value={reschedTime} onChange={(e) => setReschedTime(e.target.value)} />
                              <input style={{ ...st.inp, flex: 1, minWidth: 160 }} placeholder="Reason / Note (optional)" value={reschedNotes} onChange={(e) => setReschedNotes(e.target.value)} />
                              <button type="button" onClick={() => submitReschedule(r.id)} style={{ ...st.btnPrimary, background: '#D97706' }}>Save Schedule</button>
                              <button type="button" onClick={() => setReschedReqId(null)} style={st.btnLight}>Close</button>
                            </div>
                          </div>
                        )}

                        {r.driverId && (
                          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--fp-border, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <VehicleSvg carType={r.carType} size={46} />
                                <div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <strong style={{ fontSize: 14.5 }}>{r.driverName}</strong>
                                    <VRCallButton tokenKey="fp_cust_token" targetRole="DRIVER" targetId={r.driverId} targetName={r.driverName} title="VR Call Driver" />
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                                    <span className="fp-plate-badge">{r.vehicleRegistration || '—'}</span>
                                    <span style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)' }}>{r.carType}</span>
                                    <span style={{ fontSize: 12, fontWeight: 700, color: '#10B981' }}>Seat(s): {(r.assignedSeats || []).join(', ') || '—'}</span>
                                  </div>
                                </div>
                              </div>
                              <CapacityProgress filled={r.carFilledSeats || 0} total={r.totalSeats || 4} />
                            </div>

                            {r.boardingOtp && (r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS') && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 14px', borderRadius: 14, background: r.otpVerified ? 'rgba(16,185,129,0.12)' : 'linear-gradient(135deg, rgba(16,185,129,0.12), rgba(59,130,246,0.10))', border: r.otpVerified ? '1px solid rgba(16,185,129,0.35)' : '1.5px dashed rgba(16,185,129,0.55)' }}>
                                <div>
                                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: '#059669' }}>
                                    {r.otpVerified ? '✓ Boarding OTP Verified' : 'Boarding OTP — Show to Driver'}
                                  </div>
                                  <div style={{ fontSize: 12, color: 'var(--fp-muted, #475569)', marginTop: 2 }}>
                                    {r.otpVerified ? 'Your driver verified this code and started the trip.' : 'Show this 4-digit OTP to your driver before starting the ride.'}
                                  </div>
                                </div>
                                <div style={{ fontFamily: 'monospace', fontSize: 24, fontWeight: 900, letterSpacing: 5, color: '#0f172a', background: '#ffffff', padding: '6px 14px', borderRadius: 12, border: '1px solid #cbd5e1', boxShadow: '0 2px 8px rgba(15,23,42,0.06)' }}>
                                  {r.boardingOtp}
                                </div>
                              </div>
                            )}

                            {Array.isArray(r.carStops) && r.carStops.length > 0 && (
                              <div style={{ fontSize: 12 }}>
                                <div style={{ ...st.lbl, marginBottom: 6 }}>Car Stops ({r.carStops.length})</div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                  {r.carStops.map((cs: any, idx: number) => (
                                    <span key={`${cs.requestId}-${cs.kind}-${idx}`} style={{ padding: '4px 10px', borderRadius: 10, border: '1px solid var(--fp-border, #cbd5e1)', background: 'var(--fp-surface-2, #f8fafc)', fontSize: 11.5 }}>
                                      <strong>{idx + 1}. {cs.kind}:</strong> {cs.label}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {mapStops.length > 0 && (
                              <div style={{ borderRadius: 20, overflow: 'hidden', border: '1px solid var(--fp-border, #e2e8f0)' }}>
                                <RouteStopsMap stops={mapStops} height={270} />
                              </div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    );
                  })
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {sosOpen && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.62)', backdropFilter: 'blur(4px)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => { if (!sosBusy) setSosOpen(false); }}
        >
          <div className="fp-floating-card" style={{ width: '100%', maxWidth: 440, padding: 22 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#DC2626' }}>
                <AlertTriangle size={20} />
                <h3 style={{ margin: 0, fontSize: 18 }}>Emergency SOS Alert</h3>
              </div>
              <button type="button" style={{ ...st.btnLight, minHeight: 32, padding: '0 10px' }} onClick={() => setSosOpen(false)}>✕</button>
            </div>

            {sosResult ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ padding: 12, borderRadius: 12, background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.3)', fontSize: 13 }}>
                  <strong>SOS Sent!</strong> Admin Safety Desk and emergency contact <strong>{sosResult.sosNumber}</strong> have been alerted.
                </div>
                {sosResult.trackUrl && (
                  <div style={{ padding: 12, borderRadius: 12, background: 'var(--fp-surface-2, #f1f5f9)', fontSize: 12, wordBreak: 'break-all' }}>
                    <div style={st.lbl}>Isolated Live Tracking Link</div>
                    <strong>{sosResult.trackUrl}</strong>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        style={{ ...st.btnPrimary, minHeight: 36, fontSize: 12 }}
                        onClick={() => {
                          navigator.clipboard?.writeText(sosResult.trackUrl);
                          toast('SOS tracking link copied!');
                        }}
                      >
                        Copy Link
                      </button>
                      <a
                        href={`https://wa.me/${sosResult.sosNumber.replace(/\D/g, '')}?text=${encodeURIComponent(`${sosResult.message} Track live: ${sosResult.trackUrl}`)}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ ...st.btnEmerald, minHeight: 36, fontSize: 12, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                      >
                        Share via WhatsApp
                      </a>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!sosNumInput.trim()) {
                    toast('Enter an emergency contact number', 'error');
                    return;
                  }
                  setSosBusy(true);
                  try {
                    const activeRide = requests.find((r) => r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS');
                    let coords: { latitude?: number; longitude?: number } = {};
                    if (navigator.geolocation) {
                      coords = await new Promise((resolve) => {
                        navigator.geolocation.getCurrentPosition(
                          (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
                          () => resolve({}),
                          { timeout: 3000 }
                        );
                      });
                    }
                    const res = await api.post(
                      '/customer/sos',
                      {
                        sosNumber: sosNumInput.trim(),
                        sosMessage: sosMsgInput.trim() || 'SOS! I need immediate help.',
                        origin: window.location.origin,
                        rideInfo: activeRide ? `Car: ${activeRide.vehicleRegistration || ''} Driver: ${activeRide.driverName || ''}` : '',
                        ...coords,
                      },
                      { headers: { Authorization: `Bearer ${token}` } }
                    );
                    const d = res.data?.data || {};
                    setSosResult({
                      trackUrl: d.trackUrl || '',
                      sosNumber: sosNumInput.trim(),
                      message: sosMsgInput.trim() || 'SOS! I need immediate help.',
                    });
                    toast('SOS Alert sent to Admin & emergency contact!', 'info');
                  } catch (err: any) {
                    toast(err?.response?.data?.message || 'Failed to send SOS alert', 'error');
                  } finally {
                    setSosBusy(false);
                  }
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div>
                  <label style={st.lbl}>Emergency Contact Number</label>
                  <input style={st.inp} placeholder="+919876543210" value={sosNumInput} onChange={(e) => setSosNumInput(e.target.value)} required />
                </div>
                <div>
                  <label style={st.lbl}>Emergency Message</label>
                  <input style={st.inp} value={sosMsgInput} onChange={(e) => setSosMsgInput(e.target.value)} required />
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                  <button type="button" style={st.btnLight} onClick={() => setSosOpen(false)} disabled={sosBusy}>Cancel</button>
                  <button type="submit" disabled={sosBusy} style={{ ...st.btnPrimary, background: '#DC2626' }}>
                    {sosBusy ? 'Sending SOS...' : 'Send SOS Alert'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {cancelModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', backdropFilter: 'blur(4px)', zIndex: 2500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => !cancelBusy && setCancelModal(null)}
        >
          <form
            className="fp-floating-card"
            style={{ width: '100%', maxWidth: 440, padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cancelModal.reason.trim()) {
                toast('Please select or enter a reason', 'error');
                return;
              }
              setCancelBusy(true);
              try {
                if (cancelModal.mode === 'CANCEL') {
                  await cancelRequest(cancelModal.id, cancelModal.reason);
                } else {
                  await updateAttendance(cancelModal.id, 'NOT_COMING', cancelModal.reason);
                }
                setCancelModal(null);
              } finally {
                setCancelBusy(false);
              }
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16.5 }}>
                {cancelModal.mode === 'CANCEL' ? 'Cancel Ride — Reason' : 'Mark No Show — Reason'}
              </strong>
              <button type="button" onClick={() => !cancelBusy && setCancelModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--fp-muted, #64748b)' }}>
              Please select or enter a reason. Any assigned seat will be freed and Admin will be notified.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {CANCEL_REASON_PRESETS.map((preset) => {
                const selected = cancelModal.reason === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCancelModal((m) => (m ? { ...m, reason: preset } : m))}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: '1px solid ' + (selected ? '#dc2626' : 'var(--fp-border, #cbd5e1)'),
                      background: selected ? '#fee2e2' : 'var(--fp-surface-2, #f8fafc)',
                      color: selected ? '#b91c1c' : 'var(--fp-text, #0f172a)',
                    }}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <div>
              <label style={st.lbl}>Reason <span style={{ color: '#dc2626' }}>*</span></label>
              <input
                style={st.inp}
                placeholder="Type your reason for cancellation..."
                value={cancelModal.reason}
                onChange={(e) => setCancelModal((m) => (m ? { ...m, reason: e.target.value } : m))}
                required
              />
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
              <button type="button" style={st.btnLight} onClick={() => setCancelModal(null)} disabled={cancelBusy}>
                Keep Ride
              </button>
              <button type="submit" disabled={cancelBusy || !cancelModal.reason.trim()} style={{ ...st.btnPrimary, background: '#DC2626', opacity: !cancelModal.reason.trim() ? 0.6 : 1 }}>
                {cancelBusy ? 'Submitting...' : cancelModal.mode === 'CANCEL' ? 'Confirm Cancel' : 'Confirm No Show'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={confirmDlg.open}
        title={confirmDlg.title}
        description={confirmDlg.description}
        confirmLabel={confirmDlg.confirmLabel}
        variant={confirmDlg.variant}
        isLoading={confirmBusy}
        onCancel={() => !confirmBusy && setConfirmDlg((d) => ({ ...d, open: false }))}
        onConfirm={async () => {
          if (!confirmDlg.action || confirmBusy) return;
          setConfirmBusy(true);
          try {
            await confirmDlg.action();
          } finally {
            setConfirmBusy(false);
            setConfirmDlg((d) => ({ ...d, open: false }));
          }
        }}
      />

      <nav className="fp-mobile-bottom-nav" aria-label="Quick Actions">
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${userTab === 'REQUESTS' ? 'active' : ''}`}
          onClick={() => { setUserTab('REQUESTS'); localStorage.setItem('fp_user_tab', 'REQUESTS'); setMobileNavOpen(false); }}
        >
          <Navigation size={19} />
          <span>Rides</span>
          {activeRequests.length > 0 && <span className="fp-mobile-bottom-badge">{activeRequests.length}</span>}
        </button>
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${userTab === 'SCHEDULE' ? 'active' : ''}`}
          onClick={() => { setUserTab('SCHEDULE'); localStorage.setItem('fp_user_tab', 'SCHEDULE'); setMobileNavOpen(false); }}
        >
          <CalendarClock size={19} />
          <span>Schedule</span>
        </button>
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${userTab === 'HISTORY' ? 'active' : ''}`}
          onClick={() => { setUserTab('HISTORY'); localStorage.setItem('fp_user_tab', 'HISTORY'); setMobileNavOpen(false); }}
        >
          <History size={19} />
          <span>History</span>
        </button>
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${userTab === 'PROFILE' ? 'active' : ''}`}
          onClick={() => { setUserTab('PROFILE'); localStorage.setItem('fp_user_tab', 'PROFILE'); setMobileNavOpen(false); }}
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
  card: { width: '100%', maxWidth: 420, padding: 28, borderRadius: 22 },
  logoBadge: { width: 48, height: 48, borderRadius: 14, background: '#10B981', color: '#052E16', fontWeight: 900, fontSize: 17, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px rgba(16,185,129,0.28)' },
  lbl: { display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--fp-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 5 },
  inp: { width: '100%', height: 42, padding: '0 12px', border: '1px solid var(--fp-border, #cbd5e1)', borderRadius: 12, fontSize: 13.5, boxSizing: 'border-box' },
  panel: { padding: 18 },
  btnPrimary: { background: '#0F172A', color: '#fff', border: 'none', borderRadius: 12, padding: '0 18px', minHeight: 42, fontSize: 13.5, fontWeight: 700, cursor: 'pointer' },
  btnEmerald: { background: '#10B981', color: '#052E16', border: 'none', borderRadius: 12, padding: '0 20px', minHeight: 44, fontSize: 14, fontWeight: 800, cursor: 'pointer', boxShadow: '0 6px 16px rgba(16,185,129,0.25)' },
  btnLight: { background: 'var(--fp-surface, #fff)', color: 'var(--fp-text, #0f172a)', border: '1px solid var(--fp-border, #cbd5e1)', borderRadius: 12, padding: '0 14px', minHeight: 42, fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' },
  btnOutlineDark: { background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 10, padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' },
  menuBtn: { background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 10, padding: '7px 9px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' },
  sidebar: { width: 236, background: '#090D16', color: '#cbd5e1', display: 'flex', flexDirection: 'column', flexShrink: 0, overflowY: 'auto' },
  sbNav: { flex: 1, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 },
  sbItem: { display: 'flex', alignItems: 'center', gap: 11, padding: '11px 14px', borderRadius: 12, border: '1px solid transparent', background: 'transparent', color: '#94a3b8', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', textAlign: 'left', width: '100%' },
  sbItemActive: { background: 'rgba(16,185,129,0.14)', borderColor: 'rgba(16,185,129,0.35)', color: '#34d399' },
};
