import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { CalendarClock, Menu, Navigation, User, X } from 'lucide-react';
import { PlaceAutocompleteInput } from '../components/PlaceAutocompleteInput';
import { DateInputDMY } from '../components/DateInputDMY';
import { RouteStopsMap, RouteMapStop } from '../components/RouteStopsMap';
import { VRCallButton } from '../components/VRCallButton';
import { ThemeToggle, toast } from '../components/AppControls';

const api = axios.create({ baseURL: '/api' });

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const UserPortalPage: React.FC = () => {
  const [token, setToken] = useState(() => localStorage.getItem('fp_cust_token') || '');
  const [user, setUser] = useState<any>(() => {
    try {
      return JSON.parse(localStorage.getItem('fp_cust_user') || 'null');
    } catch {
      return null;
    }
  });
  const [mobile, setMobile] = useState('+15550000003');
  const [password, setPassword] = useState('Customer@1234');
  const [authErr, setAuthErr] = useState('');

  const [userTab, setUserTab] = useState<'REQUESTS' | 'PROFILE'>(
    () => ((localStorage.getItem('fp_user_tab') as 'REQUESTS' | 'PROFILE') === 'PROFILE' ? 'PROFILE' : 'REQUESTS')
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Ride request / schedule form
  const [reqType, setReqType] = useState<'NOW' | 'SCHEDULED'>('NOW');
  const [pickupAddress, setPickupAddress] = useState('');
  const [dropAddress, setDropAddress] = useState('');
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedTime, setSchedTime] = useState('09:00');
  const [seatsRequested, setSeatsRequested] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [reschedReqId, setReschedReqId] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reschedTime, setReschedTime] = useState('09:00');
  const [reschedNotes, setReschedNotes] = useState('');

  // Profile
  const [editingProfile, setEditingProfile] = useState(false);
  const [profForm, setProfForm] = useState({ fullName: '', email: '', homeAddress: '', officeAddress: '' });

  const loadData = async (tok = token) => {
    if (!tok) return;
    const headers = { Authorization: `Bearer ${tok}` };
    try {
      const [rRes, pRes] = await Promise.all([
        api.get('/dispatch/requests', { headers }),
        api.get('/customers/me', { headers }),
      ]);
      setRequests(rRes.data?.data || []);
      const p = pRes.data?.data;
      if (p) {
        setUser((prev: any) => ({ ...(prev || {}), ...p }));
        localStorage.setItem('fp_cust_user', JSON.stringify({ ...(user || {}), ...p }));
        setProfForm({
          fullName: p.fullName || '',
          email: p.email || '',
          homeAddress: p.homeAddress || '',
          officeAddress: p.officeAddress || '',
        });
      }
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    if (!token) return;
    loadData(token);
    const id = setInterval(() => loadData(token), 6000);
    return () => clearInterval(id);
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

  const submitRideRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickupAddress.trim() || !dropAddress.trim()) {
      toast('Enter both Pickup and Drop locations', 'error');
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
      setPickupAddress('');
      setDropAddress('');
      setNotes('');
      setSeatsRequested(1);
      loadData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Unable to submit request', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelRequest = async (id: string) => {
    if (!window.confirm('Do you really want to cancel this ride? Any assigned seat will be freed.')) return;
    try {
      await api.patch(`/dispatch/requests/${id}/status`, { status: 'CANCELLED' }, { headers: { Authorization: `Bearer ${token}` } });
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

  const updateAttendance = async (id: string, attendance: 'COMING' | 'NOT_COMING') => {
    if (attendance === 'NOT_COMING' && !window.confirm('Do you really want to mark yourself as Not Coming for this ride?')) return;
    try {
      const res = await api.patch(
        `/dispatch/requests/${id}/status`,
        { action: 'ATTENDANCE', attendance },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const hidden = res.data?.data?.hiddenFromAdmin;
      if (attendance === 'COMING') {
        toast('Marked as Coming!');
      } else if (hidden) {
        toast('Marked Not Coming (2+ hrs before trip) — removed from Admin list & seat freed.', 'info');
      } else {
        toast('Marked Not Coming (within 2 hrs) — Admin notified with Not Coming tag.', 'info');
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
          homeAddress: profForm.homeAddress.trim() || null,
          officeAddress: profForm.officeAddress.trim() || null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setEditingProfile(false);
      toast('Profile updated!');
      loadData();
    } catch {
      toast('Failed to update profile', 'error');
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
      <div style={st.wrap}>
        <div style={st.card}>
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={st.logoBadge}>FP</div>
            <h2 style={{ margin: '10px 0 4px', fontSize: 22, fontWeight: 800, color: '#0f172a' }}>User Sign In</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Request &amp; schedule rides with live stop tracking</p>
          </div>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div><label style={st.lbl}>Mobile Number</label><input style={st.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="+15550000003" /></div>
            <div><label style={st.lbl}>Password</label><input style={st.inp} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" /></div>
            <button type="submit" style={{ ...st.btnDark, width: '100%', marginTop: 4 }}>Sign In</button>
          </form>
          {authErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10, textAlign: 'center', fontWeight: 600 }}>{authErr}</div> : null}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <header className="fp-admin-header" style={{ background: '#0f172a', color: '#fff', padding: '0 16px', height: 54, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button type="button" className="fp-menu-btn" onClick={() => setMobileNavOpen((v) => !v)} style={st.menuBtn} aria-label="Menu">
            {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>FleetPulse User • {user?.fullName}</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ThemeToggle />
          <button type="button" onClick={logout} style={st.btnOutlineDark}>Sign Out</button>
        </div>
      </header>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div className={`fp-admin-backdrop ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />
        <aside className={`fp-admin-sidebar ${mobileNavOpen ? 'open' : ''}`} style={st.sidebar}>
          <div style={st.sbNav}>
            {([
              { id: 'REQUESTS' as const, label: `Ride Requests (${requests.length})`, icon: Navigation },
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
          <div style={{ maxWidth: 900, margin: '0 auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {userTab === 'PROFILE' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', color: '#fff', borderRadius: 16, padding: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
                  <div>
                    <div style={{ fontSize: 19, fontWeight: 800 }}>{user?.fullName || 'User'}</div>
                    <div style={{ fontSize: 13, color: '#cbd5e1', marginTop: 2 }}>{user?.email || 'VR Call Privacy Enabled'}</div>
                  </div>
                  {!editingProfile && (
                    <button type="button" onClick={() => setEditingProfile(true)} style={{ background: '#fff', color: '#0f172a', border: 'none', borderRadius: 10, padding: '10px 18px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                      Edit Profile
                    </button>
                  )}
                </div>

                {editingProfile ? (
                  <div style={st.panel}>
                    <h3 style={{ margin: '0 0 12px' }}>Update Profile</h3>
                    <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                        <div><label style={st.lbl}>Full Name</label><input style={st.inp} value={profForm.fullName} onChange={(e) => setProfForm({ ...profForm, fullName: e.target.value })} required /></div>
                        <div><label style={st.lbl}>Email (Optional)</label><input style={st.inp} type="email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} /></div>
                        <div><label style={st.lbl}>Home Address</label><PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} value={profForm.homeAddress} onChange={(v) => setProfForm({ ...profForm, homeAddress: v })} placeholder="Home address" /></div>
                        <div><label style={st.lbl}>Office Address</label><PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} value={profForm.officeAddress} onChange={(v) => setProfForm({ ...profForm, officeAddress: v })} placeholder="Office address" /></div>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button type="submit" style={st.btnDark}>Save Changes</button>
                        <button type="button" onClick={() => setEditingProfile(false)} style={st.btnLight}>Cancel</button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div style={st.panel}>
                    <h4 style={{ margin: '0 0 10px' }}>Saved Addresses</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                      <div><div style={st.lbl}>Home Address</div><strong>{user?.homeAddress || 'Not set'}</strong></div>
                      <div><div style={st.lbl}>Office Address</div><strong>{user?.officeAddress || 'Not set'}</strong></div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div style={st.panel}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                    <h3 style={{ margin: 0 }}>Request or Schedule a Ride</h3>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => setReqType('NOW')}
                        style={{ ...st.btnLight, ...(reqType === 'NOW' ? { background: '#0f172a', color: '#fff', borderColor: '#0f172a' } : {}) }}
                      >
                        Request Now
                      </button>
                      <button
                        type="button"
                        onClick={() => setReqType('SCHEDULED')}
                        style={{ ...st.btnLight, ...(reqType === 'SCHEDULED' ? { background: '#0f172a', color: '#fff', borderColor: '#0f172a' } : {}) }}
                      >
                        <CalendarClock size={14} style={{ marginRight: 5, verticalAlign: 'middle' }} />
                        Schedule Ride
                      </button>
                    </div>
                  </div>

                  <form onSubmit={submitRideRequest} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                      <div>
                        <label style={st.lbl}>Pickup Location</label>
                        <PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} placeholder="Enter pickup stop" value={pickupAddress} onChange={setPickupAddress} />
                      </div>
                      <div>
                        <label style={st.lbl}>Drop Location</label>
                        <PlaceAutocompleteInput tokenKey="fp_cust_token" style={st.inp} placeholder="Enter drop stop" value={dropAddress} onChange={setDropAddress} />
                      </div>
                      {reqType === 'SCHEDULED' && (
                        <>
                          <div>
                            <label style={st.lbl}>Date</label>
                            <DateInputDMY style={st.inp} value={schedDate} onChange={setSchedDate} />
                          </div>
                          <div>
                            <label style={st.lbl}>Time</label>
                            <input type="time" style={st.inp} value={schedTime} onChange={(e) => setSchedTime(e.target.value)} required />
                          </div>
                        </>
                      )}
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
                    <div>
                      <button type="submit" disabled={submitting} style={{ ...st.btnDark, background: '#16a34a' }}>
                        {submitting ? 'Submitting...' : reqType === 'SCHEDULED' ? 'Schedule Ride Request' : 'Request Ride'}
                      </button>
                    </div>
                  </form>
                </div>

                <h3 style={{ margin: '4px 0 0' }}>My Ride Requests &amp; Assigned Cars ({requests.length})</h3>
                {requests.length === 0 ? (
                  <div style={st.panel}>No ride requests yet. Submit a request above and Admin will assign a car.</div>
                ) : (
                  requests.map((r) => {
                    const mapStops: RouteMapStop[] = [
                      ...(r.carStops || []).map((cs: any) => ({
                        label: cs.label,
                        kind: cs.kind as 'PICKUP' | 'DROP',
                        lat: cs.lat,
                        lng: cs.lng,
                        sublabel: `${cs.customerName} (${(cs.seats || []).join(', ')})`,
                      })),
                      ...(r.driverLat != null && r.driverLng != null
                        ? [{ label: `${r.driverName} (${r.vehicleRegistration || r.carType})`, kind: 'DRIVER' as const, lat: r.driverLat, lng: r.driverLng }]
                        : []),
                    ];
                    return (
                      <div key={r.id} style={st.panel}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: r.requestType === 'SCHEDULED' ? '#eef2ff' : '#f1f5f9', color: r.requestType === 'SCHEDULED' ? '#4338ca' : '#334155' }}>
                              {r.requestType === 'SCHEDULED' ? `SCHEDULED • ${r.scheduledAt ? `${fmtDate(r.scheduledAt)} ${r.scheduledAt.slice(11, 16)}` : ''}` : 'IMMEDIATE'}
                            </span>
                            <span style={{ fontSize: 12, color: '#64748b' }}>{r.seatsRequested} Seat(s)</span>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {r.attendanceStatus === 'NOT_COMING' && (
                              <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, background: '#fee2e2', color: '#b91c1c' }}>
                                NOT COMING
                              </span>
                            )}
                            <span style={{
                              padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800,
                              background: r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS' ? '#dcfce7' : r.status === 'CANCELLED' || r.status === 'NOT_COMING' ? '#fee2e2' : '#fef3c7',
                              color: r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS' ? '#15803d' : r.status === 'CANCELLED' || r.status === 'NOT_COMING' ? '#b91c1c' : '#92400e',
                            }}>
                              {r.status}
                            </span>
                          </div>
                        </div>

                        <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8 }}>
                          {r.pickupAddress} → {r.dropAddress}
                        </div>
                        {r.notes && <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Note: {r.notes}</div>}

                        {(r.status === 'PENDING' || r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS') && (
                          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => updateAttendance(r.id, 'COMING')}
                              style={{ ...st.btnLight, color: '#15803d', borderColor: '#86efac', background: r.attendanceStatus === 'COMING' ? '#dcfce7' : '#fff' }}
                            >
                              I am Coming
                            </button>
                            <button
                              type="button"
                              onClick={() => updateAttendance(r.id, 'NOT_COMING')}
                              style={{ ...st.btnLight, color: '#b91c1c', borderColor: '#fca5a5' }}
                            >
                              Not Coming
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
                              style={{ ...st.btnLight, color: '#d97706', borderColor: '#fcd34d' }}
                            >
                              Reschedule
                            </button>
                            <button type="button" onClick={() => cancelRequest(r.id)} style={{ ...st.btnLight, color: '#dc2626', borderColor: '#fecaca' }}>
                              Cancel Ride
                            </button>
                          </div>
                        )}

                        {reschedReqId === r.id && (
                          <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div style={{ fontSize: 12, fontWeight: 700 }}>Reschedule Ride (frees current seat &amp; notifies Admin)</div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                              <div style={{ width: 145 }}><DateInputDMY style={st.inp} value={reschedDate} onChange={setReschedDate} /></div>
                              <input type="time" style={{ ...st.inp, width: 120 }} value={reschedTime} onChange={(e) => setReschedTime(e.target.value)} />
                              <input style={{ ...st.inp, flex: 1, minWidth: 150 }} placeholder="Reason / Note (optional)" value={reschedNotes} onChange={(e) => setReschedNotes(e.target.value)} />
                              <button type="button" onClick={() => submitReschedule(r.id)} style={{ ...st.btnDark, background: '#d97706' }}>Save Schedule</button>
                              <button type="button" onClick={() => setReschedReqId(null)} style={st.btnLight}>Close</button>
                            </div>
                          </div>
                        )}

                        {r.driverId && (
                          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 13, alignItems: 'center' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <strong>Assigned Car:</strong> {r.driverName}
                                <VRCallButton tokenKey="fp_cust_token" targetRole="DRIVER" targetId={r.driverId} targetName={r.driverName} title="VR Call Driver" />
                                • <strong>{r.vehicleRegistration || '—'}</strong> ({r.carType})
                              </span>
                              <span>
                                <strong>Your Seat(s):</strong> {(r.assignedSeats || []).join(', ') || '—'} • <span style={{ color: '#64748b' }}>Car: {r.carFilledSeats}/{r.totalSeats} seats filled</span>
                              </span>
                            </div>

                            {Array.isArray(r.carStops) && r.carStops.length > 0 && (
                              <div style={{ fontSize: 12 }}>
                                <div style={{ ...st.lbl, marginBottom: 4 }}>Car Stops ({r.carStops.length})</div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                  {r.carStops.map((cs: any, idx: number) => (
                                    <span key={`${cs.requestId}-${cs.kind}-${idx}`} style={{ padding: '4px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11 }}>
                                      <strong>{idx + 1}. {cs.kind}:</strong> {cs.label}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {mapStops.length > 0 && <RouteStopsMap stops={mapStops} height={260} />}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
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
  card: { width: '100%', maxWidth: 420, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 26, boxShadow: '0 8px 30px rgba(15,23,42,0.06)' },
  logoBadge: { width: 44, height: 44, borderRadius: 12, background: '#10b981', color: '#052e16', fontWeight: 900, fontSize: 16, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  tabTrack: { display: 'flex', gap: 6, background: '#f1f5f9', padding: 4, borderRadius: 10, marginBottom: 16 },
  tabBtn: { flex: 1, padding: '8px 10px', border: 'none', borderRadius: 8, background: 'transparent', fontWeight: 700, fontSize: 13, color: '#64748b', cursor: 'pointer' },
  tabBtnActive: { background: '#fff', color: '#0f172a', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' },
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
