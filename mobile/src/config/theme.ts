import { Platform } from 'react-native';

export const Theme = {
  colors: {
    primary: '#0F172A',
    secondary: '#FFFFFF',
    accent: '#10B981',
    accentDark: '#059669',
    accentSoft: 'rgba(16,185,129,0.14)',
    accentText: '#052E16',
    darkHeader: '#090D16',
    background: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceMuted: '#F1F5F9',
    border: '#E2E8F0',
    text: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
    success: '#10B981',
    green: '#10B981',
    warning: '#F59E0B',
    error: '#EF4444',
    red: '#EF4444',
    info: '#3B82F6',
  },
  fonts: {
    sans: Platform.select({ ios: 'System', android: 'sans-serif', default: 'Inter, system-ui, sans-serif' }),
    medium: Platform.select({ ios: 'System', android: 'sans-serif-medium', default: 'Inter, system-ui, sans-serif' }),
  },
  radius: {
    card: 20,
    sheet: 24,
    button: 14,
    pill: 999,
  },
  shadow: {
    floating: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.10,
      shadowRadius: 24,
      elevation: 8,
    },
    card: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 12,
      elevation: 3,
    },
  },
} as const;

export const CLEAN_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#616161' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#dadada' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#d9e7f5' }] },
];

export function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}
