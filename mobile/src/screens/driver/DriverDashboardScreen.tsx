import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../components/AppIcon';
import { FullScreenNavMapModal } from '../../components/FullScreenNavMapModal';
import { LeafletMap } from '../../components/LeafletMap';
import {
  NotificationBellButton,
  NotificationOverlay,
  useNotifications,
} from '../../components/NotificationBell';
import { Theme } from '../../config/theme';
import { useAuth } from '../../contexts/AuthContext';
import { useVRCall } from '../../contexts/VRCallContext';
import { api } from '../../services/api';
import { gpsService, type GpsStatusSnapshot } from '../../services/gpsService';
import { socketManager } from '../../services/socket';
import { fetchNavigationRoute, type LatLngPoint } from '../../utils/routing';

const PUNE_CENTER = { latitude: 18.5204, longitude: 73.8567 };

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

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function estLabel(km: number): string {
  const mins = Math.max(2, Math.round((km / 24) * 60));
  return `${km.toFixed(1)} km · ~${mins} min`;
}

function fmtDateTime(raw?: string | null): string {
  if (!raw) return 'Immediate';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function badgePalette(status: string): { bg: string; fg: string } {
  const s = (status || '').toUpperCase();
  if (s === 'IN_PROGRESS' || s === 'STARTED') return { bg: 'rgba(59,130,246,0.16)', fg: '#2563EB' };
  if (s === 'ASSIGNED' || s === 'COMPLETED') return { bg: 'rgba(16,185,129,0.16)', fg: '#059669' };
  if (s === 'PENDING' || s === 'SCHEDULED') return { bg: 'rgba(245,158,11,0.16)', fg: '#D97706' };
  return { bg: Theme.colors.surfaceMuted, fg: Theme.colors.textSecondary };
}

export const DriverDashboardScreen: React.FC = () => {
  const { user, logout } = useAuth();
  const { startVRCall } = useVRCall();
  const insets = useSafeAreaInsets();
  const notif = useNotifications(8000);

  const [driverInfo, setDriverInfo] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [carStops, setCarStops] = useState<any[]>([]);
  const [filledSeats, setFilledSeats] = useState(0);
  const [totalSeats, setTotalSeats] = useState(user?.vehicle?.totalSeats || 4);
  const [refreshing, setRefreshing] = useState(false);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [fullMapOpen, setFullMapOpen] = useState(false);
  const [heroRouteCoords, setHeroRouteCoords] = useState<LatLngPoint[]>([]);
  const [gpsSnap, setGpsSnap] = useState<GpsStatusSnapshot>(() => gpsService.getSnapshot());
  const mountedRef = useRef(true);
  const autoGpsTriedRef = useRef(false);

  const ensureDriverGps = useCallback(async () => {
    if (!user?.id || gpsService.getSnapshot().trackingActive) return;
    try {
      const ok = await gpsService.checkAndRequestPermissions();
      if (ok && user?.id) {
        await gpsService.startRideTracking(user.id);
      }
    } catch {
      // ignore if user declines or OS blocks
    }
  }, [user?.id]);

  const loadDispatch = useCallback(async () => {
    try {
      const res = await api.get('/dispatch/requests');
      const data = res.data?.data || {};
      if (!mountedRef.current) return;
      if (data && !Array.isArray(data)) {
        setDriverInfo(data.driver || null);
        setRequests(Array.isArray(data.requests) ? data.requests : []);
        setCarStops(Array.isArray(data.carStops) ? data.carStops : []);
        setFilledSeats(Number(data.filledSeats || 0));
        setTotalSeats(Math.max(1, Number(data.totalSeats || data.driver?.totalSeats || 4)));
      }
    } catch {
      // ignore transient network errors during poll
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const unsubGps = gpsService.subscribe(setGpsSnap);
    loadDispatch();
    const timer = setInterval(loadDispatch, 5000);

    let activeSock: any = null;
    const onDispatchUpdate = () => {
      loadDispatch();
      notif.load();
    };
    socketManager.connect().then((s) => {
      if (s && mountedRef.current) {
        activeSock = s;
        s.on?.('dispatch:updated', onDispatchUpdate);
      }
    }).catch(() => {});

    return () => {
      mountedRef.current = false;
      unsubGps();
      clearInterval(timer);
      activeSock?.off?.('dispatch:updated', onDispatchUpdate);
    };
  }, [loadDispatch]);

  useEffect(() => {
    if (!user?.id || autoGpsTriedRef.current) return;
    if (requests.some((r) => r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS')) {
      autoGpsTriedRef.current = true;
      ensureDriverGps();
    }
  }, [user?.id, requests, ensureDriverGps]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadDispatch(), notif.load()]);
    setRefreshing(false);
  };

  const toggleLiveGps = async () => {
    if (!user?.id) return;
    if (gpsSnap.trackingActive) {
      await gpsService.stopRideTracking();
      Alert.alert('GPS Stopped', 'Live location sharing has been paused.');
      return;
    }
    const ok = await gpsService.checkAndRequestPermissions();
    if (!ok) {
      Alert.alert('Permission Needed', 'Please enable location access to share live cab GPS.');
      return;
    }
    try {
      await gpsService.startRideTracking(user.id);
      Alert.alert('GPS Live', 'Your live location is now synced with Admin and assigned passengers.');
    } catch (err: any) {
      Alert.alert('GPS Error', err?.message || 'Unable to start live GPS sharing.');
    }
  };

  const updateTripStatus = async (reqId: string, status: 'IN_PROGRESS' | 'COMPLETED') => {
    setBusyReqId(reqId);
    try {
      await api.patch(`/dispatch/requests/${reqId}/status`, { status });
      if (status === 'IN_PROGRESS' && user?.id && !gpsSnap.trackingActive) {
        try {
          const ok = await gpsService.checkAndRequestPermissions();
          if (ok) {
            await gpsService.startRideTracking(user.id);
          }
        } catch {
          // Trip still starts even if location permission is declined
        }
      } else if (status === 'COMPLETED' && gpsSnap.trackingActive) {
        const remainingLive = requests.filter((r) => r.id !== reqId && r.status === 'IN_PROGRESS');
        if (remainingLive.length === 0) {
          await gpsService.stopRideTracking().catch(() => {});
        }
      }
      Alert.alert(
        status === 'IN_PROGRESS' ? 'Trip Started' : 'Trip Completed',
        status === 'IN_PROGRESS'
          ? 'Live GPS is active. Verify each passenger OTP as they board.'
          : 'Seat freed and ride moved to History.'
      );
      await Promise.all([loadDispatch(), notif.load()]);
    } catch (err: any) {
      Alert.alert('Update Failed', err?.response?.data?.message || 'Unable to update trip status.');
    } finally {
      setBusyReqId(null);
    }
  };

  const acceptAssignedRide = async (reqId: string) => {
    setBusyReqId(reqId);
    try {
      await api.patch(`/dispatch/requests/${reqId}/status`, { action: 'ACCEPT_RIDE' });
      Alert.alert('Ride Accepted', 'You have accepted the ride. Admin and employee have been notified.');
      await Promise.all([loadDispatch(), notif.load()]);
    } catch (err: any) {
      Alert.alert('Accept Failed', err?.response?.data?.message || 'Unable to accept ride.');
    } finally {
      setBusyReqId(null);
    }
  };

  const verifyPassengerOtp = async (reqId: string) => {
    const code = (otpInputs[reqId] || '').trim();
    if (code.length !== 4) {
      Alert.alert('Enter OTP', 'Enter the 4-digit OTP shown on the passenger screen.');
      return;
    }
    setBusyReqId(reqId);
    try {
      await api.patch(`/dispatch/requests/${reqId}/status`, { action: 'VERIFY_OTP', otp: code });
      setOtpInputs((prev) => {
        const next = { ...prev };
        delete next[reqId];
        return next;
      });
      if (user?.id && !gpsSnap.trackingActive) {
        try {
          const ok = await gpsService.checkAndRequestPermissions();
          if (ok) await gpsService.startRideTracking(user.id);
        } catch {
          // ignore
        }
      }
      Alert.alert('Passenger Boarded', 'OTP verified! Admin has been notified that the passenger got into the car.');
      await Promise.all([loadDispatch(), notif.load()]);
    } catch (err: any) {
      Alert.alert('Invalid OTP', err?.response?.data?.message || 'Please check the 4-digit OTP and try again.');
    } finally {
      setBusyReqId(null);
    }
  };

  const handleVrCall = (req: any) => {
    startVRCall({
      targetRole: 'CUSTOMER',
      targetId: String(req.customerId || ''),
      targetName: String(req.customerName || 'Passenger'),
    });
  };

  const driverLat =
    gpsSnap.lastCapturedLocation?.latitude ??
    (driverInfo?.latitude != null ? Number(driverInfo.latitude) : null);
  const driverLng =
    gpsSnap.lastCapturedLocation?.longitude ??
    (driverInfo?.longitude != null ? Number(driverInfo.longitude) : null);

  const primaryStop = requests.find((r) => r.status === 'IN_PROGRESS') || requests[0] || carStops[0] || null;
  const mapVehicleCoord =
    driverLat != null && driverLng != null
      ? { latitude: driverLat, longitude: driverLng }
      : primaryStop?.pickupLat != null && primaryStop?.pickupLng != null
      ? { latitude: Number(primaryStop.pickupLat), longitude: Number(primaryStop.pickupLng) }
      : PUNE_CENTER;
  const mapStartCoord =
    primaryStop?.pickupLat != null && primaryStop?.pickupLng != null
      ? { latitude: Number(primaryStop.pickupLat), longitude: Number(primaryStop.pickupLng) }
      : null;
  const mapDestCoord =
    primaryStop?.dropLat != null && primaryStop?.dropLng != null
      ? { latitude: Number(primaryStop.dropLat), longitude: Number(primaryStop.dropLng) }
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

  const pct = Math.min(100, Math.round((filledSeats / Math.max(1, totalSeats)) * 100));
  const vehiclePlate = driverInfo?.vehicleRegistration || user?.vehicle?.registrationNumber || 'UNASSIGNED';
  const vehicleLabel = `${driverInfo?.vehicleModel || user?.vehicle?.model || 'Fleet Vehicle'} · ${driverInfo?.carType || user?.vehicle?.carType || 'Sedan'}`;

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={Theme.colors.accent} />}
      >
        {/* Map-First Top Hero */}
        <View style={styles.mapHero}>
          <LeafletMap
            vehicleCoord={mapVehicleCoord}
            startCoord={mapStartCoord}
            destCoord={mapDestCoord}
            routeCoords={heroRouteCoords}
            active={gpsSnap.trackingActive || requests.some((r) => r.status === 'IN_PROGRESS')}
            offline={!gpsSnap.internetConnected}
          />
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => setFullMapOpen(true)}
            style={styles.mapTapOverlay}
            accessibilityLabel="Open Full-Screen Driver Navigation"
          >
            <View style={styles.expandMapPill}>
              <Text style={styles.expandMapText}>⤢ Start Navigation Map</Text>
            </View>
          </TouchableOpacity>
          <View style={[styles.floatingHeader, { top: Math.max(insets.top, 10) }]}>
            <View style={styles.brandChip}>
              <View style={styles.fpMark}>
                <Text style={styles.fpMarkText}>FP</Text>
              </View>
              <Text style={styles.brandName} numberOfLines={1}>
                {(user?.fullName || 'Driver').split(' ')[0]}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={toggleLiveGps}
                style={[styles.gpsPill, gpsSnap.trackingActive ? styles.gpsPillLive : styles.gpsPillOff]}
              >
                <View style={[styles.gpsDot, gpsSnap.trackingActive && styles.gpsDotLive]} />
                <Text style={styles.gpsPillText}>{gpsSnap.trackingActive ? 'GPS Live' : 'Share GPS'}</Text>
              </TouchableOpacity>
              <NotificationBellButton unreadCount={notif.unreadCount} onPress={notif.toggleOpen} />
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={logout}
                accessibilityLabel="Sign Out"
                style={styles.floatIconBtn}
              >
                <AppIcon name="logout" size={16} color={Theme.colors.text} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Overlapping Rounded Cockpit Sheet */}
        <View style={[styles.mainSheet, Theme.shadow.floating]}>
          <View style={styles.grabHandle} />

          {/* Vehicle & Seat Capacity Card */}
          <View style={[styles.vehicleCard, Theme.shadow.card]}>
            <View style={styles.vehicleTopRow}>
              <View style={styles.vehicleLeft}>
                <View style={styles.vehicleIconCircle}>
                  <AppIcon name="car" size={18} color="#10B981" />
                </View>
                <View style={[styles.vehicleTextWrap, { minWidth: 0 }]}>
                  <Text style={styles.vehicleTitle} numberOfLines={1}>{vehicleLabel}</Text>
                  <Text style={styles.vehicleSub}>
                    {requests.length} active stop{requests.length === 1 ? '' : 's'} assigned
                  </Text>
                </View>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <View style={styles.plateBadge}>
                <Text style={styles.plateText}>{vehiclePlate}</Text>
              </View>
            </View>

            <View style={styles.capSection}>
              <View style={styles.capLabelRow}>
                <Text style={styles.capLabel}>Seat Occupancy</Text>
                <Text style={styles.capCount}>{filledSeats} / {totalSeats} Seats Filled</Text>
              </View>
              <View style={styles.capTrack}>
                <View style={[styles.capFill, { width: `${pct}%` }]} />
              </View>
            </View>
          </View>

          {/* Assigned Passenger Stops Section */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Assigned Passengers ({requests.length})</Text>
            <TouchableOpacity onPress={handleRefresh} style={styles.refreshChip}>
              <Text style={styles.refreshText}>Refresh</Text>
            </TouchableOpacity>
          </View>

          {requests.length === 0 ? (
            <View style={styles.emptyBox}>
              <AppIcon name="users" size={28} color={Theme.colors.textMuted} />
              <Text style={styles.emptyTitle}>No assigned passengers yet</Text>
              <Text style={styles.emptySub}>
                When Admin assigns riders to your vehicle, their stops will appear here automatically.
              </Text>
            </View>
          ) : (
            <>
              {requests.some((r) => r.status === 'IN_PROGRESS') ? (
                <View style={styles.boardedPill}>
                  <AppIcon name="navigation" size={14} color="#059669" />
                  <Text style={styles.boardedPillText}>Trip Live · Verify each passenger OTP as they board</Text>
                </View>
              ) : (
                <TouchableOpacity
                  disabled={busyReqId !== null}
                  onPress={() => updateTripStatus(requests[0].id, 'IN_PROGRESS')}
                  style={[styles.primaryCta, { backgroundColor: '#2563EB' }, busyReqId !== null && styles.btnDisabled]}
                >
                  <AppIcon name="navigation" size={16} color="#FFFFFF" />
                  <Text style={styles.primaryCtaText}>
                    {busyReqId !== null ? 'Starting Trip...' : 'Start Trip'}
                  </Text>
                </TouchableOpacity>
              )}
              {requests.map((r, idx) => {
              const pal = badgePalette(r.status);
              const showGuard = needsNightGuard(r.customerGender, r.scheduledAt || r.createdAt);
              const hasPickup = r.pickupLat != null && r.pickupLng != null;
              const hasDrop = r.dropLat != null && r.dropLng != null;
              const toPickupKm =
                driverLat != null && driverLng != null && hasPickup
                  ? haversineKm(driverLat, driverLng, Number(r.pickupLat), Number(r.pickupLng))
                  : null;
              const tripKm =
                hasPickup && hasDrop
                  ? haversineKm(Number(r.pickupLat), Number(r.pickupLng), Number(r.dropLat), Number(r.dropLng))
                  : null;
              const busy = busyReqId === r.id;

              return (
                <View key={r.id} style={[styles.stopCard, Theme.shadow.card]}>
                  <View style={styles.stopTopRow}>
                    <View style={styles.stopIdentity}>
                      <View style={styles.stopNum}>
                        <Text style={styles.stopNumText}>{idx + 1}</Text>
                      </View>
                      <View style={styles.stopNameWrap}>
                        <Text style={styles.passengerName} numberOfLines={1}>
                          {r.customerName || 'Passenger'}
                        </Text>
                        <Text style={styles.stopMeta}>
                          {fmtDateTime(r.scheduledAt)} · Seat {(r.assignedSeats || []).join(', ') || r.seatsRequested || 1}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => handleVrCall(r)}
                      accessibilityLabel="VR Call Passenger"
                      style={styles.vrBtn}
                    >
                      <AppIcon name="phone" size={16} color="#059669" />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.badgeRow}>
                    <View style={[styles.statusBadge, { backgroundColor: pal.bg }]}>
                      <Text style={[styles.statusText, { color: pal.fg }]}>
                        {(r.status || 'ASSIGNED').replace('_', ' ')}
                      </Text>
                    </View>
                    {r.status === 'ASSIGNED' && (
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: r.driverAccepted ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.18)' },
                        ]}
                      >
                        <Text style={[styles.statusText, { color: r.driverAccepted ? '#059669' : '#B45309' }]}>
                          {r.driverAccepted ? '✓ ACCEPTED' : 'NEW — ACCEPT'}
                        </Text>
                      </View>
                    )}
                    {showGuard && (
                      <View style={styles.guardBadge}>
                        <AppIcon name="shield" size={11} color="#7C3AED" />
                        <Text style={styles.guardText}>Guard Assigned</Text>
                      </View>
                    )}
                    {r.attendanceStatus === 'NOT_COMING' && (
                      <View style={[styles.statusBadge, { backgroundColor: 'rgba(239,68,68,0.14)' }]}>
                        <Text style={[styles.statusText, { color: '#DC2626' }]}>NO SHOW</Text>
                      </View>
                    )}
                  </View>

                  {/* Unified A -> B Route Timeline */}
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
                        <Text style={styles.tinyLbl}>PICKUP</Text>
                        <Text style={styles.abAddr} numberOfLines={2}>{r.pickupAddress || '—'}</Text>
                      </View>
                      <View style={styles.abDivider} />
                      <View style={styles.abStopBlock}>
                        <Text style={styles.tinyLbl}>DROP</Text>
                        <Text style={styles.abAddr} numberOfLines={2}>{r.dropAddress || '—'}</Text>
                      </View>
                    </View>
                  </View>

                  {(toPickupKm != null || tripKm != null) && (
                    <View style={styles.etaRow}>
                      {toPickupKm != null && (
                        <View style={styles.etaChip}>
                          <AppIcon name="navigation" size={12} color="#059669" />
                          <Text style={styles.etaText}>To Pickup: {estLabel(toPickupKm)}</Text>
                        </View>
                      )}
                      {tripKm != null && (
                        <View style={styles.etaChip}>
                          <AppIcon name="clock" size={12} color={Theme.colors.textSecondary} />
                          <Text style={styles.etaText}>Trip: {estLabel(tripKm)}</Text>
                        </View>
                      )}
                    </View>
                  )}

                  {r.notes ? (
                    <Text style={styles.noteText}>Note: {r.notes}</Text>
                  ) : null}

                  {/* Trip Actions — NO Cancel button allowed for drivers */}
                  {r.status === 'ASSIGNED' && !r.driverAccepted ? (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      disabled={busyReqId === r.id}
                      onPress={() => acceptAssignedRide(r.id)}
                      style={[
                        styles.primaryCta,
                        { backgroundColor: '#10B981' },
                        busyReqId === r.id && styles.btnDisabled,
                      ]}
                    >
                      <AppIcon name="check-circle" size={16} color="#052E16" />
                      <Text style={[styles.primaryCtaText, { color: '#052E16' }]}>
                        {busyReqId === r.id ? 'Accepting...' : 'Accept Ride'}
                      </Text>
                    </TouchableOpacity>
                  ) : r.otpRequired && !r.otpVerified ? (
                    <View style={styles.otpActionWrap}>
                      <TextInput
                        value={otpInputs[r.id] || ''}
                        onChangeText={(txt) =>
                          setOtpInputs((prev) => ({
                            ...prev,
                            [r.id]: txt.replace(/\D/g, '').slice(0, 4),
                          }))
                        }
                        placeholder="Enter 4-digit Passenger OTP"
                        placeholderTextColor={Theme.colors.textMuted}
                        keyboardType="number-pad"
                        maxLength={4}
                        style={styles.otpInput}
                      />
                      <TouchableOpacity
                        disabled={busy}
                        onPress={() => verifyPassengerOtp(r.id)}
                        style={[styles.primaryCta, busy && styles.btnDisabled]}
                      >
                        <AppIcon name="shield" size={16} color="#FFFFFF" />
                        <Text style={styles.primaryCtaText}>{busy ? 'Verifying...' : 'Verify OTP'}</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View style={styles.otpActionWrap}>
                      {r.otpVerified ? (
                        <View style={styles.boardedPill}>
                          <AppIcon name="check-circle" size={14} color="#059669" />
                          <Text style={styles.boardedPillText}>Boarded · OTP Verified</Text>
                        </View>
                      ) : null}
                      <TouchableOpacity
                        disabled={busy}
                        onPress={() => updateTripStatus(r.id, 'COMPLETED')}
                        style={[styles.completeCta, busy && styles.btnDisabled]}
                      >
                        <AppIcon name="check-circle" size={16} color="#FFFFFF" />
                        <Text style={styles.primaryCtaText}>{busy ? 'Completing...' : 'Complete & Free Seat'}</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
            </>
          )}
        </View>
      </ScrollView>

      <NotificationOverlay
        visible={notif.open}
        items={notif.items}
        unreadCount={notif.unreadCount}
        loading={notif.loading}
        onClose={() => notif.setOpen(false)}
        onMarkAllRead={notif.markAllRead}
        onMarkOneRead={notif.markOneRead}
      />

      <FullScreenNavMapModal
        visible={fullMapOpen}
        onClose={() => setFullMapOpen(false)}
        roleLabel="Driver Navigation"
        vehicleCoord={mapVehicleCoord}
        startCoord={mapStartCoord}
        destCoord={mapDestCoord}
        pickupLabel={primaryStop?.pickupAddress || requests[0]?.pickupAddress}
        destLabel={primaryStop?.dropAddress || requests[0]?.dropAddress}
        subtitle={`${vehiclePlate} · ${requests.length} active stop${requests.length === 1 ? '' : 's'} · ${filledSeats}/${totalSeats} seats`}
        active={gpsSnap.trackingActive || requests.some((r) => r.status === 'IN_PROGRESS')}
        offline={!gpsSnap.internetConnected}
        heading={gpsSnap.lastCapturedLocation?.heading ?? null}
        speedMps={gpsSnap.lastCapturedLocation?.speed ?? null}
        gpsActive={gpsSnap.trackingActive}
        onEnsureGps={ensureDriverGps}
        onArrivedAction={
          primaryStop?.id && primaryStop?.status === 'IN_PROGRESS'
            ? () => updateTripStatus(primaryStop.id, 'COMPLETED')
            : undefined
        }
        arrivedActionLabel={
          primaryStop?.customerName
            ? `Complete Drop · ${primaryStop.customerName}`
            : 'Complete Stop / Drop Employee'
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 28 },
  mapHero: { height: 230, width: '100%', backgroundColor: '#E2E8F0', position: 'relative' },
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
  floatingHeader: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 999,
    paddingVertical: 5,
    paddingLeft: 5,
    paddingRight: 12,
    maxWidth: '46%',
  },
  fpMark: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fpMarkText: { color: '#10B981', fontSize: 11, fontWeight: '900' },
  brandName: { fontSize: 13, fontWeight: '800', color: Theme.colors.text, flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
  },
  gpsPillLive: { backgroundColor: '#059669' },
  gpsPillOff: { backgroundColor: 'rgba(15,23,42,0.82)' },
  gpsDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#94A3B8' },
  gpsDotLive: { backgroundColor: '#BBF7D0' },
  gpsPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  floatIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainSheet: {
    marginTop: -22,
    backgroundColor: Theme.colors.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 14,
  },
  grabHandle: {
    width: 40,
    height: 4,
    borderRadius: 99,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 2,
  },
  vehicleCard: {
    backgroundColor: '#0F172A',
    borderRadius: 20,
    padding: 16,
    gap: 14,
  },
  vehicleTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  vehicleLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  vehicleIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: 'rgba(16,185,129,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vehicleTextWrap: { flex: 1 },
  vehicleTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  vehicleSub: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  plateBadge: {
    backgroundColor: '#F59E0B',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  plateText: { color: '#0F172A', fontSize: 11, fontWeight: '900' },
  capSection: { gap: 6 },
  capLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  capLabel: { color: '#CBD5E1', fontSize: 11, fontWeight: '700' },
  capCount: { color: '#10B981', fontSize: 12, fontWeight: '800' },
  capTrack: {
    height: 8,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  capFill: { height: '100%', backgroundColor: '#10B981', borderRadius: 99 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionHeading: { fontSize: 16, fontWeight: '800', color: Theme.colors.text },
  refreshChip: {
    backgroundColor: Theme.colors.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  refreshText: { fontSize: 11, fontWeight: '800', color: Theme.colors.text },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  emptySub: { fontSize: 12, color: Theme.colors.textMuted, textAlign: 'center', lineHeight: 18 },
  stopCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 15,
    gap: 11,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  stopTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stopIdentity: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  stopNum: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNumText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  stopNameWrap: { flex: 1 },
  passengerName: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  stopMeta: { fontSize: 11, color: Theme.colors.textMuted, fontWeight: '600', marginTop: 1 },
  vrBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  statusText: { fontSize: 10, fontWeight: '800' },
  guardBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(124,58,237,0.12)',
  },
  guardText: { fontSize: 10, fontWeight: '800', color: '#7C3AED' },
  abCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: Theme.colors.background,
    borderRadius: 14,
    padding: 11,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  abRail: { alignItems: 'center', paddingTop: 4, paddingBottom: 4 },
  abBadgeA: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  abBadgeAText: { color: '#052E16', fontSize: 10, fontWeight: '900' },
  abDash: { width: 2, flex: 1, minHeight: 16, backgroundColor: '#CBD5E1', marginVertical: 3 },
  abBadgeB: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  abBadgeBText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  abTexts: { flex: 1, gap: 6 },
  abStopBlock: { gap: 1 },
  abDivider: { height: 1, backgroundColor: Theme.colors.border },
  tinyLbl: { fontSize: 9, fontWeight: '800', color: Theme.colors.textMuted, letterSpacing: 0.5 },
  abAddr: { fontSize: 13, fontWeight: '700', color: Theme.colors.text, lineHeight: 18 },
  etaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  etaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Theme.colors.surfaceMuted,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  etaText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textSecondary },
  noteText: { fontSize: 12, color: Theme.colors.textSecondary, fontStyle: 'italic' },
  primaryCta: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  completeCta: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#059669',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryCtaText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  btnDisabled: { opacity: 0.55 },
  otpActionWrap: { gap: 8 },
  otpInput: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    color: Theme.colors.text,
  },
  boardedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
  },
  boardedPillText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#047857',
  },
});
