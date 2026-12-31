import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../components/AppIcon';
import { Theme } from '../../config/theme';
import { api } from '../../services/api';

type HistFilter = 'ALL' | 'COMPLETED' | 'ASSIGNED' | 'IN_PROGRESS' | 'PENDING' | 'CANCELLED' | 'NOT_COMING';

const FILTERS: HistFilter[] = ['ALL', 'COMPLETED', 'ASSIGNED', 'IN_PROGRESS', 'PENDING', 'CANCELLED', 'NOT_COMING'];

function needsNightGuard(gender?: string | null, timeRef?: string | null): boolean {
  if ((gender || '').trim().toLowerCase() !== 'female') return false;
  let hour: number | null = null;
  if (timeRef) {
    const d = new Date(timeRef);
    const hm = String(timeRef).match(/(?:T|\s|^)(\d{2}):(\d{2})/);
    if (!Number.isNaN(d.getTime())) hour = d.getHours();
    else if (hm) hour = Number(hm[1]);
  }
  if (hour === null || Number.isNaN(hour)) return false;
  return hour >= 19 || hour < 7;
}

function fmtDate(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function badgePalette(status: string): { bg: string; fg: string } {
  const s = (status || '').toUpperCase();
  if (['ASSIGNED', 'COMPLETED'].includes(s)) return { bg: 'rgba(16,185,129,0.16)', fg: '#059669' };
  if (s === 'IN_PROGRESS') return { bg: 'rgba(59,130,246,0.16)', fg: '#2563EB' };
  if (['PENDING', 'SCHEDULED'].includes(s)) return { bg: 'rgba(245,158,11,0.16)', fg: '#D97706' };
  if (['CANCELLED', 'NOT_COMING'].includes(s)) return { bg: 'rgba(239,68,68,0.16)', fg: '#DC2626' };
  return { bg: Theme.colors.surfaceMuted, fg: Theme.colors.textSecondary };
}

export const DriverHistoryScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<any[]>([]);
  const [filter, setFilter] = useState<HistFilter>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.get('/dispatch/requests');
      const data = res.data?.data || {};
      if (data && !Array.isArray(data)) {
        const active = Array.isArray(data.requests) ? data.requests : [];
        const past = Array.isArray(data.history) ? data.history : [];
        const map = new Map<string, any>();
        [...active, ...past].forEach((r: any) => {
          if (r?.id) map.set(r.id, r);
        });
        setRows(Array.from(map.values()));
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    loadHistory();
    const id = setInterval(loadHistory, 10000);
    return () => clearInterval(id);
  }, [loadHistory]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadHistory();
    setRefreshing(false);
  };

  const filtered = useMemo(() => {
    if (filter === 'ALL') return rows;
    return rows.filter((r) => (r.status || '').toUpperCase() === filter);
  }, [rows, filter]);

  return (
    <View style={styles.screen}>
      <View style={[styles.darkHeader, { paddingTop: Math.max(insets.top, 12) }]}>
        <View style={styles.headerLeft}>
          <View style={styles.fpMark}>
            <Text style={styles.fpMarkText}>FP</Text>
          </View>
          <Text style={styles.headerTitle}>Trip History</Text>
        </View>
        <Text style={styles.headerCount}>{rows.length} total</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Theme.colors.accent} />}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {FILTERS.map((f) => {
            const cnt = f === 'ALL' ? rows.length : rows.filter((r) => (r.status || '').toUpperCase() === f).length;
            const active = filter === f;
            return (
              <TouchableOpacity
                key={f}
                onPress={() => setFilter(f)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f === 'NOT_COMING' ? 'NO SHOW' : f.replace('_', ' ')} ({cnt})
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {filtered.length === 0 ? (
          <View style={[styles.emptyBox, Theme.shadow.card]}>
            <AppIcon name="history" size={28} color={Theme.colors.textMuted} />
            <Text style={styles.emptyTitle}>No trips in this category</Text>
            <Text style={styles.emptySub}>Pull down to refresh your latest trip log.</Text>
          </View>
        ) : (
          filtered.map((r) => {
            const pal = badgePalette(r.status);
            const showGuard = needsNightGuard(r.customerGender, r.scheduledAt || r.updatedAt);
            return (
              <View key={r.id} style={[styles.card, Theme.shadow.card]}>
                <View style={styles.topRow}>
                  <View style={styles.nameWrap}>
                    <Text style={styles.name} numberOfLines={1}>{r.customerName || 'Passenger'}</Text>
                    <Text style={styles.dateText}>
                      {fmtDate(r.scheduledAt || r.updatedAt)} · Seat {(r.assignedSeats || []).join(', ') || r.seatsRequested || 1}
                    </Text>
                  </View>
                  <View style={styles.badgeGroup}>
                    {showGuard && (
                      <View style={styles.guardBadge}>
                        <AppIcon name="shield" size={11} color="#7C3AED" />
                        <Text style={styles.guardText}>Guard</Text>
                      </View>
                    )}
                    <View style={[styles.badge, { backgroundColor: pal.bg }]}>
                      <Text style={[styles.badgeText, { color: pal.fg }]}>
                        {r.status === 'NOT_COMING' ? 'NO SHOW' : (r.status || '—').replace('_', ' ')}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.routeBox}>
                  <View style={styles.routeLine}>
                    <View style={styles.dotA} />
                    <Text style={styles.addr} numberOfLines={1}>{r.pickupAddress || '—'}</Text>
                  </View>
                  <View style={styles.routeLine}>
                    <View style={styles.dotB} />
                    <Text style={styles.addr} numberOfLines={1}>{r.dropAddress || '—'}</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  darkHeader: {
    backgroundColor: Theme.colors.darkHeader,
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fpMark: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fpMarkText: { color: '#052E16', fontSize: 12, fontWeight: '900' },
  headerTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  headerCount: { color: '#94A3B8', fontSize: 12, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { padding: 14, gap: 12, paddingBottom: 24 },
  filterRow: { gap: 8, paddingBottom: 2 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  filterPillActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  filterText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textSecondary },
  filterTextActive: { color: '#FFFFFF' },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  emptySub: { fontSize: 12, color: Theme.colors.textMuted },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  nameWrap: { flex: 1 },
  name: { fontSize: 14, fontWeight: '800', color: Theme.colors.text },
  dateText: { fontSize: 11, color: Theme.colors.textMuted, fontWeight: '600', marginTop: 2 },
  badgeGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10, fontWeight: '800' },
  guardBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(124,58,237,0.12)',
  },
  guardText: { fontSize: 10, fontWeight: '800', color: '#7C3AED' },
  routeBox: {
    backgroundColor: Theme.colors.background,
    borderRadius: 12,
    padding: 10,
    gap: 6,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  routeLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dotA: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' },
  dotB: { width: 8, height: 8, borderRadius: 2, backgroundColor: '#0F172A' },
  addr: { fontSize: 12, fontWeight: '700', color: Theme.colors.text, flex: 1 },
});
