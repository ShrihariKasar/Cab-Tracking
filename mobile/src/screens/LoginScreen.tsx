import React, { useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../components/AppIcon';
import { Theme } from '../config/theme';
import { useAuth } from '../contexts/AuthContext';
import type { UserRole } from '../types';
import { useResponsive } from '../utils/responsive';

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const { scaleFont } = useResponsive();

  const [role, setRole] = useState<Exclude<UserRole, 'ADMIN'>>('DRIVER');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  const handleLogin = async () => {
    if (!mobileNumber.trim() || !password) {
      Alert.alert('Missing Credentials', 'Enter your mobile number and password.');
      return;
    }
    setBusy(true);
    try {
      await login(mobileNumber.trim(), password, role);
    } catch (err: any) {
      if (!err?.response) {
        Alert.alert('Connection Error', 'Unable to reach server. Please check your internet connection.');
      } else if (err.response.status >= 500) {
        Alert.alert('Server Unavailable', 'Server is starting up or unavailable (500). Please retry in a moment.');
      } else {
        Alert.alert('Login Failed', err?.response?.data?.message || 'Invalid mobile number or password.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
        bounces={false}
      >
        {/* Full-bleed Midnight Hero Header */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top + 28, 52) }]}>
          <View style={styles.heroAccentRing} />
          <View style={styles.heroContent}>
            <View style={styles.logoBadge}>
              <Image
                source={require('../assets/playstore-icon-512.png')}
                style={styles.logoMark}
                accessibilityLabel="WAQT Emobility Logo"
              />
            </View>
            <Text style={styles.heroEyebrow}>WAQT RIDE</Text>
            <Text style={[styles.heroTitle, { fontSize: scaleFont(30) }]}>Welcome back</Text>
            <Text style={styles.heroSub}>Smart corporate commute, right on time</Text>
          </View>
        </View>

        {/* Overlapping White Elevated Sheet */}
        <View style={[styles.sheet, Theme.shadow.floating, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}>
          <View style={styles.grabHandle} />

          <View style={styles.roleSwitch}>
            {(['DRIVER', 'CUSTOMER'] as const).map((r) => (
              <TouchableOpacity
                key={r}
                activeOpacity={0.85}
                onPress={() => setRole(r)}
                style={[styles.roleBtn, role === r && styles.roleBtnActive]}
              >
                <AppIcon
                  name={r === 'DRIVER' ? 'car' : 'user'}
                  size={15}
                  color={role === r ? '#FFFFFF' : Theme.colors.textSecondary}
                />
                <Text style={[styles.roleText, role === r && styles.roleTextActive]}>
                  {r === 'DRIVER' ? 'Driver' : 'Employee'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>MOBILE NUMBER</Text>
            <View style={styles.inputRow}>
              <AppIcon name="phone" size={16} color={Theme.colors.textMuted} />
              <TextInput
                value={mobileNumber}
                onChangeText={setMobileNumber}
                placeholder="+91 98230 00001"
                placeholderTextColor={Theme.colors.textMuted}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                style={styles.inputInner}
              />
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>PASSWORD</Text>
            <View style={styles.inputRow}>
              <AppIcon name="shield" size={16} color={Theme.colors.textMuted} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Enter password"
                placeholderTextColor={Theme.colors.textMuted}
                secureTextEntry={!showPassword}
                textContentType="password"
                style={styles.inputInner}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((v) => !v)}
                style={styles.eyeBtn}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              >
                <AppIcon
                  name={showPassword ? 'eye-off' : 'eye'}
                  size={18}
                  color={Theme.colors.textMuted}
                />
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={busy}
            onPress={handleLogin}
            style={[styles.loginBtn, busy && styles.loginBtnDisabled]}
          >
            <Text style={styles.loginBtnText}>
              {busy
                ? 'Signing in...'
                : `Continue as ${role === 'DRIVER' ? 'Driver' : 'Employee'}`}
            </Text>
            {!busy && <AppIcon name="chevron-right" size={18} color="#FFFFFF" />}
          </TouchableOpacity>

          <View style={styles.trustRow}>
            <AppIcon name="check-circle" size={14} color={Theme.colors.accentDark} />
            <Text style={styles.trustText}>Secured with VR Call Privacy &amp; Live Tracking</Text>
          </View>

          <View style={styles.legalRow}>
            <TouchableOpacity onPress={() => setLegalModal('privacy')}>
              <Text style={styles.legalText}>Privacy Policy</Text>
            </TouchableOpacity>
            <Text style={styles.legalDot}>•</Text>
            <TouchableOpacity onPress={() => setLegalModal('terms')}>
              <Text style={styles.legalText}>Terms &amp; Conditions</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {legalModal !== null && (
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={() => setLegalModal(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setLegalModal(null)}
        >
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <View style={styles.modalIconBadge}>
                  <AppIcon
                    name={legalModal === 'privacy' ? 'shield' : 'check-circle'}
                    size={16}
                    color={Theme.colors.accentDark}
                  />
                </View>
                <Text style={styles.modalTitle}>
                  {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setLegalModal(null)}
                style={styles.modalCloseBtn}
                accessibilityLabel="Close"
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyContent}>
              {legalModal === 'privacy' ? (
                <>
                  <Text style={styles.legalHeading}>1. Information We Collect</Text>
                  <Text style={styles.legalPara}>
                    WAQT Ride collects only the account, pickup/drop address, trip schedule, and live GPS location data required to operate corporate employee commute and fleet dispatch services.
                  </Text>

                  <Text style={styles.legalHeading}>2. VR Call &amp; Phone Number Privacy</Text>
                  <Text style={styles.legalPara}>
                    Passenger and driver personal mobile numbers are masked inside ride cards. Communication uses WAQT Ride VR Call routing so personal contact numbers remain private.
                  </Text>

                  <Text style={styles.legalHeading}>3. Live GPS Tracking</Text>
                  <Text style={styles.legalPara}>
                    Driver location is shared only while GPS tracking is active during scheduled or in-progress trips to provide accurate ETAs, stop-wise tracking, and emergency SOS support.
                  </Text>

                  <Text style={styles.legalHeading}>4. Data Security &amp; Access</Text>
                  <Text style={styles.legalPara}>
                    Accounts are managed by your organization administrator with role-based access control and encrypted credentials. Data is never sold to third parties.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.legalHeading}>1. Authorized Corporate Use</Text>
                  <Text style={styles.legalPara}>
                    WAQT Ride accounts are provisioned exclusively by your organization administrator. Keep your login credentials confidential and do not share your account with others.
                  </Text>

                  <Text style={styles.legalHeading}>2. Ride Booking &amp; Cutoff Rules</Text>
                  <Text style={styles.legalPara}>
                    Pickup and drop locations are managed by the Admin team. Same-day bookings close after 6:00 PM IST, and duplicate active requests on the same route and date should be rescheduled instead of rebooked.
                  </Text>

                  <Text style={styles.legalHeading}>3. Attendance &amp; Cancellations</Text>
                  <Text style={styles.legalPara}>
                    Passengers should confirm attendance (I am Coming / No Show) at least 2 hours before pickup. Drivers cannot cancel assigned rides and must complete trips via the app to release seats.
                  </Text>

                  <Text style={styles.legalHeading}>4. Safety &amp; Night-Shift Guard</Text>
                  <Text style={styles.legalPara}>
                    Emergency SOS alerts share live trip details with authorized responders. Night-shift commutes between 7:00 PM and 7:00 AM for female passengers include mandatory guard assignment indicators.
                  </Text>
                </>
              )}
            </ScrollView>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setLegalModal(null)}
              style={styles.modalPrimaryBtn}
            >
              <Text style={styles.modalPrimaryBtnText}>I Understand</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
      )}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Theme.colors.surface },
  scrollContent: { flexGrow: 1, backgroundColor: Theme.colors.surface },
  hero: {
    backgroundColor: Theme.colors.darkHeader,
    paddingHorizontal: 24,
    paddingBottom: 54,
    position: 'relative',
    overflow: 'hidden',
  },
  heroAccentRing: {
    position: 'absolute',
    right: -60,
    top: -50,
    width: 210,
    height: 210,
    borderRadius: 105,
    borderWidth: 28,
    borderColor: 'rgba(16,185,129,0.16)',
  },
  heroContent: {
    alignItems: 'center',
    gap: 6,
  },
  logoBadge: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#EAB308',
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  logoMark: { width: 68, height: 68, borderRadius: 34 },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: Theme.colors.accent,
    letterSpacing: 1.4,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontWeight: '900',
    letterSpacing: -0.6,
    marginTop: 2,
  },
  heroSub: {
    color: '#94A3B8',
    fontSize: 13.5,
    fontWeight: '500',
    textAlign: 'center',
  },
  sheet: {
    flex: 1,
    backgroundColor: Theme.colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -24,
    paddingHorizontal: 22,
    paddingTop: 12,
    gap: 16,
  },
  grabHandle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: Theme.colors.border,
    marginBottom: 4,
  },
  roleSwitch: {
    flexDirection: 'row',
    backgroundColor: Theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  roleBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  roleBtnActive: { backgroundColor: Theme.colors.primary },
  roleText: { fontWeight: '700', color: Theme.colors.textSecondary, fontSize: 14 },
  roleTextActive: { color: '#FFFFFF' },
  fieldGroup: { gap: 6 },
  label: { fontSize: 11, fontWeight: '800', color: Theme.colors.textMuted, letterSpacing: 0.6 },
  inputRow: {
    width: '100%',
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 14,
    paddingLeft: 14,
    paddingRight: 4,
  },
  inputInner: {
    flex: 1,
    minHeight: 48,
    fontSize: 15,
    fontWeight: '600',
    color: Theme.colors.text,
    paddingVertical: 10,
  },
  eyeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginBtn: {
    width: '100%',
    minHeight: 54,
    backgroundColor: Theme.colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 6,
  },
  loginBtnDisabled: { opacity: 0.6 },
  loginBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15.5 },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: Theme.colors.accentSoft,
  },
  trustText: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.accentDark,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
  },
  legalText: { fontSize: 12.5, fontWeight: '600', color: Theme.colors.textMuted },
  legalDot: { fontSize: 12, color: Theme.colors.textMuted },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '82%',
    backgroundColor: Theme.colors.surface,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.border,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  modalIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Theme.colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Theme.colors.text,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontSize: 15,
    fontWeight: '800',
    color: Theme.colors.textSecondary,
  },
  modalBody: {
    marginTop: 12,
    marginBottom: 14,
  },
  modalBodyContent: {
    gap: 8,
    paddingBottom: 6,
  },
  legalHeading: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Theme.colors.text,
    marginTop: 6,
  },
  legalPara: {
    fontSize: 12.8,
    lineHeight: 19,
    color: Theme.colors.textSecondary,
  },
  modalPrimaryBtn: {
    backgroundColor: Theme.colors.primary,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
});
