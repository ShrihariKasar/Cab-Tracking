import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../components/AppIcon';
import { checkForAppUpdate } from '../../components/AppUpdateBanner';
import { StatusPill } from '../../components/StatusPill';
import { APP_VERSION_NAME } from '../../config/appVersion';
import { ENV } from '../../config/env';
import { Theme } from '../../config/theme';
import { useAuth } from '../../contexts/AuthContext';
import {
  getPrivacyPreferences,
  loadPrivacyPreferences,
  updatePrivacyPreferences,
  type PrivacyPreferences,
} from '../../services/analyticsGuard';
import { api } from '../../services/api';
import { useResponsive } from '../../utils/responsive';

const CAR_TYPES = ['Sedan', 'SUV', 'Hatchback', '7 Seater'] as const;
type CarType = (typeof CAR_TYPES)[number];

const SEATS_BY_TYPE: Record<CarType, string[]> = {
  Sedan: ['1A', '2A', '2B', '2C'],
  Hatchback: ['1A', '2A', '2B', '2C'],
  SUV: ['1A', '2A', '2B', '2C', '3A', '3B'],
  '7 Seater': ['1A', '2A', '2B', '2C', '3A', '3B'],
};

export const DriverProfileScreen: React.FC = () => {
  const { user, updateUser, logout } = useAuth();
  const insets = useSafeAreaInsets();
  const { horizontalPadding, scaleFont } = useResponsive();
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [homeAddress, setHomeAddress] = useState(user?.homeAddress || '');
  const [officeAddress, setOfficeAddress] = useState(user?.officeAddress || '');
  const [regNumber, setRegNumber] = useState(user?.vehicle?.registrationNumber || '');
  const [carModel, setCarModel] = useState(user?.vehicle?.model || '');
  const [carColour, setCarColour] = useState(user?.vehicle?.colour || '');
  const [carType, setCarType] = useState<CarType>(user?.vehicle?.carType || 'Sedan');
  const [occupiedSeats, setOccupiedSeats] = useState<string[]>(user?.vehicle?.occupiedSeats || []);
  const [savingSeats, setSavingSeats] = useState(false);
  const [saving, setSaving] = useState(false);
  const [privacyPrefs, setPrivacyPrefs] = useState<PrivacyPreferences>(getPrivacyPreferences());

  const loadDriverProfile = async () => {
    if (!user?.id) return;
    try {
      const res = await api.get(`/drivers/${user.id}`);
      const d = res.data?.data;
      if (d && !editingRef.current) {
        setFullName(d.fullName || user.fullName || '');
        setEmail(d.email || '');
        setHomeAddress(d.homeAddress || '');
        setOfficeAddress(d.officeAddress || '');
        if (d.vehicle) {
          setRegNumber(d.vehicle.registrationNumber || '');
          setCarModel(d.vehicle.model || '');
          setCarColour(d.vehicle.colour || '');
          setCarType((d.vehicle.carType as CarType) || 'Sedan');
          if (Array.isArray(d.vehicle.occupiedSeats)) {
            setOccupiedSeats(d.vehicle.occupiedSeats);
          }
        }
      }
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    if (user?.id) {
      loadPrivacyPreferences(user.id).then(setPrivacyPrefs);
      loadDriverProfile();
    }
  }, [user?.id]);

  const togglePrivacy = async (key: keyof PrivacyPreferences, value: boolean) => {
    const next = { ...privacyPrefs, [key]: value };
    setPrivacyPrefs(next);
    if (user?.id) {
      await updatePrivacyPreferences(user.id, next);
    }
  };

  const handleExportData = async () => {
    try {
      const res = await api.get('/compliance/my-data');
      const ridesCount = res.data?.data?.recentRides?.length ?? 0;
      Alert.alert(
        'Personal Data Exported',
        `Profile, consent records, and ${ridesCount} recent ride(s) retrieved from server.`
      );
    } catch (err: any) {
      Alert.alert('Export Failed', err?.response?.data?.message || 'Unable to export data.');
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'This permanently deletes your driver profile, ride history, and location records. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Forever',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete('/compliance/account');
              await logout();
            } catch (err: any) {
              Alert.alert('Delete Failed', err?.response?.data?.message || 'Unable to delete account.');
            }
          },
        },
      ]
    );
  };

  const openLegalDoc = (path: '/privacy-policy' | '/terms-and-conditions') => {
    const base = ENV.API_URL.replace(/\/api\/?$/, '');
    Linking.openURL(`${base}${path}`).catch(() => {});
  };

  const handleWithdrawConsent = () => {
    Alert.alert(
      'Withdraw DPDP Consent',
      'Withdrawing consent will suspend data processing and sign you out. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.post('/compliance/consent/withdraw', {});
              await logout();
            } catch (err: any) {
              Alert.alert('Error', err?.response?.data?.message || 'Unable to withdraw consent.');
            }
          },
        },
      ]
    );
  };

  const activeCarType: CarType = (user?.vehicle?.carType as CarType) || carType || 'Sedan';
  const activeSeats = SEATS_BY_TYPE[activeCarType] || SEATS_BY_TYPE.Sedan;
  const totalSeats = activeSeats.length;
  const validOccupied = occupiedSeats.filter((s) => activeSeats.includes(s));
  const availableSeats = Math.max(0, totalSeats - validOccupied.length);

  const handleToggleSeat = async (seatId: string) => {
    if (!user || savingSeats) return;
    const isTaken = validOccupied.includes(seatId);
    const nextOccupied = isTaken
      ? validOccupied.filter((s) => s !== seatId)
      : [...validOccupied, seatId];
    const prevOccupied = occupiedSeats;
    setOccupiedSeats(nextOccupied);
    setSavingSeats(true);
    try {
      await api.patch(`/drivers/${user.id}`, { occupiedSeats: nextOccupied });
      if (user.vehicle) {
        updateUser({
          ...user,
          vehicle: {
            ...user.vehicle,
            carType: activeCarType,
            totalSeats,
            occupiedSeats: nextOccupied,
          },
        });
      }
    } catch (err: any) {
      setOccupiedSeats(prevOccupied);
      Alert.alert('Seat Update Failed', err?.response?.data?.message || 'Unable to update seat status.');
    } finally {
      setSavingSeats(false);
    }
  };

  const handleSave = async () => {
    if (!user || !fullName.trim()) return;
    setSaving(true);
    try {
      const hasVehicle = regNumber.trim() && carModel.trim() && carColour.trim();
      const targetSeats = SEATS_BY_TYPE[carType] || SEATS_BY_TYPE.Sedan;
      const filteredOccupied = occupiedSeats.filter((s) => targetSeats.includes(s));
      await api.patch(`/drivers/${user.id}`, {
        fullName: fullName.trim(),
        email: email.trim() || null,
        homeAddress: homeAddress.trim() || null,
        officeAddress: officeAddress.trim() || null,
        ...(hasVehicle
          ? {
              vehicle: {
                registrationNumber: regNumber.trim(),
                model: carModel.trim(),
                colour: carColour.trim(),
                carType,
                totalSeats: targetSeats.length,
                occupiedSeats: filteredOccupied,
              },
            }
          : {}),
      });
      setOccupiedSeats(filteredOccupied);
      updateUser({
        ...user,
        fullName: fullName.trim(),
        email: email.trim() || null,
        homeAddress: homeAddress.trim() || null,
        officeAddress: officeAddress.trim() || null,
        vehicle: hasVehicle
          ? {
              id: user.vehicle?.id || 'updated',
              registrationNumber: regNumber.trim(),
              model: carModel.trim(),
              colour: carColour.trim(),
              carType,
              totalSeats: targetSeats.length,
              occupiedSeats: filteredOccupied,
            }
          : user.vehicle,
      });
      setEditing(false);
      Alert.alert('Profile Updated', 'Your profile and vehicle details have been updated.');
    } catch (err: any) {
      Alert.alert('Update Failed', err?.response?.data?.message || 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.content,
        { paddingHorizontal: horizontalPadding, paddingTop: Math.max(insets.top, 18) },
      ]}
    >
      <View style={styles.heroCard}>
        {user?.photoUrl ? (
          <Image source={{ uri: user.photoUrl }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarPlaceholder}>
            <Text style={styles.initials}>{(user?.fullName || 'DR').slice(0, 2).toUpperCase()}</Text>
          </View>
        )}
        <Text style={[styles.name, { fontSize: scaleFont(22) }]}>{user?.fullName}</Text>
        <Text style={styles.phone}>{user?.mobileNumber}</Text>
        <StatusPill
          icon="check-circle"
          label={`Verified • ${user?.accountStatus || 'ACTIVE'}`}
          tone="success"
        />
      </View>

      <View style={[styles.card, Theme.shadow.card]}>
        <View style={styles.cardHeader}>
          <AppIcon name="car" size={18} color={Theme.colors.text} />
          <Text style={styles.sectionTitle}>Assigned Vehicle</Text>
        </View>
        <InfoRow label="Registration" value={user?.vehicle?.registrationNumber || 'Not Assigned'} />
        <View style={styles.divider} />
        <InfoRow label="Car Type" value={activeCarType} />
        <View style={styles.divider} />
        <InfoRow label="Model" value={user?.vehicle?.model || '-'} />
        <View style={styles.divider} />
        <InfoRow label="Colour" value={user?.vehicle?.colour || '-'} />
        <View style={styles.divider} />
        <InfoRow label="Seats Available" value={`${availableSeats} / ${totalSeats} available`} />
      </View>

      <View style={[styles.card, Theme.shadow.card]}>
        <View style={[styles.cardHeader, { justifyContent: 'space-between' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppIcon name="users" size={18} color={Theme.colors.text} />
            <Text style={styles.sectionTitle}>Seat Availability Map</Text>
          </View>
          <View style={styles.seatBadge}>
            <Text style={styles.seatBadgeText}>{availableSeats}/{totalSeats} Free</Text>
          </View>
        </View>
        <Text style={styles.seatHint}>Tap any seat to mark it Taken or Available</Text>
        <View style={styles.cabinBox}>
          <View style={styles.seatRow}>
            {(['1A'] as string[]).map((seatId) => {
              const taken = validOccupied.includes(seatId);
              return (
                <TouchableOpacity
                  key={seatId}
                  onPress={() => handleToggleSeat(seatId)}
                  disabled={savingSeats}
                  style={[styles.seatPill, taken ? styles.seatPillTaken : styles.seatPillOpen]}
                >
                  <Text style={[styles.seatCode, taken ? styles.seatTextTaken : styles.seatTextOpen]}>{seatId}</Text>
                  <Text style={[styles.seatState, taken ? styles.seatTextTaken : styles.seatStateOpen]}>
                    {taken ? 'Taken' : 'Open'}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <View style={styles.driverSeatPill}>
              <Text style={styles.driverSeatText}>Driver</Text>
            </View>
          </View>
          <View style={styles.seatRow}>
            {['2A', '2B', '2C'].map((seatId) => {
              const taken = validOccupied.includes(seatId);
              return (
                <TouchableOpacity
                  key={seatId}
                  onPress={() => handleToggleSeat(seatId)}
                  disabled={savingSeats}
                  style={[styles.seatPill, taken ? styles.seatPillTaken : styles.seatPillOpen]}
                >
                  <Text style={[styles.seatCode, taken ? styles.seatTextTaken : styles.seatTextOpen]}>{seatId}</Text>
                  <Text style={[styles.seatState, taken ? styles.seatTextTaken : styles.seatStateOpen]}>
                    {taken ? 'Taken' : 'Open'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {activeSeats.includes('3A') ? (
            <View style={styles.seatRow}>
              {['3A', '3B'].map((seatId) => {
                const taken = validOccupied.includes(seatId);
                return (
                  <TouchableOpacity
                    key={seatId}
                    onPress={() => handleToggleSeat(seatId)}
                    disabled={savingSeats}
                    style={[styles.seatPill, taken ? styles.seatPillTaken : styles.seatPillOpen]}
                  >
                    <Text style={[styles.seatCode, taken ? styles.seatTextTaken : styles.seatTextOpen]}>{seatId}</Text>
                    <Text style={[styles.seatState, taken ? styles.seatTextTaken : styles.seatStateOpen]}>
                      {taken ? 'Taken' : 'Open'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
        </View>
        <View style={styles.seatLegendRow}>
          <View style={styles.seatLegendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#FFFFFF', borderColor: Theme.colors.border }]} />
            <Text style={styles.seatHint}>Available</Text>
          </View>
          <View style={styles.seatLegendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#5B21B6', borderColor: '#5B21B6' }]} />
            <Text style={styles.seatHint}>Taken</Text>
          </View>
        </View>
      </View>

      <View style={[styles.card, Theme.shadow.card]}>
        <View style={styles.cardHeader}>
          <AppIcon name="settings" size={18} color={Theme.colors.text} />
          <Text style={styles.sectionTitle}>Profile Settings</Text>
        </View>
        {editing ? (
          <>
            <TextInput value={fullName} onChangeText={setFullName} placeholder="Full Name" style={styles.input} />
            <TextInput value={email} onChangeText={setEmail} placeholder="Email (optional)" keyboardType="email-address" autoCapitalize="none" style={styles.input} />
            <TextInput value={homeAddress} onChangeText={setHomeAddress} placeholder="Home Address" style={styles.input} />
            <TextInput value={officeAddress} onChangeText={setOfficeAddress} placeholder="Office Address" style={styles.input} />
            <View style={styles.carTypeRow}>
              {CAR_TYPES.map((typeOption) => {
                const selected = carType === typeOption;
                return (
                  <TouchableOpacity
                    key={typeOption}
                    onPress={() => setCarType(typeOption)}
                    style={[styles.carTypeChip, selected ? styles.carTypeChipActive : null]}
                  >
                    <Text style={[styles.carTypeChipText, selected ? styles.carTypeChipTextActive : null]}>
                      {typeOption}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              value={regNumber}
              onChangeText={setRegNumber}
              placeholder="Vehicle Registration (e.g. MH-12-AB-1234)"
              style={styles.input}
            />
            <TextInput value={carModel} onChangeText={setCarModel} placeholder="Vehicle Model (e.g. Swift Dzire)" style={styles.input} />
            <TextInput value={carColour} onChangeText={setCarColour} placeholder="Vehicle Colour (e.g. White)" style={styles.input} />
            <View style={styles.actionRow}>
              <TouchableOpacity onPress={handleSave} disabled={saving} style={[styles.blackBtn, styles.actionBtn]}>
                <Text style={styles.blackBtnText}>{saving ? 'Saving...' : 'Save Changes'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setEditing(false)}
                style={[styles.secondaryBtn, styles.actionBtn]}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <TouchableOpacity onPress={() => setEditing(true)} style={styles.blackBtn}>
            <Text style={styles.blackBtnText}>Edit Profile &amp; Vehicle</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={[styles.card, Theme.shadow.card]}>
        <View style={styles.cardHeader}>
          <AppIcon name="shield" size={18} color={Theme.colors.text} />
          <Text style={styles.sectionTitle}>Privacy &amp; Consent</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Non-Essential Analytics</Text>
          <TouchableOpacity
            onPress={() => togglePrivacy('analyticsConsent', !privacyPrefs.analyticsConsent)}
            style={privacyPrefs.analyticsConsent ? styles.toggleOn : styles.toggleOff}
          >
            <Text style={privacyPrefs.analyticsConsent ? styles.toggleTextOn : styles.toggleTextOff}>
              {privacyPrefs.analyticsConsent ? 'ON' : 'OFF'}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Session Replay</Text>
          <TouchableOpacity
            onPress={() => togglePrivacy('sessionReplayConsent', !privacyPrefs.sessionReplayConsent)}
            style={privacyPrefs.sessionReplayConsent ? styles.toggleOn : styles.toggleOff}
          >
            <Text style={privacyPrefs.sessionReplayConsent ? styles.toggleTextOn : styles.toggleTextOff}>
              {privacyPrefs.sessionReplayConsent ? 'ON' : 'OFF'}
            </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity onPress={handleExportData} style={styles.secondaryBtn}>
          <Text style={styles.secondaryBtnText}>Export My Personal Data</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={handleWithdrawConsent} style={styles.secondaryBtn}>
          <Text style={styles.secondaryBtnText}>Withdraw DPDP Consent</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={handleDeleteAccount} style={styles.secondaryBtn}>
          <Text style={[styles.secondaryBtnText, { color: Theme.colors.error }]}>Delete My Account</Text>
        </TouchableOpacity>
        <View style={styles.actionRow}>
          <TouchableOpacity onPress={() => openLegalDoc('/privacy-policy')} style={[styles.secondaryBtn, styles.actionBtn]}>
            <Text style={styles.secondaryBtnText}>Privacy Policy</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => openLegalDoc('/terms-and-conditions')} style={[styles.secondaryBtn, styles.actionBtn]}>
            <Text style={styles.secondaryBtnText}>Terms</Text>
          </TouchableOpacity>
        </View>
      </View>

      <TouchableOpacity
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
        style={styles.secondaryBtn}
      >
        <Text style={styles.secondaryBtnText}>Check for App Updates (v{APP_VERSION_NAME})</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
        <Text style={styles.logoutText}>Log Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const InfoRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.infoRow}>
    <Text style={styles.infoLabel}>{label}</Text>
    <Text style={styles.infoVal}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.colors.background },
  content: { paddingVertical: 18, gap: 14, flexGrow: 1 },
  heroCard: {
    alignItems: 'center',
    backgroundColor: Theme.colors.surface,
    borderRadius: Theme.radius.card,
    padding: 20,
    gap: 8,
  },
  avatar: { width: 84, height: 84, borderRadius: 42 },
  avatarPlaceholder: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: Theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { color: '#FFFFFF', fontSize: 26, fontWeight: '800' },
  name: { fontWeight: '800', color: Theme.colors.text, textAlign: 'center', marginTop: 4 },
  phone: { fontSize: 14, color: Theme.colors.textSecondary },
  card: {
    width: '100%',
    backgroundColor: Theme.colors.surface,
    borderRadius: Theme.radius.card,
    padding: 16,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: Theme.colors.text },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, paddingVertical: 4 },
  infoLabel: { fontSize: 14, color: Theme.colors.textSecondary },
  infoVal: { fontSize: 14, fontWeight: '700', color: Theme.colors.text, flexShrink: 1 },
  divider: { height: 1, backgroundColor: Theme.colors.border },
  input: {
    width: '100%',
    minHeight: 48,
    backgroundColor: Theme.colors.surfaceMuted,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    color: Theme.colors.text,
  },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actionBtn: { flex: 1, minWidth: 110 },
  blackBtn: {
    minHeight: 48,
    backgroundColor: Theme.colors.primary,
    borderRadius: Theme.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  blackBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    minHeight: 48,
    backgroundColor: Theme.colors.surfaceMuted,
    borderRadius: Theme.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryBtnText: { color: Theme.colors.text, fontWeight: '700', fontSize: 14 },
  toggleOn: {
    backgroundColor: Theme.colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  toggleOff: {
    backgroundColor: Theme.colors.surfaceMuted,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  toggleTextOn: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  toggleTextOff: { color: Theme.colors.textSecondary, fontWeight: '700', fontSize: 12 },
  logoutBtn: {
    width: '100%',
    minHeight: 48,
    backgroundColor: '#FEE2E2',
    borderRadius: Theme.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: { color: Theme.colors.error, fontWeight: '800', fontSize: 15 },
  carTypeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  carTypeChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  carTypeChipActive: { backgroundColor: '#5B21B6', borderColor: '#5B21B6' },
  carTypeChipText: { fontSize: 13, fontWeight: '700', color: Theme.colors.text },
  carTypeChipTextActive: { color: '#FFFFFF' },
  seatBadge: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  seatBadgeText: { fontSize: 12, fontWeight: '800', color: '#4338CA' },
  seatHint: { fontSize: 12, color: Theme.colors.textSecondary },
  cabinBox: {
    backgroundColor: '#F5F3FF',
    borderRadius: 14,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  seatRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  driverSeatPill: {
    minWidth: 74,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverSeatText: { fontSize: 12, fontWeight: '700', color: '#374151' },
  seatPill: {
    minWidth: 74,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  seatPillOpen: { backgroundColor: '#FFFFFF', borderColor: '#D1D5DB' },
  seatPillTaken: { backgroundColor: '#5B21B6', borderColor: '#5B21B6' },
  seatCode: { fontSize: 13, fontWeight: '800' },
  seatState: { fontSize: 11, fontWeight: '600' },
  seatTextOpen: { color: Theme.colors.text },
  seatStateOpen: { color: Theme.colors.textSecondary },
  seatTextTaken: { color: '#FFFFFF' },
  seatLegendRow: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 2 },
  seatLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 4, borderWidth: 1 },
});
