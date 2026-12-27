import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppIcon } from './AppIcon';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { Theme } from '../config/theme';
import { api } from '../services/api';

export interface AppVersionInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  notes?: string;
  hasUpdate: boolean;
}

export async function checkForAppUpdate(): Promise<AppVersionInfo> {
  const res = await api.get('/app/version');
  const d = res.data?.data || {};
  const versionCode = Number(d.versionCode || 0);
  const versionName = String(d.versionName || '');
  const apkUrl = String(d.apkUrl || '');
  return {
    versionCode,
    versionName,
    apkUrl,
    notes: d.notes ? String(d.notes) : '',
    hasUpdate: versionCode > APP_VERSION_CODE && Boolean(apkUrl),
  };
}

export const AppUpdateBanner: React.FC = () => {
  const [info, setInfo] = useState<AppVersionInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const check = useCallback(async () => {
    try {
      const next = await checkForAppUpdate();
      if (next.hasUpdate) setInfo(next);
    } catch {
      // silent background check
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  if (!info || !info.hasUpdate || dismissed) return null;

  return (
    <View style={styles.bar}>
      <View style={styles.left}>
        <View style={styles.iconCircle}>
          <AppIcon name="bell" size={14} color="#052E16" />
        </View>
        <View style={styles.textWrap}>
          <Text style={styles.title} numberOfLines={1}>
            Update v{info.versionName} available
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            Tap Update to install in-place (current v{APP_VERSION_NAME})
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => Linking.openURL(info.apkUrl).catch(() => {})}
          style={styles.updateBtn}
        >
          <Text style={styles.updateText}>Update</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setDismissed(true)}
          accessibilityLabel="Dismiss update banner"
          style={styles.closeBtn}
        >
          <AppIcon name="x" size={14} color="#CBD5E1" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(16,185,129,0.4)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  iconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: { flex: 1 },
  title: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  sub: { color: '#94A3B8', fontSize: 10.5, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  updateBtn: {
    backgroundColor: '#10B981',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  updateText: { color: '#052E16', fontSize: 11.5, fontWeight: '800' },
  closeBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
