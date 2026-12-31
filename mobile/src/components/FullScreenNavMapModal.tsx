import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LeafletMap } from './LeafletMap';
import { voiceNav } from '../services/voiceNav';
import {
  computeBearingDeg,
  fetchNavigationRoute,
  formatDistanceMeters,
  formatEtaClockTime,
  haversineMeters,
  minDistanceToPolylineMeters,
  remainingPolylineMeters,
  type LatLngPoint,
  type NavigationRoute,
  type NavigationStep,
} from '../utils/routing';

export interface FullScreenNavMapModalProps {
  visible: boolean;
  onClose: () => void;
  roleLabel: 'Driver Navigation' | 'Live Ride Tracking';
  vehicleCoord: LatLngPoint;
  startCoord?: LatLngPoint | null;
  destCoord?: LatLngPoint | null;
  pickupLabel?: string;
  destLabel?: string;
  subtitle?: string;
  active?: boolean;
  offline?: boolean;
  heading?: number | null;
  speedMps?: number | null;
  gpsActive?: boolean;
  onEnsureGps?: () => void;
  onArrivedAction?: () => void;
  arrivedActionLabel?: string;
}

function maneuverSymbol(maneuver: string): string {
  const m = (maneuver || '').toLowerCase();
  if (m.includes('arrive') || m.includes('dest')) return '🏁';
  if (m.includes('uturn') || m.includes('u-turn')) return '↺';
  if (m.includes('roundabout') || m.includes('rotary')) return '◎';
  if (m.includes('slight-left') || m.includes('slight left')) return '↖';
  if (m.includes('slight-right') || m.includes('slight right')) return '↗';
  if (m.includes('left')) return '↰';
  if (m.includes('right')) return '↱';
  return '↑';
}

export const FullScreenNavMapModal: React.FC<FullScreenNavMapModalProps> = ({
  visible,
  onClose,
  roleLabel,
  vehicleCoord,
  startCoord,
  destCoord,
  pickupLabel,
  destLabel,
  subtitle,
  active = false,
  offline = false,
  heading = null,
  speedMps = null,
  gpsActive = false,
  onEnsureGps,
  onArrivedAction,
  arrivedActionLabel,
}) => {
  const insets = useSafeAreaInsets();
  const [navRoute, setNavRoute] = useState<NavigationRoute | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [showAllSteps, setShowAllSteps] = useState(false);
  const [muted, setMuted] = useState(() => voiceNav.isMuted());
  const [userPanned, setUserPanned] = useState(false);
  const [offRouteState, setOffRouteState] = useState<{ isOffRoute: boolean; meters: number }>({
    isOffRoute: false,
    meters: 0,
  });
  const [showArrivalPopup, setShowArrivalPopup] = useState(false);

  const prevCoordRef = useRef<{ pt: LatLngPoint; ts: number } | null>(null);
  const fallbackBearingRef = useRef<number>(0);
  const fallbackSpeedKmhRef = useRef<number>(0);
  const spokenKeysRef = useRef<Set<string>>(new Set());
  const lastRerouteMsRef = useRef<number>(0);
  const reroutingNowRef = useRef<boolean>(false);
  const arrivedDestKeyRef = useRef<string>('');
  const announcedStartRef = useRef<boolean>(false);

  const routeOrigin = useMemo<LatLngPoint>(() => {
    if (active || gpsActive) return vehicleCoord;
    return startCoord || vehicleCoord;
  }, [active, gpsActive, vehicleCoord, startCoord]);

  const routeTarget = useMemo<LatLngPoint | null>(() => {
    return destCoord || startCoord || null;
  }, [destCoord, startCoord]);

  // Update fallback bearing & speedometer from consecutive live GPS deltas
  useEffect(() => {
    const now = Date.now();
    const prev = prevCoordRef.current;
    if (prev) {
      const distM = haversineMeters(prev.pt, vehicleCoord);
      const dtS = (now - prev.ts) / 1000;
      if (distM > 5) {
        fallbackBearingRef.current = computeBearingDeg(prev.pt, vehicleCoord);
      }
      if (dtS > 0.5 && dtS < 30 && distM >= 0.5) {
        const kmh = (distM / dtS) * 3.6;
        fallbackSpeedKmhRef.current = Math.min(140, Math.max(0, Math.round(kmh)));
      } else if (dtS > 5 && distM < 1) {
        fallbackSpeedKmhRef.current = 0;
      }
    }
    prevCoordRef.current = { pt: vehicleCoord, ts: now };
  }, [vehicleCoord.latitude, vehicleCoord.longitude]);

  const liveHeading = useMemo(() => {
    if (heading != null && Number.isFinite(heading) && heading >= 0) return heading;
    return fallbackBearingRef.current;
  }, [heading, vehicleCoord.latitude, vehicleCoord.longitude]);

  const speedKmh = useMemo(() => {
    if (speedMps != null && Number.isFinite(speedMps) && speedMps >= 0) {
      return Math.min(140, Math.round(speedMps * 3.6));
    }
    return fallbackSpeedKmhRef.current;
  }, [speedMps, vehicleCoord.latitude, vehicleCoord.longitude]);

  const loadRoute = async (force = false, fromPoint?: LatLngPoint, announceReroute = false) => {
    const origin = fromPoint || routeOrigin;
    if (!routeTarget) {
      setNavRoute(null);
      return;
    }
    const dist = haversineMeters(origin, routeTarget);
    if (dist < 25) {
      setNavRoute({
        provider: 'arrived',
        coordinates: [origin, routeTarget],
        totalKm: 0,
        totalMin: 1,
        steps: [
          {
            instruction: 'You have arrived at the destination',
            maneuver: 'arrive',
            distanceMeters: 0,
            durationSeconds: 0,
            lat: routeTarget.latitude,
            lng: routeTarget.longitude,
          },
        ],
      });
      return;
    }
    setLoadingRoute(true);
    try {
      const res = await fetchNavigationRoute([origin, routeTarget], force);
      setNavRoute(res);
      if (announceReroute && res.steps.length > 0) {
        voiceNav.speak(`New route ready. ${res.steps[0].instruction}`, true);
      } else if (!announcedStartRef.current && res.steps.length > 0) {
        announcedStartRef.current = true;
        voiceNav.speak(`Starting navigation. ${res.steps[0].instruction}`, true);
      }
    } finally {
      setLoadingRoute(false);
    }
  };

  // Auto-start GPS and reset nav state whenever full map opens/closes
  useEffect(() => {
    if (visible) {
      spokenKeysRef.current.clear();
      arrivedDestKeyRef.current = '';
      announcedStartRef.current = false;
      lastRerouteMsRef.current = 0;
      setOffRouteState({ isOffRoute: false, meters: 0 });
      setShowArrivalPopup(false);
      setUserPanned(false);
      onEnsureGps?.();
      loadRoute(false);
      const timer = setInterval(() => loadRoute(true, vehicleCoord), 25_000);
      return () => {
        clearInterval(timer);
        voiceNav.stop();
      };
    } else {
      voiceNav.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, routeTarget?.latitude, routeTarget?.longitude]);

  // Compute polyline proximity, off-route status, current turn step & live remaining distance/ETA
  const { currentStep, nextStep, metersToTurn, remainingKm, remainingMin, offRouteMeters } = useMemo(() => {
    const steps: NavigationStep[] = navRoute?.steps || [];
    const poly = navRoute?.coordinates || [];

    const polyCheck = poly.length >= 2 ? minDistanceToPolylineMeters(vehicleCoord, poly) : { distanceMeters: 0, closestIndex: 0 };
    const remPolyMeters = poly.length >= 2 ? remainingPolylineMeters(vehicleCoord, poly, polyCheck.closestIndex) : 0;

    if (steps.length === 0) {
      const fallbackMeters = routeTarget ? haversineMeters(vehicleCoord, routeTarget) : 0;
      const km = Number((fallbackMeters / 1000).toFixed(1));
      const mins = Math.max(1, Math.round((km / 24) * 60));
      return {
        currentStep: {
          instruction: destLabel ? `Head toward ${destLabel}` : 'Follow highlighted route',
          maneuver: 'straight',
          distanceMeters: Math.round(fallbackMeters),
          durationSeconds: mins * 60,
        } as NavigationStep,
        nextStep: null as NavigationStep | null,
        metersToTurn: Math.round(fallbackMeters),
        remainingKm: remPolyMeters > 0 ? Number((remPolyMeters / 1000).toFixed(1)) : navRoute?.totalKm ?? km,
        remainingMin: navRoute?.totalMin ?? mins,
        offRouteMeters: polyCheck.distanceMeters,
      };
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    steps.forEach((st, idx) => {
      if (st.lat != null && st.lng != null) {
        const d = haversineMeters(vehicleCoord, { latitude: st.lat, longitude: st.lng });
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      }
    });

    if (bestDist < 35 && bestIdx + 1 < steps.length) {
      bestIdx += 1;
    }

    const cur = steps[bestIdx];
    const nxt = bestIdx + 1 < steps.length ? steps[bestIdx + 1] : null;
    let turnMeters = cur.distanceMeters;
    if (nxt && nxt.lat != null && nxt.lng != null) {
      turnMeters = Math.round(haversineMeters(vehicleCoord, { latitude: nxt.lat, longitude: nxt.lng }));
    } else if (cur.lat != null && cur.lng != null && bestDist < 5000) {
      turnMeters = Math.max(Math.round(bestDist), cur.distanceMeters);
    }

    // Dynamic remaining distance & ETA from polyline proximity
    let stepRemM = 0;
    let stepRemS = 0;
    for (let i = bestIdx; i < steps.length; i++) {
      stepRemM += steps[i].distanceMeters || 0;
      stepRemS += steps[i].durationSeconds || 0;
    }
    const baseMeters = remPolyMeters > 0 ? remPolyMeters : stepRemM;
    const finalKm = baseMeters > 0 ? Number((baseMeters / 1000).toFixed(1)) : navRoute?.totalKm || 0;
    const avgSpeedMps =
      speedKmh >= 10
        ? speedKmh / 3.6
        : stepRemS > 0 && stepRemM > 0
        ? Math.max(4, stepRemM / stepRemS)
        : 6.7; // ~24 km/h urban average
    const finalMin = baseMeters > 0 ? Math.max(1, Math.round(baseMeters / avgSpeedMps / 60)) : navRoute?.totalMin || 1;

    return {
      currentStep: cur,
      nextStep: nxt,
      metersToTurn: turnMeters,
      remainingKm: finalKm,
      remainingMin: finalMin,
      offRouteMeters: polyCheck.distanceMeters,
    };
  }, [navRoute, vehicleCoord, routeTarget, destLabel, speedKmh]);

  // Wrong Route Detection + Voice Warning + Auto Reroute
  useEffect(() => {
    if (!visible || !routeTarget || !navRoute || navRoute.coordinates.length < 2) return;
    const distToDest = haversineMeters(vehicleCoord, routeTarget);
    if (distToDest <= 60) {
      if (offRouteState.isOffRoute) setOffRouteState({ isOffRoute: false, meters: 0 });
      return;
    }
    if (offRouteMeters > 55) {
      const mRounded = Math.round(offRouteMeters);
      setOffRouteState({ isOffRoute: true, meters: mRounded });
      const now = Date.now();
      if (!reroutingNowRef.current && now - lastRerouteMsRef.current > 12_000) {
        lastRerouteMsRef.current = now;
        reroutingNowRef.current = true;
        voiceNav.speak('Wrong route detected. Recalculating route.', true);
        loadRoute(true, vehicleCoord, true).finally(() => {
          reroutingNowRef.current = false;
        });
      }
    } else if (offRouteMeters <= 40 && offRouteState.isOffRoute) {
      setOffRouteState({ isOffRoute: false, meters: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, offRouteMeters, vehicleCoord.latitude, vehicleCoord.longitude, navRoute?.coordinates.length]);

  // Distance-based Turn-by-Turn Voice Announcements (500m, 200m, 60m)
  useEffect(() => {
    if (!visible || showArrivalPopup || offRouteState.isOffRoute || !currentStep?.instruction) return;
    const baseKey = currentStep.instruction;
    if (metersToTurn <= 65 && metersToTurn > 0) {
      const k = `${baseKey}|60`;
      if (!spokenKeysRef.current.has(k)) {
        spokenKeysRef.current.add(k);
        voiceNav.speak(`${currentStep.instruction} now`, true);
      }
    } else if (metersToTurn <= 220 && metersToTurn > 80) {
      const k = `${baseKey}|200`;
      if (!spokenKeysRef.current.has(k)) {
        spokenKeysRef.current.add(k);
        voiceNav.speak(`In 200 meters, ${currentStep.instruction}`, false);
      }
    } else if (metersToTurn <= 520 && metersToTurn > 250) {
      const k = `${baseKey}|500`;
      if (!spokenKeysRef.current.has(k)) {
        spokenKeysRef.current.add(k);
        voiceNav.speak(`In 500 meters, ${currentStep.instruction}`, false);
      }
    }
  }, [visible, showArrivalPopup, offRouteState.isOffRoute, currentStep?.instruction, metersToTurn]);

  // Arrival Popup Trigger (<= 60 m from destination)
  useEffect(() => {
    if (!visible || !routeTarget) return;
    const destKey = `${routeTarget.latitude.toFixed(4)},${routeTarget.longitude.toFixed(4)}`;
    const distToDest = haversineMeters(vehicleCoord, routeTarget);
    if (distToDest <= 60 && arrivedDestKeyRef.current !== destKey) {
      arrivedDestKeyRef.current = destKey;
      setShowArrivalPopup(true);
      voiceNav.speak(`You have arrived at ${destLabel || 'your destination'}.`, true);
    }
  }, [visible, vehicleCoord.latitude, vehicleCoord.longitude, routeTarget, destLabel]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    voiceNav.setMuted(next);
    if (!next && currentStep?.instruction) {
      voiceNav.speak(currentStep.instruction, true);
    }
  };

  const handleRecenter = () => {
    setUserPanned(false);
    setRecenterSignal((n) => n + 1);
  };

  const etaClock = formatEtaClockTime(remainingMin);
  const allSteps = navRoute?.steps || [];

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        {/* Full-Screen Interactive Ola Map with 3D Heading Camera */}
        <View style={styles.mapFill}>
          <LeafletMap
            vehicleCoord={vehicleCoord}
            startCoord={startCoord}
            destCoord={destCoord}
            routeCoords={navRoute?.coordinates || []}
            active={active || gpsActive}
            offline={offline}
            heading={liveHeading}
            navigationMode={active || gpsActive}
            recenterSignal={recenterSignal}
            onUserPan={() => setUserPanned(true)}
          />
        </View>

        {/* Top Google Maps-Style Turn-by-Turn Guidance Banner */}
        <View style={[styles.topWrap, { top: Math.max(insets.top, 12) }]}>
          <View style={[styles.navBanner, offRouteState.isOffRoute && styles.navBannerWrong]}>
            <View style={styles.turnIconBox}>
              <Text style={styles.turnIconText}>
                {offRouteState.isOffRoute ? '⚠' : maneuverSymbol(currentStep.maneuver)}
              </Text>
            </View>
            <View style={styles.turnTextCol}>
              <View style={styles.turnDistRow}>
                <Text style={styles.turnDistText}>
                  {offRouteState.isOffRoute ? 'Wrong Route' : formatDistanceMeters(metersToTurn)}
                </Text>
                {loadingRoute && <ActivityIndicator size="small" color="#FFFFFF" style={{ marginLeft: 8 }} />}
              </View>
              <Text style={styles.turnInstruction} numberOfLines={2}>
                {offRouteState.isOffRoute
                  ? `Off route by ${offRouteState.meters} m — Recalculating...`
                  : currentStep.instruction}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close Full Map">
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {!offRouteState.isOffRoute && nextStep && (
            <View style={styles.thenPill}>
              <Text style={styles.thenLabel}>Then</Text>
              <Text style={styles.thenIcon}>{maneuverSymbol(nextStep.maneuver)}</Text>
              <Text style={styles.thenText} numberOfLines={1}>
                {nextStep.instruction} ({formatDistanceMeters(nextStep.distanceMeters)})
              </Text>
            </View>
          )}
        </View>

        {/* Floating Speedometer (Bottom-Left) */}
        <View style={[styles.speedBadge, { bottom: Math.max(insets.bottom, 14) + (showAllSteps ? 282 : 154) }]}>
          <Text style={styles.speedNum}>{speedKmh}</Text>
          <Text style={styles.speedUnit}>km/h</Text>
        </View>

        {/* Floating Re-center Pill (shown when user manually pans away) */}
        {userPanned && (
          <TouchableOpacity
            style={[styles.recenterPill, { bottom: Math.max(insets.bottom, 14) + (showAllSteps ? 282 : 154) }]}
            onPress={handleRecenter}
          >
            <Text style={styles.recenterPillText}>◎ Re-center</Text>
          </TouchableOpacity>
        )}

        {/* Floating Right Map Controls (Voice Speaker, Recenter, Reroute, Steps) */}
        <View style={[styles.rightControls, { bottom: Math.max(insets.bottom, 14) + (showAllSteps ? 282 : 154) }]}>
          <TouchableOpacity
            style={[styles.fabBtn, muted ? styles.fabBtnMuted : styles.fabBtnVoiceOn]}
            onPress={toggleMute}
            accessibilityLabel={muted ? 'Unmute Voice Guidance' : 'Mute Voice Guidance'}
          >
            <Text style={styles.fabIcon}>{muted ? '🔇' : '🔊'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.fabBtn} onPress={handleRecenter} accessibilityLabel="Re-center Map">
            <Text style={styles.fabIcon}>◎</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.fabBtn}
            onPress={() => loadRoute(true, vehicleCoord, true)}
            accessibilityLabel="Recalculate Route"
          >
            <Text style={styles.fabIcon}>↻</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.fabBtn, showAllSteps && styles.fabBtnActive]}
            onPress={() => setShowAllSteps((v) => !v)}
            accessibilityLabel="Toggle Steps List"
          >
            <Text style={[styles.fabIcon, showAllSteps && { color: '#FFFFFF' }]}>☰</Text>
          </TouchableOpacity>
        </View>

        {/* Bottom Google Maps-Style ETA & Arrival Sheet */}
        <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.handle} />
          <View style={styles.etaMainRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.etaTopLine}>
                <Text style={styles.etaMinText}>{remainingMin} min</Text>
                <Text style={styles.etaDot}>·</Text>
                <Text style={styles.etaKmText}>{remainingKm} km</Text>
                <View style={[styles.statusChip, active || gpsActive ? styles.statusChipLive : styles.statusChipPreview]}>
                  <View style={[styles.statusDot, { backgroundColor: active || gpsActive ? '#10B981' : '#3B82F6' }]} />
                  <Text style={[styles.statusChipText, { color: active || gpsActive ? '#047857' : '#1D4ED8' }]}>
                    {active || gpsActive ? 'GPS LIVE' : 'ROUTE'}
                  </Text>
                </View>
              </View>
              <Text style={styles.etaArrivalText}>
                ETA {etaClock}  ·  {roleLabel}
              </Text>
            </View>
            <TouchableOpacity style={styles.exitNavBtn} onPress={onClose}>
              <Text style={styles.exitNavText}>Exit</Text>
            </TouchableOpacity>
          </View>

          {(subtitle || destLabel || pickupLabel) && (
            <View style={styles.routeMetaBox}>
              {subtitle ? (
                <Text style={styles.metaSubtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
              {destLabel ? (
                <Text style={styles.metaDest} numberOfLines={1}>
                  Destination: {destLabel}
                </Text>
              ) : null}
            </View>
          )}

          {showAllSteps && (
            <View style={styles.stepsDrawer}>
              <Text style={styles.stepsHeader}>Turn-by-Turn Directions ({allSteps.length} steps)</Text>
              <ScrollView style={{ maxHeight: 150 }} showsVerticalScrollIndicator={false}>
                {allSteps.map((st, idx) => (
                  <View key={`${idx}-${st.instruction}`} style={styles.stepRow}>
                    <Text style={styles.stepIcon}>{maneuverSymbol(st.maneuver)}</Text>
                    <Text style={styles.stepInstr} numberOfLines={2}>
                      {st.instruction}
                    </Text>
                    <Text style={styles.stepMeters}>{formatDistanceMeters(st.distanceMeters)}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </View>

        {/* Google Maps-Style Arrival Popup Overlay */}
        {showArrivalPopup && (
          <View style={styles.arrivalBackdrop}>
            <View style={styles.arrivalCard}>
              <View style={styles.arrivalIconCircle}>
                <Text style={styles.arrivalIconText}>🏁</Text>
              </View>
              <Text style={styles.arrivalTitle}>You Have Arrived!</Text>
              <Text style={styles.arrivalSub}>
                {destLabel || 'Destination reached'} · {formatEtaClockTime(0)}
              </Text>
              {onArrivedAction ? (
                <View style={styles.arrivalBtnCol}>
                  <TouchableOpacity
                    style={styles.arrivalPrimaryBtn}
                    onPress={() => {
                      setShowArrivalPopup(false);
                      onArrivedAction();
                    }}
                  >
                    <Text style={styles.arrivalPrimaryText}>
                      {arrivedActionLabel || 'Complete Stop / Drop Passenger'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.arrivalSecondaryBtn}
                    onPress={() => {
                      setShowArrivalPopup(false);
                      onClose();
                    }}
                  >
                    <Text style={styles.arrivalSecondaryText}>Close Navigation</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.arrivalPrimaryBtn}
                  onPress={() => {
                    setShowArrivalPopup(false);
                    onClose();
                  }}
                >
                  <Text style={styles.arrivalPrimaryText}>Done</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0F172A' },
  mapFill: { flex: 1 },
  topWrap: { position: 'absolute', left: 12, right: 12, gap: 6 },
  navBanner: {
    backgroundColor: '#065F46',
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  navBannerWrong: {
    backgroundColor: '#B91C1C',
  },
  turnIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  turnIconText: { fontSize: 28, color: '#FFFFFF', fontWeight: '900' },
  turnTextCol: { flex: 1 },
  turnDistRow: { flexDirection: 'row', alignItems: 'center' },
  turnDistText: { fontSize: 22, fontWeight: '900', color: '#FFFFFF', letterSpacing: -0.3 },
  turnInstruction: { fontSize: 13.5, fontWeight: '700', color: '#ECFDF5', marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  thenPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#064E3B',
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '92%',
    elevation: 5,
  },
  thenLabel: { fontSize: 11, fontWeight: '800', color: '#A7F3D0', textTransform: 'uppercase' },
  thenIcon: { fontSize: 14, color: '#FFFFFF', fontWeight: '800' },
  thenText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF', flexShrink: 1 },
  speedBadge: {
    position: 'absolute',
    left: 14,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    borderColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 7,
  },
  speedNum: { fontSize: 20, fontWeight: '900', color: '#0F172A', lineHeight: 22 },
  speedUnit: { fontSize: 9.5, fontWeight: '800', color: '#64748B', marginTop: -1 },
  recenterPill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderWidth: 1.5,
    borderColor: '#2563EB',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 7,
  },
  recenterPillText: { fontSize: 13, fontWeight: '800', color: '#2563EB' },
  rightControls: {
    position: 'absolute',
    right: 14,
    gap: 10,
  },
  fabBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  fabBtnVoiceOn: { borderWidth: 2, borderColor: '#10B981' },
  fabBtnMuted: { backgroundColor: '#FEE2E2', borderWidth: 2, borderColor: '#EF4444' },
  fabBtnActive: { backgroundColor: '#0F172A' },
  fabIcon: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  bottomSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginBottom: 10,
  },
  etaMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  etaTopLine: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  etaMinText: { fontSize: 26, fontWeight: '900', color: '#059669', letterSpacing: -0.5 },
  etaDot: { fontSize: 20, fontWeight: '800', color: '#94A3B8' },
  etaKmText: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginLeft: 4,
  },
  statusChipLive: { backgroundColor: '#D1FAE5' },
  statusChipPreview: { backgroundColor: '#DBEAFE' },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusChipText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  etaArrivalText: { fontSize: 13.5, fontWeight: '700', color: '#475569', marginTop: 2 },
  exitNavBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  exitNavText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  routeMetaBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 3,
  },
  metaSubtitle: { fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  metaDest: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  stepsDrawer: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  stepsHeader: { fontSize: 11.5, fontWeight: '800', color: '#475569', textTransform: 'uppercase', marginBottom: 6 },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  stepIcon: { width: 24, textAlign: 'center', fontSize: 16, fontWeight: '800', color: '#065F46' },
  stepInstr: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#0F172A' },
  stepMeters: { fontSize: 12, fontWeight: '800', color: '#059669' },
  arrivalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,23,42,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    zIndex: 50,
  },
  arrivalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 18,
    elevation: 16,
  },
  arrivalIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  arrivalIconText: { fontSize: 32 },
  arrivalTitle: { fontSize: 22, fontWeight: '900', color: '#0F172A' },
  arrivalSub: { fontSize: 13.5, fontWeight: '600', color: '#475569', textAlign: 'center', marginTop: 6, marginBottom: 18 },
  arrivalBtnCol: { width: '100%', gap: 10 },
  arrivalPrimaryBtn: {
    width: '100%',
    backgroundColor: '#059669',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  arrivalPrimaryText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  arrivalSecondaryBtn: {
    width: '100%',
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  arrivalSecondaryText: { color: '#334155', fontSize: 13.5, fontWeight: '700' },
});
