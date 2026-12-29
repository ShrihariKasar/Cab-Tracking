import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon, IconName } from '../components/AppIcon';
import { AppUpdateBanner } from '../components/AppUpdateBanner';
import { Theme } from '../config/theme';
import { useAuth } from '../contexts/AuthContext';
import { VRCallProvider } from '../contexts/VRCallContext';
import { LoginScreen } from '../screens/LoginScreen';
import { CustomerDashboardScreen } from '../screens/customer/CustomerDashboardScreen';
import { DriverDashboardScreen } from '../screens/driver/DriverDashboardScreen';
import { DriverHistoryScreen } from '../screens/driver/DriverHistoryScreen';
import { DriverProfileScreen } from '../screens/driver/DriverProfileScreen';

export const AppNavigator: React.FC = () => {
  const { user, loading } = useAuth();
  const insets = useSafeAreaInsets();
  const [driverTab, setDriverTab] = useState<'roster' | 'history' | 'profile'>('roster');

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Theme.colors.primary} />
      </View>
    );
  }

  if (!user) return <LoginScreen />;

  if (user.role === 'CUSTOMER') {
    return (
      <VRCallProvider>
        <SafeAreaView style={styles.safe} edges={['left', 'right']}>
          <AppUpdateBanner />
          <CustomerDashboardScreen />
        </SafeAreaView>
      </VRCallProvider>
    );
  }

  if (user.role === 'DRIVER') {
    return (
      <VRCallProvider>
        <SafeAreaView style={styles.safe} edges={['left', 'right']}>
          <AppUpdateBanner />
          <View style={styles.content}>
            {driverTab === 'roster' ? (
              <DriverDashboardScreen />
            ) : driverTab === 'history' ? (
              <DriverHistoryScreen />
            ) : (
              <DriverProfileScreen />
            )}
          </View>
          <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TabBtn label="Roster" icon="home" active={driverTab === 'roster'} onPress={() => setDriverTab('roster')} />
            <TabBtn label="History" icon="history" active={driverTab === 'history'} onPress={() => setDriverTab('history')} />
            <TabBtn label="Profile" icon="user" active={driverTab === 'profile'} onPress={() => setDriverTab('profile')} />
          </View>
        </SafeAreaView>
      </VRCallProvider>
    );
  }

  return <LoginScreen />;
};

const TabBtn: React.FC<{ label: string; icon: IconName; active: boolean; onPress: () => void }> = ({
  label,
  icon,
  active,
  onPress,
}) => (
  <TouchableOpacity
    activeOpacity={0.8}
    onPress={onPress}
    style={[styles.tab, active && styles.tabActive]}
  >
    <AppIcon name={icon} size={19} color={active ? Theme.colors.accentDark : Theme.colors.textMuted} />
    <Text style={[styles.tabLabel, { color: active ? Theme.colors.accentDark : Theme.colors.textMuted }]}>
      {label}
    </Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Theme.colors.background },
  content: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Theme.colors.background },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: Theme.colors.border,
    backgroundColor: Theme.colors.secondary,
    paddingTop: 6,
    paddingHorizontal: 10,
    gap: 8,
    minHeight: 62,
  },
  tab: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 3,
  },
  tabActive: {
    backgroundColor: Theme.colors.accentSoft,
  },
  tabLabel: { fontSize: 11, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
});
