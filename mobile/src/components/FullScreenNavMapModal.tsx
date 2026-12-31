import React, { useEffect, useMemo, useState } from 'react';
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
import {
  fetchNavigationRoute,
  formatDistanceMeters,
  formatEtaClockTime,
  haversineMeters,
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
}) => {
  const insets = useSafeAreaInsets();
  const [navRoute, setNavRoute] = useState<NavigationRoute | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [showAllSteps, setShowAllSteps] = useState(false);

  const routeOrigin = useMemo<LatLngPoint>(() => {
    if (active) return vehicleCoord;
    return startCoord || vehicleCoord;
  }, [active, vehicleCoord, startCoord]);

  const routeTarget = useMemo<LatLngPoint | null>(() => {
    return destCoord || startCoord || null;
  }, [destCoord, startCoord]);

  const loadRoute = async (force = false) => {
    if (!routeTarget) {
      setNavRoute(null);
      return;
    }
    const dist = haversineMeters(routeOrigin, routeTarget);
    if (dist < 20) {
      setNavRoute({
        provider: 'arrived',
        coordinates: [routeOrigin, routeTarget],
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
      const res = await fetchNavigationRoute([routeOrigin, routeTarget], force);
      setNavRoute(res);
    } finally {
      setLoadingRoute(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    loadRoute(false);
    const timer = setInterval(() => loadRoute(true), 25_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visible,
    routeTarget?.latitude,
    routeTarget?.longitude,
    Math.round(routeOrigin.latitude * 1000),
    Math.round(routeOrigin.longitude * 1000),
  ]);

  // Determine active turn step & live distance in meters to next maneuver
  const { currentStep, nextStep, metersToTurn, remainingKm, remainingMin } = useMemo(() => {
    const steps: NavigationStep[] = navRoute?.steps || [];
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
        remainingKm: navRoute?.totalKm ?? km,
        remainingMin: navRoute?.totalMin ?? mins,
      };
    }

    // Find closest upcoming step to current vehicle GPS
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

    // If vehicle is within 35m of the step start and there's a next step, advance to next turn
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

    // Remaining distance & duration from current step onward
    let remM = 0;
    let remS = 0;
    for (let i = bestIdx; i < steps.length; i++) {
      remM += steps[i].distanceMeters || 0;
      remS += steps[i].durationSeconds || 0;
    }
    const finalKm = remM > 0 ? Number((remM / 1000).toFixed(1)) : navRoute?.totalKm || 0;
    const finalMin = remS > 0 ? Math.max(1, Math.round(remS / 60)) : navRoute?.totalMin || 1;

    return {
      currentStep: cur,
      nextStep: nxt,
      metersToTurn: turnMeters,
      remainingKm: finalKm,
      remainingMin: finalMin,
    };
  }, [navRoute, vehicleCoord, routeTarget, destLabel]);

  const etaClock = formatEtaClockTime(remainingMin);
  const allSteps = navRoute?.steps || [];

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        {/* Full-Screen Interactive Ola Map */}
        <View style={styles.mapFill}>
          <LeafletMap
            vehicleCoord={vehicleCoord}
            startCoord={startCoord}
            destCoord={destCoord}
            routeCoords={navRoute?.coordinates || []}
            active={active}
            offline={offline}
            recenterSignal={recenterSignal}
          />
        </View>

        {/* Top Google Maps-Style Turn-by-Turn Guidance Banner */}
        <View style={[styles.topWrap, { top: Math.max(insets.top, 12) }]}>
          <View style={styles.navBanner}>
            <View style={styles.turnIconBox}>
              <Text style={styles.turnIconText}>{maneuverSymbol(currentStep.maneuver)}</Text>
            </View>
            <View style={styles.turnTextCol}>
              <View style={styles.turnDistRow}>
                <Text style={styles.turnDistText}>{formatDistanceMeters(metersToTurn)}</Text>
                {loadingRoute && <ActivityIndicator size="small" color="#A7F3D0" style={{ marginLeft: 8 }} />}
              </View>
              <Text style={styles.turnInstruction} numberOfLines={2}>
                {currentStep.instruction}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close Full Map">
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {nextStep && (
            <View style={styles.thenPill}>
              <Text style={styles.thenLabel}>Then</Text>
              <Text style={styles.thenIcon}>{maneuverSymbol(nextStep.maneuver)}</Text>
              <Text style={styles.thenText} numberOfLines={1}>
                {nextStep.instruction} ({formatDistanceMeters(nextStep.distanceMeters)})
              </Text>
            </View>
          )}
        </View>

        {/* Floating Right Map Controls */}
        <View style={[styles.rightControls, { bottom: Math.max(insets.bottom, 14) + (showAllSteps ? 275 : 148) }]}>
          <TouchableOpacity style={styles.fabBtn} onPress={() => setRecenterSignal((n) => n + 1)}>
            <Text style={styles.fabIcon}>◎</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.fabBtn} onPress={() => loadRoute(true)}>
            <Text style={styles.fabIcon}>↻</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.fabBtn, showAllSteps && styles.fabBtnActive]}
            onPress={() => setShowAllSteps((v) => !v)}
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
                <View style={[styles.statusChip, active ? styles.statusChipLive : styles.statusChipPreview]}>
                  <View style={[styles.statusDot, { backgroundColor: active ? '#10B981' : '#3B82F6' }]} />
                  <Text style={[styles.statusChipText, { color: active ? '#047857' : '#1D4ED8' }]}>
                    {active ? 'LIVE' : 'ROUTE'}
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
  turnInstruction: { fontSize: 13.5, fontWeight: '700', color: '#D1FAE5', marginTop: 2 },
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
  fabBtnActive: { backgroundColor: '#0F172A' },
  fabIcon: { fontSize: 20, fontWeight: '800', color: '#0F172A' },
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
});
