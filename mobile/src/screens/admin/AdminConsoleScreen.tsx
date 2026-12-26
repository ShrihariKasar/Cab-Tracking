import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Theme } from '../../config/theme';
import { api } from '../../services/api';

export const AdminConsoleScreen: React.FC = () => {
  const [drivers, setDrivers] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [switches, setSwitches] = useState<any[]>([]);
  const [section, setSection] = useState<'OVERVIEW' | 'USERS' | 'BOOKINGS' | 'SWITCHES'>('OVERVIEW');

  const loadData = async () => {
    try {
      const [dRes, oRes] = await Promise.all([api.get('/drivers'), api.get('/admin/overview')]);
      setDrivers(dRes.data?.data || []);
      setCustomers(oRes.data?.data?.customers || []);
      setBookings(oRes.data?.data?.bookings || []);
      setSwitches(oRes.data?.data?.switchRequests || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const resolveSwitch = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    await api.patch(`/rides/seat-switch/${id}`, { decision });
    loadData();
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Operations Console</Text>
      <View style={styles.tabs}>
        {(['OVERVIEW', 'USERS', 'BOOKINGS', 'SWITCHES'] as const).map((t) => (
          <TouchableOpacity key={t} onPress={() => setSection(t)} style={[styles.tab, section === t && styles.tabActive]}>
            <Text style={[styles.tabText, section === t && styles.tabTextActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {section === 'OVERVIEW' && (
        <View style={styles.grid}>
          <View style={styles.kpi}><Text style={styles.lbl}>Drivers</Text><Text style={styles.val}>{drivers.length}</Text></View>
          <View style={styles.kpi}><Text style={styles.lbl}>Customers</Text><Text style={styles.val}>{customers.length}</Text></View>
          <View style={styles.kpi}><Text style={styles.lbl}>Bookings</Text><Text style={styles.val}>{bookings.length}</Text></View>
          <View style={styles.kpi}><Text style={styles.lbl}>Seat Switches</Text><Text style={styles.val}>{switches.length}</Text></View>
        </View>
      )}

      {section === 'USERS' &&
        customers.map((c) => (
          <View key={c.id} style={styles.card}>
            <Text style={styles.cardTitle}>{c.fullName}</Text>
            <Text style={styles.sub}>{c.mobileNumber} • Bookings: {c.bookingCount || 0}</Text>
            <Text style={styles.sub}>{c.preferredPickup || '—'} → {c.preferredDrop || '—'}</Text>
          </View>
        ))}

      {section === 'BOOKINGS' &&
        bookings.map((b) => (
          <View key={b.id} style={styles.card}>
            <Text style={styles.cardTitle}>{b.customerName} • Seat {b.seatNumber} ({b.status})</Text>
            <Text style={styles.sub}>{b.pickupStop} → {b.dropStop}</Text>
            <Text style={styles.sub}>Driver: {b.driverName} ({b.vehicleRegistration || ''})</Text>
          </View>
        ))}

      {section === 'SWITCHES' &&
        switches.map((sw) => (
          <View key={sw.id} style={styles.card}>
            <Text style={styles.cardTitle}>{sw.customerName}: {sw.fromSeat} → {sw.toSeat} ({sw.status})</Text>
            <Text style={styles.sub}>Reason: {sw.reason}</Text>
            {sw.status === 'PENDING' && (
              <View style={styles.row}>
                <TouchableOpacity onPress={() => resolveSwitch(sw.id, 'APPROVED')} style={styles.approveBtn}>
                  <Text style={styles.btnText}>Approve</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => resolveSwitch(sw.id, 'REJECTED')} style={styles.rejectBtn}>
                  <Text style={styles.btnText}>Reject</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.colors.background },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', color: Theme.colors.text },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: Theme.colors.surfaceMuted },
  tabActive: { backgroundColor: Theme.colors.primary },
  tabText: { fontSize: 12, fontWeight: '700', color: Theme.colors.text },
  tabTextActive: { color: '#FFF' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { flex: 1, minWidth: 140, backgroundColor: Theme.colors.surface, borderRadius: 12, padding: 14 },
  lbl: { fontSize: 12, color: Theme.colors.textSecondary, fontWeight: '700' },
  val: { fontSize: 22, fontWeight: '800', color: Theme.colors.text, marginTop: 4 },
  card: { backgroundColor: Theme.colors.surface, borderRadius: 12, padding: 14, gap: 4 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: Theme.colors.text },
  sub: { fontSize: 12, color: Theme.colors.textSecondary },
  row: { flexDirection: 'row', gap: 8, marginTop: 6 },
  approveBtn: { flex: 1, backgroundColor: '#16A34A', paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  rejectBtn: { flex: 1, backgroundColor: '#DC2626', paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
});
