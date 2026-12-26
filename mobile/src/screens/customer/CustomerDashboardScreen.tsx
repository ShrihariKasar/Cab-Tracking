import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Theme } from '../../config/theme';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';

const SEATS_BY_TYPE: Record<string, string[]> = {
  Sedan: ['1A', '2A', '2B', '2C'],
  Hatchback: ['1A', '2A', '2B', '2C'],
  SUV: ['1A', '2A', '2B', '2C', '3A', '3B'],
  '7 Seater': ['1A', '2A', '2B', '2C', '3A', '3B'],
};

export const CustomerDashboardScreen: React.FC = () => {
  const { user, logout } = useAuth();
  const insets = useSafeAreaInsets();
  const [pickup, setPickup] = useState(user?.preferredPickup || '');
  const [drop, setDrop] = useState(user?.preferredDrop || '');
  const [carType, setCarType] = useState(user?.preferredCarType || '');
  const [rides, setRides] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [selectedSeat, setSelectedSeat] = useState<Record<string, string>>({});
  const [switchReason, setSwitchReason] = useState<Record<string, string>>({});
  const [switchTarget, setSwitchTarget] = useState<Record<string, string>>({});

  const loadAll = async () => {
    try {
      const [mRes, bRes] = await Promise.all([
        api.get('/customer/rides/match', { params: { pickup: pickup.trim() || undefined, drop: drop.trim() || undefined, carType: carType || undefined } }),
        api.get('/customer/bookings'),
      ]);
      setRides(mRes.data?.data || []);
      setBookings(bRes.data?.data || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const confirmSeat = async (ride: any) => {
    const seatNumber = selectedSeat[ride.rideId];
    if (!seatNumber) {
      Alert.alert('Select Seat', 'Tap an open seat first.');
      return;
    }
    const stops = ride.stops || [];
    const first = stops[0] || { stopOrder: 1, stopName: ride.pickupAddress || 'Start' };
    const last = stops[stops.length - 1] || { stopOrder: 2, stopName: ride.destinationAddress || 'End' };
    try {
      await api.post('/customer/bookings', {
        rideId: ride.rideId,
        pickupStop: pickup.trim() || first.stopName,
        dropStop: drop.trim() || last.stopName,
        pickupStopOrder: first.stopOrder,
        dropStopOrder: last.stopOrder,
        seatNumber,
      });
      Alert.alert('Seat Confirmed', `Seat ${seatNumber} confirmed!`);
      loadAll();
    } catch (err: any) {
      Alert.alert('Booking Failed', err?.response?.data?.message || 'Unable to confirm seat.');
    }
  };

  const reportDelay = async (bookingId: string, mins: number) => {
    await api.patch(`/customer/bookings/${bookingId}`, {
      action: 'DELAY',
      delayMinutes: mins,
      reason: `Delayed by ${mins} mins`,
    });
    loadAll();
  };

  const markNotComing = async (bookingId: string) => {
    await api.patch(`/customer/bookings/${bookingId}`, { action: 'NOT_COMING' });
    loadAll();
  };

  const sendSwitch = async (booking: any) => {
    const reason = (switchReason[booking.id] || '').trim();
    const seats = SEATS_BY_TYPE[booking.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
    const toSeat = switchTarget[booking.id] || seats.find((s) => s !== booking.seatNumber) || '1A';
    if (reason.length < 3) {
      Alert.alert('Reason Required', 'Please enter a reason for switching seats.');
      return;
    }
    await api.post(`/customer/bookings/${booking.id}/switch-seat`, { toSeat, reason });
    Alert.alert('Request Sent', `Requested switch to ${toSeat}`);
    loadAll();
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, 14) }]}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Hi, {user?.fullName}</Text>
          <Text style={styles.sub}>Find multi-stop rides &amp; manage seats</Text>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.secTitle}>Your Route Preferences</Text>
        <TextInput value={pickup} onChangeText={setPickup} placeholder="Boarding Stop (e.g. Stop 2 / Kharadi)" style={styles.input} />
        <TextInput value={drop} onChangeText={setDrop} placeholder="Drop Stop (e.g. Stop 4 / Wakad)" style={styles.input} />
        <TextInput value={carType} onChangeText={setCarType} placeholder="Car Type (Sedan, SUV, Hatchback, 7 Seater)" style={styles.input} />
        <TouchableOpacity onPress={loadAll} style={styles.blackBtn}>
          <Text style={styles.blackBtnText}>Find Matching Rides</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.secTitle}>Matching Rides ({rides.length})</Text>
      {rides.map((r) => {
        const seats = SEATS_BY_TYPE[r.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
        const occ: string[] = Array.isArray(r.occupiedSeats) ? r.occupiedSeats : [];
        return (
          <View key={r.rideId} style={styles.card}>
            <Text style={styles.rideTitle}>{r.driverName} • {r.carType}</Text>
            <Text style={styles.sub}>{r.vehicleRegistration} • {r.availableSeats?.length ?? 0}/{r.totalSeats} seats free</Text>
            <Text style={styles.stopsText}>
              {(r.stops || []).map((s: any) => `${s.stopOrder}. ${s.stopName}`).join(' → ') || `${r.pickupAddress} → ${r.destinationAddress || ''}`}
            </Text>
            <View style={styles.seatRow}>
              {seats.map((sid) => {
                const taken = occ.includes(sid);
                const sel = selectedSeat[r.rideId] === sid;
                return (
                  <TouchableOpacity
                    key={sid}
                    disabled={taken}
                    onPress={() => setSelectedSeat((prev) => ({ ...prev, [r.rideId]: sid }))}
                    style={[styles.seatPill, taken ? styles.seatTaken : sel ? styles.seatSel : styles.seatOpen]}
                  >
                    <Text style={{ fontWeight: '700', color: taken ? '#71717A' : sel ? '#FFF' : '#111' }}>{sid}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity onPress={() => confirmSeat(r)} style={styles.blackBtn}>
              <Text style={styles.blackBtnText}>Accept Ride &amp; Confirm Seat</Text>
            </TouchableOpacity>
          </View>
        );
      })}

      <Text style={styles.secTitle}>My Active Bookings ({bookings.filter((b) => b.rideStatus !== 'RIDE_ENDED' && b.status !== 'NOT_COMING').length})</Text>
      {bookings
        .filter((b) => b.rideStatus !== 'RIDE_ENDED' && b.status !== 'NOT_COMING')
        .map((b) => (
        <View key={b.id} style={styles.card}>
          <Text style={styles.rideTitle}>Seat {b.seatNumber} • {b.status}</Text>
          <Text style={styles.sub}>{b.pickupStop} → {b.dropStop}</Text>
          {b.bookingOtp && b.status !== 'NOT_COMING' ? (
            <Text style={{ fontSize: 13, fontWeight: '800', color: b.otpVerified ? '#15803D' : '#4338CA' }}>
              {b.otpVerified ? `OTP Verified ✓ (${b.bookingOtp})` : `Boarding OTP: ${b.bookingOtp} (Share with Driver)`}
            </Text>
          ) : null}
          <Text style={styles.stopsText}>
            {(b.stops || []).map((s: any) => `${s.stopOrder}. ${s.stopName} (${new Date(s.etaTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`).join(' → ')}
          </Text>
          {b.status !== 'NOT_COMING' ? (
            <>
              <View style={styles.actionRow}>
                <TouchableOpacity onPress={() => reportDelay(b.id, 10)} style={styles.secBtn}>
                  <Text style={styles.secBtnText}>+10m Delay</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => markNotComing(b.id)} style={styles.dangerBtn}>
                  <Text style={styles.blackBtnText}>Not Coming</Text>
                </TouchableOpacity>
              </View>
              <TextInput
                value={switchTarget[b.id] || ''}
                onChangeText={(v) => setSwitchTarget((p) => ({ ...p, [b.id]: v }))}
                placeholder="Target Seat (e.g. 1A, 2B)"
                style={styles.input}
              />
              <TextInput
                value={switchReason[b.id] || ''}
                onChangeText={(v) => setSwitchReason((p) => ({ ...p, [b.id]: v }))}
                placeholder="Reason to switch seat"
                style={styles.input}
              />
              <TouchableOpacity onPress={() => sendSwitch(b)} style={styles.purpleBtn}>
                <Text style={styles.blackBtnText}>Request Seat Switch</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.colors.background },
  content: { padding: 16, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: Theme.colors.text },
  sub: { fontSize: 12, color: Theme.colors.textSecondary },
  secTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  card: { backgroundColor: Theme.colors.surface, borderRadius: 14, padding: 14, gap: 8 },
  input: { minHeight: 44, backgroundColor: Theme.colors.surfaceMuted, borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: Theme.colors.text },
  blackBtn: { minHeight: 44, backgroundColor: Theme.colors.primary, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  purpleBtn: { minHeight: 42, backgroundColor: '#5B21B6', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  secBtn: { flex: 1, minHeight: 40, backgroundColor: Theme.colors.surfaceMuted, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dangerBtn: { flex: 1, minHeight: 40, backgroundColor: '#DC2626', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  blackBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  secBtnText: { color: Theme.colors.text, fontWeight: '700', fontSize: 13 },
  logoutBtn: { backgroundColor: '#FEE2E2', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  logoutText: { color: Theme.colors.error, fontWeight: '700', fontSize: 12 },
  rideTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  stopsText: { fontSize: 12, color: '#374151' },
  seatRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  seatPill: { minWidth: 54, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, alignItems: 'center', borderWidth: 1 },
  seatOpen: { backgroundColor: '#FFF', borderColor: '#D1D5DB' },
  seatSel: { backgroundColor: '#16A34A', borderColor: '#16A34A' },
  seatTaken: { backgroundColor: '#E4E4E7', borderColor: '#E4E4E7' },
  actionRow: { flexDirection: 'row', gap: 8 },
});
