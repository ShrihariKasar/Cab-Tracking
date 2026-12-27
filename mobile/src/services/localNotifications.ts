import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

let permissionAsked = false;

export async function requestSystemNotificationPermission(): Promise<void> {
  if (permissionAsked) return;
  permissionAsked = true;
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const perm = PermissionsAndroid.PERMISSIONS?.POST_NOTIFICATIONS;
    if (perm) {
      try {
        await PermissionsAndroid.request(perm);
      } catch {
        // ignore
      }
    }
  }
}

export function showSystemNotification(title: string, message: string, id?: string): void {
  try {
    NativeModules?.LocalNotification?.show?.(
      String(title || 'FleetPulse'),
      String(message || ''),
      String(id || Date.now())
    );
  } catch {
    // no-op when native module is unavailable (e.g. Jest / iOS)
  }
}
