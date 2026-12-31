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
import { checkForAppUpdate } from '../../components/AppUpdateBanner';
import { FullScreenNavMapModal } from '../../components/FullScreenNavMapModal';
import { LeafletMap } from '../../components/LeafletMap';
import {
  NotificationBellButton,
  NotificationOverlay,
  useNotifications,
} from '../../components/NotificationBell';
import { APP_VERSION_NAME } from '../../config/appVersion';
import { ENV } from '../../config/env';
import { Theme } from '../../config/theme';
import { useAuth } from '../../contexts/AuthContext';
import { useVRCall } from '../../contexts/VRCallContext';
import { api } from '../../services/api';
import { socketManager } from '../../services/socket';
import { fetchNavigationRoute, type LatLngPoint } from '../../utils/routing';

type CustomerTab = 'RIDES' | 'SCHEDULE' | 'HISTORY' | 'PROFILE';
type HistFilter = 'ALL' | 'COMPLETED' | 'PENDING' | 'ASSIGNED' | 'IN_PROGRESS' | 'CANCELLED' | 'NOT_COMING';

const QUICK_TIMES = ['08:30', '09:00', '09:30', '18:00', '19:00', '20:00'];
const PUNE_CENTER = { latitude: 18.5204, longitude: 73.8567 };

const SEATS_BY_TYPE: Record<string, string[]> = {
  Sedan: ['1A', '2A', '2B', '2C'],
  Hatchback: ['1A', '2A', '2B', '2C'],
  SUV: ['1A', '2A', '2B', '2C', '3A', '3B'],
  '7 Seater': ['1A', '2A', '2B', '2C', '3A', '3B'],
  Bus: Array.from({ length: 8 }, (_, r) => ['A', 'B', 'C', 'D'].map((c) => `${r + 1}${c}`)).flat(),
};

function getCarSeatList(carType?: string | null, totalSeats?: number | null): string[] {
  const ct = carType || 'Sedan';
  const base = SEATS_BY_TYPE[ct] || SEATS_BY_TYPE.Sedan;
  if (ct === 'Bus') {
    const cnt = Math.min(32, Math.max(4, Number(totalSeats || 20)));
    return base.slice(0, cnt);
  }
  return base;
}

function fmtDate(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getIstParts(offsetDays = 0): { iso: string; hour: number; dayShort: string; dayNum: string; monthLong: string } {
  const istMs = Date.now() + 330 * 60 * 1000 + offsetDays * 86400 * 1000;
  const d = new Date(istMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const localForNames = new Date(y, d.getUTCMonth(), d.getUTCDate());
  return {
    iso: `${y}-${m}-${day}`,
    hour: d.getUTCHours(),
    dayShort: localForNames.toLocaleDateString('en-US', { weekday: 'short' }),
    dayNum: String(d.getUTCDate()),
    monthLong: localForNames.toLocaleDateString('en-US', { month: 'long' }),
  };
}

function getLocalTodayIso(): string {
  return getIstParts(0).iso;
}

function getNext7Days(): Array<{ iso: string; dayShort: string; dayNum: string; monthLong: string }> {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const p = getIstParts(i);
    out.push({ iso: p.iso, dayShort: p.dayShort, dayNum: p.dayNum, monthLong: p.monthLong });
  }
  return out;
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
  const { startVRCall } = useVRCall();
  const insets = useSafeAreaInsets();
  const notif = useNotifications(8000);

  const [tab, setTab] = useState<CustomerTab>('RIDES');
  const [reqType, setReqType] = useState<'NOW' | 'SCHEDULED'>('NOW');
  const [requests, setRequests] = useState<any[]>([]);
  const [profile, setProfile] = useState<any>(user || null);
  const [pickupAddress, setPickupAddress] = useState(user?.preferredPickup || user?.homeAddress || '');
  const [dropAddress, setDropAddress] = useState(user?.preferredDrop || user?.officeAddress || '');
  const [schedDate, setSchedDate] = useState(() => (getIstParts(0).hour >= 18 ? getIstParts(1).iso : getIstParts(0).iso));
  const [schedTime, setSchedTime] = useState('09:00');
  const [schedDropTime, setSchedDropTime] = useState('18:00');
  const [seatsRequested, setSeatsRequested] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [reschedReqId, setReschedReqId] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState(getLocalTodayIso());
  const [reschedTime, setReschedTime] = useState('09:00');
  const [reschedNotes, setReschedNotes] = useState('');
  const [fullMapOpen, setFullMapOpen] = useState(false);
  const [heroRouteCoords, setHeroRouteCoords] = useState<LatLngPoint[]>([]);
  const [liveDriverGps, setLiveDriverGps] = useState<{
    driverId: string;
    latitude: number;
    longitude: number;
    heading?: number | null;
    speed?: number | null;
  } | null>(null);
  const [availableSlots, setAvailableSlots] = useState<Array<{ id: string; label: string; slotTime: string; slotType: string }>>([]);
  const formatSlotTime = (hhmm: string) => {
    const [hStr, mStr] = String(hhmm || '09:00').split(':');
    const h = Number(hStr || 0);
    return `${String(h % 12 || 12).padStart(2, '0')}:${mStr || '00'} ${h >= 12 ? 'PM' : 'AM'}`;
  };

  const [histFilter, setHistFilter] = useState<HistFilter>('ALL');

  const [calMode, setCalMode] = useState<'WEEKLY' | 'MONTHLY'>('WEEKLY');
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
  const [cancelPrompt, setCancelPrompt] = useState<{ id: string; mode: 'CANCEL' | 'NO_SHOW'; reason: string } | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const CANCEL_REASON_PRESETS = [
    'Change of plans',
    'Work from home / Leave',
    'Taking personal vehicle',
    'Booked by mistake',
    'Driver delay',
    'Emergency',
  ];
  const [sosBusy, setSosBusy] = useState(false);
  const [sosNumInput, setSosNumInput] = useState('');
  const [sosMsgInput, setSosMsgInput] = useState('SOS! I need immediate help.');
  const [sosTrackUrl, setSosTrackUrl] = useState('');

  const loadData = async () => {
    try {
      const [rRes, pRes, slotsRes] = await Promise.all([
        api.get('/dispatch/requests'),
        api.get('/customers/me'),
        api.get('/time-slots').catch(() => ({ data: { data: [] } })),
      ]);
      const list = Array.isArray(rRes.data?.data) ? rRes.data.data : [];
      setRequests(list);
      setAvailableSlots(Array.isArray(slotsRes.data?.data) ? slotsRes.data.data : []);
      const p = pRes.data?.data;
      if (p) {
        setProfile(p);
        setPickupAddress(p.preferredPickup || p.homeAddress || '');
        setDropAddress(p.preferredDrop || p.officeAddress || '');
        if (p.preferredTime) setSchedTime(p.preferredTime);
        if (p.preferredDropTime) setSchedDropTime(p.preferredDropTime);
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
    let activeSock: any = null;
    const onDispatchUpdate = (payload: any) => {
      if (
        payload?.type === 'GPS' &&
        payload?.driverId &&
        payload?.latitude != null &&
        payload?.longitude != null
      ) {
        setLiveDriverGps({
          driverId: String(payload.driverId),
          latitude: Number(payload.latitude),
          longitude: Number(payload.longitude),
          heading: payload.heading != null ? Number(payload.heading) : null,
          speed: payload.speed != null ? Number(payload.speed) : null,
        });
        return;
      }
      loadData();
      notif.load();
    };
    socketManager.connect().then((s) => {
      if (s) {
        activeSock = s;
        s.on?.('dispatch:updated', onDispatchUpdate);
      }
    }).catch(() => {});
    return () => {
      clearInterval(id);
      activeSock?.off?.('dispatch:updated', onDispatchUpdate);
    };
  }, []);

  const handleVrCallDriver = (r: any) => {
    startVRCall({
      targetRole: 'DRIVER',
      targetId: String(r.driverId || ''),
      targetName: String(r.driverName || 'Driver'),
    });
  };

  const activeRequests = useMemo(
    () => requests.filter((r) => r.status === 'PENDING' || r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS'),
    [requests]
  );

  const primaryRide = activeRequests.find((r) => r.status === 'IN_PROGRESS' || r.status === 'ASSIGNED') || activeRequests[0] || null;
  const matchedLiveGps =
    liveDriverGps && primaryRide?.driverId && String(liveDriverGps.driverId) === String(primaryRide.driverId)
      ? liveDriverGps
      : null;
  const mapVehicleCoord = matchedLiveGps
    ? { latitude: matchedLiveGps.latitude, longitude: matchedLiveGps.longitude }
    : primaryRide?.driverLat != null && primaryRide?.driverLng != null
    ? { latitude: Number(primaryRide.driverLat), longitude: Number(primaryRide.driverLng) }
    : primaryRide?.pickupLat != null && primaryRide?.pickupLng != null
    ? { latitude: Number(primaryRide.pickupLat), longitude: Number(primaryRide.pickupLng) }
    : PUNE_CENTER;
  const mapStartCoord =
    primaryRide?.pickupLat != null && primaryRide?.pickupLng != null
      ? { latitude: Number(primaryRide.pickupLat), longitude: Number(primaryRide.pickupLng) }
      : null;
  const mapDestCoord =
    primaryRide?.dropLat != null && primaryRide?.dropLng != null
      ? { latitude: Number(primaryRide.dropLat), longitude: Number(primaryRide.dropLng) }
      : null;

  useEffect(() => {
    let cancelled = false;
    const origin = mapStartCoord || mapVehicleCoord;
    if (!mapDestCoord) {
      setHeroRouteCoords([]);
      return;
    }
    fetchNavigationRoute([origin, mapDestCoord]).then((res) => {
      if (!cancelled) setHeroRouteCoords(res.coordinates);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mapStartCoord?.latitude != null ? mapStartCoord.latitude.toFixed(4) : '',
    mapStartCoord?.longitude != null ? mapStartCoord.longitude.toFixed(4) : '',
    mapDestCoord?.latitude != null ? mapDestCoord.latitude.toFixed(4) : '',
    mapDestCoord?.longitude != null ? mapDestCoord.longitude.toFixed(4) : '',
    mapVehicleCoord.latitude.toFixed(4),
    mapVehicleCoord.longitude.toFixed(4),
  ]);

  const weekDays = useMemo(() => getNext7Days(), []);
  const istNow = getIstParts(0);
  const isAfter6Pm = istNow.hour >= 18;
  const todayLocalIso = istNow.iso;
  const todayBookingClosed = isAfter6Pm && (reqType === 'NOW' || schedDate <= todayLocalIso);

  const findDuplicateActiveRide = (pickup: string, drop: string, type: 'NOW' | 'SCHEDULED', dateIso: string) => {
    const pNorm = pickup.trim().toLowerCase();
    const dNorm = drop.trim().toLowerCase();
    const targetDay = type === 'SCHEDULED' ? dateIso.slice(0, 10) : todayLocalIso;
    return activeRequests.find((r) => {
      if ((r.pickupAddress || '').trim().toLowerCase() !== pNorm) return false;
      if ((r.dropAddress || '').trim().toLowerCase() !== dNorm) return false;
      const rDay = String(r.scheduledAt || r.createdAt || '').slice(0, 10);
      return (r.requestType === 'NOW' && type === 'NOW') || rDay === targetDay;
    });
  };

  const openRescheduleForRide = (existing: any) => {
    const reqId = existing.id || existing.existingRequestId;
    if (!reqId) return;
    const dt = String(existing.scheduledAt || '');
    setCalSelectedDate(null);
    setTab('RIDES');
    setReschedReqId(reqId);
    setReschedDate(dt.slice(0, 10) || todayLocalIso);
    setReschedTime(dt.slice(11, 16) || schedTime || '09:00');
    setReschedNotes(existing.notes || '');
  };

  const submitRideRequest = async (overrideType?: 'NOW' | 'SCHEDULED', overrideDate?: string) => {
    const t = overrideType || reqType;
    const d = overrideDate || schedDate;
    if (!pickupAddress.trim() || !dropAddress.trim()) {
      Alert.alert('Route Required', 'Pickup and Drop locations must be assigned by Admin first.');
      return;
    }
    const liveIst = getIstParts(0);
    if (liveIst.hour >= 18 && (t === 'NOW' || d <= liveIst.iso)) {
      Alert.alert('Booking Closed', 'Same-day ride booking closes at 6:00 PM IST. Select a future date.');
      return;
    }
    const dup = findDuplicateActiveRide(pickupAddress, dropAddress, t, d);
    if (dup) {
      Alert.alert(
        'Ride Already Exists',
        'You already have an active ride for this route on this date. Would you like to reschedule it instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reschedule Ride', onPress: () => openRescheduleForRide(dup) },
        ]
      );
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
      const resp = err?.response;
      if (resp?.status === 409 && resp?.data?.code === 'DUPLICATE_ROUTE_RIDE' && resp?.data?.data?.existingRequestId) {
        const ex = resp.data.data;
        Alert.alert(
          'Ride Already Exists',
          resp.data.message || 'You already have an active ride for this route on this date.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Reschedule Ride', onPress: () => openRescheduleForRide(ex) },
          ]
        );
      } else {
        Alert.alert('Request Failed', resp?.data?.message || 'Unable to submit ride request.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const updateAttendance = async (id: string, attendance: 'COMING' | 'NOT_COMING', reason?: string) => {
    try {
      const res = await api.patch(`/dispatch/requests/${id}/status`, {
        action: 'ATTENDANCE',
        attendance,
        ...(reason ? { cancelReason: reason.trim() } : {}),
      });
      const hidden = res.data?.data?.hiddenFromAdmin;
      if (attendance === 'COMING') {
        Alert.alert('Updated', 'Marked as Coming.');
      } else if (hidden) {
        Alert.alert('No Show', 'Marked No Show (2+ hrs before trip). Seat freed and hidden from Admin list.');
      } else {
        Alert.alert('No Show', 'Marked No Show (within 2 hrs). Admin notified with No Show tag.');
      }
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Unable to update attendance.');
    }
  };

  const cancelRequest = async (id: string, reason: string) => {
    try {
      await api.patch(`/dispatch/requests/${id}/status`, { status: 'CANCELLED', cancelReason: reason.trim() });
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

  const renderCarSeatLayout = (r: any) => {
    const seats = getCarSeatList(r.carType, r.totalSeats);
    const mySeats = new Set<string>(Array.isArray(r.assignedSeats) ? r.assignedSeats : []);
    const takenSeats = new Set<string>(Array.from(mySeats));
    if (Array.isArray(r.carStops)) {
      r.carStops.forEach((st: any) => {
        if (Array.isArray(st?.assignedSeats)) {
          st.assignedSeats.forEach((s: string) => takenSeats.add(s));
        }
      });
    }
    const openCount = Math.max(0, seats.length - takenSeats.size);

    const renderSeatTile = (sid: string) => {
      const isMine = mySeats.has(sid);
      const isTaken = takenSeats.has(sid);
      return (
        <View
          key={sid}
          style={[
            styles.cabinSeat,
            isMine ? styles.cabinSeatMine : isTaken ? styles.cabinSeatTaken : styles.cabinSeatOpen,
          ]}
        >
          <Text
            style={[
              styles.cabinSeatCode,
              isMine ? styles.cabinSeatTextMine : isTaken ? styles.cabinSeatTextTaken : styles.cabinSeatTextOpen,
            ]}
          >
            {sid}
          </Text>
          <Text
            style={[
              styles.cabinSeatState,
              isMine ? styles.cabinSeatTextMine : isTaken ? styles.cabinSeatTextTaken : styles.cabinSeatTextOpen,
            ]}
          >
            {isMine ? 'Yours' : isTaken ? 'Taken' : 'Open'}
          </Text>
        </View>
      );
    };

    const isBus = (r.carType || '') === 'Bus';
    return (
      <View style={styles.cabinBox}>
        <View style={styles.cabinHeaderRow}>
          <Text style={styles.tinyLbl}>AVAILABLE SEATS (READ-ONLY)</Text>
          <Text style={styles.cabinFreeText}>{openCount}/{seats.length} Open</Text>
        </View>
        {isBus ? (
          <>
            <View style={[styles.cabinRow, { justifyContent: 'flex-end' }]}>
              <View style={styles.cabinDriverPill}>
                <Text style={styles.cabinDriverText}>Driver</Text>
              </View>
            </View>
            {Array.from({ length: Math.ceil(seats.length / 4) }).map((_, rowIdx) => {
              const rowSeats = seats.slice(rowIdx * 4, rowIdx * 4 + 4);
              return (
                <View key={rowIdx} style={styles.cabinRow}>
                  {rowSeats.slice(0, 2).map(renderSeatTile)}
                  <View style={styles.cabinAisle} />
                  {rowSeats.slice(2, 4).map(renderSeatTile)}
                </View>
              );
            })}
          </>
        ) : (
          <>
            <View style={styles.cabinRow}>
              {renderSeatTile('1A')}
              <View style={styles.cabinDriverPill}>
                <Text style={styles.cabinDriverText}>Driver</Text>
              </View>
            </View>
            <View style={styles.cabinRow}>
              {['2A', '2B', '2C'].map(renderSeatTile)}
            </View>
            {seats.includes('3A') && (
              <View style={styles.cabinRow}>
                {['3A', '3B'].map(renderSeatTile)}
              </View>
            )}
          </>
        )}
      </View>
    );
  };

  const renderUnifiedABRoute = (pickup: string, drop: string, labelSuffix?: string) => (
    <View style={styles.abCard}>
      <View style={styles.abRail}>
        <View style={styles.abBadgeA}>
          <Text style={styles.abBadgeAText}>A</Text>
        </View>
        <View style={styles.abDash} />
        <View style={styles.abBadgeB}>
          <Text style={styles.abBadgeBText}>B</Text>
        </View>
      </View>
      <View style={styles.abTexts}>
        <View style={styles.abStopBlock}>
          <Text style={styles.tinyLbl}>PICKUP{labelSuffix ? ` · ${labelSuffix}` : ''}</Text>
          <Text style={styles.abAddr} numberOfLines={2}>{pickup || 'Assigned by Admin'}</Text>
        </View>
        <View style={styles.abDivider} />
        <View style={styles.abStopBlock}>
          <Text style={styles.tinyLbl}>DROP{labelSuffix ? ` · ${labelSuffix}` : ''}</Text>
          <Text style={styles.abAddr} numberOfLines={2}>{drop || 'Assigned by Admin'}</Text>
        </View>
      </View>
    </View>
  );

  const renderDateStrip = (selectedIso: string, onPick: (iso: string) => void) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateStrip}>
      {weekDays.map((d) => {
        const disabled = isAfter6Pm && d.iso === todayLocalIso;
        const active = selectedIso === d.iso;
        return (
          <TouchableOpacity
            key={d.iso}
            disabled={disabled}
            onPress={() => onPick(d.iso)}
            style={[
              styles.dayPill,
              active && styles.dayPillActive,
              disabled && styles.dayPillDisabled,
            ]}
          >
            <Text style={[styles.dayPillShort, active && styles.dayPillTextActive]}>{d.dayShort}</Text>
            <Text style={[styles.dayPillNum, active && styles.dayPillTextActive]}>{d.dayNum}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  const renderScheduleTab = () => {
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
    const headlineDate = calSelectedDate || schedDate;
    const headlineObj = new Date(`${headlineDate}T00:00:00`);
    const headlineText = Number.isNaN(headlineObj.getTime())
      ? monthLabel
      : headlineObj.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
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
      <>
      <View style={[styles.card, Theme.shadow.card]}>
        <View style={styles.segmented}>
          {(['WEEKLY', 'MONTHLY'] as const).map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => setCalMode(m)}
              style={[styles.segBtn, calMode === m && styles.segBtnEmerald]}
            >
              <Text style={[styles.segText, calMode === m && styles.segTextEmerald]}>
                {m === 'WEEKLY' ? 'Weekly' : 'Monthly'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ alignItems: 'center', marginTop: 4 }}>
          <Text style={styles.scheduleHeroDate}>{headlineText}</Text>
          <Text style={styles.cardSub}>Tap a date to choose pickup time &amp; seats</Text>
        </View>

        {calMode === 'WEEKLY' ? (
          renderDateStrip(calSelectedDate || schedDate, (iso) => {
            setCalSelectedDate(iso);
            setSchedDate(iso);
            setReqType('SCHEDULED');
          })
        ) : (
          <>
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
                    {hasRide ? <View style={[styles.calDot, isSelected && { backgroundColor: '#FFFFFF' }]} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        <TouchableOpacity
          style={styles.outlineBtn}
          onPress={() => {
            setReqType('NOW');
            setTab('RIDES');
          }}
        >
          <Text style={styles.outlineBtnText}>Book ride for now</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.activeSection, { marginTop: 4 }]}>
        <View style={styles.rideTopRow}>
          <Text style={styles.sectionHeading}>Scheduled Rides ({scheduledRides.length})</Text>
          <Text style={styles.metaText}>Upcoming</Text>
        </View>
        {scheduledRides.length === 0 ? (
          <View style={[styles.card, Theme.shadow.card, styles.emptyBox]}>
            <AppIcon name="calendar" size={24} color={Theme.colors.textMuted} />
            <Text style={styles.emptyTitle}>No scheduled rides yet</Text>
            <Text style={styles.cardSub}>Tap any date above to schedule a ride.</Text>
          </View>
        ) : (
          scheduledRides.map((r) => {
            const showGuard = needsNightGuard(r.customerGender || profile?.gender, r.scheduledAt || r.createdAt);
            return (
              <View key={r.id} style={[styles.tripCard, Theme.shadow.card]}>
                <View style={styles.rideTopRow}>
                  <View style={styles.wrapRow}>
                    {renderBadge(
                      r.scheduledAt
                        ? `${fmtDate(r.scheduledAt)} ${String(r.scheduledAt).slice(11, 16)}`
                        : 'SCHEDULED',
                      'SCHEDULED'
                    )}
                    <Text style={styles.metaText}>{r.seatsRequested} Seat(s)</Text>
                  </View>
                  <View style={styles.wrapRow}>
                    {showGuard && (
                      <View style={styles.guardBadge}>
                        <AppIcon name="shield" size={11} color="#7C3AED" />
                        <Text style={styles.guardText}>Guard Assigned</Text>
                      </View>
                    )}
                    {r.attendanceStatus === 'NOT_COMING' && renderBadge('NO SHOW', 'NOT_COMING')}
                    {renderBadge(r.status === 'NOT_COMING' ? 'NO SHOW' : r.status, r.status)}
                  </View>
                </View>

                {renderUnifiedABRoute(r.pickupAddress, r.dropAddress)}

                {r.driverId && (
                  <View style={styles.assignedBox}>
                    <View style={styles.assignedTop}>
                      <View style={styles.assignedLeft}>
                        <View style={styles.carIconCircle}>
                          <AppIcon name="car" size={17} color={Theme.colors.accentDark} />
                        </View>
                        <View style={styles.assignedTextWrap}>
                          <Text style={styles.assignedDriver} numberOfLines={1}>{r.driverName}</Text>
                          <Text style={styles.metaText} numberOfLines={1}>
                            {r.carType || 'Sedan'} • Seat {(r.assignedSeats || []).join(', ') || '—'}
                          </Text>
                        </View>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleVrCallDriver(r)}
                        accessibilityLabel="VR Call Driver"
                        style={styles.vrCallBtn}
                      >
                        <AppIcon name="phone" size={15} color="#059669" />
                      </TouchableOpacity>
                    </View>
                    {r.vehicleRegistration ? (
                      <View style={styles.assignedPlateRow}>
                        <View style={styles.plateBadge}>
                          <Text style={styles.plateText}>{r.vehicleRegistration}</Text>
                        </View>
                      </View>
                    ) : null}
                    {r.boardingOtp && (r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS') ? (
                      <View style={styles.otpBanner}>
                        <View style={styles.flex1}>
                          <Text style={styles.otpLabel}>
                            {r.otpVerified ? '✓ BOARDING OTP VERIFIED' : 'BOARDING OTP · SHOW TO DRIVER'}
                          </Text>
                          <Text style={styles.otpHint}>
                            {r.otpVerified ? 'Trip verified by driver' : 'Share this 4-digit code to start your ride'}
                          </Text>
                        </View>
                        <View style={styles.otpCodeBox}>
                          <Text style={styles.otpCodeText}>{r.boardingOtp}</Text>
                        </View>
                      </View>
                    ) : null}
                  </View>
                )}

                <View style={styles.twoCol}>
                  <TouchableOpacity
                    style={[styles.actBtn, styles.flex1, { borderColor: '#FCD34D' }]}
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
                    style={[styles.actBtn, styles.flex1, { borderColor: '#FECACA' }]}
                    onPress={() => setCancelPrompt({ id: r.id, mode: 'CANCEL', reason: '' })}
                  >
                    <Text style={[styles.actText, { color: '#DC2626' }]}>Cancel Ride</Text>
                  </TouchableOpacity>
                </View>

                {reschedReqId === r.id && (
                  <View style={styles.reschedBox}>
                    <Text style={styles.reschedTitle}>Reschedule Ride (frees seat &amp; notifies Admin)</Text>
                    {availableSlots.length > 0 && (
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E', marginBottom: 6 }}>
                          Available Slots (tap to select):
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {availableSlots.map((sl) => {
                            const sel = reschedTime === sl.slotTime;
                            return (
                              <TouchableOpacity
                                key={sl.id}
                                onPress={() => setReschedTime(sl.slotTime)}
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 6,
                                  borderRadius: 999,
                                  borderWidth: 1,
                                  borderColor: sel ? '#D97706' : '#FCD34D',
                                  backgroundColor: sel ? '#D97706' : '#FFFFFF',
                                }}
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: sel ? '#FFFFFF' : '#0F172A' }}>
                                  {formatSlotTime(sl.slotTime)} · {sl.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    )}
                    <View style={styles.twoCol}>
                      <TextInput value={reschedDate} onChangeText={setReschedDate} placeholder="YYYY-MM-DD" style={[styles.input, styles.flex1]} />
                      <TextInput value={reschedTime} onChangeText={setReschedTime} placeholder="HH:MM" style={[styles.input, styles.flex1]} />
                    </View>
                    <TextInput value={reschedNotes} onChangeText={setReschedNotes} placeholder="Reason / note (optional)" style={styles.input} />
                    <View style={styles.twoCol}>
                      <TouchableOpacity style={[styles.primaryBtn, styles.flex1, { backgroundColor: '#D97706' }]} onPress={() => submitReschedule(r.id)}>
                        <Text style={styles.primaryBtnText}>Save</Text>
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
      </View>
      </>
    );
  };

  const renderFloatingHeader = () => (
    <View style={[styles.floatTopBar, { top: Math.max(insets.top, 10) }]}>
      <View style={[styles.floatPill, Theme.shadow.card]}>
        <View style={styles.fpMark}>
          <Text style={styles.fpMarkText}>FP</Text>
        </View>
        <Text style={styles.floatPillTitle} numberOfLines={1}>
          {profile?.fullName || user?.fullName || 'FleetPulse'}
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
          style={[styles.sosBtn, Theme.shadow.card]}
          accessibilityLabel="Emergency SOS"
        >
          <AppIcon name="alert-triangle" size={13} color="#FFFFFF" />
          <Text style={styles.sosText}>SOS</Text>
        </TouchableOpacity>
        <NotificationBellButton unreadCount={notif.unreadCount} onPress={notif.toggleOpen} variant="light" />
        <TouchableOpacity
          onPress={logout}
          style={[styles.floatIconBtn, Theme.shadow.card]}
          accessibilityLabel="Sign Out"
        >
          <AppIcon name="logout" size={15} color={Theme.colors.text} />
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderDarkHeader = (title: string) => (
    <View style={[styles.darkHeader, { paddingTop: Math.max(insets.top, 12) }]}>
      <View style={styles.headerLeft}>
        <View style={styles.fpMark}>
          <Text style={styles.fpMarkText}>FP</Text>
        </View>
        <Text style={styles.darkHeaderTitle} numberOfLines={1}>{title}</Text>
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
          <AppIcon name="alert-triangle" size={13} color="#FFFFFF" />
          <Text style={styles.sosText}>SOS</Text>
        </TouchableOpacity>
        <NotificationBellButton unreadCount={notif.unreadCount} onPress={notif.toggleOpen} />
        <TouchableOpacity onPress={logout} style={styles.darkIconBtn} accessibilityLabel="Sign Out">
          <AppIcon name="logout" size={15} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      {tab === 'RIDES' ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.ridesScrollContent} keyboardShouldPersistTaps="handled">
          {/* Map-First Top Hero */}
          <View style={styles.mapHero}>
            <LeafletMap
              vehicleCoord={mapVehicleCoord}
              startCoord={mapStartCoord}
              destCoord={mapDestCoord}
              routeCoords={heroRouteCoords}
              active={primaryRide?.status === 'IN_PROGRESS' || primaryRide?.status === 'ASSIGNED'}
            />
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => setFullMapOpen(true)}
              style={styles.mapTapOverlay}
              accessibilityLabel="Open Full-Screen Live Map"
            >
              <View style={styles.expandMapPill}>
                <Text style={styles.expandMapText}>⤢ Live Navigation Map</Text>
              </View>
            </TouchableOpacity>
            {renderFloatingHeader()}
          </View>

          {/* Elevated Rounded Sheet Overlapping the Map */}
          <View style={[styles.mainSheet, Theme.shadow.floating]}>
            <View style={styles.grabHandle} />

            {/* Book a Ride Section */}
            <View style={styles.sheetHeaderRow}>
              <View>
                <Text style={styles.sheetTitle}>Where to today?</Text>
                <Text style={styles.cardSub}>Your Admin-assigned commute route</Text>
              </View>
            </View>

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

            {renderUnifiedABRoute(pickupAddress, dropAddress, 'ADMIN')}

            {reqType === 'SCHEDULED' && (
              <View style={styles.field}>
                <Text style={styles.label}>SELECT DATE</Text>
                {renderDateStrip(schedDate, (iso) => setSchedDate(iso))}
              </View>
            )}

            <View style={styles.twoCol}>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>PICKUP TIME (ADMIN)</Text>
                <View style={[styles.iconInput, { opacity: 0.72 }]}>
                  <AppIcon name="clock" size={15} color={Theme.colors.accentDark} />
                  <TextInput value={schedTime} editable={false} placeholder="Assigned by Admin" placeholderTextColor={Theme.colors.textMuted} style={styles.iconInputText} />
                </View>
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>DROP TIME (ADMIN)</Text>
                <View style={[styles.iconInput, { opacity: 0.72 }]}>
                  <AppIcon name="clock" size={15} color={Theme.colors.textMuted} />
                  <TextInput value={schedDropTime} editable={false} placeholder="Assigned by Admin" placeholderTextColor={Theme.colors.textMuted} style={styles.iconInputText} />
                </View>
              </View>
            </View>

            {/* Full-Width Notes Row */}
            <View style={styles.field}>
              <Text style={styles.label}>NOTES (OPTIONAL)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Gate number or landmark"
                placeholderTextColor={Theme.colors.textMuted}
                style={styles.input}
              />
            </View>

            {todayBookingClosed && (
              <View style={styles.cutoffBox}>
                <Text style={styles.cutoffText}>
                  Same-day ride booking closes at 6:00 PM. Switch to Schedule Ride and pick tomorrow or later.
                </Text>
              </View>
            )}

            <TouchableOpacity
              disabled={submitting || todayBookingClosed}
              onPress={() => submitRideRequest()}
              style={[styles.primaryCta, (submitting || todayBookingClosed) && styles.btnDisabled]}
            >
              <Text style={styles.primaryCtaText}>
                {submitting
                  ? 'Submitting...'
                  : todayBookingClosed
                  ? 'Booking Closed After 6:00 PM'
                  : reqType === 'SCHEDULED'
                  ? `Schedule Ride · ${fmtDate(schedDate)}`
                  : 'Request Ride Now'}
              </Text>
            </TouchableOpacity>

            {/* Active Rides Section */}
            <View style={styles.activeSection}>
              <Text style={styles.sectionHeading}>My Active Rides ({activeRequests.length})</Text>
              {activeRequests.length === 0 ? (
                <View style={styles.emptyBox}>
                  <AppIcon name="car" size={24} color={Theme.colors.textMuted} />
                  <Text style={styles.emptyTitle}>No active rides yet</Text>
                  <Text style={styles.cardSub}>Request a ride above or schedule one from the Calendar tab.</Text>
                </View>
              ) : (
                activeRequests.map((r) => {
                  const showGuard = needsNightGuard(r.customerGender || profile?.gender, r.scheduledAt || r.createdAt);
                  const filled = Number(r.carFilledSeats || 0);
                  const total = Math.max(1, Number(r.totalSeats || 4));
                  const pct = Math.min(100, Math.round((filled / total) * 100));
                  return (
                    <View key={r.id} style={[styles.tripCard, Theme.shadow.card]}>
                      <View style={styles.rideTopRow}>
                        <View style={styles.wrapRow}>
                          {renderBadge(
                            r.requestType === 'SCHEDULED'
                              ? `${r.scheduledAt ? `${fmtDate(r.scheduledAt)} ${String(r.scheduledAt).slice(11, 16)}` : 'SCHEDULED'}`
                              : 'IMMEDIATE',
                            r.requestType === 'SCHEDULED' ? 'SCHEDULED' : 'PENDING'
                          )}
                          <Text style={styles.metaText}>{r.seatsRequested} Seat(s)</Text>
                        </View>
                        <View style={styles.wrapRow}>
                          {showGuard && (
                            <View style={styles.guardBadge}>
                              <AppIcon name="shield" size={11} color="#7C3AED" />
                              <Text style={styles.guardText}>Guard Assigned</Text>
                            </View>
                          )}
                          {r.attendanceStatus === 'NOT_COMING' && renderBadge('NO SHOW', 'NOT_COMING')}
                          {renderBadge(r.status === 'NOT_COMING' ? 'NO SHOW' : r.status, r.status)}
                        </View>
                      </View>

                      {renderUnifiedABRoute(r.pickupAddress, r.dropAddress)}

                      {r.driverId && (
                        <View style={styles.assignedBox}>
                          <View style={styles.assignedTop}>
                            <View style={styles.assignedLeft}>
                              <View style={styles.carIconCircle}>
                                <AppIcon name="car" size={17} color={Theme.colors.accentDark} />
                              </View>
                              <View style={styles.assignedTextWrap}>
                                <Text style={styles.assignedDriver} numberOfLines={1}>{r.driverName}</Text>
                                <Text style={styles.metaText} numberOfLines={1}>{r.carType || 'Sedan'} • Seat {(r.assignedSeats || []).join(', ') || '—'}</Text>
                              </View>
                            </View>
                            <TouchableOpacity
                              onPress={() => handleVrCallDriver(r)}
                              accessibilityLabel="VR Call Driver"
                              style={styles.vrCallBtn}
                            >
                              <AppIcon name="phone" size={15} color="#059669" />
                            </TouchableOpacity>
                          </View>
                          {r.vehicleRegistration ? (
                            <View style={styles.assignedPlateRow}>
                              <View style={styles.plateBadge}>
                                <Text style={styles.plateText}>{r.vehicleRegistration}</Text>
                              </View>
                            </View>
                          ) : null}
                          {r.boardingOtp && (r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS') ? (
                            <View style={styles.otpBanner}>
                              <View style={styles.flex1}>
                                <Text style={styles.otpLabel}>
                                  {r.otpVerified ? '✓ BOARDING OTP VERIFIED' : 'BOARDING OTP · SHOW TO DRIVER'}
                                </Text>
                                <Text style={styles.otpHint}>
                                  {r.otpVerified ? 'Trip verified by driver' : 'Share this 4-digit code to start your ride'}
                                </Text>
                              </View>
                              <View style={styles.otpCodeBox}>
                                <Text style={styles.otpCodeText}>{r.boardingOtp}</Text>
                              </View>
                            </View>
                          ) : null}
                          <View style={styles.capBarBg}>
                            <View style={[styles.capBarFill, { width: `${pct}%` }]} />
                          </View>
                          <Text style={styles.tinyLbl}>{filled} / {total} SEATS FILLED</Text>
                        </View>
                      )}

                      {/* Clean 2x2 Action Grid */}
                      <View style={styles.actionGrid}>
                        <View style={styles.twoCol}>
                          <TouchableOpacity
                            style={[styles.actBtn, styles.flex1, { borderColor: '#86EFAC', backgroundColor: r.attendanceStatus === 'COMING' ? 'rgba(16,185,129,0.10)' : '#FFFFFF' }]}
                            onPress={() => updateAttendance(r.id, 'COMING')}
                          >
                            <Text style={[styles.actText, { color: '#059669' }]}>I am Coming</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.actBtn, styles.flex1, { borderColor: '#FCA5A5' }]}
                            onPress={() => setCancelPrompt({ id: r.id, mode: 'NO_SHOW', reason: '' })}
                          >
                            <Text style={[styles.actText, { color: '#DC2626' }]}>No Show</Text>
                          </TouchableOpacity>
                        </View>
                        <View style={styles.twoCol}>
                          <TouchableOpacity
                            style={[styles.actBtn, styles.flex1, { borderColor: '#FCD34D' }]}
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
                            style={[styles.actBtn, styles.flex1, { borderColor: '#FECACA' }]}
                            onPress={() => setCancelPrompt({ id: r.id, mode: 'CANCEL', reason: '' })}
                          >
                            <Text style={[styles.actText, { color: '#DC2626' }]}>Cancel Ride</Text>
                          </TouchableOpacity>
                        </View>
                      </View>

                      {reschedReqId === r.id && (
                        <View style={styles.reschedBox}>
                          <Text style={styles.reschedTitle}>Reschedule Ride (frees seat &amp; notifies Admin)</Text>
                          {availableSlots.length > 0 && (
                            <View style={{ marginBottom: 8 }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E', marginBottom: 6 }}>
                                Available Slots (tap to select):
                              </Text>
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {availableSlots.map((sl) => {
                                  const sel = reschedTime === sl.slotTime;
                                  return (
                                    <TouchableOpacity
                                      key={sl.id}
                                      onPress={() => setReschedTime(sl.slotTime)}
                                      style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 6,
                                        borderRadius: 999,
                                        borderWidth: 1,
                                        borderColor: sel ? '#D97706' : '#FCD34D',
                                        backgroundColor: sel ? '#D97706' : '#FFFFFF',
                                      }}
                                    >
                                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: sel ? '#FFFFFF' : '#0F172A' }}>
                                        {formatSlotTime(sl.slotTime)} · {sl.label}
                                      </Text>
                                    </TouchableOpacity>
                                  );
                                })}
                              </View>
                            </View>
                          )}
                          <View style={styles.twoCol}>
                            <TextInput value={reschedDate} onChangeText={setReschedDate} placeholder="YYYY-MM-DD" style={[styles.input, styles.flex1]} />
                            <TextInput value={reschedTime} onChangeText={setReschedTime} placeholder="HH:MM" style={[styles.input, styles.flex1]} />
                          </View>
                          <TextInput value={reschedNotes} onChangeText={setReschedNotes} placeholder="Reason / note (optional)" style={styles.input} />
                          <View style={styles.twoCol}>
                            <TouchableOpacity style={[styles.primaryBtn, styles.flex1, { backgroundColor: '#D97706' }]} onPress={() => submitReschedule(r.id)}>
                              <Text style={styles.primaryBtnText}>Save</Text>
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
            </View>
          </View>
        </ScrollView>
      ) : (
        <>
          {renderDarkHeader(tab === 'SCHEDULE' ? 'Schedule Pickup' : tab === 'HISTORY' ? 'Ride History' : 'My Profile')}
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {tab === 'SCHEDULE' && renderScheduleTab()}

            {tab === 'HISTORY' && (() => {
              const opts: HistFilter[] = ['ALL', 'COMPLETED', 'PENDING', 'ASSIGNED', 'IN_PROGRESS', 'CANCELLED', 'NOT_COMING'];
              const filtered = histFilter === 'ALL' ? requests : requests.filter((r) => (r.status || '').toUpperCase() === histFilter);
              return (
                <>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
                    {opts.map((f) => {
                      const cnt = f === 'ALL' ? requests.length : requests.filter((r) => (r.status || '').toUpperCase() === f).length;
                      const active = histFilter === f;
                      return (
                        <TouchableOpacity key={f} onPress={() => setHistFilter(f)} style={[styles.filterPill, active && styles.filterPillActive]}>
                          <Text style={[styles.filterText, active && styles.filterTextActive]}>
                            {f === 'NOT_COMING' ? 'NO SHOW' : f.replace('_', ' ')} ({cnt})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                  {filtered.length === 0 ? (
                    <View style={[styles.card, Theme.shadow.card, styles.emptyBox]}>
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
                                <AppIcon name="shield" size={11} color="#7C3AED" />
                                <Text style={styles.guardText}>Guard Assigned</Text>
                              </View>
                            )}
                            {renderBadge(r.status, r.status)}
                          </View>
                        </View>
                        {renderUnifiedABRoute(r.pickupAddress, r.dropAddress)}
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
                      <View style={styles.seatsFullRow}>
                        {['Female', 'Male', 'Other'].map((g) => (
                          <TouchableOpacity key={g} onPress={() => setProfForm((p) => ({ ...p, gender: g }))} style={[styles.seatFullBtn, profForm.gender === g && styles.seatFullBtnActive]}>
                            <Text style={[styles.seatFullText, { fontSize: 13 }, profForm.gender === g && styles.seatFullTextActive]}>{g}</Text>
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
                    {renderUnifiedABRoute(
                      profile?.preferredPickup || profile?.homeAddress || 'Not assigned',
                      profile?.preferredDrop || profile?.officeAddress || 'Not assigned',
                      'ADMIN'
                    )}
                    <View style={styles.infoTile}>
                      <Text style={styles.tinyLbl}>SOS EMERGENCY CONTACT</Text>
                      <Text style={styles.addrText}>{profile?.sosNumber || 'Not set'}</Text>
                    </View>
                    <View style={styles.infoTile}>
                      <Text style={styles.tinyLbl}>DEFAULT SOS MESSAGE</Text>
                      <Text style={styles.addrText}>{profile?.sosMessage || 'SOS! I need immediate help.'}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.outlineBtn}
                      onPress={async () => {
                        try {
                          const info = await checkForAppUpdate();
                          if (info.hasUpdate) {
                            Alert.alert(
                              `Update v${info.versionName} Available`,
                              'Tap Update Now to download and install over the current app without uninstalling.',
                              [
                                { text: 'Later', style: 'cancel' },
                                { text: 'Update Now', onPress: () => Linking.openURL(info.apkUrl).catch(() => {}) },
                              ]
                            );
                          } else {
                            Alert.alert('Up to Date', `You are on the latest version (v${APP_VERSION_NAME}).`);
                          }
                        } catch {
                          Alert.alert('Check Failed', 'Unable to check for updates right now.');
                        }
                      }}
                    >
                      <Text style={styles.outlineBtnText}>Check for App Updates (v{APP_VERSION_NAME})</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </>
      )}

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
            {renderUnifiedABRoute(pickupAddress, dropAddress, 'ADMIN')}
            <View style={styles.twoCol}>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>PICKUP TIME (ADMIN)</Text>
                <TextInput value={schedTime} editable={false} style={[styles.input, { opacity: 0.72 }]} />
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>DROP TIME (ADMIN)</Text>
                <TextInput value={schedDropTime} editable={false} style={[styles.input, { opacity: 0.72 }]} />
              </View>
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>NOTES (OPTIONAL)</Text>
              <TextInput value={notes} onChangeText={setNotes} placeholder="Gate / landmark" placeholderTextColor={Theme.colors.textMuted} style={styles.input} />
            </View>
            <TouchableOpacity
              disabled={submitting}
              onPress={() => submitRideRequest('SCHEDULED', calSelectedDate)}
              style={[styles.primaryCta, submitting && styles.btnDisabled]}
            >
              <Text style={styles.primaryCtaText}>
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
                  style={styles.primaryCta}
                  onPress={() =>
                    Linking.openURL(`https://wa.me/${sosNumInput.replace(/\D/g, '')}?text=${encodeURIComponent(`${sosMsgInput} Track live: ${sosTrackUrl}`)}`).catch(() => {})
                  }
                >
                  <Text style={styles.primaryCtaText}>Share via WhatsApp</Text>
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

      {cancelPrompt && (
        <View style={styles.overlayBackdrop}>
          <View style={[styles.overlayCard, Theme.shadow.floating]}>
            <Text style={[styles.cardTitle, { marginBottom: 4 }]}>
              {cancelPrompt.mode === 'CANCEL' ? 'Cancel Ride — Reason' : 'Mark No Show — Reason'}
            </Text>
            <Text style={styles.metaText}>
              Select or enter a reason. Any assigned seat will be freed and Admin will be notified.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 10 }}>
              {CANCEL_REASON_PRESETS.map((preset) => {
                const selected = cancelPrompt.reason === preset;
                return (
                  <TouchableOpacity
                    key={preset}
                    onPress={() => setCancelPrompt((p) => (p ? { ...p, reason: preset } : p))}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: selected ? '#DC2626' : Theme.colors.border,
                      backgroundColor: selected ? '#FEE2E2' : Theme.colors.surfaceMuted,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: selected ? '#B91C1C' : Theme.colors.text }}>
                      {preset}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>REASON *</Text>
              <TextInput
                value={cancelPrompt.reason}
                onChangeText={(txt) => setCancelPrompt((p) => (p ? { ...p, reason: txt } : p))}
                placeholder="Enter your reason..."
                style={styles.input}
              />
            </View>
            <View style={styles.twoCol}>
              <TouchableOpacity
                style={[styles.outlineBtn, styles.flex1]}
                onPress={() => !cancelBusy && setCancelPrompt(null)}
                disabled={cancelBusy}
              >
                <Text style={styles.outlineBtnText}>Keep Ride</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, styles.flex1, { backgroundColor: '#DC2626', opacity: !cancelPrompt.reason.trim() ? 0.55 : 1 }]}
                disabled={cancelBusy || !cancelPrompt.reason.trim()}
                onPress={async () => {
                  if (!cancelPrompt.reason.trim()) return;
                  setCancelBusy(true);
                  try {
                    if (cancelPrompt.mode === 'CANCEL') {
                      await cancelRequest(cancelPrompt.id, cancelPrompt.reason);
                    } else {
                      await updateAttendance(cancelPrompt.id, 'NOT_COMING', cancelPrompt.reason);
                    }
                    setCancelPrompt(null);
                  } finally {
                    setCancelBusy(false);
                  }
                }}
              >
                <Text style={styles.primaryBtnText}>
                  {cancelBusy ? 'Submitting...' : cancelPrompt.mode === 'CANCEL' ? 'Confirm Cancel' : 'Confirm No Show'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      <FullScreenNavMapModal
        visible={fullMapOpen}
        onClose={() => setFullMapOpen(false)}
        roleLabel="Live Ride Tracking"
        vehicleCoord={mapVehicleCoord}
        startCoord={mapStartCoord}
        destCoord={mapDestCoord}
        pickupLabel={primaryRide?.pickupAddress || pickupAddress}
        destLabel={primaryRide?.dropAddress || dropAddress}
        subtitle={
          primaryRide?.driverName
            ? `Driver: ${primaryRide.driverName} · ${primaryRide.vehicleRegistration || primaryRide.carType || 'Cab'}`
            : 'Live Route Preview'
        }
        active={primaryRide?.status === 'IN_PROGRESS' || primaryRide?.status === 'ASSIGNED'}
        heading={matchedLiveGps?.heading ?? null}
        speedMps={matchedLiveGps?.speed ?? null}
        gpsActive={Boolean(matchedLiveGps)}
      />

      <NotificationOverlay
        visible={notif.open}
        items={notif.items}
        unreadCount={notif.unreadCount}
        loading={notif.loading}
        onClose={() => notif.setOpen(false)}
        onMarkAllRead={notif.markAllRead}
        onMarkOneRead={notif.markOneRead}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  flex1: { flex: 1 },
  scroll: { flex: 1 },
  ridesScrollContent: { paddingBottom: 24 },
  content: { padding: 14, paddingBottom: 24, gap: 14 },

  /* Map-First Header */
  mapHero: { height: 215, width: '100%', position: 'relative', backgroundColor: '#E2E8F0' },
  mapTapOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingRight: 12,
    paddingBottom: 34,
  },
  expandMapPill: {
    backgroundColor: 'rgba(15,23,42,0.86)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.55)',
  },
  expandMapText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  floatTopBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  floatPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 999,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 14,
  },
  floatPillTitle: { flex: 1, fontSize: 13.5, fontWeight: '800', color: Theme.colors.text },
  floatIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignedRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  vrCallBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Dark Header for secondary tabs */
  darkHeader: {
    backgroundColor: Theme.colors.darkHeader,
    paddingHorizontal: 14,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  fpMark: { width: 28, height: 28, borderRadius: 9, backgroundColor: Theme.colors.accent, alignItems: 'center', justifyContent: 'center' },
  fpMarkText: { fontSize: 11, fontWeight: '900', color: Theme.colors.accentText },
  darkHeaderTitle: { flex: 1, color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sosBtn: { backgroundColor: '#DC2626', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  sosText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  darkIconBtn: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 10, padding: 8 },

  /* Elevated Main Sheet */
  mainSheet: {
    backgroundColor: Theme.colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -24,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 18,
    gap: 14,
  },
  grabHandle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: Theme.colors.border, marginBottom: 2 },
  sheetHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetTitle: { fontSize: 22, fontWeight: '900', color: Theme.colors.text, letterSpacing: -0.4 },

  card: { backgroundColor: Theme.colors.surface, borderRadius: 20, borderWidth: 1, borderColor: Theme.colors.border, padding: 16, gap: 12 },
  tripCard: { backgroundColor: Theme.colors.surface, borderRadius: 20, borderWidth: 1, borderColor: Theme.colors.border, padding: 15, gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: Theme.colors.text },
  cardSub: { fontSize: 12.5, color: Theme.colors.textMuted },
  sectionHeading: { fontSize: 17, fontWeight: '900', color: Theme.colors.text, letterSpacing: -0.2 },

  segmented: { flexDirection: 'row', backgroundColor: Theme.colors.surfaceMuted, borderRadius: 14, padding: 4, gap: 4, borderWidth: 1, borderColor: Theme.colors.border },
  segBtn: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segBtnActive: { backgroundColor: Theme.colors.primary },
  segBtnEmerald: { backgroundColor: Theme.colors.accent },
  segText: { fontSize: 13, fontWeight: '700', color: Theme.colors.textSecondary },
  segTextActive: { color: '#FFFFFF' },
  segTextEmerald: { color: Theme.colors.accentText, fontWeight: '800' },

  /* Unified A -> B Route Card */
  abCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: Theme.colors.surfaceMuted,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 13,
  },
  abRail: { alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  abBadgeA: { width: 24, height: 24, borderRadius: 12, backgroundColor: Theme.colors.accent, alignItems: 'center', justifyContent: 'center' },
  abBadgeAText: { fontSize: 11, fontWeight: '900', color: Theme.colors.accentText },
  abDash: { width: 2, flex: 1, backgroundColor: '#CBD5E1', marginVertical: 4 },
  abBadgeB: { width: 24, height: 24, borderRadius: 7, backgroundColor: Theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  abBadgeBText: { fontSize: 11, fontWeight: '900', color: '#FFFFFF' },
  abTexts: { flex: 1, gap: 8 },
  abStopBlock: { gap: 2 },
  abDivider: { height: 1, backgroundColor: Theme.colors.border },
  abAddr: { fontSize: 13.5, fontWeight: '700', color: Theme.colors.text },

  /* Horizontal 7-Day Date Strip */
  dateStrip: { gap: 8, paddingVertical: 2 },
  dayPill: {
    width: 54,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: Theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    alignItems: 'center',
    gap: 2,
  },
  dayPillActive: { backgroundColor: Theme.colors.primary, borderColor: Theme.colors.primary },
  dayPillDisabled: { opacity: 0.35 },
  dayPillShort: { fontSize: 11, fontWeight: '700', color: Theme.colors.textMuted },
  dayPillNum: { fontSize: 16, fontWeight: '900', color: Theme.colors.text },
  dayPillTextActive: { color: '#FFFFFF' },

  /* Inputs & Quick Times */
  field: { gap: 6 },
  label: { fontSize: 10.5, fontWeight: '800', color: Theme.colors.textMuted, letterSpacing: 0.5 },
  tinyLbl: { fontSize: 10, fontWeight: '800', color: Theme.colors.textMuted, letterSpacing: 0.5 },
  input: { minHeight: 46, backgroundColor: Theme.colors.surfaceMuted, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 14, paddingHorizontal: 14, fontSize: 14, fontWeight: '600', color: Theme.colors.text },
  iconInput: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Theme.colors.surfaceMuted, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 14, paddingHorizontal: 12 },
  iconInputText: { flex: 1, fontSize: 14.5, fontWeight: '700', color: Theme.colors.text, paddingVertical: 8 },
  twoCol: { flexDirection: 'row', gap: 8 },
  quickTimeRow: { gap: 6 },
  quickTimePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: Theme.colors.surfaceMuted, borderWidth: 1, borderColor: Theme.colors.border },
  quickTimePillActive: { backgroundColor: Theme.colors.accentSoft, borderColor: Theme.colors.accent },
  quickTimeText: { fontSize: 12, fontWeight: '700', color: Theme.colors.textSecondary },
  quickTimeTextActive: { color: Theme.colors.accentDark, fontWeight: '800' },

  /* Full-Width Seats Row (No Overlap) */
  seatsFullRow: { flexDirection: 'row', gap: 8 },
  seatFullBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatFullBtnActive: { backgroundColor: Theme.colors.primary, borderColor: Theme.colors.primary },
  seatFullText: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  seatFullTextActive: { color: '#FFFFFF' },

  /* Buttons */
  cutoffBox: { padding: 12, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.12)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.35)' },
  cutoffText: { fontSize: 12, fontWeight: '700', color: '#D97706' },
  primaryCta: { minHeight: 52, borderRadius: 16, backgroundColor: Theme.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryCtaText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  primaryBtn: { minHeight: 44, borderRadius: 12, backgroundColor: Theme.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  primaryBtnText: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
  outlineBtn: { minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  outlineBtnText: { fontSize: 13.5, fontWeight: '700', color: Theme.colors.text },
  btnDisabled: { opacity: 0.45 },

  /* Active Rides */
  activeSection: { gap: 12, marginTop: 6, paddingTop: 14, borderTopWidth: 1, borderTopColor: Theme.colors.border },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 10.5, fontWeight: '800' },
  guardBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(139,92,246,0.16)', borderWidth: 1, borderColor: 'rgba(139,92,246,0.32)' },
  guardText: { fontSize: 10.5, fontWeight: '700', color: '#7C3AED' },
  rideTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  wrapRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  metaText: { fontSize: 12, fontWeight: '600', color: Theme.colors.textMuted },
  addrText: { fontSize: 13.5, fontWeight: '700', color: Theme.colors.text },
  assignedBox: { padding: 12, borderRadius: 14, backgroundColor: Theme.colors.surfaceMuted, borderWidth: 1, borderColor: Theme.colors.border, gap: 8 },
  assignedTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  assignedLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  assignedTextWrap: { flex: 1, minWidth: 0 },
  assignedPlateRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  carIconCircle: { width: 38, height: 38, borderRadius: 12, backgroundColor: Theme.colors.accentSoft, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  assignedDriver: { fontSize: 14.5, fontWeight: '800', color: Theme.colors.text },
  plateBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B', alignSelf: 'flex-start' },
  plateText: { fontSize: 11, fontWeight: '900', color: '#78350F' },
  otpBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(16,185,129,0.12)',
    borderWidth: 1.2,
    borderColor: 'rgba(16,185,129,0.45)',
  },
  otpLabel: { fontSize: 10.5, fontWeight: '900', color: '#047857', letterSpacing: 0.5 },
  otpHint: { fontSize: 11, color: Theme.colors.textSecondary, marginTop: 2 },
  otpCodeBox: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  otpCodeText: { fontSize: 20, fontWeight: '900', letterSpacing: 4, color: '#0F172A' },
  cabinBox: {
    backgroundColor: '#F5F3FF',
    borderRadius: 14,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  cabinHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cabinFreeText: { fontSize: 11, fontWeight: '800', color: '#15803D' },
  cabinRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  cabinAisle: { width: 12 },
  cabinDriverPill: {
    minWidth: 66,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 11,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cabinDriverText: { fontSize: 11.5, fontWeight: '800', color: '#334155' },
  cabinSeat: {
    minWidth: 62,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cabinSeatOpen: { backgroundColor: '#ECFDF5', borderColor: '#BBF7D0' },
  cabinSeatTaken: { backgroundColor: '#EDE9FE', borderColor: '#8B5CF6' },
  cabinSeatMine: { backgroundColor: '#10B981', borderColor: '#059669' },
  cabinSeatCode: { fontSize: 12, fontWeight: '800' },
  cabinSeatState: { fontSize: 10, fontWeight: '700' },
  cabinSeatTextOpen: { color: '#15803D' },
  cabinSeatTextTaken: { color: '#5B21B6' },
  cabinSeatTextMine: { color: '#052E16' },
  capBarBg: { height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', overflow: 'hidden' },
  capBarFill: { height: '100%', borderRadius: 3, backgroundColor: Theme.colors.accent },
  actionGrid: { gap: 8 },
  actBtn: { minHeight: 42, borderRadius: 12, borderWidth: 1, backgroundColor: Theme.colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  actText: { fontSize: 12.5, fontWeight: '800' },
  reschedBox: { padding: 12, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.10)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.35)', gap: 8 },
  reschedTitle: { fontSize: 12, fontWeight: '700', color: '#B45309' },
  emptyBox: { alignItems: 'center', paddingVertical: 24, gap: 6, borderRadius: 16, backgroundColor: Theme.colors.surfaceMuted },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },

  /* History & Profile */
  filterRow: { gap: 6, paddingVertical: 2 },
  filterPill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.surface },
  filterPillActive: { backgroundColor: Theme.colors.primary, borderColor: Theme.colors.primary },
  filterText: { fontSize: 11.5, fontWeight: '700', color: Theme.colors.text },
  filterTextActive: { color: '#FFFFFF' },
  profileHero: { backgroundColor: Theme.colors.darkHeader, borderRadius: 22, padding: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  profileHeroName: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  profileHeroSub: { color: '#94A3B8', fontSize: 12.5, marginTop: 2 },
  heroEditBtn: { backgroundColor: Theme.colors.accent, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10 },
  heroEditText: { color: Theme.colors.accentText, fontWeight: '800', fontSize: 13 },
  infoTile: { padding: 12, borderRadius: 14, backgroundColor: Theme.colors.surfaceMuted, gap: 3 },

  /* Schedule Calendar */
  scheduleHeroDate: { fontSize: 28, fontWeight: '900', color: Theme.colors.text, letterSpacing: -0.6 },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Theme.colors.surfaceMuted, borderRadius: 14, padding: 6 },
  monthArrow: { width: 36, height: 36, borderRadius: 10, backgroundColor: Theme.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Theme.colors.border },
  monthTitle: { fontSize: 14, fontWeight: '800', color: Theme.colors.text },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between' },
  weekText: { width: '14.2%', textAlign: 'center', fontSize: 11, fontWeight: '700', color: Theme.colors.textMuted },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCellEmpty: { width: '14.2%', height: 42 },
  calCell: { width: '14.2%', height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2 },
  calCellToday: { borderWidth: 1.5, borderColor: Theme.colors.accent },
  calCellSel: { backgroundColor: Theme.colors.primary },
  calCellPast: { opacity: 0.3 },
  calCellText: { fontSize: 13, fontWeight: '700', color: Theme.colors.text },
  calCellTextSel: { color: '#FFFFFF', fontWeight: '800' },
  calCellTextPast: { color: Theme.colors.textMuted },
  calDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: Theme.colors.accent },

  /* Bottom Bar & Overlays */
  tabBar: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: Theme.colors.border, paddingTop: 6, paddingHorizontal: 8, gap: 6, minHeight: 62 },
  tabBtn: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, position: 'relative' },
  tabBtnActive: { backgroundColor: Theme.colors.accentSoft },
  tabLabel: { fontSize: 10.5, fontWeight: '700' },
  tabBadge: { position: 'absolute', top: 2, right: 12, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: Theme.colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabBadgeText: { fontSize: 9.5, fontWeight: '900', color: Theme.colors.accentText },
  overlayBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15,23,42,0.62)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  overlayCard: { width: '100%', maxWidth: 420, backgroundColor: Theme.colors.surface, borderRadius: 24, padding: 20, gap: 12 },
  overlayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  closeBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: Theme.colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  sosSentBox: { padding: 12, borderRadius: 12, backgroundColor: 'rgba(220,38,38,0.1)', borderWidth: 1, borderColor: 'rgba(220,38,38,0.3)' },
  sosSentText: { color: '#B91C1C', fontSize: 13, fontWeight: '700' },
});
