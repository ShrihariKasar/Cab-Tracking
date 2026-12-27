import React, { useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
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
import { ENV } from '../config/env';
import { Theme } from '../config/theme';
import { useAuth } from '../contexts/AuthContext';
import type { UserRole } from '../types';
import { useResponsive } from '../utils/responsive';

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const { horizontalPadding, scaleFont } = useResponsive();

  const [role, setRole] = useState<Exclude<UserRole, 'ADMIN'>>('DRIVER');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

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
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingTop: Math.max(insets.top, 24),
            paddingBottom: Math.max(insets.bottom, 24),
          },
        ]}
      >
        <View style={styles.inner}>
          <View style={[styles.card, Theme.shadow.floating]}>
            <View style={styles.brandCenter}>
              <View style={styles.logoBadge}>
                <Image
                  source={require('../assets/playstore-icon-512.png')}
                  style={styles.logoMark}
                  accessibilityLabel="FleetPulse Logo"
                />
              </View>
              <Text style={styles.brandName}>FleetPulse</Text>
              <Text style={[styles.title, { fontSize: scaleFont(24) }]}>Welcome back</Text>
              <Text style={[styles.subtitle, { fontSize: scaleFont(13) }]}>
                Sign in to your mobility &amp; commute workspace
              </Text>
            </View>

            <View style={styles.roleSwitch}>
              {(['DRIVER', 'CUSTOMER'] as const).map((r) => (
                <TouchableOpacity
                  key={r}
                  activeOpacity={0.85}
                  onPress={() => setRole(r)}
                  style={[styles.roleBtn, role === r && styles.roleBtnActive]}
                >
                  <Text style={[styles.roleText, role === r && styles.roleTextActive]}>
                    {r === 'DRIVER' ? 'Driver' : 'Customer'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>MOBILE NUMBER</Text>
              <TextInput
                value={mobileNumber}
                onChangeText={setMobileNumber}
                placeholder="+91 98230 00001"
                placeholderTextColor={Theme.colors.textMuted}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                style={styles.input}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>PASSWORD</Text>
              <View style={styles.passwordWrap}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Enter password"
                  placeholderTextColor={Theme.colors.textMuted}
                  secureTextEntry={!showPassword}
                  textContentType="password"
                  style={styles.passwordInput}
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
                  : `Continue as ${role === 'DRIVER' ? 'Driver' : 'Customer'}`}
              </Text>
            </TouchableOpacity>

            <View style={styles.legalRow}>
              <TouchableOpacity
                onPress={() => Linking.openURL(`${ENV.API_URL.replace(/\/api\/?$/, '')}/privacy-policy`).catch(() => {})}
              >
                <Text style={styles.legalText}>Privacy Policy</Text>
              </TouchableOpacity>
              <Text style={styles.legalDot}>•</Text>
              <TouchableOpacity
                onPress={() => Linking.openURL(`${ENV.API_URL.replace(/\/api\/?$/, '')}/terms-and-conditions`).catch(() => {})}
              >
                <Text style={styles.legalText}>Terms &amp; Conditions</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Theme.colors.background },
  scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  inner: { width: '100%', maxWidth: 420 },
  card: {
    width: '100%',
    backgroundColor: Theme.colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 26,
    gap: 14,
  },
  brandCenter: { alignItems: 'center', marginBottom: 6 },
  logoBadge: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Theme.colors.accent,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  logoMark: { width: 50, height: 50, borderRadius: 13 },
  brandName: { fontSize: 13, fontWeight: '800', color: Theme.colors.accentDark, letterSpacing: 0.6, textTransform: 'uppercase' },
  title: { fontWeight: '800', color: Theme.colors.text, letterSpacing: -0.4, marginTop: 4 },
  subtitle: { color: Theme.colors.textMuted, marginTop: 3, textAlign: 'center' },
  roleSwitch: {
    flexDirection: 'row',
    backgroundColor: Theme.colors.border,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  roleBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  roleBtnActive: { backgroundColor: Theme.colors.primary },
  roleText: { fontWeight: '700', color: Theme.colors.textSecondary, textAlign: 'center', fontSize: 14 },
  roleTextActive: { color: Theme.colors.secondary },
  fieldGroup: { gap: 5 },
  label: { fontSize: 11, fontWeight: '700', color: Theme.colors.textMuted, letterSpacing: 0.5 },
  input: {
    width: '100%',
    minHeight: 46,
    backgroundColor: Theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14.5,
    color: Theme.colors.text,
  },
  passwordWrap: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
  },
  passwordInput: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14.5,
    color: Theme.colors.text,
  },
  eyeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginBtn: {
    width: '100%',
    minHeight: 50,
    backgroundColor: Theme.colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  loginBtnDisabled: { opacity: 0.65 },
  loginBtnText: { color: Theme.colors.secondary, fontWeight: '800', fontSize: 14.5, textAlign: 'center' },
  legalRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 4 },
  legalText: { fontSize: 12.5, fontWeight: '600', color: Theme.colors.textMuted },
  legalDot: { fontSize: 12, color: Theme.colors.textMuted },
});
