import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../components/AppIcon';
import { ENV } from '../../config/env';
import { Theme } from '../../config/theme';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';

type CustomerTab = 'RIDES' | 'SCHEDULE' | 'HISTORY' | 'PROFILE';
type HistFilter = 'ALL' | 'COMPLETED' | 'PENDING' | 'ASSIGNED' | 'IN_PROGRESS' | 'CANCELLED' | 'NOT_COMING';

function fmtDate(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getLocalTodayIso(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

function needsNightGuard(gender?: string | null, timeRef?: string | null): boolean {
  if ((gender || '').trim().toLowerCase() !== 'female') return false;
  let hour: number | null = null;
  if (timeRef) {
    const d = new Date(timeRef);
    const hm = String(timeRef).match(/(?:T|\s|^)(\d{2}):(\d{2})/);
    if (!Number.isNaN(d.getTime())) hour = d.getHours();
    else if (hm) hour = Number(hm[1]);
  } else {
    hour = new Date().getHours();
  }
  if (hour === null || Number.isNaN(hour)) return false;
  return hour >= 19 || hour < 7;
}

function badgePalette(status: string): { bg: string; fg: string } {
  const s = (status || '').toUpperCase();
  if (['ASSIGNED', 'ACTIVE', 'COMING', 'COMPLETED'].includes(s)) return { bg: 'rgba(16,185,129,0.16)', fg: '#059669' };
  if (['IN_PROGRESS', 'STARTED'].includes(s)) return { bg: 'rgba(59,130,246,0.16)', fg: '#2563EB' };
  if (['PENDING', 'SCHEDULED', 'DELAYED'].includes(s)) return { bg: 'rgba(245,158,11,0.16)', fg: '#D97706' };
  if (['CANCELLED', 'NOT_COMING', 'REJECTED'].includes(s)) return { bg: 'rgba(239,68,68,0.16)', fg: '#DC2626' };
  return { bg: Theme.colors.surfaceMuted, fg: Theme.colors.textSecondary };
}

export const CustomerDashboardScreen: React.FC = () => {
  const { user, updateUser, logout } = useAuth();
  const insets = useSafeAreaInsets();

  const [tab, setTab] = useState<CustomerTab>('RIDES');
  const [reqType, setReqType] = useState<'NOW' | 'SCHEDULED'>('NOW');
  const [requests, setRequests] = useState<any[]>([]);
  const [profile, setProfile] = useState<any>(user || null);
  const [pickupAddress, setPickupAddress] = useState(user?.preferredPickup || user?.homeAddress || '');
  const [dropAddress, setDropAddress] = useState(user?.preferredDrop || user?.officeAddress || '');
  const [schedDate, setSchedDate] = useState(getLocalTodayIso());
  const [schedTime, setSchedTime] = useState('09:00');
  const [schedDropTime, setSchedDropTime] = useState('18:00');
  const [seatsRequested, setSeatsRequested] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [reschedReqId, setReschedReqId] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState(getLocalTodayIso());
  const [reschedTime, setReschedTime] = useState('09:00');
  const [reschedNotes, setReschedNotes] = useState('');

  const [histFilter, setHistFilter] = useState<HistFilter>('ALL');

  const [calMonth, setCalMonth] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [calSelectedDate, setCalSelectedDate] = useState<string | null>(null);

  const [editingProfile, setEditingProfile] = useState(false);
  const editingProfileRef = useRef(false);
  useEffect(() => {
    editingProfileRef.current = editingProfile;
  }, [editingProfile]);
  const [profForm, setProfForm] = useState({
    fullName: user?.fullName || '',
    email: '',
    gender: '',
    sosNumber: '',
    sosMessage: 'SOS! I need immediate help.',
  });

  const [sosOpen, setSosOpen] = useState(false);
  const [sosBusy, setSosBusy] = useState(false);
  const [sosNumInput, setSosNumInput] = useState('');
  const [sosMsgInput, setSosMsgInput] = useState('SOS! I need immediate help.');
  const [sosTrackUrl, setSosTrackUrl] = useState('');

  const loadData = async () => {
    try {
      const [rRes, pRes] = await Promise.all([
        api.get('/dispatch/requests'),
        api.get('/customers/me'),
      ]);
      const list = Array.isArray(rRes.data?.data) ? rRes.data.data : [];
      setRequests(list);
      const p = pRes.data?.data;
      if (p) {
        setProfile(p);
        setPickupAddress(p.preferredPickup || p.homeAddress || '');
        setDropAddress(p.preferredDrop || p.officeAddress || '');
        if (!editingProfileRef.current) {
          setProfForm({
            fullName: p.fullName || '',
            email: p.email || '',
            gender: p.gender || '',
            sosNumber: p.sosNumber || '',
            sosMessage: p.sosMessage || 'SOS! I need immediate help.',
          });
        }
        if (user) {
          updateUser({ ...user, ...p });
        }
      }
    } catch {
      // ignore transient network errors during poll
    }
  };

  useEffect(() => {
    loadData();
    const id = setInterval(loadData, 6000);
    return () => clearInterval(id);
  }, []);

  const activeRequests = useMemo(
    () => requests.filter((r) => r.status === 'PENDING' || r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS'),
    [requests]
  );

  const nowLocal = new Date();
  const isAfter6Pm = nowLocal.getHours() >= 18;
  const todayLocalIso = getLocalTodayIso();
  const todayBookingClosed = isAfter6Pm && (reqType === 'NOW' || schedDate <= todayLocalIso);

  const submitRideRequest = async (overrideType?: 'NOW' | 'SCHEDULED', overrideDate?: string) => {
    const t = overrideType || reqType;
    const d = overrideDate || schedDate;
    if (!pickupAddress.trim() || !dropAddress.trim()) {
      Alert.alert('Route Required', 'Pickup and Drop locations must be assigned by Admin first.');
      return;
    }
    if (isAfter6Pm && (t === 'NOW' || d <= todayLocalIso)) {
      Alert.alert('Booking Closed', 'Same-day ride booking closes at 6:00 PM. Select a future date.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/dispatch/requests', {
        pickupAddress: pickupAddress.trim(),
        dropAddress: dropAddress.trim(),
        requestType: t,
        scheduledAt: t === 'SCHEDULED' ? `${d}T${schedTime}` : null,
        seatsRequested,
        notes: notes.trim() || null,
      });
      Alert.alert('Request Sent', t === 'SCHEDULED' ? 'Scheduled ride request sent to Admin!' : 'Ride request sent to Admin!');
      setNotes('');
      setSeatsRequested(1);
      setCalSelectedDate(null);
      setTab('RIDES');
      loadData();
    } catch (err: any) {
      Alert.alert('Request Failed', err?.response?.data?.message || 'Unable to submit ride request.');
    } finally {
      setSubmitting(false);
    }
  };

  const updateAttendance = async (id: string, attendance: 'COMING' | 'NOT_COMING') => {
    try {
      const res = await api.patch(`/dispatch/requests/${id}/status`, { action: 'ATTENDANCE', attendance });
      const hidden = res.data?.data?.hiddenFromAdmin;
      if (attendance === 'COMING') {
        Alert.alert('Updated', 'Marked as Coming.');
      } else if (hidden) {
        Alert.alert('Not Coming', 'Marked Not Coming (2+ hrs before trip). Seat freed and hidden from Admin list.');
      } else {
        Alert.alert('Not Coming', 'Marked Not Coming (within 2 hrs). Admin notified with Not Coming tag.');
      }
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Unable to update attendance.');
    }
  };

  const cancelRequest = async (id: string) => {
    try {
      await api.patch(`/dispatch/requests/${id}/status`, { status: 'CANCELLED' });
      Alert.alert('Cancelled', 'Ride cancelled and seat freed.');
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Unable to cancel ride.');
    }
  };

  const submitReschedule = async (id: string) => {
    if (!reschedDate || !reschedTime) {
      Alert.alert('Missing Time', 'Enter both new date (YYYY-MM-DD) and time (HH:MM).');
      return;
    }
    try {
      await api.patch(`/dispatch/requests/${id}/status`, {
        action: 'RESCHEDULE',
        scheduledAt: `${reschedDate}T${reschedTime}`,
        notes: reschedNotes.trim() || undefined,
      });
      Alert.alert('Rescheduled', 'Seat freed and Admin notified.');
      setReschedReqId(null);
      setReschedNotes('');
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Unable to reschedule ride.');
    }
  };

  const saveProfile = async () => {
    try {
      await api.patch('/customers/me', {
        fullName: profForm.fullName.trim(),
        email: profForm.email.trim() || null,
        gender: profForm.gender || null,
        sosNumber: profForm.sosNumber.trim() || null,
        sosMessage: profForm.sosMessage.trim() || null,
      });
      setEditingProfile(false);
      editingProfileRef.current = false;
      Alert.alert('Saved', 'Profile updated.');
      loadData();
    } catch (err: any) {
      Alert.alert('Update Failed', err?.response?.data?.message || 'Failed to update profile.');
    }
  };

  const handleSendSos = async () => {
    if (!sosNumInput.trim()) {
      Alert.alert('Missing Number', 'Enter an emergency contact number.');
      return;
    }
    setSosBusy(true);
    try {
      const origin = ENV.API_URL.replace(/\/api\/?$/, '');
      const activeRide = activeRequests.find((r) => r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS');
      const res = await api.post('/customer/sos', {
        sosNumber: sosNumInput.trim(),
        sosMessage: sosMsgInput.trim() || 'SOS! I need immediate help.',
        origin,
        rideInfo: activeRide ? `Car: ${activeRide.vehicleRegistration || ''} Driver: ${activeRide.driverName || ''}` : '',
      });
      setSosTrackUrl(res.data?.data?.trackUrl || '');
      Alert.alert('SOS Sent', 'Emergency contact and Admin Safety Desk have been notified.');
    } catch (err: any) {
      Alert.alert('SOS Failed', err?.response?.data?.message || 'Unable to trigger SOS alert.');
    } finally {
      setSosBusy(false);
    }
  };

  const renderBadge = (label: string, status: string) => {
    const p = badgePalette(status);
    return (
      <View style={[styles.badge, { backgroundColor: p.bg }]}>
        <Text style={[styles.badgeText, { color: p.fg }]}>{label}</Text>
      </View>
    );
  };

  const renderRouteTimeline = (pickup: string, drop: string) => (
    <View style={styles.timelineWrap}>
      <View style={styles.timelineRail}>
        <View style={styles.dotGreen} />
        <View style={styles.dashLine} />
        <View style={styles.dotRed} />
      </View>
      <View style={styles.timelineTexts}>
        <View>
          <Text style={styles.tinyLbl}>PICKUP</Text>
          <Text style={styles.addrText} numberOfLines={2}>{pickup || 'Not assigned'}</Text>
        </View>
        <View>
          <Text style={styles.tinyLbl}>DROP</Text>
          <Text style={styles.addrText} numberOfLines={2}>{drop || 'Not assigned'}</Text>
        </View>
      </View>
    </View>
  );

  const renderCalendar = () => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthLabel = calMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const scheduledDates = new Set(
      requests.filter((r) => r.scheduledAt && r.status !== 'CANCELLED').map((r) => String(r.scheduledAt).slice(0, 10))
    );
    const cells: Array<number | null> = [
      ...Array.from({ length: firstDay }, () => null),
      ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
    ];

    return (
      <View style={[styles.card, Theme.shadow.card]}>
        <Text style={styles.cardTitle}>Schedule a Ride</Text>
        <Text style={styles.cardSub}>Tap a date on the calendar to book your ride</Text>
        <View style={styles.monthBar}>
          <TouchableOpacity
            style={styles.monthArrow}
            onPress={() => setCalMonth(new Date(year, month - 1, 1))}
            accessibilityLabel="Previous month"
          >
            <AppIcon name="arrow-left" size={16} color={Theme.colors.text} />
          </TouchableOpacity>
          <Text style={styles.monthTitle}>{monthLabel}</Text>
          <TouchableOpacity
            style={styles.monthArrow}
            onPress={() => setCalMonth(new Date(year, month + 1, 1))}
            accessibilityLabel="Next month"
          >
            <AppIcon name="chevron-right" size={16} color={Theme.colors.text} />
          </TouchableOpacity>
        </View>
        <View style={styles.weekRow}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <Text key={d} style={styles.weekText}>{d}</Text>
          ))}
        </View>
        <View style={styles.calGrid}>
          {cells.map((day, idx) => {
            if (!day) return <View key={`e-${idx}`} style={styles.calCellEmpty} />;
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const isPast = dateStr < todayLocalIso || (isAfter6Pm && dateStr === todayLocalIso);
            const isSelected = calSelectedDate === dateStr;
            const isToday = dateStr === todayLocalIso;
            const hasRide = scheduledDates.has(dateStr);
            return (
              <TouchableOpacity
                key={dateStr}
                disabled={isPast}
                onPress={() => {
                  setCalSelectedDate(dateStr);
                  setSchedDate(dateStr);
                  setReqType('SCHEDULED');
                }}
                style={[
                  styles.calCell,
                  isToday && styles.calCellToday,
                  isSelected && styles.calCellSel,
                  isPast && styles.calCellPast,
                ]}
              >
                <Text style={[styles.calCellText, isSelected && styles.calCellTextSel, isPast && styles.calCellTextPast]}>
                  {day}
                </Text>
                {hasRide ? <View style={[styles.calDot, isSelected && { backgroundColor: Theme.colors.accentText }]} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      {/* Midnight Top Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) }]}>
        <View style={styles.headerLeft}>
          <View style={styles.fpMark}>
            <Text style={styles.fpMarkText}>FP</Text>
          </View>
          <Text style={styles.headerTitle} numberOfLines={1}>
            FleetPulse · {profile?.fullName || user?.fullName || 'User'}
          </Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity
            onPress={() => {
              setSosNumInput(profile?.sosNumber || profForm.sosNumber || '');
              setSosMsgInput(profile?.sosMessage || profForm.sosMessage || 'SOS! I need immediate help.');
              setSosTrackUrl('');
              setSosOpen(true);
            }}
            style={styles.sosBtn}
            accessibilityLabel="Emergency SOS"
          >
            <AppIcon name="alert-triangle" size={14} color="#FFFFFF" />
            <Text style={styles.sosText}>SOS</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={logout} style={styles.logoutBtn} accessibilityLabel="Sign Out">
            <AppIcon name="logout" size={15} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {tab === 'RIDES' && (
          <>
            {/* Floating Book a Ride Card */}
            <View style={[styles.card, Theme.shadow.card]}>
              <Text style={styles.cardTitle}>Book a Ride</Text>
              <Text style={styles.cardSub}>Request an immediate pickup or schedule in advance</Text>

              <View style={styles.segmented}>
                {(['NOW', 'SCHEDULED'] as const).map((t) => (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setReqType(t)}
                    style={[styles.segBtn, reqType === t && styles.segBtnActive]}
                  >
                    <Text style={[styles.segText, reqType === t && styles.segTextActive]}>
                      {t === 'NOW' ? 'Request Now' : 'Schedule Ride'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.routeInputGroup}>
                <View style={styles.field}>
                  <Text style={styles.label}>PICKUP LOCATION (ASSIGNED BY ADMIN)</Text>
                  <TextInput value={pickupAddress} editable={false} placeholder="Assigned by Admin" placeholderTextColor={Theme.colors.textMuted} style={[styles.input, styles.inputDisabled]} />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>DROP LOCATION (ASSIGNED BY ADMIN)</Text>
                  <TextInput value={dropAddress} editable={false} placeholder="Assigned by Admin" placeholderTextColor={Theme.colors.textMuted} style={[styles.input, styles.inputDisabled]} />
                </View>
              </View>

              {reqType === 'SCHEDULED' && (
                <View style={styles.field}>
                  <Text style={styles.label}>DATE (YYYY-MM-DD)</Text>
                  <TextInput value={schedDate} onChangeText={setSchedDate} placeholder="2026-12-28" style={styles.input} />
                </View>
              )}

              <View style={styles.twoCol}>
                <View style={[styles.field, styles.flex1]}>
                  <Text style={styles.label}>PICKUP TIME</Text>
                  <TextInput value={schedTime} onChangeText={setSchedTime} placeholder="09:00" style={styles.input} />
                </View>
                <View style={[styles.field, styles.flex1]}>
                  <Text style={styles.label}>DROP TIME</Text>
                  <TextInput value={schedDropTime} onChangeText={setSchedDropTime} placeholder="18:00" style={styles.input} />
                </View>
              </View>

              <View style={styles.twoCol}>
                <View style={[styles.field, styles.flex1]}>
                  <Text style={styles.label}>SEATS NEEDED</Text>
                  <View style={styles.seatCountRow}>
                    {[1, 2, 3, 4].map((n) => (
                      <TouchableOpacity
                        key={n}
                        onPress={() => setSeatsRequested(n)}
                        style={[styles.seatChip, seatsRequested === n && styles.seatChipActive]}
                      >
                        <Text style={[styles.seatChipText, seatsRequested === n && styles.seatChipTextActive]}>{n}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={[styles.field, styles.flex1]}>
                  <Text style={styles.label}>NOTES</Text>
                  <TextInput value={notes} onChangeText={setNotes} placeholder="Gate / landmark" placeholderTextColor={Theme.colors.textMuted} style={styles.input} />
                </View>
              </View>

              {todayBookingClosed && (
                <View style={styles.cutoffBox}>
                  <Text style={styles.cutoffText}>
                    Same-day ride booking closes at 6:00 PM. Switch to Schedule Ride and pick tomorrow or a future date.
                  </Text>
                </View>
              )}

              <TouchableOpacity
                disabled={submitting || todayBookingClosed}
                onPress={() => submitRideRequest()}
                style={[styles.emeraldBtn, (submitting || todayBookingClosed) && styles.btnDisabled]}
              >
                <Text style={styles.emeraldBtnText}>
                  {submitting
                    ? 'Submitting...'
                    : todayBookingClosed
                    ? 'Booking Closed After 6:00 PM'
                    : reqType === 'SCHEDULED'
                    ? 'Schedule Ride Request'
                    : 'Request Ride Now'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Active Rides */}
            <Text style={styles.sectionHeading}>My Active Rides ({activeRequests.length})</Text>
            {activeRequests.length === 0 ? (
              <View style={[styles.card, Theme.shadow.card, styles.emptyCard]}>
                <AppIcon name="location" size={24} color={Theme.colors.textMuted} />
                <Text style={styles.emptyTitle}>No active rides</Text>
                <Text style={styles.cardSub}>Submit a ride request or schedule one from the Calendar tab.</Text>
              </View>
            ) : (
              activeRequests.map((r) => {
                const showGuard = needsNightGuard(r.customerGender || profile?.gender, r.scheduledAt || r.createdAt);
                return (
                  <View key={r.id} style={[styles.card, Theme.shadow.card]}>
                    <View style={styles.rideTopRow}>
                      <View style={styles.wrapRow}>
                        {renderBadge(
                          r.requestType === 'SCHEDULED'
                            ? `SCHEDULED • ${r.scheduledAt ? `${fmtDate(r.scheduledAt)} ${String(r.scheduledAt).slice(11, 16)}` : ''}`
                            : 'IMMEDIATE',
                          r.requestType === 'SCHEDULED' ? 'SCHEDULED' : 'PENDING'
                        )}
                        <Text style={styles.metaText}>{r.seatsRequested} Seat(s)</Text>
                      </View>
                      <View style={styles.wrapRow}>
                        {showGuard && (
                          <View style={styles.guardBadge}>
                            <AppIcon name="shield" size={12} color="#7C3AED" />
                            <Text style={styles.guardText}>Guard Assigned</Text>
                          </View>
                        )}
                        {r.attendanceStatus === 'NOT_COMING' && renderBadge('NOT COMING', 'NOT_COMING')}
                        {renderBadge(r.status, r.status)}
                      </View>
                    </View>

                    {renderRouteTimeline(r.pickupAddress, r.dropAddress)}

                    {r.driverId && (
                      <View style={styles.assignedBox}>
                        <View style={styles.assignedRow}>
                          <AppIcon name="car" size={18} color={Theme.colors.accentDark} />
                          <Text style={styles.assignedDriver}>{r.driverName}</Text>
                          {r.vehicleRegistration ? (
                            <View style={styles.plateBadge}>
                              <Text style={styles.plateText}>{r.vehicleRegistration}</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.metaText}>
                          {r.carType || 'Sedan'} • Seat(s): {(r.assignedSeats || []).join(', ') || '—'}
                        </Text>
                      </View>
                    )}

                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={[styles.actBtn, { borderColor: '#86EFAC' }]}
                        onPress={() => updateAttendance(r.id, 'COMING')}
                      >
                        <Text style={[styles.actText, { color: '#059669' }]}>Coming</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actBtn, { borderColor: '#FCA5A5' }]}
                        onPress={() =>
                          Alert.alert('Mark Not Coming?', 'Do you really want to mark yourself as Not Coming? Any assigned seat will be freed.', [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Yes, Not Coming', style: 'destructive', onPress: () => updateAttendance(r.id, 'NOT_COMING') },
                          ])
                        }
                      >
                        <Text style={[styles.actText, { color: '#DC2626' }]}>Not Coming</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actBtn, { borderColor: '#FCD34D' }]}
                        onPress={() => {
                          if (reschedReqId === r.id) setReschedReqId(null);
                          else {
                            const dt = String(r.scheduledAt || '');
                            setReschedReqId(r.id);
                            setReschedDate(dt.slice(0, 10) || todayLocalIso);
                            setReschedTime(dt.slice(11, 16) || '09:00');
                            setReschedNotes(r.notes || '');
                          }
                        }}
                      >
                        <Text style={[styles.actText, { color: '#D97706' }]}>Reschedule</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actBtn, { borderColor: '#FECACA' }]}
                        onPress={() =>
                          Alert.alert('Cancel This Ride?', 'Do you really want to cancel this ride?', [
                            { text: 'Keep Ride', style: 'cancel' },
                            { text: 'Yes, Cancel', style: 'destructive', onPress: () => cancelRequest(r.id) },
                          ])
                        }
                      >
                        <Text style={[styles.actText, { color: '#DC2626' }]}>Cancel</Text>
                      </TouchableOpacity>
                    </View>

                    {reschedReqId === r.id && (
                      <View style={styles.reschedBox}>
                        <Text style={styles.reschedTitle}>Reschedule Ride (frees seat &amp; notifies Admin)</Text>
                        <View style={styles.twoCol}>
                          <TextInput value={reschedDate} onChangeText={setReschedDate} placeholder="YYYY-MM-DD" style={[styles.input, styles.flex1]} />
                          <TextInput value={reschedTime} onChangeText={setReschedTime} placeholder="HH:MM" style={[styles.input, styles.flex1]} />
                        </View>
                        <TextInput value={reschedNotes} onChangeText={setReschedNotes} placeholder="Reason / note (optional)" style={styles.input} />
                        <View style={styles.twoCol}>
                          <TouchableOpacity style={[styles.primaryBtn, styles.flex1, { backgroundColor: '#D97706' }]} onPress={() => submitReschedule(r.id)}>
                            <Text style={styles.primaryBtnText}>Save Schedule</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={[styles.outlineBtn, styles.flex1]} onPress={() => setReschedReqId(null)}>
                            <Text style={styles.outlineBtnText}>Close</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}

        {tab === 'SCHEDULE' && renderCalendar()}

        {tab === 'HISTORY' && (() => {
          const opts: HistFilter[] = ['ALL', 'COMPLETED', 'PENDING', 'ASSIGNED', 'IN_PROGRESS', 'CANCELLED', 'NOT_COMING'];
          const filtered = histFilter === 'ALL' ? requests : requests.filter((r) => (r.status || '').toUpperCase() === histFilter);
          return (
            <>
              <Text style={styles.sectionHeading}>Ride History ({filtered.length})</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
                {opts.map((f) => {
                  const cnt = f === 'ALL' ? requests.length : requests.filter((r) => (r.status || '').toUpperCase() === f).length;
                  const active = histFilter === f;
                  return (
                    <TouchableOpacity key={f} onPress={() => setHistFilter(f)} style={[styles.filterPill, active && styles.filterPillActive]}>
                      <Text style={[styles.filterText, active && styles.filterTextActive]}>
                        {f.replace('_', ' ')} ({cnt})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {filtered.length === 0 ? (
                <View style={[styles.card, Theme.shadow.card, styles.emptyCard]}>
                  <AppIcon name="history" size={24} color={Theme.colors.textMuted} />
                  <Text style={styles.emptyTitle}>No rides found</Text>
                </View>
              ) : (
                filtered.map((r) => (
                  <View key={r.id} style={[styles.card, Theme.shadow.card]}>
                    <View style={styles.rideTopRow}>
                      <Text style={styles.metaText}>{r.requestType === 'SCHEDULED' ? fmtDate(r.scheduledAt) : fmtDate(r.createdAt)}</Text>
                      <View style={styles.wrapRow}>
                        {needsNightGuard(r.customerGender || profile?.gender, r.scheduledAt || r.createdAt) && (
                          <View style={styles.guardBadge}>
                            <AppIcon name="shield" size={12} color="#7C3AED" />
                            <Text style={styles.guardText}>Guard Assigned</Text>
                          </View>
                        )}
                        {renderBadge(r.status, r.status)}
                      </View>
                    </View>
                    {renderRouteTimeline(r.pickupAddress, r.dropAddress)}
                    {r.driverName ? (
                      <Text style={styles.metaText}>
                        {r.driverName} {r.vehicleRegistration ? `• ${r.vehicleRegistration}` : ''}
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
            </>
          );
        })()}

        {tab === 'PROFILE' && (
          <>
            <View style={styles.profileHero}>
              <View style={styles.flex1}>
                <Text style={styles.profileHeroName}>{profile?.fullName || user?.fullName || 'User'}</Text>
                <Text style={styles.profileHeroSub}>{profile?.email || 'VR Call Privacy Enabled'}</Text>
              </View>
              {!editingProfile && (
                <TouchableOpacity onPress={() => setEditingProfile(true)} style={styles.heroEditBtn}>
                  <Text style={styles.heroEditText}>Edit</Text>
                </TouchableOpacity>
              )}
            </View>

            {editingProfile ? (
              <View style={[styles.card, Theme.shadow.card]}>
                <Text style={styles.cardTitle}>Update Profile</Text>
                <View style={styles.field}>
                  <Text style={styles.label}>FULL NAME</Text>
                  <TextInput value={profForm.fullName} onChangeText={(v) => setProfForm((p) => ({ ...p, fullName: v }))} style={styles.input} />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>EMAIL</Text>
                  <TextInput value={profForm.email} onChangeText={(v) => setProfForm((p) => ({ ...p, email: v }))} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>GENDER</Text>
                  <View style={styles.seatCountRow}>
                    {['Female', 'Male', 'Other'].map((g) => (
                      <TouchableOpacity key={g} onPress={() => setProfForm((p) => ({ ...p, gender: g }))} style={[styles.seatChip, { flex: 1 }, profForm.gender === g && styles.seatChipActive]}>
                        <Text style={[styles.seatChipText, profForm.gender === g && styles.seatChipTextActive]}>{g}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>SOS EMERGENCY CONTACT</Text>
                  <TextInput value={profForm.sosNumber} onChangeText={(v) => setProfForm((p) => ({ ...p, sosNumber: v }))} keyboardType="phone-pad" placeholder="+919876543210" style={styles.input} />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>DEFAULT SOS MESSAGE</Text>
                  <TextInput value={profForm.sosMessage} onChangeText={(v) => setProfForm((p) => ({ ...p, sosMessage: v }))} style={styles.input} />
                </View>
                <View style={styles.twoCol}>
                  <TouchableOpacity style={[styles.primaryBtn, styles.flex1]} onPress={saveProfile}>
                    <Text style={styles.primaryBtnText}>Save Changes</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.outlineBtn, styles.flex1]} onPress={() => setEditingProfile(false)}>
                    <Text style={styles.outlineBtnText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={[styles.card, Theme.shadow.card]}>
                <Text style={styles.cardTitle}>Assigned Route &amp; Safety</Text>
                <View style={styles.infoTile}>
                  <Text style={styles.tinyLbl}>PICKUP (ADMIN ASSIGNED)</Text>
                  <Text style={styles.addrText}>{profile?.preferredPickup || profile?.homeAddress || 'Not assigned'}</Text>
                </View>
                <View style={styles.infoTile}>
                  <Text style={styles.tinyLbl}>DROP (ADMIN ASSIGNED)</Text>
                  <Text style={styles.addrText}>{profile?.preferredDrop || profile?.officeAddress || 'Not assigned'}</Text>
                </View>
                <View style={styles.infoTile}>
                  <Text style={styles.tinyLbl}>SOS EMERGENCY CONTACT</Text>
                  <Text style={styles.addrText}>{profile?.sosNumber || 'Not set'}</Text>
                </View>
                <View style={styles.infoTile}>
                  <Text style={styles.tinyLbl}>DEFAULT SOS MESSAGE</Text>
                  <Text style={styles.addrText}>{profile?.sosMessage || 'SOS! I need immediate help.'}</Text>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Bottom Quick-Action Bar */}
      <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {([
          { id: 'RIDES' as const, label: 'Rides', icon: 'navigation' as const, badge: activeRequests.length },
          { id: 'SCHEDULE' as const, label: 'Schedule', icon: 'calendar' as const, badge: 0 },
          { id: 'HISTORY' as const, label: 'History', icon: 'history' as const, badge: 0 },
          { id: 'PROFILE' as const, label: 'Profile', icon: 'user' as const, badge: 0 },
        ]).map((t) => {
          const active = tab === t.id;
          return (
            <TouchableOpacity key={t.id} onPress={() => setTab(t.id)} style={[styles.tabBtn, active && styles.tabBtnActive]}>
              <AppIcon name={t.icon} size={19} color={active ? Theme.colors.accentDark : Theme.colors.textMuted} />
              <Text style={[styles.tabLabel, { color: active ? Theme.colors.accentDark : Theme.colors.textMuted }]}>{t.label}</Text>
              {t.badge > 0 && (
                <View style={styles.tabBadge}>
                  <Text style={styles.tabBadgeText}>{t.badge}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Schedule Date Popup Overlay */}
      {calSelectedDate && (
        <View style={styles.overlayBackdrop}>
          <View style={[styles.overlayCard, Theme.shadow.floating]}>
            <View style={styles.overlayHeader}>
              <View>
                <Text style={styles.cardTitle}>Schedule for {fmtDate(calSelectedDate)}</Text>
                <Text style={styles.cardSub}>Admin-assigned pickup &amp; drop route</Text>
              </View>
              <TouchableOpacity onPress={() => setCalSelectedDate(null)} style={styles.closeBtn} accessibilityLabel="Close">
                <AppIcon name="x" size={16} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>PICKUP LOCATION (ADMIN ASSIGNED)</Text>
              <TextInput value={pickupAddress} editable={false} style={[styles.input, styles.inputDisabled]} />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>DROP LOCATION (ADMIN ASSIGNED)</Text>
              <TextInput value={dropAddress} editable={false} style={[styles.input, styles.inputDisabled]} />
            </View>
            <View style={styles.twoCol}>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>PICKUP TIME</Text>
                <TextInput value={schedTime} onChangeText={setSchedTime} style={styles.input} />
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>DROP TIME</Text>
                <TextInput value={schedDropTime} onChangeText={setSchedDropTime} style={styles.input} />
              </View>
            </View>
            <View style={styles.twoCol}>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>SEATS</Text>
                <View style={styles.seatCountRow}>
                  {[1, 2, 3, 4].map((n) => (
                    <TouchableOpacity key={n} onPress={() => setSeatsRequested(n)} style={[styles.seatChip, seatsRequested === n && styles.seatChipActive]}>
                      <Text style={[styles.seatChipText, seatsRequested === n && styles.seatChipTextActive]}>{n}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>NOTE</Text>
                <TextInput value={notes} onChangeText={setNotes} placeholder="Optional" style={styles.input} />
              </View>
            </View>
            <TouchableOpacity
              disabled={submitting}
              onPress={() => submitRideRequest('SCHEDULED', calSelectedDate)}
              style={[styles.emeraldBtn, submitting && styles.btnDisabled]}
            >
              <Text style={styles.emeraldBtnText}>
                {submitting ? 'Scheduling...' : `Confirm (${fmtDate(calSelectedDate)} · ${schedTime})`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* SOS Emergency Overlay */}
      {sosOpen && (
        <View style={styles.overlayBackdrop}>
          <View style={[styles.overlayCard, Theme.shadow.floating]}>
            <View style={styles.overlayHeader}>
              <View style={styles.wrapRow}>
                <AppIcon name="alert-triangle" size={18} color="#DC2626" />
                <Text style={[styles.cardTitle, { color: '#DC2626' }]}>Emergency SOS Alert</Text>
              </View>
              <TouchableOpacity onPress={() => setSosOpen(false)} style={styles.closeBtn} accessibilityLabel="Close SOS">
                <AppIcon name="x" size={16} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
            {sosTrackUrl ? (
              <View style={{ gap: 10 }}>
                <View style={styles.sosSentBox}>
                  <Text style={styles.sosSentText}>SOS Sent! Admin Safety Desk and emergency contact alerted.</Text>
                </View>
                <View style={styles.infoTile}>
                  <Text style={styles.tinyLbl}>LIVE TRACKING LINK</Text>
                  <Text style={styles.addrText}>{sosTrackUrl}</Text>
                </View>
                <TouchableOpacity
                  style={styles.emeraldBtn}
                  onPress={() =>
                    Linking.openURL(`https://wa.me/${sosNumInput.replace(/\D/g, '')}?text=${encodeURIComponent(`${sosMsgInput} Track live: ${sosTrackUrl}`)}`).catch(() => {})
                  }
                >
                  <Text style={styles.emeraldBtnText}>Share via WhatsApp</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.field}>
                  <Text style={styles.label}>EMERGENCY CONTACT NUMBER</Text>
                  <TextInput value={sosNumInput} onChangeText={setSosNumInput} keyboardType="phone-pad" placeholder="+919876543210" style={styles.input} />
                </View>
                <View style={styles.field}>
                  <Text style={styles.label}>EMERGENCY MESSAGE</Text>
                  <TextInput value={sosMsgInput} onChangeText={setSosMsgInput} style={styles.input} />
                </View>
                <View style={styles.twoCol}>
                  <TouchableOpacity style={[styles.outlineBtn, styles.flex1]} onPress={() => setSosOpen(false)} disabled={sosBusy}>
                    <Text style={styles.outlineBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.primaryBtn, styles.flex1, { backgroundColor: '#DC2626' }]} onPress={handleSendSos} disabled={sosBusy}>
                    <Text style={styles.primaryBtnText}>{sosBusy ? 'Sending...' : 'Send SOS Alert'}</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  flex1: { flex: 1 },
  header: {
    backgroundColor: Theme.colors.darkHeader,
    paddingHorizontal: 14,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  fpMark: { width: 28, height: 28, borderRadius: 8, backgroundColor: Theme.colors.accent, alignItems: 'center', justifyContent: 'center' },
  fpMarkText: { fontSize: 11, fontWeight: '900', color: Theme.colors.accentText },
  headerTitle: { flex: 1, color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sosBtn: { backgroundColor: '#DC2626', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 4 },
  sosText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  logoutBtn: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 10, padding: 8 },
  scroll: { flex: 1 },
  content: { padding: 14, paddingBottom: 24, gap: 14 },
  card: { backgroundColor: Theme.colors.surface, borderRadius: 20, borderWidth: 1, borderColor: Theme.colors.border, padding: 16, gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: Theme.colors.text },
  cardSub: { fontSize: 12.5, color: Theme.colors.textMuted },
  sectionHeading: { fontSize: 16, fontWeight: '800', color: Theme.colors.text },
  segmented: { flexDirection: 'row', backgroundColor: Theme.colors.border, borderRadius: 12, padding: 4, gap: 4 },
  segBtn: { flex: 1, minHeight: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segBtnActive: { backgroundColor: Theme.colors.primary },
  segText: { fontSize: 13, fontWeight: '700', color: Theme.colors.textSecondary },
  segTextActive: { color: '#FFFFFF' },
  routeInputGroup: { gap: 10 },
  field: { gap: 4 },
  label: { fontSize: 10.5, fontWeight: '700', color: Theme.colors.textMuted, letterSpacing: 0.4 },
  tinyLbl: { fontSize: 10, fontWeight: '700', color: Theme.colors.textMuted, letterSpacing: 0.4 },
  input: { minHeight: 42, backgroundColor: Theme.colors.surfaceMuted, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 12, paddingHorizontal: 12, fontSize: 13.5, color: Theme.colors.text },
  inputDisabled: { opacity: 0.72 },
  twoCol: { flexDirection: 'row', gap: 8 },
  seatCountRow: { flexDirection: 'row', gap: 6 },
  seatChip: { minWidth: 34, minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  seatChipActive: { backgroundColor: Theme.colors.primary, borderColor: Theme.colors.primary },
  seatChipText: { fontSize: 13, fontWeight: '700', color: Theme.colors.text },
  seatChipTextActive: { color: '#FFFFFF' },
  cutoffBox: { padding: 10, borderRadius: 12, backgroundColor: 'rgba(245,158,11,0.12)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.35)' },
  cutoffText: { fontSize: 12, fontWeight: '700', color: '#D97706' },
  emeraldBtn: { minHeight: 46, borderRadius: 12, backgroundColor: Theme.colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  emeraldBtnText: { fontSize: 14, fontWeight: '800', color: Theme.colors.accentText },
  primaryBtn: { minHeight: 44, borderRadius: 12, backgroundColor: Theme.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  primaryBtnText: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
  outlineBtn: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  outlineBtnText: { fontSize: 13.5, fontWeight: '700', color: Theme.colors.text },
  btnDisabled: { opacity: 0.5 },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 10.5, fontWeight: '800' },
  guardBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(139,92,246,0.16)', borderWidth: 1, borderColor: 'rgba(139,92,246,0.32)' },
  guardText: { fontSize: 10.5, fontWeight: '700', color: '#7C3AED' },
  rideTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  wrapRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  metaText: { fontSize: 12, fontWeight: '600', color: Theme.colors.textMuted },
  timelineWrap: { flexDirection: 'row', gap: 10 },
  timelineRail: { alignItems: 'center', paddingVertical: 4, width: 12 },
  dotGreen: { width: 10, height: 10, borderRadius: 5, backgroundColor: Theme.colors.accent },
  dashLine: { flex: 1, width: 2, backgroundColor: Theme.colors.border, marginVertical: 4 },
  dotRed: { width: 10, height: 10, borderRadius: 3, backgroundColor: Theme.colors.error },
  timelineTexts: { flex: 1, gap: 8 },
  addrText: { fontSize: 13.5, fontWeight: '700', color: Theme.colors.text },
  assignedBox: { padding: 12, borderRadius: 12, backgroundColor: Theme.colors.surfaceMuted, gap: 4 },
  assignedRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  assignedDriver: { fontSize: 14, fontWeight: '800', color: Theme.colors.text },
  plateBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B' },
  plateText: { fontSize: 11, fontWeight: '800', color: '#78350F' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actBtn: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, borderWidth: 1, backgroundColor: Theme.colors.surface },
  actText: { fontSize: 12, fontWeight: '700' },
  reschedBox: { padding: 12, borderRadius: 12, backgroundColor: 'rgba(245,158,11,0.10)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.35)', gap: 8 },
  reschedTitle: { fontSize: 12, fontWeight: '700', color: '#B45309' },
  emptyCard: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  filterRow: { gap: 6, paddingVertical: 2 },
  filterPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.surface },
  filterPillActive: { backgroundColor: Theme.colors.accent, borderColor: Theme.colors.accent },
  filterText: { fontSize: 11.5, fontWeight: '700', color: Theme.colors.text },
  filterTextActive: { color: Theme.colors.accentText },
  profileHero: { backgroundColor: Theme.colors.darkHeader, borderRadius: 20, padding: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  profileHeroName: { color: '#FFFFFF', fontSize: 19, fontWeight: '800' },
  profileHeroSub: { color: '#94A3B8', fontSize: 12.5, marginTop: 2 },
  heroEditBtn: { backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10 },
  heroEditText: { color: Theme.colors.primary, fontWeight: '800', fontSize: 13 },
  infoTile: { padding: 12, borderRadius: 12, backgroundColor: Theme.colors.surfaceMuted, gap: 3 },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Theme.colors.surfaceMuted, borderRadius: 12, padding: 6 },
  monthArrow: { width: 34, height: 34, borderRadius: 9, backgroundColor: Theme.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Theme.colors.border },
  monthTitle: { fontSize: 14, fontWeight: '800', color: Theme.colors.text },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between' },
  weekText: { width: '14.2%', textAlign: 'center', fontSize: 11, fontWeight: '700', color: Theme.colors.textMuted },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCellEmpty: { width: '14.2%', height: 42 },
  calCell: { width: '14.2%', height: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 2 },
  calCellToday: { borderWidth: 1.5, borderColor: Theme.colors.info },
  calCellSel: { backgroundColor: Theme.colors.accent },
  calCellPast: { opacity: 0.35 },
  calCellText: { fontSize: 13, fontWeight: '700', color: Theme.colors.text },
  calCellTextSel: { color: Theme.colors.accentText, fontWeight: '800' },
  calCellTextPast: { color: Theme.colors.textMuted },
  calDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: Theme.colors.accent },
  tabBar: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: Theme.colors.border, paddingTop: 6, paddingHorizontal: 8, gap: 6, minHeight: 62 },
  tabBtn: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, position: 'relative' },
  tabBtnActive: { backgroundColor: Theme.colors.accentSoft },
  tabLabel: { fontSize: 10.5, fontWeight: '700' },
  tabBadge: { position: 'absolute', top: 2, right: 12, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: Theme.colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabBadgeText: { fontSize: 9.5, fontWeight: '900', color: Theme.colors.accentText },
  overlayBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15,23,42,0.62)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  overlayCard: { width: '100%', maxWidth: 420, backgroundColor: Theme.colors.surface, borderRadius: 22, padding: 18, gap: 12 },
  overlayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  closeBtn: { width: 32, height: 32, borderRadius: 9, backgroundColor: Theme.colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  sosSentBox: { padding: 12, borderRadius: 12, backgroundColor: 'rgba(220,38,38,0.1)', borderWidth: 1, borderColor: 'rgba(220,38,38,0.3)' },
  sosSentText: { color: '#B91C1C', fontSize: 13, fontWeight: '700' },
});
