import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Battery,
  Bell,
  Calendar,
  Car,
  CheckCircle,
  ChevronRight,
  Clock,
  Crosshair,
  Eye,
  EyeOff,
  History,
  Home,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Navigation,
  Phone,
  PhoneOff,
  Search,
  Settings,
  ShieldCheck,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react-native';

export type IconName =
  | 'home'
  | 'user'
  | 'users'
  | 'car'
  | 'location'
  | 'mic'
  | 'mic-off'
  | 'navigation'
  | 'phone'
  | 'phone-off'
  | 'bell'
  | 'settings'
  | 'wifi'
  | 'wifi-off'
  | 'battery'
  | 'check-circle'
  | 'clock'
  | 'search'
  | 'arrow-left'
  | 'crosshair'
  | 'chevron-right'
  | 'shield'
  | 'alert'
  | 'alert-triangle'
  | 'calendar'
  | 'eye'
  | 'eye-off'
  | 'history'
  | 'logout'
  | 'x';

const ICON_MAP = {
  home: Home,
  user: User,
  users: Users,
  car: Car,
  location: MapPin,
  mic: Mic,
  'mic-off': MicOff,
  navigation: Navigation,
  phone: Phone,
  'phone-off': PhoneOff,
  bell: Bell,
  settings: Settings,
  wifi: Wifi,
  'wifi-off': WifiOff,
  battery: Battery,
  'check-circle': CheckCircle,
  clock: Clock,
  search: Search,
  'arrow-left': ArrowLeft,
  crosshair: Crosshair,
  'chevron-right': ChevronRight,
  shield: ShieldCheck,
  alert: AlertCircle,
  'alert-triangle': AlertTriangle,
  calendar: Calendar,
  eye: Eye,
  'eye-off': EyeOff,
  history: History,
  logout: LogOut,
  x: X,
};

export const AppIcon: React.FC<{ name: IconName; size?: number; color?: string; strokeWidth?: number }> = ({
  name,
  size = 20,
  color = '#111111',
  strokeWidth = 2,
}) => {
  const IconComp = ICON_MAP[name];
  return <IconComp size={size} color={color} strokeWidth={strokeWidth} />;
};
