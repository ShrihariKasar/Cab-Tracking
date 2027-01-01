import React, { useEffect, useMemo, useRef, useState } from 'react';
import waqtLogo from '../assets/waqt-logo.png';
import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  Calendar,
  CalendarClock,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GripVertical,
  Info,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquareWarning,
  Navigation,
  Plus,
  RotateCcw,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Ticket,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { io, Socket } from 'socket.io-client';
import { LiveFleetMap } from '../components/LiveFleetMap';
import { RouteStopsMap, RouteMapStop } from '../components/RouteStopsMap';
import { VRCallButton } from '../components/VRCallButton';
import { VRVoiceCallHost } from '../components/VRVoiceCallManager';
import { PlaceAutocompleteInput } from '../components/PlaceAutocompleteInput';
import { SearchableSelect } from '../components/SearchableSelect';
import { DateInputDMY } from '../components/DateInputDMY';
import { ConfirmModal } from '../components/ConfirmModal';
import { NotificationBell, EnableWebAlertsBanner } from '../components/NotificationBell';
import { VehicleSvg } from '../components/VehicleSvg';
import { GuardBadge, StatusBadge, calcRouteEst, formatWaqtCode, getCarStatusMeta, needsNightGuard } from '../components/MobilityUI';
import { EmployeeAvatar, GuardAvatar, RidesStatusLegendModal } from '../components/RidesStatusLegendModal';
import { UberTripDetailsModal } from '../components/UberTripDetailsModal';
import { ClubPreviewData, ClubRoutePreviewModal } from '../components/ClubRoutePreviewModal';
import { FixedRouteMapModal } from '../components/FixedRouteMapModal';
import { SkeletonBlock, ThemeToggle, toast, useDebouncedValue } from '../components/AppControls';
import { adminApi } from '../services/api';

type NavKey =
  | 'dashboard'
  | 'dispatch'
  | 'admins'
  | 'map'
  | 'users'
  | 'drivers'
  | 'vehicles'
  | 'explorer'
  | 'scheduled'
  | 'bookings'
  | 'routes'
  | 'routesStops'
  | 'payments'
  | 'earnings'
  | 'reports'
  | 'logs'
  | 'complaints'
  | 'settings';

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<any> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'dispatch', label: 'Ride Requests & Assign', icon: Ticket },
  { key: 'admins', label: 'Admins & Companies', icon: ShieldCheck },
  { key: 'map', label: 'Live Vehicle Tracking', icon: MapPin },
  { key: 'users', label: 'Users', icon: Users },
  { key: 'drivers', label: 'Drivers & Verification', icon: Activity },
  { key: 'vehicles', label: 'Vehicles', icon: Car },
  { key: 'explorer', label: 'Rides', icon: Navigation },
  { key: 'scheduled', label: 'Scheduled Rides', icon: CalendarClock },
  { key: 'routes', label: 'Fixed Routes', icon: MapPin },
  // Hidden for now — uncomment to re-enable in sidebar
  // { key: 'routesStops', label: 'Routes & Stops', icon: Navigation },
  // { key: 'bookings', label: 'Bookings', icon: Ticket },
  { key: 'payments', label: 'Payments', icon: CreditCard },
  { key: 'earnings', label: 'Earnings', icon: Wallet },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'logs', label: 'Logs', icon: ScrollText },
  { key: 'complaints', label: 'Complaints', icon: MessageSquareWarning },
  { key: 'settings', label: 'Settings', icon: Settings },
];

const SEATS_BY_TYPE: Record<string, string[]> = {
  Sedan: ['1A', '2A', '2B', '2C'],
  Hatchback: ['1A', '2A', '2B', '2C'],
  SUV: ['1A', '2A', '2B', '2C', '3A', '3B'],
  '7 Seater': ['1A', '2A', '2B', '2C', '3A', '3B'],
  Bus: Array.from({ length: 15 }, (_, r) => ['A', 'B', 'C', 'D'].map((c) => `${r + 1}${c}`)).flat(),
};

const getVehicleSeats = (carType?: string, totalSeats?: number): string[] => {
  const ct = carType || 'Sedan';
  const base = SEATS_BY_TYPE[ct] || SEATS_BY_TYPE.Sedan;
  if (ct === 'Bus') {
    const cnt = Math.min(60, Math.max(4, Number(totalSeats || 20)));
    return base.slice(0, cnt);
  }
  return base;
};

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—';

export const MonitorConsolePage: React.FC = () => {
  const [token, setToken] = useState<string>(() => localStorage.getItem('fp_admin_token') || '');
  const [adminRole, setAdminRole] = useState<string>(() => localStorage.getItem('fp_admin_role') || 'ADMIN');
  const tokenRole = useMemo(() => {
    if (!token) return adminRole;
    try {
      const p = JSON.parse(atob(token.split('.')[1]));
      return p?.role || adminRole;
    } catch {
      return adminRole;
    }
  }, [token, adminRole]);
  const isMaster = tokenRole === 'MASTER_ADMIN';
  const [activeNav, setActiveNav] = useState<NavKey>(() => {
    const saved = localStorage.getItem('fp_admin_view');
    if (saved === 'verification') return 'drivers';
    if (saved === 'routesStops' || saved === 'bookings') return 'dashboard';
    if (saved) return saved as NavKey;
    return localStorage.getItem('fp_admin_role') === 'MASTER_ADMIN' ? 'admins' : 'explorer';
  });
  const [masterScope, setMasterScope] = useState<string>('ALL');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [socketLive, setSocketLive] = useState(false);
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);
  const [confirmDlg, setConfirmDlg] = useState<{ title: string; description: string; confirmLabel?: string; variant?: 'danger' | 'warning' | 'primary'; onConfirm: () => Promise<void> | void } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [kycRejectModal, setKycRejectModal] = useState<{ id: string; name: string; note: string } | null>(null);
  const [viewRideDetail, setViewRideDetail] = useState<any | null>(null);
  const [showRidesLegend, setShowRidesLegend] = useState(false);
  const [reassignModal, setReassignModal] = useState<{
    fromDriverId: string;
    fromDriverName: string;
    fromVehicleReg: string;
    passengerCount: number;
    seatsNeeded: number;
    requestIds?: string[];
    availableItems?: Array<{ id: string; customerName: string; seatsRequested: number; assignedSeats?: string[]; status?: string }>;
    toDriverId: string;
    reason: string;
    markFailed: boolean;
  } | null>(null);
  const [reassignBusy, setReassignBusy] = useState(false);
  const openReassignDriverModal = (
    fromDriverId: string,
    fromDriverName: string,
    fromVehicleReg: string,
    passengerCount: number,
    seatsNeeded: number,
    requestIds?: string[],
    defaultReason = '',
    itemsList?: Array<{ id: string; customerName: string; seatsRequested: number; assignedSeats?: string[]; status?: string }>
  ) => {
    const candidates = dispatchCars.filter((c) => c.driverId && c.driverId !== fromDriverId);
    const eligible = candidates.find((c) => Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0)) >= seatsNeeded);
    const fallbackDriver = drivers.find((d) => d.id && d.id !== fromDriverId && d.vehicleRegistration);
    const resolvedIds = itemsList && itemsList.length > 0 ? itemsList.map((x) => x.id) : requestIds && requestIds.length > 0 ? requestIds : undefined;
    setReassignModal({
      fromDriverId,
      fromDriverName: fromDriverName || 'Driver',
      fromVehicleReg: fromVehicleReg || '—',
      passengerCount,
      seatsNeeded: Math.max(0, seatsNeeded),
      requestIds: resolvedIds,
      availableItems: itemsList && itemsList.length > 0 ? itemsList : undefined,
      toDriverId: eligible?.driverId || fallbackDriver?.id || '',
      reason: defaultReason,
      markFailed: defaultReason.toLowerCase().includes('breakdown') || defaultReason.toLowerCase().includes('fail'),
    });
  };
  const askConfirm = (title: string, description: string, onConfirm: () => Promise<void> | void, variant: 'danger' | 'warning' | 'primary' = 'danger', confirmLabel = 'Confirm') => {
    setConfirmDlg({ title, description, confirmLabel, variant, onConfirm });
  };

  // Login form
  const [mobile, setMobile] = useState('+15550000001');
  const [password, setPassword] = useState('Admin@1234');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginErr, setLoginErr] = useState('');

  // Data
  const [drivers, setDrivers] = useState<any[]>([]);
  const [rides, setRides] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [switches, setSwitches] = useState<any[]>([]);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [scheduledRides, setScheduledRides] = useState<any[]>([]);
  const [timeSlots, setTimeSlots] = useState<any[]>([]);
  const [slotForm, setSlotForm] = useState({ slotTime: '09:00', label: '', slotType: 'PICKUP' });
  const [slotBusy, setSlotBusy] = useState(false);
  const [reschedReqs, setReschedReqs] = useState<any[]>([]);
  const [schedForm, setSchedForm] = useState({ driverId: '', pickupAddress: '', destinationAddress: '', stopsText: '', scheduledAt: '', notes: '' });
  const [adminReschedId, setAdminReschedId] = useState<string | null>(null);
  const [adminResched, setAdminResched] = useState({ date: new Date().toISOString().slice(0, 10), time: '09:00' });
  const [vehForm, setVehForm] = useState({ registrationNumber: '', model: '', colour: 'White', carType: 'Sedan', fuelType: 'Petrol', totalSeats: 20 });
  const [vehTypeFilter, setVehTypeFilter] = useState<string>('');
  const [reportStartDate, setReportStartDate] = useState<string>('');
  const [reportEndDate, setReportEndDate] = useState<string>('');
  const [notifLogs, setNotifLogs] = useState<any[]>([]);
  const [logSearch, setLogSearch] = useState<string>('');
  const [logKindFilter, setLogKindFilter] = useState<string>('');
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const userImportRef = useRef<HTMLInputElement>(null);
  const driverImportRef = useRef<HTMLInputElement>(null);
  const [importingCsv, setImportingCsv] = useState(false);

  const parseCsvRows = (text: string): Record<string, string>[] => {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];
    const splitLine = (line: string) => {
      const out: string[] = [];
      let cur = '';
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === ',' && !inQ) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    };
    const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    return lines.slice(1).map((line) => {
      const cols = splitLine(line);
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => { row[h] = cols[idx] ?? ''; });
      return row;
    });
  };

  const triggerCsvDownload = (filename: string, rows: any[][]) => {
    const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const computeUniqueRideId = (r: any) => {
    const canGroup = r.status !== 'CANCELLED' && Boolean(r.driverId);
    const datePart = r.startTime ? String(r.startTime).slice(0, 10) : '';
    const gKey = canGroup ? `${r.driverId}__${r.vehicleRegistration || ''}__${r.status}__${datePart}` : `single__${r.id}`;
    const dtStamp = r.startTime ? new Date(r.startTime) : new Date();
    const ymd = Number.isNaN(dtStamp.getTime())
      ? '000000'
      : `${String(dtStamp.getFullYear()).slice(-2)}${String(dtStamp.getMonth() + 1).padStart(2, '0')}${String(dtStamp.getDate()).padStart(2, '0')}`;
    let h = 2166136261;
    for (let i = 0; i < gKey.length; i++) {
      h ^= gKey.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `FP-${ymd}-${(h >>> 0).toString(36).toUpperCase().slice(0, 5).padStart(5, '0')}`;
  };

  const exportUsersCsv = () => {
    const rows = [
      [
        'User ID',
        'Full Name',
        'Mobile Number',
        'Email',
        'Date of Birth',
        'Gender',
        'Home Address',
        'Office Address',
        'Preferred Pickup',
        'Preferred Drop',
        'Preferred Pickup Time',
        'Preferred Drop Time',
        'Preferred Car Type',
        'SOS Emergency Contact',
        'SOS Message',
        'Bookings',
        'Created At',
      ],
      ...customers.map((c) => [
        c.id || '',
        c.fullName || '',
        c.mobileNumber || '',
        c.email || '',
        c.dateOfBirth ? String(c.dateOfBirth).slice(0, 10) : '',
        c.gender || '',
        c.homeAddress || '',
        c.officeAddress || '',
        c.preferredPickup || '',
        c.preferredDrop || '',
        c.preferredTime || '',
        c.preferredDropTime || '',
        c.preferredCarType || 'Sedan',
        c.sosNumber || '',
        c.sosMessage || '',
        c.bookingCount || 0,
        c.createdAt || '',
      ]),
    ];
    triggerCsvDownload('fleetpulse-users.csv', rows);
    toast(`Exported ${customers.length} user(s) with all fields to CSV`);
  };

  const downloadUsersImportFormat = () => {
    const rows = [
      [
        'Full Name',
        'Mobile Number',
        'Email',
        'Gender',
        'Password',
        'Date of Birth',
        'Preferred Pickup',
        'Preferred Drop',
        'Preferred Pickup Time',
        'Preferred Drop Time',
        'Preferred Car Type',
      ],
      [
        'Your Full Name',
        'Your Mobile Number',
        'Your Email (Optional)',
        'Male / Female / Other',
        'Password (Min 6 chars)',
        'YYYY-MM-DD',
        'Your Pickup Location',
        'Your Drop Location',
        'HH:MM',
        'HH:MM',
        'Sedan / Hatchback / SUV / 7 Seater / Bus',
      ],
    ];
    triggerCsvDownload('waqt-ride-users-import-format.csv', rows);
    toast('Downloaded user import CSV format');
  };

  const importUsersCsv = async (file: File) => {
    setImportingCsv(true);
    try {
      const rows = parseCsvRows(await file.text());
      if (rows.length === 0) {
        toast('CSV has no data rows. Export CSV first to see the required columns.', 'error');
        return;
      }
      let ok = 0;
      let skipped = 0;
      for (const r of rows) {
        const fullName = r.fullname || r.name || '';
        const mobileNumber = r.mobilenumber || r.mobile || r.phone || '';
        if (!fullName || !mobileNumber) { skipped++; continue; }
        try {
          await adminApi.post('/auth/register', {
            role: 'CUSTOMER',
            fullName,
            mobileNumber,
            email: r.email || undefined,
            gender: r.gender || undefined,
            password: r.password && r.password.length >= 6 ? r.password : 'Fleet@1234',
            dateOfBirth: r.dateofbirth || r.dob || '1996-04-12',
            acceptedTerms: true,
            preferredPickup: r.preferredpickup || r.pickup || undefined,
            preferredDrop: r.preferreddrop || r.drop || undefined,
            preferredTime: r.preferredpickuptime || r.preferredtime || r.pickuptime || undefined,
            preferredDropTime: r.preferreddroptime || r.droptime || undefined,
            preferredCarType: r.preferredcartype || r.cartype || 'Sedan',
          });
          ok++;
        } catch {
          skipped++;
        }
      }
      toast(`Imported ${ok} user(s)${skipped > 0 ? `, ${skipped} skipped` : ''}`);
      loadAll();
    } finally {
      setImportingCsv(false);
    }
  };

  const exportDriversCsv = () => {
    const docStatus = (d: any, key: string) => {
      const docs = d?.kycDocs && typeof d.kycDocs === 'object' ? d.kycDocs : {};
      return docs[key]?.status || (docs[key]?.url ? 'UPLOADED' : 'NOT_SUBMITTED');
    };
    const rows = [
      [
        'Driver ID',
        'Full Name',
        'Mobile Number',
        'Email',
        'Date of Birth',
        'Home Address',
        'Office Address',
        'License Number',
        'RC Number',
        'Aadhaar Number',
        'PAN Number',
        'KYC Status',
        'KYC Notes',
        'DL Doc Status',
        'Medical Doc Status',
        'PAN Doc Status',
        'Aadhaar Doc Status',
        'RC Doc Status',
        'Insurance Doc Status',
        'Photo Doc Status',
        'Account Status',
        'Availability Status',
        'GPS Enabled',
        'Internet Connected',
        'Vehicle Registration',
        'Vehicle Model',
        'Vehicle Colour',
        'Car Type',
        'Total Seats',
        'Occupied Seats',
        'Last Latitude',
        'Last Longitude',
        'Last GPS Sync',
        'Active Ride ID',
        'Active Ride Status',
        'Created At',
      ],
      ...drivers.map((d) => [
        d.id || '',
        d.fullName || '',
        d.mobileNumber || '',
        d.email || '',
        d.dateOfBirth ? String(d.dateOfBirth).slice(0, 10) : '',
        d.homeAddress || '',
        d.officeAddress || '',
        d.licenseNumber || '',
        d.rcNumber || '',
        d.aadharNumber || '',
        d.panNumber || '',
        d.kycStatus || 'PENDING',
        d.kycNotes || '',
        docStatus(d, 'dl'),
        docStatus(d, 'medical'),
        docStatus(d, 'pan'),
        docStatus(d, 'aadhaar'),
        docStatus(d, 'rc'),
        docStatus(d, 'insurance'),
        docStatus(d, 'photo'),
        d.accountStatus || 'ACTIVE',
        d.availabilityStatus || '',
        d.gpsEnabled ? 'Yes' : 'No',
        d.internetConnected ? 'Yes' : 'No',
        d.vehicleRegistration || '',
        d.vehicleModel || '',
        d.vehicleColour || '',
        d.carType || '',
        d.totalSeats ?? '',
        Array.isArray(d.occupiedSeats) ? d.occupiedSeats.join(', ') : '',
        d.latitude ?? '',
        d.longitude ?? '',
        d.lastSyncedAt || d.capturedAt || '',
        d.activeRideId || '',
        d.rideStatus || '',
        d.createdAt || '',
      ]),
    ];
    triggerCsvDownload('fleetpulse-drivers.csv', rows);
    toast(`Exported ${drivers.length} driver(s) with all fields to CSV`);
  };

  const downloadDriversImportFormat = () => {
    const rows = [
      [
        'Full Name',
        'Mobile Number',
        'Email',
        'Password',
        'Date of Birth',
        'Home Address',
        'Office Address',
      ],
      [
        'Your Full Name',
        'Your Mobile Number',
        'Your Email (Optional)',
        'Password (Min 6 chars)',
        'YYYY-MM-DD',
        'Your Home Address',
        'Your Office Address',
      ],
    ];
    triggerCsvDownload('waqt-ride-drivers-import-format.csv', rows);
    toast('Downloaded driver import CSV format');
  };

  const importDriversCsv = async (file: File) => {
    setImportingCsv(true);
    try {
      const rows = parseCsvRows(await file.text());
      if (rows.length === 0) {
        toast('CSV has no data rows. Export CSV first to see the required columns.', 'error');
        return;
      }
      let ok = 0;
      let skipped = 0;
      for (const r of rows) {
        const fullName = r.fullname || r.name || '';
        const mobileNumber = r.mobilenumber || r.mobile || r.phone || '';
        if (!fullName || !mobileNumber) { skipped++; continue; }
        try {
          const payload: any = {
            fullName,
            mobileNumber,
            password: r.password && r.password.length >= 6 ? r.password : 'Fleet@1234',
            dateOfBirth: r.dateofbirth || r.dob || '1995-01-15',
          };
          if (r.email) payload.email = r.email;
          if (r.homeaddress) payload.homeAddress = r.homeaddress;
          if (r.officeaddress) payload.officeAddress = r.officeaddress;
          await adminApi.post('/drivers', payload);
          ok++;
        } catch {
          skipped++;
        }
      }
      toast(`Imported ${ok} driver(s)${skipped > 0 ? `, ${skipped} skipped` : ''}`);
      loadAll();
    } finally {
      setImportingCsv(false);
    }
  };
  const [fleetVehicles, setFleetVehicles] = useState<any[]>([]);
  const [adminsList, setAdminsList] = useState<any[]>([]);
  const [assignDraft, setAssignDraft] = useState<Record<string, string>>({});
  const [assignSearch, setAssignSearch] = useState<Record<string, string>>({});
  const [assignOpenId, setAssignOpenId] = useState<string | null>(null);
  const [dispatchRequests, setDispatchRequests] = useState<any[]>([]);
  const [cancelledDispatchReqs, setCancelledDispatchReqs] = useState<any[]>([]);
  const [dispatchCars, setDispatchCars] = useState<any[]>([]);
  const [dispatchAssignDraft, setDispatchAssignDraft] = useState<Record<string, string>>({});
  const [clubAssignDraft, setClubAssignDraft] = useState<Record<string, string>>({});
  const [clubRadiusKm, setClubRadiusKm] = useState<number>(3);
  const [manualClubOverrides, setManualClubOverrides] = useState<Record<string, string>>({});
  const [customClubs, setCustomClubs] = useState<Array<{ key: string; label: string }>>([]);
  const [selectedClubReqIds, setSelectedClubReqIds] = useState<string[]>([]);
  const [moveTargetClubKey, setMoveTargetClubKey] = useState<string>('');
  const [draggingReqId, setDraggingReqId] = useState<string | null>(null);
  const [dragOverClubKey, setDragOverClubKey] = useState<string | null>(null);
  const [expandedClubKeys, setExpandedClubKeys] = useState<Record<string, boolean>>({});
  const [clubRoutePreview, setClubRoutePreview] = useState<{ club: ClubPreviewData; initialReqId?: string | null } | null>(null);
  const [fixedRouteMapModal, setFixedRouteMapModal] = useState<any | null>(null);
  const [empMoveModal, setEmpMoveModal] = useState<{
    req: any;
    currentClubKey: string;
    currentClubLabel: string;
    targetClubKey: string;
    targetDriverId: string;
  } | null>(null);
  const [showAdminRideModal, setShowAdminRideModal] = useState(false);
  const [adminRideBusy, setAdminRideBusy] = useState(false);
  const [adminRideForm, setAdminRideForm] = useState({
    customerId: '',
    pickupAddress: '',
    dropAddress: '',
    requestType: 'NOW' as 'NOW' | 'SCHEDULED',
    scheduledDate: new Date().toISOString().slice(0, 10),
    scheduledTime: '09:00',
    seatsRequested: 1,
    driverId: '',
    notes: '',
  });
  const [reqFilter, setReqFilter] = useState<'ALL' | 'PENDING' | 'ASSIGNED' | 'SCHEDULED' | 'COMPLETED'>('ALL');
  const [kycPreview, setKycPreview] = useState<{ name: string; url: string } | null>(null);
  const [verifyDriverId, setVerifyDriverId] = useState<string | null>(null);
  const [showUserModal, setShowUserModal] = useState(false);
  const [showAllBookingsLog, setShowAllBookingsLog] = useState(false);
  const [pwDriver, setPwDriver] = useState<{ id: string; fullName: string } | null>(null);
  const [drvNewPw, setDrvNewPw] = useState('');
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [usrForm, setUsrForm] = useState({ fullName: '', mobileNumber: '', email: '', gender: '', password: '', confirmPassword: '', dateOfBirth: '1996-04-12', preferredPickup: '', preferredDrop: '', preferredTime: '', preferredDropTime: '', preferredCarType: 'Sedan' });
  const [usrErr, setUsrErr] = useState('');
  const [mapFilterTab, setMapFilterTab] = useState<'ALL' | 'LIVE' | 'IDLE'>('ALL');
  const [mapVehicleType, setMapVehicleType] = useState<string>('');
  const [driverDetailTab, setDriverDetailTab] = useState<'OVERVIEW' | 'RIDES' | 'BOOKINGS'>('OVERVIEW');
  const [fixedRoutes, setFixedRoutes] = useState<any[]>([]);
  const [frForm, setFrForm] = useState({ driverId: '', routeName: '', originName: '', destinationName: '', departureTime: '09:00 AM', stopsText: '' });
  const [frStops, setFrStops] = useState<string[]>([]);
  const [frPendingMembers, setFrPendingMembers] = useState<Array<{ customerId: string; stopName: string; seatNumber: string }>>([]);
  const [frMemberPick, setFrMemberPick] = useState({ customerId: '', stopName: '', seatNumber: '1A' });
  const [memberDraft, setMemberDraft] = useState<Record<string, { customerId: string; stopId: string; seatNumber: string }>>({});
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [rsDriverId, setRsDriverId] = useState<string>('');

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const startDateRef = useRef<HTMLInputElement>(null);
  const endDateRef = useRef<HTMLInputElement>(null);
  const [drvSearch, setDrvSearch] = useState('');
  const [usrSearch, setUsrSearch] = useState('');
  const debouncedSearchQ = useDebouncedValue(searchQ, 250);
  const debouncedDrvSearch = useDebouncedValue(drvSearch, 250);
  const debouncedUsrSearch = useDebouncedValue(usrSearch, 250);
  const [initialLoading, setInitialLoading] = useState(true);
  const [seatFare, setSeatFare] = useState<number>(() => Number(localStorage.getItem('fp_seat_fare') || '250'));
  const [platformCfg, setPlatformCfg] = useState<{
    radiusKm: number;
    seatExpirySec: number;
    pricing: Array<{ type: string; baseFare: number; perKm: number; minFare: number; waitMin: number; commission: number; cancelFee: number }>;
  }>(() => {
    const defaults = {
      radiusKm: 2.0,
      seatExpirySec: 180,
      pricing: [
        { type: 'BIKE', baseFare: 20, perKm: 7, minFare: 20, waitMin: 1, commission: 15, cancelFee: 10 },
        { type: 'AUTO', baseFare: 25, perKm: 10, minFare: 25, waitMin: 1.5, commission: 15, cancelFee: 15 },
        { type: 'MINI', baseFare: 30, perKm: 12, minFare: 35, waitMin: 2, commission: 15, cancelFee: 15 },
        { type: 'HATCHBACK', baseFare: 25, perKm: 10, minFare: 30, waitMin: 2, commission: 15, cancelFee: 15 },
        { type: 'SEDAN', baseFare: 35, perKm: 12, minFare: 40, waitMin: 2.5, commission: 15, cancelFee: 20 },
        { type: 'SUV', baseFare: 50, perKm: 15, minFare: 60, waitMin: 3, commission: 15, cancelFee: 20 },
        { type: 'MPV', baseFare: 55, perKm: 16, minFare: 60, waitMin: 3, commission: 15, cancelFee: 20 },
        { type: 'VAN', baseFare: 70, perKm: 18, minFare: 70, waitMin: 3.5, commission: 12, cancelFee: 20 },
      ],
    };
    try {
      const saved = JSON.parse(localStorage.getItem('fp_platform_settings') || 'null');
      return saved && Array.isArray(saved.pricing) ? saved : defaults;
    } catch {
      return defaults;
    }
  });
  const [settingsMsg, setSettingsMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Register Driver Modal
  const [showRegModal, setShowRegModal] = useState(false);
  const [regForm, setRegForm] = useState({
    fullName: '',
    mobileNumber: '',
    email: '',
    password: '',
    confirmPassword: '',
    dateOfBirth: '',
    homeAddress: '',
    officeAddress: '',
  });
  const [regErr, setRegErr] = useState('');
  const [editDriver, setEditDriver] = useState<any | null>(null);
  const [editDrvForm, setEditDrvForm] = useState({
    fullName: '',
    mobileNumber: '',
    email: '',
    homeAddress: '',
    officeAddress: '',
    licenseNumber: '',
    rcNumber: '',
    aadharNumber: '',
    panNumber: '',
  });
  const [editDrvErr, setEditDrvErr] = useState('');

  const loadAll = async () => {
    try {
      const qs = new URLSearchParams();
      if (startDate) qs.set('startDate', `${startDate}T00:00:00.000Z`);
      if (endDate) qs.set('endDate', `${endDate}T23:59:59.999Z`);
      const safeGet = <T,>(url: string, fallback: T) =>
        adminApi.get(url).catch((err: any) => {
          const st = err?.response?.status;
          if (st === 401 || st === 403) throw err;
          return { data: { data: fallback } };
        });
      const [dRes, rRes, oRes, frRes, srRes, vRes, rrRes, dispRes, logRes, slotsRes] = await Promise.all([
        safeGet('/drivers', []),
        safeGet(`/rides/history${qs.toString() ? `?${qs.toString()}` : ''}`, []),
        safeGet('/admin/overview', { customers: [], bookings: [], switchRequests: [], complaints: [], admins: [] }),
        safeGet('/admin/fixed-routes', []),
        safeGet('/scheduled-rides', []),
        safeGet('/admin/vehicles', []),
        safeGet('/customer/reschedule-requests', []),
        safeGet('/dispatch/requests', { requests: [], cancelledRequests: [], cars: [] }),
        safeGet('/notifications?limit=200&includeCleared=1', { items: [] }),
        safeGet('/time-slots', []),
      ]);
      const dList = [...(dRes.data?.data || [])];
      const rList = rRes.data?.data || [];
      const latestRideByDriver: Record<string, number> = {};
      rList.forEach((r: any) => {
        const ts = r.startTime ? new Date(r.startTime).getTime() : 0;
        if (r.driverId && ts > (latestRideByDriver[r.driverId] || 0)) {
          latestRideByDriver[r.driverId] = ts;
        }
      });
      dList.sort((a: any, b: any) => {
        const aLive = a.rideStatus === 'RIDE_STARTED' ? 1 : 0;
        const bLive = b.rideStatus === 'RIDE_STARTED' ? 1 : 0;
        if (aLive !== bLive) return bLive - aLive;
        const aTs = Math.max(latestRideByDriver[a.id] || 0, a.capturedAt ? new Date(a.capturedAt).getTime() : 0);
        const bTs = Math.max(latestRideByDriver[b.id] || 0, b.capturedAt ? new Date(b.capturedAt).getTime() : 0);
        return bTs - aTs;
      });
      setDrivers(dList);
      setRides(rList);
      setCustomers(oRes.data?.data?.customers || []);
      setBookings(oRes.data?.data?.bookings || []);
      setSwitches(oRes.data?.data?.switchRequests || []);
      setComplaints(oRes.data?.data?.complaints || []);
      setScheduledRides(srRes.data?.data || []);
      setTimeSlots(Array.isArray(slotsRes.data?.data) ? slotsRes.data.data : []);
      setReschedReqs(rrRes.data?.data || []);
      setFleetVehicles(vRes.data?.data || []);
      setAdminsList(oRes.data?.data?.admins || []);
      setFixedRoutes(frRes.data?.data || []);
      setDispatchRequests(dispRes.data?.data?.requests || []);
      setCancelledDispatchReqs(dispRes.data?.data?.cancelledRequests || []);
      setDispatchCars(dispRes.data?.data?.cars || []);
      setNotifLogs(Array.isArray(logRes.data?.data?.items) ? logRes.data.data.items : []);
      setSelectedDriverId((prev) => {
        if (prev && dList.some((d: any) => d.id === prev)) return prev;
        const activeDrv = dList.find((d: any) => d.rideStatus === 'RIDE_STARTED');
        if (activeDrv) return activeDrv.id;
        if (rList.length > 0 && rList[0].driverId) return rList[0].driverId;
        const gpsDrv = dList.find((d: any) => d.latitude != null && d.longitude != null);
        return gpsDrv ? gpsDrv.id : dList[0]?.id || null;
      });
    } catch (err: any) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        handleLogout();
      }
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadAll();
    const s = io('/', { auth: { token } });
    setLiveSocket(s);
    s.on('connect', () => setSocketLive(true));
    s.on('disconnect', () => setSocketLive(false));
    s.on('driver:ride:started', () => {
      loadAll();
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    s.on('driver:ride:ended', () => {
      loadAll();
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    s.on('dispatch:updated', () => {
      loadAll();
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    s.on('notification:new', () => {
      window.dispatchEvent(new Event('fp:dispatch-updated'));
    });
    s.on('admin:location:updated', (p: any) => {
      setDrivers((prev) =>
        prev.map((d) => (d.id === p.driverId ? { ...d, latitude: p.latitude, longitude: p.longitude, capturedAt: p.capturedAt } : d))
      );
    });
    return () => {
      setLiveSocket(null);
      s.disconnect();
    };
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    try {
      const res = await adminApi.post('/auth/login', { mobileNumber: mobile.trim(), password, role: 'ADMIN' });
      const tok = res.data?.data?.token;
      const rRole = res.data?.data?.user?.role || 'ADMIN';
      localStorage.setItem('fp_admin_token', tok);
      localStorage.setItem('fp_admin_role', rRole);
      setAdminRole(rRole);
      if (rRole === 'MASTER_ADMIN') {
        setActiveNav('admins');
        localStorage.setItem('fp_admin_view', 'admins');
      } else if (localStorage.getItem('fp_admin_view') === 'admins') {
        setActiveNav('dispatch');
        localStorage.setItem('fp_admin_view', 'dispatch');
      }
      setToken(tok);
    } catch (err: any) {
      const m = err?.response?.data?.message || 'Invalid admin credentials';
      setLoginErr(m);
      toast(m, 'error');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('fp_admin_token');
    localStorage.removeItem('fp_admin_role');
    localStorage.removeItem('fp_admin_view');
    setAdminRole('ADMIN');
    setToken('');
  };

  const switchNav = (key: NavKey) => {
    setActiveNav(key);
    localStorage.setItem('fp_admin_view', key);
    setSidebarOpen(false);
  };

  const combinedRides = useMemo(() => {
    const legacy = rides.map((r) => ({ ...r, _source: 'LEGACY' as const, rawStatus: r.status }));
    const mergedDispatchMap = new Map<string, any>();
    [...dispatchRequests, ...cancelledDispatchReqs].forEach((dr) => {
      if (dr?.id) mergedDispatchMap.set(dr.id, dr);
    });
    const fromDispatch = Array.from(mergedDispatchMap.values())
      .filter((dr) => ['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NOT_COMING'].includes((dr.status || '').toUpperCase()) || dr.attendanceStatus === 'ABSENT_HIDDEN')
      .map((dr) => {
        const st = (dr.status || '').toUpperCase();
        const normStatus =
          st === 'ASSIGNED' || st === 'IN_PROGRESS'
            ? 'RIDE_STARTED'
            : st === 'COMPLETED'
            ? 'RIDE_ENDED'
            : 'CANCELLED';
        return {
          id: dr.id,
          customerId: dr.customerId || '',
          driverId: dr.driverId || '',
          driverName: dr.driverName || 'Unassigned',
          mobileNumber: dr.driverMobile || '',
          driverPhotoUrl: dr.driverPhotoUrl || null,
          driverInternetConnected: dr.driverInternetConnected !== false,
          driverGpsEnabled: Boolean(dr.driverGpsEnabled),
          driverLat: dr.driverLat ?? null,
          driverLng: dr.driverLng ?? null,
          driverLastSyncedAt: dr.driverLastSyncedAt || null,
          driverAccepted: Boolean(dr.driverAccepted),
          driverAcceptedAt: dr.driverAcceptedAt || null,
          wasReassigned: Boolean(dr.wasReassigned),
          customerName: dr.customerName || '',
          customerMobile: dr.customerMobile || '',
          customerGender: dr.customerGender || '',
          pickupLat: dr.pickupLat ?? null,
          pickupLng: dr.pickupLng ?? null,
          dropLat: dr.dropLat ?? null,
          dropLng: dr.dropLng ?? null,
          vehicleRegistration: dr.vehicleRegistration || '',
          vehicleModel: dr.vehicleModel || '',
          carType: dr.carType || 'Sedan',
          totalSeats: dr.totalSeats || 4,
          occupiedSeats: Array.isArray(dr.assignedSeats) ? dr.assignedSeats : [],
          startTime: dr.scheduledAt || dr.createdAt,
          endTime: st === 'COMPLETED' ? dr.actualDropAt || dr.updatedAt || dr.scheduledAt || dr.createdAt : null,
          actualPickupAt: dr.actualPickupAt || null,
          actualArrivedAt: dr.actualArrivedAt || null,
          actualDropAt: dr.actualDropAt || null,
          scheduledPickupTime: dr.scheduledPickupTime || '',
          scheduledDropTime: dr.scheduledDropTime || '',
          pickupAddress: dr.pickupAddress || '',
          destinationAddress: dr.dropAddress || '',
          homeAddress: '',
          officeAddress: '',
          status: normStatus,
          rawStatus: dr.attendanceStatus === 'ABSENT_HIDDEN' ? 'ABSENT_HIDDEN' : st,
          requestType: dr.requestType || 'NOW',
          scheduledAt: dr.scheduledAt || '',
          seatsRequested: dr.seatsRequested || 1,
          boardingOtp: dr.boardingOtp || '',
          otpVerified: Boolean(dr.otpVerified),
          attendanceStatus: dr.attendanceStatus || '',
          notes: dr.notes || '',
          createdAt: dr.createdAt || '',
          updatedAt: dr.updatedAt || '',
          cancelledAt: normStatus === 'CANCELLED' ? (dr.cancelledAt || dr.updatedAt || dr.createdAt) : null,
          cancelReason: normStatus === 'CANCELLED'
            ? (dr.cancelReason || (dr.attendanceStatus === 'ABSENT_HIDDEN'
                ? 'Marked No Show (>2h before trip)'
                : st === 'NOT_COMING'
                  ? 'Marked No Show (<2h notice)'
                  : dr.cancelledByRole
                    ? `Cancelled by ${dr.cancelledByRole === 'CUSTOMER' ? 'Passenger' : dr.cancelledByRole}`
                    : 'Cancelled by Passenger'))
            : '',
          _source: 'DISPATCH' as const,
        };
      });
    return [...legacy, ...fromDispatch].sort(
      (a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime()
    );
  }, [rides, dispatchRequests, cancelledDispatchReqs]);

  const filteredRides = useMemo(() => {
    const terms = debouncedSearchQ.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    return combinedRides.filter((r) => {
      if (stateFilter && r.status !== stateFilter) return false;
      if (vehicleFilter && r.vehicleRegistration !== vehicleFilter) return false;
      if (startDate && r.startTime && String(r.startTime).slice(0, 10) < startDate) return false;
      if (endDate && r.startTime && String(r.startTime).slice(0, 10) > endDate) return false;
      if (terms.length > 0) {
        const hay = [r.driverName, r.customerName, r.mobileNumber, r.vehicleRegistration, formatWaqtCode(r.vehicleRegistration), r.vehicleModel, r.id, r.pickupAddress, r.destinationAddress, r.homeAddress, r.officeAddress]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!terms.some((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [combinedRides, debouncedSearchQ, stateFilter, vehicleFilter, startDate, endDate]);

  const toggleDriverStatus = async (id: string, nextStatus: 'ACTIVE' | 'SUSPENDED') => {
    await adminApi.patch(`/admin/drivers/${id}/status`, { accountStatus: nextStatus });
    toast(`Driver marked ${nextStatus}`);
    loadAll();
  };

  const resolveSwitch = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    await adminApi.patch(`/rides/seat-switch/${id}`, { decision });
    toast(`Seat switch ${decision.toLowerCase()}`);
    loadAll();
  };

  const handleCreateFixedRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    const driverId = frForm.driverId || drivers[0]?.id;
    if (!driverId || !frForm.routeName.trim() || !frForm.originName.trim() || !frForm.destinationName.trim()) return;
    const middleStops = [
      ...frStops.map((x) => x.trim()).filter(Boolean),
      ...frForm.stopsText.split(',').map((x) => x.trim()).filter(Boolean),
    ];
    const res = await adminApi.post('/admin/fixed-routes', {
      driverId,
      routeName: frForm.routeName.trim(),
      originName: frForm.originName.trim(),
      destinationName: frForm.destinationName.trim(),
      departureTime: frForm.departureTime.trim() || undefined,
      stops: middleStops,
    });
    const created = res.data?.data;
    if (created?.id && frPendingMembers.length > 0) {
      const createdStops: any[] = created.stops || [];
      for (const m of frPendingMembers) {
        const matched = createdStops.find((st) => st.stopName === m.stopName) || createdStops[0];
        if (matched?.id) {
          await adminApi.post(`/admin/fixed-routes/${created.id}/members`, {
            customerId: m.customerId,
            stopId: matched.id,
            seatNumber: m.seatNumber,
          }).catch(() => {});
        }
      }
    }
    setFrForm({ driverId: '', routeName: '', originName: '', destinationName: '', departureTime: '09:00 AM', stopsText: '' });
    setFrStops([]);
    setFrPendingMembers([]);
    loadAll();
  };

  const handleAddStopMember = async (route: any) => {
    const draft = memberDraft[route.id] || {};
    const customerId = draft.customerId || customers[0]?.id;
    const stopId = draft.stopId || route.stops?.[0]?.id;
    const seatNumber = draft.seatNumber || '1A';
    if (!customerId || !stopId) return;
    await adminApi.post(`/admin/fixed-routes/${route.id}/members`, { customerId, stopId, seatNumber });
    loadAll();
  };

  const handleRemoveStopMember = (memberId: string) => {
    askConfirm(
      'Remove Route Member',
      'Do you really want to remove this member from the route?',
      async () => {
        await adminApi.delete(`/admin/fixed-routes/members/${memberId}`);
        loadAll();
      },
      'danger',
      'Remove',
    );
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const driverId = schedForm.driverId || drivers[0]?.id;
    if (!driverId || !schedForm.pickupAddress.trim() || !schedForm.destinationAddress.trim() || !schedForm.scheduledAt) return;
    await adminApi.post('/scheduled-rides', {
      driverId,
      pickupAddress: schedForm.pickupAddress.trim(),
      destinationAddress: schedForm.destinationAddress.trim(),
      stops: schedForm.stopsText.split(',').map((x) => x.trim()).filter(Boolean),
      scheduledAt: schedForm.scheduledAt,
      notes: schedForm.notes.trim() || undefined,
    });
    setSchedForm({ driverId: '', pickupAddress: '', destinationAddress: '', stopsText: '', scheduledAt: '', notes: '' });
    loadAll();
  };

  const downloadCsv = () => {
    const headers = [
      'Unique Ride ID',
      'Record ID',
      'Source',
      'Status',
      'Raw Status',
      'Request Type',
      'Driver ID',
      'Driver Name',
      'Driver Mobile',
      'Passenger Name',
      'Passenger Mobile',
      'Vehicle Registration',
      'Vehicle Model',
      'Car Type',
      'Total Seats',
      'Occupied Seats',
      'Free Seats',
      'Seats Requested',
      'Ride Date',
      'Start Time',
      'End Time',
      'Scheduled At',
      'Pickup Address',
      'Drop Address',
      'Boarding OTP',
      'OTP Verified',
      'Attendance Status',
      'Cancel Date',
      'Cancel Time',
      'Cancel Reason',
      'Notes',
      'Created At',
      'Updated At',
    ];
    const rows = filteredRides.map((r) => {
      const occ = Array.isArray(r.occupiedSeats) ? r.occupiedSeats : [];
      const totalS = Number(r.totalSeats || 4);
      const statusLabel = r.status === 'RIDE_STARTED' ? 'Active' : r.status === 'CANCELLED' ? (r.rawStatus === 'NOT_COMING' ? 'No Show' : 'Cancelled') : 'Completed';
      return [
        computeUniqueRideId(r),
        r.id || '',
        r._source || 'LEGACY',
        statusLabel,
        r.rawStatus || r.status || '',
        r.requestType || 'NOW',
        r.driverId || '',
        r.driverName || 'Unassigned',
        r.mobileNumber || '',
        r.customerName || '',
        r.customerMobile || '',
        r.vehicleRegistration || '',
        r.vehicleModel || '',
        r.carType || 'Sedan',
        totalS,
        occ.join(', '),
        Math.max(0, totalS - occ.length),
        r.seatsRequested ?? occ.length ?? 1,
        fmtDate(r.startTime),
        fmtTime(r.startTime),
        r.endTime ? fmtTime(r.endTime) : 'Live',
        r.scheduledAt || '',
        r.pickupAddress || '',
        r.destinationAddress || '',
        r.boardingOtp || '',
        r.otpVerified ? 'Yes' : 'No',
        r.attendanceStatus || '',
        r.cancelledAt ? fmtDate(r.cancelledAt) : '',
        r.cancelledAt ? fmtTime(r.cancelledAt) : '',
        r.cancelReason || '',
        r.notes || '',
        r.createdAt || r.startTime || '',
        r.updatedAt || '',
      ];
    });
    triggerCsvDownload('fleetpulse-rides.csv', [headers, ...rows]);
    toast(`Exported ${filteredRides.length} ride(s) with all fields to CSV`);
  };

  const handleRegisterDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegErr('');
    if (!regForm.fullName.trim() || !regForm.mobileNumber.trim() || regForm.password.length < 6) {
      const m = 'Full name, mobile number, and password (6+ chars) are required.';
      setRegErr(m);
      toast(m, 'error');
      return;
    }
    if (regForm.password !== regForm.confirmPassword) {
      const m = 'Password and Confirm Password do not match.';
      setRegErr(m);
      toast(m, 'error');
      return;
    }
    if (!regForm.dateOfBirth || !regForm.homeAddress.trim() || !regForm.officeAddress.trim()) {
      const m = 'Please fill all required (*) fields.';
      setRegErr(m);
      toast(m, 'error');
      return;
    }
    try {
      const payload: any = {
        fullName: regForm.fullName.trim(),
        mobileNumber: regForm.mobileNumber.trim(),
        password: regForm.password,
      };
      if (regForm.dateOfBirth) payload.dateOfBirth = regForm.dateOfBirth;
      if (regForm.email.trim()) payload.email = regForm.email.trim();
      if (regForm.homeAddress.trim()) payload.homeAddress = regForm.homeAddress.trim();
      if (regForm.officeAddress.trim()) payload.officeAddress = regForm.officeAddress.trim();
      await adminApi.post('/drivers', payload);
      toast('Driver account created! You can assign a vehicle from the Vehicles section.');
      setRegForm({
        fullName: '',
        mobileNumber: '',
        email: '',
        password: '',
        confirmPassword: '',
        dateOfBirth: '',
        homeAddress: '',
        officeAddress: '',
      });
      setShowRegModal(false);
      loadAll();
    } catch (err: any) {
      const m = err?.response?.data?.message || 'Registration failed';
      setRegErr(m);
      toast(m, 'error');
    }
  };

  if (!token) {
    return (
      <div style={{ ...s.loginWrap, background: 'radial-gradient(circle at top right, rgba(16,185,129,0.12), transparent 45%), var(--fp-canvas, #f8fafc)' }}>
        <form onSubmit={handleLogin} className="fp-floating-card" style={s.loginCard}>
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <img
              src={waqtLogo}
              alt="WAQT Ride Logo"
              style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'contain', background: '#fff', border: '2px solid #EAB308', boxShadow: '0 8px 20px rgba(234,179,8,0.22)' }}
            />
            <h2 style={{ margin: '12px 0 4px', fontSize: 22, fontWeight: 800 }}>WAQT Ride Admin</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Sign in to open the Operations Console.</p>
          </div>
          <label style={s.lbl}>Admin Mobile</label>
          <input style={s.inp} value={mobile} onChange={(e) => setMobile(e.target.value)} />
          <label style={{ ...s.lbl, marginTop: 10 }}>Password</label>
          <div style={{ position: 'relative' }}>
            <input style={{ ...s.inp, paddingRight: 40 }} type={showLoginPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button
              type="button"
              aria-label={showLoginPw ? 'Hide password' : 'Show password'}
              onClick={() => setShowLoginPw((v) => !v)}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: 4, display: 'inline-flex' }}
            >
              {showLoginPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button type="submit" style={{ ...s.btnDark, width: '100%', marginTop: 14 }}>Sign In &amp; Open Console</button>
          <button
            type="button"
            onClick={() => {
              setMobile('+15550000000');
              setPassword('Master@1234');
            }}
            style={{ ...s.btnLightSm, width: '100%', marginTop: 8, padding: '8px 12px' }}
          >
            Fill Master Admin (Read-Only)
          </button>
          {loginErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{loginErr}</div> : null}
        </form>
      </div>
    );
  }

  const selectedDriver = drivers.find((d) => d.id === selectedDriverId);
  const activeTitle = NAV_ITEMS.find((n) => n.key === activeNav)?.label || 'Operations Console';

  return (
    <div style={s.shell}>
      <header className="fp-admin-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth > 900) {
                setSidebarCollapsed((v) => !v);
              } else {
                setSidebarOpen((v) => !v);
              }
            }}
            style={s.menuBtn}
            aria-label="Toggle sidebar"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar to icons'}
          >
            {sidebarOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
          <img src={waqtLogo} alt="WAQT Ride" style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'contain', background: '#fff', border: '1.5px solid #EAB308', flexShrink: 0 }} />
          <span style={{ fontWeight: 800, fontSize: 17 }}>WAQT Ride</span>
          <span className="fp-admin-title-sep" style={{ color: '#a1a1aa', fontSize: 13, borderLeft: '1px solid #3f3f46', paddingLeft: 12 }}>{activeTitle}</span>
        </div>
        <div className="fp-admin-header-actions">
          {!isMaster && (
            <div
              className={`fp-quick-add-wrap${quickAddOpen ? ' open' : ''}`}
              onMouseLeave={() => setQuickAddOpen(false)}
            >
              <div className="fp-quick-add-tray">
                <button
                  type="button"
                  className="fp-quick-add-card"
                  title="Add Driver"
                  onClick={() => {
                    setQuickAddOpen(false);
                    setRegErr('');
                    setShowRegModal(true);
                  }}
                >
                  <Car size={14} />
                  <span>Driver</span>
                </button>
                <button
                  type="button"
                  className="fp-quick-add-card"
                  title="Add User"
                  onClick={() => {
                    setQuickAddOpen(false);
                    setEditingUserId(null);
                    setUsrForm({ fullName: '', mobileNumber: '', email: '', gender: '', password: '', confirmPassword: '', dateOfBirth: '1996-04-12', preferredPickup: '', preferredDrop: '', preferredTime: '', preferredDropTime: '', preferredCarType: '' });
                    setUsrErr('');
                    setShowUserModal(true);
                  }}
                >
                  <Users size={14} />
                  <span>User</span>
                </button>
              </div>
              <button
                type="button"
                className="fp-quick-add-trigger"
                title="Quick Add Driver or User"
                aria-label="Quick Add Driver or User"
                onClick={() => setQuickAddOpen((v) => !v)}
              >
                <Plus size={17} strokeWidth={2.6} />
              </button>
            </div>
          )}
          <NotificationBell
            tokenKey="fp_admin_token"
            readOnly={isMaster}
            onSelectNotification={(n) => {
              const txt = `${n.title || ''} ${n.message || ''}`.toLowerCase();
              if (txt.includes('sos') || txt.includes('emergency')) {
                switchNav('map');
              } else if (txt.includes('cancel') || txt.includes('not coming') || txt.includes('no show') || txt.includes('absent')) {
                setStateFilter('CANCELLED');
                switchNav('explorer');
              } else if (txt.includes('new ride request') || txt.includes('reschedul') || txt.includes('coming')) {
                switchNav('dispatch');
              } else if (txt.includes('complaint')) {
                switchNav('complaints');
              } else if (txt.includes('kyc') || txt.includes('driver')) {
                switchNav('drivers');
              } else if (txt.includes('trip') || txt.includes('ride started') || txt.includes('ride ended')) {
                setStateFilter('');
                switchNav('explorer');
              } else {
                switchNav('dispatch');
              }
            }}
          />
          <ThemeToggle />
          {isMaster && (
            <span style={{ ...s.pill, background: '#f59e0b', color: '#111' }}>
              MASTER ADMIN • READ-ONLY
            </span>
          )}
          <span style={{ ...s.pill, background: socketLive ? '#16a34a' : '#dc2626' }}>
            {socketLive ? 'LIVE' : 'OFFLINE'}
          </span>
          <button type="button" onClick={handleLogout} title="Sign Out" aria-label="Sign Out" style={{ ...s.btnOutlineDark, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <LogOut size={15} />
            <span className="fp-btn-label">Sign Out</span>
          </button>
        </div>
      </header>

      <div style={s.workspace}>
        {!(isMaster && activeNav === 'admins') && (
          <>
            <div className={`fp-admin-backdrop ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />
            <aside className={`fp-admin-sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
              <nav style={s.sbNav}>
                {(isMaster
                  ? [NAV_ITEMS.find((n) => n.key === 'admins')!, ...NAV_ITEMS.filter((n) => n.key !== 'admins')]
                  : NAV_ITEMS.filter((n) => n.key !== 'admins')
                ).map(({ key, label, icon: Icon }) => {
                  const active = activeNav === key;
                  const displayLabel = key === 'admins' && isMaster ? 'All Companies' : label;
                  return (
                    <button
                      key={key}
                      type="button"
                      className="fp-sb-item"
                      title={displayLabel}
                      aria-label={displayLabel}
                      onClick={() => { switchNav(key); setSidebarOpen(false); }}
                      style={{ ...s.sbItem, ...(active ? s.sbItemActive : {}) }}
                    >
                      <Icon size={18} style={{ flexShrink: 0 }} />
                      <span className="fp-sb-label">{displayLabel}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          </>
        )}

        <main style={s.main}>
          <EnableWebAlertsBanner />
          {isMaster && activeNav !== 'admins' && (
            <div style={{ background: 'rgba(245,158,11,0.14)', borderBottom: '1px solid rgba(245,158,11,0.35)', padding: '8px 20px', fontSize: 12, fontWeight: 700, color: '#d97706', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <span>Master Admin Read-Only Mode — {masterScope === 'ALL' ? 'Viewing All Admins & Companies' : `Viewing: ${adminsList.find((a) => a.id === masterScope)?.companyName || 'Company'} (${adminsList.find((a) => a.id === masterScope)?.fullName || 'Admin'})`}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <SearchableSelect
                  style={{ height: 30, fontSize: 12, width: 'auto', minWidth: 220 }}
                  value={masterScope}
                  onChange={(v) => setMasterScope(v)}
                  searchPlaceholder="Search company or admin..."
                  options={[
                    { value: 'ALL', label: 'All Admins & Companies' },
                    ...adminsList
                      .filter((a) => a.adminRole !== 'MASTER_ADMIN')
                      .map((a) => ({ value: a.id, label: `${a.companyName || 'WAQT Ride'} — ${a.fullName}` })),
                  ]}
                />
                <button type="button" style={s.btnLightSm} onClick={() => { setMasterScope('ALL'); switchNav('admins'); }}>
                  ← All Companies
                </button>
              </div>
            </div>
          )}
          {initialLoading && drivers.length === 0 && customers.length === 0 && (
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <SkeletonBlock height={88} />
              <SkeletonBlock height={88} />
              <SkeletonBlock height={88} />
              <SkeletonBlock height={88} />
            </div>
          )}
          {activeNav === 'explorer' && (
            <div className="fp-admin-page" style={s.page}>
              <div className="fp-kpi-grid" style={s.kpiGrid}>
                <button
                  type="button"
                  onClick={() => setStateFilter('')}
                  style={{ ...s.kpiCard, textAlign: 'left', cursor: 'pointer', width: '100%' }}
                >
                  <div style={s.lbl}>Total Rides</div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#0f172a' }}>{combinedRides.length}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setStateFilter('RIDE_ENDED')}
                  style={{ ...s.kpiCard, textAlign: 'left', cursor: 'pointer', width: '100%' }}
                >
                  <div style={s.lbl}>Total Completed</div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#16a34a' }}>{combinedRides.filter((r) => r.status === 'RIDE_ENDED').length}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setStateFilter('CANCELLED')}
                  style={{ ...s.kpiCard, textAlign: 'left', cursor: 'pointer', width: '100%' }}
                >
                  <div style={s.lbl}>Total Cancelled</div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#dc2626' }}>{combinedRides.filter((r) => r.status === 'CANCELLED').length}</div>
                </button>
              </div>
              <div style={{ ...s.filterTop, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div style={{ position: 'relative' }}>
                    <label className="fp-btn-label" style={s.lbl}>Start Date</label>
                    <div className="fp-date-input">
                      <DateInputDMY style={s.inp} value={startDate} onChange={setStartDate} />
                    </div>
                    <input ref={startDateRef} type="date" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    <button
                      type="button"
                      className="fp-date-icon-btn"
                      title={startDate ? `Start: ${startDate}` : 'Start Date'}
                      aria-label="Start Date"
                      style={startDate ? { borderColor: '#10b981', background: '#ecfdf5', color: '#065f46' } : undefined}
                      onClick={() => {
                        try { (startDateRef.current as any)?.showPicker?.(); } catch {}
                        startDateRef.current?.focus();
                      }}
                    >
                      <Calendar size={16} />
                    </button>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <label className="fp-btn-label" style={s.lbl}>End Date</label>
                    <div className="fp-date-input">
                      <DateInputDMY style={s.inp} value={endDate} onChange={setEndDate} />
                    </div>
                    <input ref={endDateRef} type="date" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                    <button
                      type="button"
                      className="fp-date-icon-btn"
                      title={endDate ? `End: ${endDate}` : 'End Date'}
                      aria-label="End Date"
                      style={endDate ? { borderColor: '#10b981', background: '#ecfdf5', color: '#065f46' } : undefined}
                      onClick={() => {
                        try { (endDateRef.current as any)?.showPicker?.(); } catch {}
                        endDateRef.current?.focus();
                      }}
                    >
                      <Calendar size={16} />
                    </button>
                  </div>
                  <button type="button" onClick={loadAll} title="Submit" aria-label="Submit" style={{ ...s.btnDark, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px' }}>
                    <Check size={15} />
                    <span className="fp-btn-label">Submit</span>
                  </button>
                  <button type="button" onClick={() => { setStartDate(''); setEndDate(''); setSearchQ(''); setStateFilter(''); setVehicleFilter(''); loadAll(); }} title="Reset" aria-label="Reset" style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px' }}>
                    <RotateCcw size={15} />
                    <span className="fp-btn-label">Reset</span>
                  </button>
                  <button type="button" onClick={downloadCsv} title={`Download CSV (${filteredRides.length})`} aria-label="Download CSV" style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px' }}>
                    <Download size={15} />
                    <span className="fp-btn-label">Download CSV ({filteredRides.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRidesLegend(true)}
                    title="Trip & Employee Avatar Status Legend"
                    aria-label="Status Legend"
                    style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px', borderColor: 'rgba(16,185,129,0.45)', color: '#059669' }}
                  >
                    <Info size={15} />
                    <span className="fp-btn-label">Legend</span>
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {([
                    { key: '', label: `All (${combinedRides.length})` },
                    { key: 'RIDE_STARTED', label: `Active (${combinedRides.filter((r) => r.status === 'RIDE_STARTED').length})` },
                    { key: 'RIDE_ENDED', label: `Completed (${combinedRides.filter((r) => r.status === 'RIDE_ENDED').length})` },
                    { key: 'CANCELLED', label: `Cancelled Rides (${combinedRides.filter((r) => r.status === 'CANCELLED').length})` },
                  ] as const).map((tab) => {
                    const active = stateFilter === tab.key;
                    const isCancel = tab.key === 'CANCELLED';
                    return (
                      <button
                        key={tab.key || 'all'}
                        type="button"
                        onClick={() => setStateFilter(tab.key)}
                        style={{
                          padding: '8px 13px',
                          borderRadius: 999,
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: '1px solid ' + (active ? (isCancel ? '#dc2626' : '#0f172a') : '#cbd5e1'),
                          background: active ? (isCancel ? '#dc2626' : '#0f172a') : '#ffffff',
                          color: active ? '#ffffff' : isCancel ? '#b91c1c' : '#334155',
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={s.searchPanel}>
                <div style={{ flex: 2, minWidth: 'min(100%, 220px)' }}><label style={s.lbl}>Search</label><input style={s.inp} value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Driver, Passenger, Mobile, Vehicle, Ride ID, Address" /></div>
                <div style={{ flex: 1, minWidth: 'min(100%, 140px)' }}>
                  <label style={s.lbl}>State</label>
                  <SearchableSelect
                    value={stateFilter}
                    onChange={(v) => setStateFilter(v)}
                    searchPlaceholder="Search state..."
                    options={[
                      { value: '', label: 'All' },
                      { value: 'RIDE_STARTED', label: 'Active' },
                      { value: 'RIDE_ENDED', label: 'Completed' },
                      { value: 'CANCELLED', label: 'Cancelled Rides' },
                    ]}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 'min(100%, 140px)' }}>
                  <label style={s.lbl}>Vehicle</label>
                  <SearchableSelect
                    value={vehicleFilter}
                    onChange={(v) => setVehicleFilter(v)}
                    searchPlaceholder="Search vehicle..."
                    options={[
                      { value: '', label: 'All vehicles' },
                      ...Array.from(new Set(combinedRides.map((r) => r.vehicleRegistration).filter(Boolean))).map((v) => ({ value: v, label: v })),
                    ]}
                  />
                </div>
              </div>

              {(() => {
                // Build one trip card per shared active/completed vehicle ride (individual card for cancelled/no-show)
                type RideGroup = {
                  key: string;
                  primary: any;
                  items: any[];
                  shiftKey: string;
                  shiftLabel: string;
                  shiftSort: number;
                  tripState: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
                  needsGuard: boolean;
                  guardCheckedIn: boolean;
                  hasReassigned: boolean;
                };

                const groupsMap = new Map<string, { key: string; primary: any; items: any[] }>();
                filteredRides.forEach((r) => {
                  const canGroup = r.status !== 'CANCELLED' && Boolean(r.driverId);
                  const datePart = r.startTime ? String(r.startTime).slice(0, 10) : '';
                  const gKey = canGroup ? `${r.driverId}__${r.vehicleRegistration || ''}__${r.status}__${datePart}` : `single__${r.id}`;
                  const existing = groupsMap.get(gKey);
                  if (existing) {
                    existing.items.push(r);
                  } else {
                    groupsMap.set(gKey, { key: gKey, primary: r, items: [r] });
                  }
                });

                const rideGroups: RideGroup[] = Array.from(groupsMap.values()).map(({ key, primary: r, items }) => {
                  const dt = r.startTime ? new Date(r.startTime) : new Date();
                  const validDt = !Number.isNaN(dt.getTime());
                  const hour = validDt ? dt.getHours() : 12;
                  const shiftType = hour < 14 ? 'Login' : 'Logout';
                  const slotDay = validDt
                    ? dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
                    : 'Today';
                  const slotHour = validDt ? `${String(dt.getHours()).padStart(2, '0')}:${dt.getMinutes() >= 30 ? '30' : '00'}` : '00:00';
                  const shiftKey = `${validDt ? dt.toISOString().slice(0, 10) : '0000'}_${shiftType}_${slotHour}`;
                  const shiftLabel = `${shiftType} · ${slotDay} ${slotHour}`;
                  const anyBoarded = items.some((it) => it.rawStatus === 'IN_PROGRESS' || Boolean(it.otpVerified) || Boolean(it.actualPickupAt));
                  const tripState: RideGroup['tripState'] =
                    r.status === 'CANCELLED'
                      ? 'CANCELLED'
                      : r.status === 'RIDE_ENDED'
                      ? 'COMPLETED'
                      : anyBoarded
                      ? 'IN_PROGRESS'
                      : 'NOT_STARTED';
                  const needsGuard = items.some((it) => needsNightGuard(it.customerGender, it.scheduledAt || it.startTime));
                  const guardCheckedIn = needsGuard && (tripState === 'IN_PROGRESS' || tripState === 'COMPLETED');
                  const hasReassigned = items.some((it) => Boolean(it.wasReassigned));
                  return {
                    key,
                    primary: r,
                    items,
                    shiftKey,
                    shiftLabel,
                    shiftSort: validDt ? dt.getTime() : 0,
                    tripState,
                    needsGuard,
                    guardCheckedIn,
                    hasReassigned,
                  };
                });

                if (rideGroups.length === 0) {
                  return (
                    <div style={{ ...s.panelBox, textAlign: 'center', padding: '42px 20px', color: '#64748b' }}>
                      No rides match the current filters.
                    </div>
                  );
                }

                // Group trip cards into Shift/Time buckets (Routematic-inspired, modern FleetPulse design)
                const bucketsMap = new Map<string, { shiftKey: string; shiftLabel: string; shiftSort: number; groups: RideGroup[] }>();
                rideGroups.forEach((rg) => {
                  const b = bucketsMap.get(rg.shiftKey);
                  if (b) {
                    b.groups.push(rg);
                    if (rg.shiftSort > b.shiftSort) b.shiftSort = rg.shiftSort;
                  } else {
                    bucketsMap.set(rg.shiftKey, {
                      shiftKey: rg.shiftKey,
                      shiftLabel: rg.shiftLabel,
                      shiftSort: rg.shiftSort,
                      groups: [rg],
                    });
                  }
                });
                const shiftBuckets = Array.from(bucketsMap.values()).sort((a, b) => b.shiftSort - a.shiftSort);

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
                    {shiftBuckets.map((bucket) => {
                      const notStartedCnt = bucket.groups.filter((g) => g.tripState === 'NOT_STARTED').length;
                      const inProgressCnt = bucket.groups.filter((g) => g.tripState === 'IN_PROGRESS').length;
                      const completedCnt = bucket.groups.filter((g) => g.tripState === 'COMPLETED').length;
                      const cancelledCnt = bucket.groups.filter((g) => g.tripState === 'CANCELLED').length;
                      const guardCheckedCnt = bucket.groups.filter((g) => g.guardCheckedIn).length;
                      const guardPendingCnt = bucket.groups.filter((g) => g.needsGuard && !g.guardCheckedIn).length;

                      const statPill = (bg: string, color: string, label: string, count: number) => (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '5px 11px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: 700,
                            background: bg,
                            color,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span>{label}</span>
                          <span style={{ opacity: 0.55 }}>|</span>
                          <strong style={{ fontWeight: 900 }}>{count}</strong>
                        </span>
                      );

                      return (
                        <div key={bucket.shiftKey} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          {/* Modern Shift Group Header */}
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 10,
                              paddingBottom: 8,
                              borderBottom: '1px solid var(--fp-border, #E2E8F0)',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 16.5, fontWeight: 800, color: 'var(--fp-text, #0F172A)' }}>
                                {bucket.shiftLabel}
                              </strong>
                              <span
                                title="Guard Checked In / Pending"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '3px 9px',
                                  borderRadius: 999,
                                  background: 'var(--fp-surface-2, #F1F5F9)',
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  color: '#475569',
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#059669' }}>
                                  <GuardAvatar status="CHECKED_IN" size={22} title="Guards Checked In" /> {guardCheckedCnt}
                                </span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#D97706' }}>
                                  <GuardAvatar status="PENDING" size={22} title="Guards Pending" /> {guardPendingCnt}
                                </span>
                              </span>
                            </div>

                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                              {statPill('#FEE2E2', '#B91C1C', 'Not Started', notStartedCnt)}
                              {statPill('#DBEAFE', '#1D4ED8', 'In Progress', inProgressCnt)}
                              {statPill('#DCFCE7', '#15803D', 'Completed', completedCnt)}
                              {cancelledCnt > 0 && statPill('#FFE4E6', '#BE123C', 'Cancelled', cancelledCnt)}
                              {statPill('#F1F5F9', '#334155', 'Total Trips', bucket.groups.length)}
                            </div>
                          </div>

                          {/* Shift Trip Cards Grid */}
                          <div className="fp-shift-cards-grid">
                            {bucket.groups.map(({ key, primary: r, items, tripState, needsGuard, guardCheckedIn, hasReassigned }) => {
                              const seats = getVehicleSeats(r.carType, r.totalSeats);
                              const totalS = seats.length;
                              const seatOwner: Record<string, string> = {};
                              const occAll: string[] = [];

                              items.forEach((it) => {
                                const itOcc = Array.isArray(it.occupiedSeats) ? it.occupiedSeats : [];
                                itOcc.forEach((sn: string) => {
                                  if (!occAll.includes(sn)) occAll.push(sn);
                                  if (it.customerName && !seatOwner[sn]) seatOwner[sn] = it.customerName;
                                });
                                bookings
                                  .filter((b) => b.rideId === it.id && b.status !== 'NOT_COMING' && b.status !== 'RESCHEDULED_RELEASED')
                                  .forEach((b) => {
                                    if (b.seatNumber) seatOwner[b.seatNumber] = b.customerName;
                                  });
                              });
                              if (r.status === 'RIDE_STARTED' && r.driverId) {
                                dispatchRequests
                                  .filter((dr) => dr.driverId === r.driverId && (dr.status === 'ASSIGNED' || dr.status === 'IN_PROGRESS'))
                                  .forEach((dr) => {
                                    (dr.assignedSeats || []).forEach((sn: string) => {
                                      if (!seatOwner[sn]) seatOwner[sn] = dr.customerName;
                                    });
                                  });
                              }
                              const takenList = Array.from(new Set([...occAll, ...Object.keys(seatOwner)]));

                              const statusStyleMap = {
                                NOT_STARTED: { bg: '#FEE2E2', fg: '#B91C1C', label: 'Not Started', border: '#FECACA' },
                                IN_PROGRESS: { bg: '#DBEAFE', fg: '#1D4ED8', label: 'In Progress', border: '#BFDBFE' },
                                COMPLETED: { bg: '#DCFCE7', fg: '#15803D', label: 'Completed', border: '#BBF7D0' },
                                CANCELLED: {
                                  bg: '#FFE4E6',
                                  fg: '#BE123C',
                                  label: r.rawStatus === 'NOT_COMING' || r.rawStatus === 'ABSENT_HIDDEN' ? 'No Show' : 'Cancelled',
                                  border: '#FECDD3',
                                },
                              };
                              const stMeta = statusStyleMap[tripState];
                              const statusBg = stMeta.bg;
                              const statusFg = stMeta.fg;
                              const statusLabel = stMeta.label;

                              const dtStamp = r.startTime ? new Date(r.startTime) : new Date();
                              const ymd = Number.isNaN(dtStamp.getTime())
                                ? '000000'
                                : `${String(dtStamp.getFullYear()).slice(-2)}${String(dtStamp.getMonth() + 1).padStart(2, '0')}${String(dtStamp.getDate()).padStart(2, '0')}`;
                              let h = 2166136261;
                              for (let i = 0; i < key.length; i++) {
                                h ^= key.charCodeAt(i);
                                h = Math.imul(h, 16777619);
                              }
                              const uniqueRideId = `FP-${ymd}-${(h >>> 0).toString(36).toUpperCase().slice(0, 5).padStart(5, '0')}`;
                              const cardCode = r.vehicleRegistration ? formatWaqtCode(r.vehicleRegistration) : uniqueRideId;
                              const phoneColor = !r.driverId ? '#94A3B8' : r.driverInternetConnected !== false ? '#10B981' : '#EF4444';
                              const gpsColor = !r.driverId ? '#94A3B8' : r.driverLat != null || r.driverGpsEnabled ? '#10B981' : '#EF4444';
                              const activePaxCount = items.filter((it) => it.status !== 'CANCELLED').length;

                              const openDetails = () =>
                                setViewRideDetail({
                                  key,
                                  uniqueRideId,
                                  r,
                                  items,
                                  seats,
                                  totalS,
                                  seatOwner,
                                  occAll,
                                  takenList,
                                  statusBg,
                                  statusFg,
                                  statusLabel,
                                });

                              return (
                                <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                  {/* Left Status Rail (VC / Driver App / Live GPS) */}
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: 24, flexShrink: 0 }}>
                                    {hasReassigned && (
                                      <span
                                        title="Vehicle / Driver Reassigned"
                                        style={{
                                          width: 22,
                                          height: 22,
                                          borderRadius: 999,
                                          border: '1.5px solid #0F172A',
                                          background: '#FFFFFF',
                                          color: '#0F172A',
                                          fontSize: 9,
                                          fontWeight: 900,
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                        }}
                                      >
                                        VC
                                      </span>
                                    )}
                                    <span title={r.driverInternetConnected !== false ? 'Driver App Online' : 'Driver App Offline'}>
                                      <Smartphone size={15} color={phoneColor} />
                                    </span>
                                    <span title={r.driverLat != null || r.driverGpsEnabled ? 'Live GPS Active' : 'GPS Offline / Waiting'}>
                                      <Car size={15} color={gpsColor} />
                                    </span>
                                  </div>

                                  {/* Modern Compact Trip Card */}
                                  {(() => {
                                    const isFailedCard =
                                      Boolean(r.driverId) &&
                                      String(drivers.find((dr) => dr.id === r.driverId)?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE';
                                    return (
                                  <div
                                    onClick={openDetails}
                                    style={{
                                      position: 'relative',
                                      flex: 1,
                                      minWidth: 0,
                                      background: isFailedCard ? '#FEF2F2' : 'var(--fp-surface, #FFFFFF)',
                                      border: isFailedCard ? '2px solid #EF4444' : `1.5px solid ${stMeta.border}`,
                                      borderRadius: 16,
                                      padding: '16px 13px 11px',
                                      boxShadow: isFailedCard
                                        ? '0 8px 22px rgba(239,68,68,0.16)'
                                        : '0 6px 18px rgba(15,23,42,0.06)',
                                      cursor: 'pointer',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 9,
                                      transition: 'transform 0.14s ease, box-shadow 0.14s ease',
                                    }}
                                  >
                                    {/* Floating Top-Right Status Pill */}
                                    <span
                                      style={{
                                        position: 'absolute',
                                        top: -10,
                                        right: 12,
                                        padding: '2px 10px',
                                        borderRadius: 999,
                                        background: statusBg,
                                        color: statusFg,
                                        border: `1px solid ${stMeta.border}`,
                                        fontSize: 10.5,
                                        fontWeight: 800,
                                        letterSpacing: '0.01em',
                                        boxShadow: '0 2px 6px rgba(15,23,42,0.08)',
                                      }}
                                    >
                                      {statusLabel}
                                    </span>

                                    {/* Card Header: Plate/ID (Count) + Info Button */}
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                                        <span
                                          title={r.vehicleRegistration ? `${r.vehicleRegistration} · Ride ID: ${uniqueRideId}` : `Ride ID: ${uniqueRideId}`}
                                          style={{
                                            fontSize: 13,
                                            fontWeight: 800,
                                            fontFamily: 'monospace',
                                            color: 'var(--fp-text, #0F172A)',
                                            whiteSpace: 'nowrap',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                          }}
                                        >
                                          {cardCode}
                                        </span>
                                        {r.driverId && String(drivers.find((dr) => dr.id === r.driverId)?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE' && (
                                          <span
                                            title="Vehicle marked Failed / Out of Service"
                                            style={{
                                              fontSize: 9.5,
                                              fontWeight: 900,
                                              padding: '1px 6px',
                                              borderRadius: 999,
                                              background: '#FEE2E2',
                                              color: '#B91C1C',
                                              border: '1px solid #FCA5A5',
                                              flexShrink: 0,
                                            }}
                                          >
                                            FAILED
                                          </span>
                                        )}
                                        <span
                                          style={{
                                            fontSize: 11.5,
                                            fontWeight: 800,
                                            color: '#475569',
                                            background: 'var(--fp-surface-2, #F1F5F9)',
                                            padding: '1px 6px',
                                            borderRadius: 999,
                                            flexShrink: 0,
                                          }}
                                        >
                                          ({activePaxCount})
                                        </span>
                                      </div>

                                      <button
                                        type="button"
                                        title="View Status & Avatar Legend"
                                        aria-label="View Status Legend"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setShowRidesLegend(true);
                                        }}
                                        style={{
                                          width: 24,
                                          height: 24,
                                          borderRadius: 999,
                                          border: '1px solid var(--fp-border, #CBD5E1)',
                                          background: 'var(--fp-surface-2, #F8FAFC)',
                                          color: '#475569',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          cursor: 'pointer',
                                          flexShrink: 0,
                                        }}
                                      >
                                        <Info size={13} />
                                      </button>
                                    </div>

                                    {/* Actual Employee Person Avatars Row + Inline Move/Reassign Arrow (`-->`) */}
                                    {(() => {
                                      const isCardFailed =
                                        Boolean(r.driverId) &&
                                        String(drivers.find((dr) => dr.id === r.driverId)?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE';
                                      const cardActiveItems = items.filter(
                                        (it) => it._source === 'DISPATCH' && it.id && it.status !== 'CANCELLED' && it.status !== 'RIDE_ENDED'
                                      );
                                      const driverActiveItems = r.driverId
                                        ? dispatchRequests.filter(
                                            (dr) => dr.driverId === r.driverId && (dr.status === 'ASSIGNED' || dr.status === 'IN_PROGRESS')
                                          )
                                        : [];
                                      const reassignItems =
                                        cardActiveItems.length > 0
                                          ? cardActiveItems.map((it) => ({
                                              id: it.id,
                                              customerName: it.customerName || 'Employee',
                                              seatsRequested: Math.max(1, Number(it.seatsRequested || 1)),
                                              assignedSeats: Array.isArray(it.occupiedSeats) ? it.occupiedSeats : [],
                                              status: it.rawStatus || it.status,
                                            }))
                                          : driverActiveItems.map((dr) => ({
                                              id: dr.id,
                                              customerName: dr.customerName || 'Employee',
                                              seatsRequested: Math.max(1, Number(dr.seatsRequested || 1)),
                                              assignedSeats: Array.isArray(dr.assignedSeats) ? dr.assignedSeats : [],
                                              status: dr.status,
                                            }));
                                      const canMoveFromCard =
                                        !isMaster &&
                                        Boolean(r.driverId) &&
                                        reassignItems.length > 0 &&
                                        isCardFailed;

                                      const triggerMove = (e: React.MouseEvent) => {
                                        e.stopPropagation();
                                        const seatsNeeded = reassignItems.reduce((acc, it) => acc + it.seatsRequested, 0);
                                        openReassignDriverModal(
                                          r.driverId,
                                          r.driverName,
                                          r.vehicleRegistration || '',
                                          reassignItems.length,
                                          seatsNeeded || 1,
                                          reassignItems.map((it) => it.id),
                                          'Vehicle breakdown',
                                          reassignItems
                                        );
                                      };

                                      return (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 36 }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                                            {items.map((it, idx) => {
                                              const isCancelItem = it.status === 'CANCELLED';
                                              const isDoneItem = it.status === 'RIDE_ENDED' || it.rawStatus === 'COMPLETED';
                                              const isBoardedItem = Boolean(it.otpVerified) || it.rawStatus === 'IN_PROGRESS';
                                              const empStatus = isCancelItem
                                                ? it.rawStatus === 'NOT_COMING' || it.rawStatus === 'ABSENT_HIDDEN'
                                                  ? 'NOT_COMING'
                                                  : 'CANCELLED'
                                                : isDoneItem
                                                ? 'COMPLETED'
                                                : isBoardedItem
                                                ? 'IN_PROGRESS'
                                                : 'ASSIGNED';
                                              const seatsList = Array.isArray(it.occupiedSeats) ? it.occupiedSeats : [];
                                              return (
                                                <EmployeeAvatar
                                                  key={it.id || idx}
                                                  name={it.customerName || 'Employee'}
                                                  gender={it.customerGender}
                                                  status={empStatus}
                                                  seat={seatsList.join(', ')}
                                                  size={34}
                                                />
                                              );
                                            })}

                                            {needsGuard && (
                                              <GuardAvatar
                                                status={guardCheckedIn ? 'CHECKED_IN' : 'PENDING'}
                                                size={32}
                                              />
                                            )}

                                            {r.status === 'CANCELLED' && (
                                              <span
                                                style={{
                                                  padding: '3px 8px',
                                                  borderRadius: 999,
                                                  background: '#FEF2F2',
                                                  border: '1px solid #FCA5A5',
                                                  color: '#B91C1C',
                                                  fontSize: 10.5,
                                                  fontWeight: 800,
                                                  whiteSpace: 'nowrap',
                                                }}
                                              >
                                                Seat Empty · Booking Cancelled
                                              </span>
                                            )}
                                          </div>

                                          {canMoveFromCard && (
                                            <button
                                              type="button"
                                              onClick={triggerMove}
                                              title={
                                                isCardFailed
                                                  ? `Car failed — Move ${reassignItems.length} active user(s) to nearest cab`
                                                  : `Move ${reassignItems.length} user(s) to another car`
                                              }
                                              style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 4,
                                                height: 30,
                                                padding: '0 10px',
                                                borderRadius: 999,
                                                border: isCardFailed ? '1.5px solid #DC2626' : '1.5px solid #F59E0B',
                                                background: isCardFailed ? '#FEE2E2' : '#FFFBEB',
                                                color: isCardFailed ? '#B91C1C' : '#B45309',
                                                fontSize: 11.5,
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                                whiteSpace: 'nowrap',
                                                flexShrink: 0,
                                                boxShadow: isCardFailed ? '0 2px 8px rgba(220,38,38,0.18)' : '0 2px 6px rgba(245,158,11,0.15)',
                                              }}
                                            >
                                              <span>{isCardFailed ? `Move (${reassignItems.length})` : 'Move'}</span>
                                              <ArrowRight size={14} strokeWidth={2.6} />
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })()}

                                    {/* Compact Footer: Driver Name + VR Call + Time */}
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 6,
                                        paddingTop: 7,
                                        borderTop: '1px solid var(--fp-border, #F1F5F9)',
                                        fontSize: 11.5,
                                        color: 'var(--fp-muted, #64748B)',
                                      }}
                                    >
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: 1 }}>
                                        <span style={{ fontWeight: 700, color: 'var(--fp-text-2, #334155)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                          {r.driverName}
                                        </span>
                                        {r.driverId && r.driverName !== 'Unassigned' && (
                                          <VRCallButton
                                            tokenKey="fp_admin_token"
                                            targetRole="DRIVER"
                                            targetId={r.driverId}
                                            targetName={r.driverName}
                                            title="VR Call Driver"
                                            size={22}
                                          />
                                        )}
                                      </div>
                                      <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}>
                                        {fmtTime(r.startTime)} – {r.endTime ? fmtTime(r.endTime) : 'Live'}
                                      </span>
                                    </div>
                                  </div>
                                    );
                                  })()}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {activeNav === 'dispatch' && (() => {
            const handleAssignDispatchCar = async (reqId: string) => {
              const driverId =
                dispatchAssignDraft[reqId] ||
                dispatchCars.find((c) => c.vehicleId && c.filledSeats < c.totalSeats)?.driverId ||
                '';
              if (!driverId) {
                toast('Select a car with free seats first', 'error');
                return;
              }
              try {
                const res = await adminApi.post(`/dispatch/requests/${reqId}/assign`, { driverId });
                const seats = (res.data?.data?.assignedSeats || []).join(', ');
                toast(`Car assigned (Seat ${seats})! Driver updated.`);
                loadAll();
              } catch (err: any) {
                toast(err?.response?.data?.message || 'Failed to assign car', 'error');
              }
            };

            const handleAssignClub = async (clubKey: string, requestIds: string[], totalSeatsNeeded: number) => {
              const driverId =
                clubAssignDraft[clubKey] ||
                dispatchCars.find((c) => c.vehicleId && c.totalSeats - c.filledSeats >= totalSeatsNeeded)?.driverId ||
                dispatchCars.find((c) => c.vehicleId && c.filledSeats < c.totalSeats)?.driverId ||
                '';
              if (!driverId) {
                toast('Select a car with available seats first', 'error');
                return;
              }
              try {
                const res = await adminApi.post('/dispatch/assign-club', { driverId, requestIds });
                const { assignedCount, skippedCount } = res.data?.data || {};
                toast(
                  skippedCount > 0
                    ? `Assigned ${assignedCount} request(s); ${skippedCount} skipped (car full).`
                    : `Assigned ${assignedCount} clubbed request(s) to car!`
                );
                loadAll();
              } catch (err: any) {
                toast(err?.response?.data?.message || 'Failed to assign club', 'error');
              }
            };

            const filteredDispatch = dispatchRequests.filter((r) => {
              if (reqFilter === 'ALL') return true;
              if (reqFilter === 'SCHEDULED') return r.requestType === 'SCHEDULED';
              return r.status === reqFilter;
            });

            const pendingReqs = dispatchRequests.filter((r) => r.status === 'PENDING');
            const normLoc = (addr: string) => {
              const skip = new Set(['pune', 'maharashtra', 'india', 'city', 'subdistrict', 'district', 'road']);
              const part = (addr || '')
                .split(',')
                .map((p) => p.trim())
                .find((p) => p.length >= 3 && !skip.has(p.toLowerCase()));
              return part || (addr || 'Area').split(',')[0].trim();
            };

            const calcKm = (lat1?: number | null, lng1?: number | null, lat2?: number | null, lng2?: number | null): number | null => {
              if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
              const toRad = (v: number) => (v * Math.PI) / 180;
              const dLat = toRad(Number(lat2) - Number(lat1));
              const dLng = toRad(Number(lng2) - Number(lng1));
              const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(Number(lat1))) * Math.cos(toRad(Number(lat2))) * Math.sin(dLng / 2) ** 2;
              return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            };

            // Auto-clubbing: group pending requests by matching Pickup & Drop area OR within clubRadiusKm
            type LocationClub = {
              key: string;
              pickupArea: string;
              dropArea: string;
              label: string;
              pickupLat?: number | null;
              pickupLng?: number | null;
              dropLat?: number | null;
              dropLng?: number | null;
              requests: any[];
              seatsNeeded: number;
              isCustom?: boolean;
            };
            const clubs: LocationClub[] = [];
            const autoGroupKeyByReq: Record<string, string> = {};

            // Pass 1: auto-cluster un-overridden pending requests by location
            pendingReqs.forEach((r) => {
              const pLoc = normLoc(r.pickupAddress);
              const dLoc = normLoc(r.dropAddress);
              const exactKey = `${pLoc.toLowerCase()}__${dLoc.toLowerCase()}`;
              let matched = clubs.find((cl) => {
                if (cl.key === exactKey) return true;
                const pDist = calcKm(cl.pickupLat, cl.pickupLng, r.pickupLat, r.pickupLng);
                const dDist = calcKm(cl.dropLat, cl.dropLng, r.dropLat, r.dropLng);
                return pDist !== null && dDist !== null && pDist <= clubRadiusKm && dDist <= clubRadiusKm;
              });
              if (!matched) {
                matched = {
                  key: exactKey,
                  pickupArea: pLoc,
                  dropArea: dLoc,
                  label: `${pLoc} → ${dLoc}`,
                  pickupLat: r.pickupLat,
                  pickupLng: r.pickupLng,
                  dropLat: r.dropLat,
                  dropLng: r.dropLng,
                  requests: [],
                  seatsNeeded: 0,
                };
                clubs.push(matched);
              }
              autoGroupKeyByReq[r.id] = matched.key;
            });

            // Ensure any manually created custom clubs exist
            customClubs.forEach((cc) => {
              if (!clubs.some((cl) => cl.key === cc.key)) {
                clubs.push({
                  key: cc.key,
                  pickupArea: cc.label,
                  dropArea: '',
                  label: cc.label,
                  requests: [],
                  seatsNeeded: 0,
                  isCustom: true,
                });
              }
            });

            // Pass 2: place each pending request into its manually overridden club (or auto club)
            pendingReqs.forEach((r) => {
              const targetKey = manualClubOverrides[r.id] || autoGroupKeyByReq[r.id];
              let targetClub = clubs.find((cl) => cl.key === targetKey);
              if (!targetClub) {
                targetClub = clubs.find((cl) => cl.key === autoGroupKeyByReq[r.id]);
              }
              if (targetClub) {
                targetClub.requests.push(r);
                targetClub.seatsNeeded += Number(r.seatsRequested || 1);
                if (targetClub.pickupLat == null && r.pickupLat != null) {
                  targetClub.pickupLat = r.pickupLat;
                  targetClub.pickupLng = r.pickupLng;
                }
                if (targetClub.dropLat == null && r.dropLat != null) {
                  targetClub.dropLat = r.dropLat;
                  targetClub.dropLng = r.dropLng;
                }
              }
            });

            // Remove empty auto clubs (keep empty custom clubs so admin can drop employees into them)
            const visibleClubs = clubs
              .filter((cl) => cl.requests.length > 0 || cl.isCustom)
              .sort((a, b) => b.requests.length - a.requests.length || b.seatsNeeded - a.seatsNeeded);

            const activePendingIdSet = new Set(pendingReqs.map((r) => r.id));
            const activeSelectedIds = selectedClubReqIds.filter((id) => activePendingIdSet.has(id));

            const moveEmployeesToClub = (reqIds: string[], targetKey: string) => {
              if (!reqIds.length || !targetKey) return;
              let finalKey = targetKey;
              if (targetKey === '__NEW_CLUB__') {
                const idx = customClubs.length + 1;
                finalKey = `custom_club_${Date.now()}`;
                setCustomClubs((prev) => [...prev, { key: finalKey, label: `Custom Club #${idx}` }]);
              }
              setManualClubOverrides((prev) => {
                const next = { ...prev };
                reqIds.forEach((id) => {
                  next[id] = finalKey;
                });
                return next;
              });
              setSelectedClubReqIds((prev) => prev.filter((id) => !reqIds.includes(id)));
              const targetLabel =
                targetKey === '__NEW_CLUB__'
                  ? `Custom Club #${customClubs.length + 1}`
                  : visibleClubs.find((c) => c.key === finalKey)?.label || 'selected club';
              toast(`Moved ${reqIds.length} employee${reqIds.length > 1 ? 's' : ''} to ${targetLabel}`);
            };

            const runAutoClub = (nextRadius = clubRadiusKm) => {
              setClubRadiusKm(nextRadius);
              setManualClubOverrides({});
              setCustomClubs([]);
              setSelectedClubReqIds([]);
              toast(`Auto-clubbed ${pendingReqs.length} pending request(s) within ${nextRadius} km radius`);
            };

            const createEmptyClub = () => {
              const idx = customClubs.length + 1;
              const key = `custom_club_${Date.now()}`;
              setCustomClubs((prev) => [...prev, { key, label: `Custom Club #${idx}` }]);
              toast(`Created Custom Club #${idx} — drag or move employees into it`);
            };

            const toggleSelectReq = (reqId: string) => {
              setSelectedClubReqIds((prev) => (prev.includes(reqId) ? prev.filter((id) => id !== reqId) : [...prev, reqId]));
            };

            const activeCars = dispatchCars.filter((c) => c.vehicleId);
            const totalFreeSeats = activeCars.reduce((acc, c) => acc + Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0)), 0);

            const downloadBookingsCsv = () => {
              const rows = [
                [
                  'Record Type',
                  'Record ID',
                  'Ride ID',
                  'Employee Name',
                  'Employee Mobile',
                  'Driver Name',
                  'Driver Mobile',
                  'Vehicle Registration',
                  'Car Type',
                  'Pickup Address',
                  'Drop Address',
                  'Seat(s)',
                  'Seats Requested',
                  'Request Type',
                  'Scheduled At',
                  'Boarding OTP',
                  'OTP Verified',
                  'Status',
                  'Attendance Status',
                  'Delay Minutes',
                  'Delay Reason',
                  'Payment Method',
                  'Fare (INR)',
                  'Cancel Reason',
                  'Cancelled At',
                  'Notes',
                  'Created At',
                ],
                ...bookings.map((b) => [
                  'SEAT_BOOKING',
                  b.id || '',
                  b.rideId || '',
                  b.customerName || '',
                  b.customerMobile || '',
                  b.driverName || '',
                  '',
                  b.vehicleRegistration || '',
                  b.carType || '',
                  b.pickupStop || '',
                  b.dropStop || '',
                  b.seatNumber || '',
                  1,
                  'SEAT_BOOKING',
                  '',
                  '',
                  '',
                  b.status || '',
                  '',
                  b.delayMinutes ?? '',
                  b.delayReason || '',
                  b.paymentMethod || 'UPI',
                  b.fareAmount ?? seatFare,
                  '',
                  '',
                  '',
                  b.createdAt || '',
                ]),
                ...dispatchRequests.map((r) => [
                  'RIDE_REQUEST',
                  r.id || '',
                  computeUniqueRideId({
                    id: r.id,
                    driverId: r.driverId,
                    vehicleRegistration: r.vehicleRegistration,
                    status: r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS' ? 'RIDE_STARTED' : r.status === 'COMPLETED' ? 'RIDE_ENDED' : 'CANCELLED',
                    startTime: r.scheduledAt || r.createdAt,
                  }),
                  r.customerName || '',
                  r.customerMobile || '',
                  r.driverName || '',
                  r.driverMobile || '',
                  r.vehicleRegistration || '',
                  r.carType || '',
                  r.pickupAddress || '',
                  r.dropAddress || '',
                  Array.isArray(r.assignedSeats) ? r.assignedSeats.join(', ') : '',
                  r.seatsRequested || 1,
                  r.requestType || 'NOW',
                  r.scheduledAt || r.scheduledFor || '',
                  r.boardingOtp || '',
                  r.otpVerified ? 'Yes' : 'No',
                  r.status || '',
                  r.attendanceStatus || '',
                  '',
                  '',
                  '',
                  '',
                  r.cancelReason || '',
                  r.cancelledAt || '',
                  r.notes || '',
                  r.createdAt || '',
                ]),
              ];
              triggerCsvDownload('fleetpulse-bookings.csv', rows);
              toast(`Exported ${bookings.length + dispatchRequests.length} booking(s) with all fields to CSV`);
            };

            return (
              <div className="fp-admin-page" style={s.page}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ ...s.kpiCard, minWidth: 145 }}>
                      <div style={s.lbl}>Location Clubs</div>
                      <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#0f172a' }}>{visibleClubs.length}</div>
                    </div>
                    <div style={{ ...s.kpiCard, minWidth: 145 }}>
                      <div style={s.lbl}>Pending Requests</div>
                      <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#d97706' }}>{pendingReqs.length}</div>
                    </div>
                    <div style={{ ...s.kpiCard, minWidth: 145 }}>
                      <div style={s.lbl}>Available Seats</div>
                      <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#16a34a' }}>{totalFreeSeats}</div>
                    </div>
                    <div style={{ ...s.kpiCard, minWidth: 145 }}>
                      <div style={s.lbl}>Total Bookings</div>
                      <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#0f172a' }}>{bookings.length + dispatchRequests.length}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {!isMaster && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const firstCust = customers[0];
                            setAdminRideForm({
                              customerId: firstCust?.id || '',
                              pickupAddress: firstCust?.preferredPickup || firstCust?.homeAddress || '',
                              dropAddress: firstCust?.preferredDrop || firstCust?.officeAddress || '',
                              requestType: 'NOW',
                              scheduledDate: new Date().toISOString().slice(0, 10),
                              scheduledTime: firstCust?.preferredTime || '09:00',
                              seatsRequested: 1,
                              driverId: '',
                              notes: '',
                            });
                            setShowAdminRideModal(true);
                          }}
                          style={{ ...s.btnDark, height: 38, padding: '0 13px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        >
                          <Plus size={14} /> Create Ride
                        </button>
                        <SearchableSelect
                          ariaLabel="Auto-club radius"
                          value={String(clubRadiusKm)}
                          onChange={(v) => runAutoClub(Number(v))}
                          searchPlaceholder="Search radius..."
                          style={{ width: 145, height: 38, fontSize: 12.5 }}
                          options={[
                            { value: '3', label: 'Radius: 3 km' },
                            { value: '5', label: 'Radius: 5 km' },
                            { value: '10', label: 'Radius: 10 km' },
                          ]}
                        />
                        <button
                          type="button"
                          onClick={() => runAutoClub(clubRadiusKm)}
                          style={{ ...s.btnGreen, height: 38, padding: '0 13px', fontSize: 12.5 }}
                        >
                          <Sparkles size={14} /> Auto-Club
                        </button>
                        <button
                          type="button"
                          onClick={createEmptyClub}
                          style={{ ...s.btnLight, height: 38, padding: '0 12px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        >
                          <Plus size={14} /> New Club
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={downloadBookingsCsv}
                      style={{ ...s.btnLight, height: 38, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 13px', fontSize: 12.5 }}
                    >
                      <Download size={14} /> Download CSV ({bookings.length + dispatchRequests.length})
                    </button>
                  </div>
                </div>

                {!isMaster && activeSelectedIds.length > 0 && (
                  <div
                    style={{
                      ...s.panelBox,
                      padding: '10px 14px',
                      background: '#ecfdf5',
                      border: '1.5px solid #10b981',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 800, color: '#065f46' }}>
                      <ArrowRightLeft size={15} />
                      <span>{activeSelectedIds.length} employee{activeSelectedIds.length > 1 ? 's' : ''} selected</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <SearchableSelect
                        value={moveTargetClubKey || visibleClubs[0]?.key || '__NEW_CLUB__'}
                        onChange={(v) => setMoveTargetClubKey(v)}
                        searchPlaceholder="Search destination club..."
                        style={{ width: 250, height: 36, fontSize: 12.5 }}
                        options={[
                          ...visibleClubs.map((cl) => ({
                            value: cl.key,
                            label: `Move to: ${cl.label} (${cl.requests.length})`,
                          })),
                          { value: '__NEW_CLUB__', label: '+ Move to New Club' },
                        ]}
                      />
                      <button
                        type="button"
                        onClick={() => moveEmployeesToClub(activeSelectedIds, moveTargetClubKey || visibleClubs[0]?.key || '__NEW_CLUB__')}
                        style={{ ...s.btnGreen, height: 36 }}
                      >
                        Move Selected
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedClubReqIds([])}
                        style={{ ...s.btnLightSm, height: 36 }}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                {visibleClubs.length === 0 ? (
                  <div style={{ ...s.panelBox, textAlign: 'center', padding: '32px 20px' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>No pending ride requests to club</div>
                    <div style={{ ...s.muted, marginTop: 4 }}>
                      Incoming passenger requests from the same or nearby pickup &amp; drop locations will automatically club together here.
                    </div>
                  </div>
                ) : (
                  <div style={{ ...s.tableWrap, flex: 'none', overflow: 'visible' }}>
                    <table style={{ ...s.table, tableLayout: 'auto' }}>
                      <thead>
                        <tr>
                          <th style={{ ...s.th, width: 58 }}>{!isMaster ? 'Sel' : ''}</th>
                          <th style={s.th}>Club Route (Pickup → Drop)</th>
                          <th style={s.th}>Employees &amp; Seats</th>
                          <th style={s.th}>Est. Trip</th>
                          {!isMaster && <th style={{ ...s.th, minWidth: 320 }}>Assign Vehicle</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleClubs.map((club) => {
                          const defaultCarId =
                            clubAssignDraft[club.key] ||
                            activeCars.find((c) => Number(c.totalSeats || 4) - Number(c.filledSeats || 0) >= club.seatsNeeded)?.driverId ||
                            activeCars.find((c) => Number(c.filledSeats || 0) < Number(c.totalSeats || 4))?.driverId ||
                            '';
                          const selectedCar = activeCars.find((c) => c.driverId === defaultCarId) || null;
                          const selectedFree = selectedCar
                            ? Math.max(0, Number(selectedCar.totalSeats || 4) - Number(selectedCar.filledSeats || 0))
                            : 0;
                          const clubTripEst = calcRouteEst(club.pickupLat, club.pickupLng, club.dropLat, club.dropLng);
                          const isDropTarget = dragOverClubKey === club.key;
                          const clubReqIds = club.requests.map((r) => r.id);
                          const allClubSelected = clubReqIds.length > 0 && clubReqIds.every((id) => activeSelectedIds.includes(id));
                          const isExpanded = Boolean(expandedClubKeys[club.key]);
                          const colCount = isMaster ? 4 : 5;

                          return (
                            <React.Fragment key={club.key}>
                              <tr
                                onClick={() =>
                                  setExpandedClubKeys((prev) => ({
                                    ...prev,
                                    [club.key]: !prev[club.key],
                                  }))
                                }
                                onDragOver={(e) => {
                                  if (isMaster) return;
                                  e.preventDefault();
                                  if (dragOverClubKey !== club.key) setDragOverClubKey(club.key);
                                }}
                                onDragLeave={() => {
                                  if (dragOverClubKey === club.key) setDragOverClubKey(null);
                                }}
                                onDrop={(e) => {
                                  if (isMaster) return;
                                  e.preventDefault();
                                  setDragOverClubKey(null);
                                  const droppedId = e.dataTransfer.getData('text/plain') || draggingReqId;
                                  setDraggingReqId(null);
                                  if (!droppedId) return;
                                  const idsToMove = activeSelectedIds.includes(droppedId) ? activeSelectedIds : [droppedId];
                                  moveEmployeesToClub(idsToMove, club.key);
                                  setExpandedClubKeys((prev) => ({ ...prev, [club.key]: true }));
                                }}
                                style={{
                                  cursor: 'pointer',
                                  background: isDropTarget
                                    ? 'rgba(16,185,129,0.12)'
                                    : isExpanded
                                    ? 'rgba(15,23,42,0.025)'
                                    : undefined,
                                  outline: isDropTarget ? '2px dashed #10b981' : undefined,
                                  outlineOffset: isDropTarget ? -2 : undefined,
                                }}
                              >
                                <td style={{ ...s.td, whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedClubKeys((prev) => ({
                                          ...prev,
                                          [club.key]: !prev[club.key],
                                        }))
                                      }
                                      aria-label={isExpanded ? 'Collapse club details' : 'Expand club details'}
                                      style={{
                                        width: 24,
                                        height: 24,
                                        borderRadius: 7,
                                        border: '1px solid var(--fp-border, #e2e8f0)',
                                        background: isExpanded ? '#0f172a' : 'var(--fp-surface, #fff)',
                                        color: isExpanded ? '#fff' : '#334155',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                    </button>
                                    {!isMaster && club.requests.length > 0 && (
                                      <input
                                        type="checkbox"
                                        checked={allClubSelected}
                                        title="Select all employees in this club"
                                        onChange={() => {
                                          if (allClubSelected) {
                                            setSelectedClubReqIds((prev) => prev.filter((id) => !clubReqIds.includes(id)));
                                          } else {
                                            setSelectedClubReqIds((prev) => Array.from(new Set([...prev, ...clubReqIds])));
                                          }
                                        }}
                                        style={{ width: 15, height: 15, accentColor: '#10b981', cursor: 'pointer' }}
                                      />
                                    )}
                                  </div>
                                </td>

                                <td style={{ ...s.td, minWidth: 240 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
                                    <strong style={{ fontSize: 13.5, color: 'var(--fp-text, #0f172a)' }}>{club.pickupArea}</strong>
                                    {club.dropArea && (
                                      <>
                                        <span style={{ color: '#64748b', fontWeight: 700 }}>→</span>
                                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444', flexShrink: 0 }} />
                                        <strong style={{ fontSize: 13.5, color: 'var(--fp-text, #0f172a)' }}>{club.dropArea}</strong>
                                      </>
                                    )}
                                  </div>
                                  <div style={{ ...s.muted, fontSize: 11.5, marginTop: 2 }}>
                                    {club.isCustom ? 'Custom Club' : `Auto-Clubbed (≤ ${clubRadiusKm} km)`} ·{' '}
                                    <span style={{ color: isExpanded ? '#059669' : '#2563eb', fontWeight: 600 }}>
                                      {isExpanded ? 'Hide employees' : 'Click row to move / reclub'}
                                    </span>
                                  </div>
                                </td>

                                <td style={{ ...s.td, whiteSpace: 'nowrap' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <div style={{ display: 'flex', alignItems: 'center' }}>
                                      {club.requests.slice(0, 4).map((r, i) => (
                                        <div key={r.id} style={{ marginLeft: i > 0 ? -8 : 0, zIndex: 10 - i }}>
                                          <EmployeeAvatar
                                            name={r.customerName || 'Employee'}
                                            gender={r.customerGender}
                                            status="ASSIGNED"
                                            size={28}
                                          />
                                        </div>
                                      ))}
                                      {club.requests.length > 4 && (
                                        <span style={{ marginLeft: 4, fontSize: 11, fontWeight: 800, color: '#475569' }}>
                                          +{club.requests.length - 4}
                                        </span>
                                      )}
                                    </div>
                                    <div style={{ display: 'flex', gap: 5 }}>
                                      <span style={{ ...s.badge, background: '#ede9fe', color: '#5b21b6' }}>
                                        {club.requests.length} {club.requests.length === 1 ? 'User' : 'Users'}
                                      </span>
                                      <span style={{ ...s.badge, background: '#fef3c7', color: '#b45309' }}>
                                        {club.seatsNeeded} {club.seatsNeeded === 1 ? 'Seat' : 'Seats'}
                                      </span>
                                    </div>
                                  </div>
                                </td>

                                <td style={{ ...s.td, whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                                  {clubTripEst || club.requests.length > 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => setClubRoutePreview({ club })}
                                      title="Click to preview all employees & route on Ola Maps"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                        padding: '5px 10px',
                                        borderRadius: 999,
                                        border: '1px solid rgba(37,99,235,0.28)',
                                        background: 'rgba(37,99,235,0.08)',
                                        color: '#1d4ed8',
                                        fontSize: 12.5,
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      <MapPin size={13} />
                                      <span>{clubTripEst ? clubTripEst.label : 'Preview route'}</span>
                                    </button>
                                  ) : (
                                    <span style={s.muted}>—</span>
                                  )}
                                </td>

                                {!isMaster && (
                                  <td style={s.td} onClick={(e) => e.stopPropagation()}>
                                    {club.requests.length === 0 ? (
                                      <span style={s.muted}>Drop employee here</span>
                                    ) : activeCars.length === 0 ? (
                                      <span style={s.muted}>No vehicles available</span>
                                    ) : (
                                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                        <SearchableSelect
                                          value={defaultCarId}
                                          onChange={(v) => setClubAssignDraft((prev) => ({ ...prev, [club.key]: v }))}
                                          searchPlaceholder="Search vehicle, plate, or driver..."
                                          style={{ flex: 1, minWidth: 190, height: 34, fontSize: 12 }}
                                          options={activeCars.map((c) => {
                                            const free = Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0));
                                            return {
                                              value: c.driverId,
                                              label: `${c.vehicleModel || c.carType} • ${c.vehicleRegistration} (${c.driverName})`,
                                              sublabel: `${c.carType || 'Sedan'} · ${free}/${c.totalSeats} seats free`,
                                            };
                                          })}
                                        />
                                        <button
                                          type="button"
                                          disabled={!defaultCarId || selectedFree === 0}
                                          onClick={() =>
                                            handleAssignClub(
                                              club.key,
                                              club.requests.map((r) => r.id),
                                              club.seatsNeeded
                                            )
                                          }
                                          style={{ ...s.btnGreen, height: 34, padding: '0 11px', whiteSpace: 'nowrap', flexShrink: 0, opacity: !defaultCarId || selectedFree === 0 ? 0.45 : 1 }}
                                        >
                                          Assign ({club.requests.length})
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                )}
                              </tr>

                              {isExpanded && (
                                <tr style={{ background: 'var(--fp-surface-2, #f8fafc)' }}>
                                  <td colSpan={colCount} style={{ padding: '12px 16px 14px 44px', borderBottom: '1px solid var(--fp-border, #e2e8f0)' }}>
                                    {club.requests.length === 0 ? (
                                      <div style={{ padding: '14px 12px', borderRadius: 12, border: '1px dashed #cbd5e1', textAlign: 'center', fontSize: 12.5, color: '#64748b' }}>
                                        Empty club — drag &amp; drop an employee row here or select employees and move them into this club.
                                      </div>
                                    ) : (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                        <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748b' }}>
                                          Employees in Club ({club.requests.length}) — Drag to another club row or use Move / Reclub
                                        </div>
                                        {club.requests.map((r) => {
                                          const tripEst = calcRouteEst(r.pickupLat, r.pickupLng, r.dropLat, r.dropLng);
                                          const isChecked = activeSelectedIds.includes(r.id);
                                          const isDragging = draggingReqId === r.id;
                                          const otherClubs = visibleClubs.filter((cl) => cl.key !== club.key);
                                          return (
                                            <div
                                              key={r.id}
                                              draggable={!isMaster}
                                              onDragStart={(e) => {
                                                setDraggingReqId(r.id);
                                                e.dataTransfer.setData('text/plain', r.id);
                                                e.dataTransfer.effectAllowed = 'move';
                                              }}
                                              onDragEnd={() => {
                                                setDraggingReqId(null);
                                                setDragOverClubKey(null);
                                              }}
                                              style={{
                                                padding: '9px 12px',
                                                borderRadius: 12,
                                                border: isChecked ? '1.5px solid #10b981' : '1px solid var(--fp-border, #e2e8f0)',
                                                background: isChecked ? 'rgba(16,185,129,0.08)' : 'var(--fp-surface, #fff)',
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                gap: 10,
                                                flexWrap: 'wrap',
                                                opacity: isDragging ? 0.5 : 1,
                                              }}
                                            >
                                              <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 260, flex: 1 }}>
                                                {!isMaster && (
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                                    <GripVertical size={15} color="#94a3b8" style={{ cursor: 'grab' }} />
                                                    <input
                                                      type="checkbox"
                                                      checked={isChecked}
                                                      onChange={() => toggleSelectReq(r.id)}
                                                      aria-label={`Select ${r.customerName}`}
                                                      style={{ width: 15, height: 15, accentColor: '#10b981', cursor: 'pointer' }}
                                                    />
                                                  </div>
                                                )}
                                                <EmployeeAvatar
                                                  name={r.customerName || 'Employee'}
                                                  gender={r.customerGender}
                                                  status="ASSIGNED"
                                                  size={32}
                                                />
                                                <div style={{ minWidth: 0, flex: 1 }}>
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                    <strong style={{ fontSize: 13.5 }}>{r.customerName}</strong>
                                                    <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
                                                      {Number(r.seatsRequested || 1)} seat{Number(r.seatsRequested || 1) > 1 ? 's' : ''}
                                                    </span>
                                                    {r.requestType === 'SCHEDULED' && r.scheduledAt && (
                                                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#b45309', background: '#fef3c7', padding: '1px 6px', borderRadius: 999 }}>
                                                        {fmtDate(r.scheduledAt)} · {fmtTime(r.scheduledAt)}
                                                      </span>
                                                    )}
                                                    {tripEst && (
                                                      <button
                                                        type="button"
                                                        onClick={(e) => {
                                                          e.stopPropagation();
                                                          setClubRoutePreview({ club, initialReqId: r.id });
                                                        }}
                                                        title={`Preview ${r.customerName}'s route & ETA on Ola Maps`}
                                                        style={{
                                                          display: 'inline-flex',
                                                          alignItems: 'center',
                                                          gap: 4,
                                                          padding: '1px 7px',
                                                          borderRadius: 999,
                                                          border: '1px solid rgba(37,99,235,0.26)',
                                                          background: 'rgba(37,99,235,0.08)',
                                                          color: '#2563EB',
                                                          fontSize: 11,
                                                          fontWeight: 700,
                                                          cursor: 'pointer',
                                                        }}
                                                      >
                                                        <MapPin size={11} />
                                                        {tripEst.label}
                                                      </button>
                                                    )}
                                                    {needsNightGuard(r.customerGender, r.scheduledAt || r.createdAt) && <GuardBadge />}
                                                    <VRCallButton tokenKey="fp_admin_token" targetRole="CUSTOMER" targetId={r.customerId} targetName={r.customerName} size={24} />
                                                  </div>
                                                  <div style={{ ...s.muted, marginTop: 2 }}>
                                                    {r.pickupAddress} → {r.dropAddress}
                                                  </div>
                                                </div>
                                              </div>

                                              {!isMaster && (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                  <SearchableSelect
                                                    value=""
                                                    placeholder="Reclub to..."
                                                    searchPlaceholder="Search club..."
                                                    style={{ width: 195, height: 32, fontSize: 12 }}
                                                    onChange={(targetKey) => {
                                                      if (!targetKey) return;
                                                      moveEmployeesToClub([r.id], targetKey);
                                                      if (targetKey !== '__NEW_CLUB__') {
                                                        setExpandedClubKeys((prev) => ({ ...prev, [targetKey]: true }));
                                                      }
                                                    }}
                                                    options={[
                                                      ...otherClubs.map((cl) => ({
                                                        value: cl.key,
                                                        label: `${cl.pickupArea}${cl.dropArea ? ` → ${cl.dropArea}` : ''}`,
                                                        sublabel: `${cl.requests.length} user(s)`,
                                                      })),
                                                      { value: '__NEW_CLUB__', label: '+ New Custom Club' },
                                                    ]}
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setEmpMoveModal({
                                                        req: r,
                                                        currentClubKey: club.key,
                                                        currentClubLabel: club.label,
                                                        targetClubKey: otherClubs[0]?.key || '__NEW_CLUB__',
                                                        targetDriverId: defaultCarId,
                                                      });
                                                    }}
                                                    style={{ ...s.btnLightSm, height: 32, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                                  >
                                                    <ArrowRightLeft size={12} /> Move
                                                  </button>
                                                  {selectedCar && (
                                                    <button
                                                      type="button"
                                                      disabled={selectedFree < Number(r.seatsRequested || 1)}
                                                      onClick={async () => {
                                                        try {
                                                          const res = await adminApi.post(`/dispatch/requests/${r.id}/assign`, { driverId: selectedCar.driverId });
                                                          const seats = (res.data?.data?.assignedSeats || []).join(', ');
                                                          toast(`Assigned to ${selectedCar.vehicleRegistration} (Seat ${seats})`);
                                                          loadAll();
                                                        } catch (err: any) {
                                                          toast(err?.response?.data?.message || 'Unable to assign car', 'error');
                                                        }
                                                      }}
                                                      style={{ ...s.btnLightSm, height: 32, opacity: selectedFree < Number(r.seatsRequested || 1) ? 0.45 : 1 }}
                                                    >
                                                      Assign
                                                    </button>
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {showAdminRideModal && (
                  <div style={s.modalBackdrop} onClick={() => !adminRideBusy && setShowAdminRideModal(false)}>
                    <form
                      style={{
                        width: '100%',
                        maxWidth: 520,
                        maxHeight: '90vh',
                        overflowY: 'auto',
                        background: 'var(--fp-surface, #fff)',
                        borderRadius: 20,
                        padding: 22,
                        boxShadow: '0 24px 60px rgba(15,23,42,0.28)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!adminRideForm.customerId) {
                          toast('Please select an employee', 'error');
                          return;
                        }
                        if (!adminRideForm.pickupAddress.trim() || !adminRideForm.dropAddress.trim()) {
                          toast('Pickup and Drop addresses are required', 'error');
                          return;
                        }
                        setAdminRideBusy(true);
                        try {
                          const scheduledAt =
                            adminRideForm.requestType === 'SCHEDULED'
                              ? `${adminRideForm.scheduledDate}T${adminRideForm.scheduledTime || '09:00'}`
                              : undefined;
                          const res = await adminApi.post('/dispatch/requests', {
                            customerId: adminRideForm.customerId,
                            pickupAddress: adminRideForm.pickupAddress.trim(),
                            dropAddress: adminRideForm.dropAddress.trim(),
                            requestType: adminRideForm.requestType,
                            scheduledAt,
                            seatsRequested: adminRideForm.seatsRequested,
                            driverId: adminRideForm.driverId || undefined,
                            notes: adminRideForm.notes.trim() || 'Booked by Admin',
                          });
                          const d = res.data?.data || {};
                          toast(
                            d.status === 'ASSIGNED'
                              ? `Ride created & assigned (Seat ${(d.assignedSeats || []).join(', ')})!`
                              : 'Ride created for employee!'
                          );
                          setShowAdminRideModal(false);
                          loadAll();
                        } catch (err: any) {
                          toast(err?.response?.data?.message || 'Unable to create ride', 'error');
                        } finally {
                          setAdminRideBusy(false);
                        }
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <strong style={{ fontSize: 17 }}>Create Ride for Employee</strong>
                          <div style={s.muted}>Book on behalf of any employee if they face an issue</div>
                        </div>
                        <button type="button" onClick={() => !adminRideBusy && setShowAdminRideModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                          <X size={18} />
                        </button>
                      </div>

                      <div>
                        <label style={s.lbl}>Select Employee <span style={{ color: '#dc2626' }}>*</span></label>
                        <SearchableSelect
                          value={adminRideForm.customerId}
                          onChange={(cid) => {
                            const c = customers.find((x) => x.id === cid);
                            setAdminRideForm((prev) => ({
                              ...prev,
                              customerId: cid,
                              pickupAddress: c?.preferredPickup || c?.homeAddress || prev.pickupAddress,
                              dropAddress: c?.preferredDrop || c?.officeAddress || prev.dropAddress,
                              scheduledTime: c?.preferredTime || prev.scheduledTime,
                            }));
                          }}
                          placeholder="Choose employee..."
                          searchPlaceholder="Search employee name or mobile..."
                          options={customers.map((c) => ({
                            value: c.id,
                            label: `${c.fullName} (${c.mobileNumber})`,
                            sublabel: [c.preferredPickup, c.preferredDrop].filter(Boolean).join(' → ') || undefined,
                          }))}
                        />
                      </div>

                      <div>
                        <label style={s.lbl}>Pickup Address <span style={{ color: '#dc2626' }}>*</span></label>
                        <PlaceAutocompleteInput
                          tokenKey="fp_admin_token"
                          style={s.inp}
                          placeholder="Pickup location"
                          value={adminRideForm.pickupAddress}
                          onChange={(v) => setAdminRideForm((p) => ({ ...p, pickupAddress: v }))}
                        />
                      </div>

                      <div>
                        <label style={s.lbl}>Drop Address <span style={{ color: '#dc2626' }}>*</span></label>
                        <PlaceAutocompleteInput
                          tokenKey="fp_admin_token"
                          style={s.inp}
                          placeholder="Drop location"
                          value={adminRideForm.dropAddress}
                          onChange={(v) => setAdminRideForm((p) => ({ ...p, dropAddress: v }))}
                        />
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <div>
                          <label style={s.lbl}>Ride Type</label>
                          <SearchableSelect
                            value={adminRideForm.requestType}
                            onChange={(v) => setAdminRideForm((p) => ({ ...p, requestType: v as 'NOW' | 'SCHEDULED' }))}
                            searchPlaceholder="Search type..."
                            options={[
                              { value: 'NOW', label: 'Ride Now' },
                              { value: 'SCHEDULED', label: 'Scheduled Ride' },
                            ]}
                          />
                        </div>
                        <div>
                          <label style={s.lbl}>Seats Requested</label>
                          <input
                            type="number"
                            min={1}
                            max={6}
                            style={s.inp}
                            value={adminRideForm.seatsRequested}
                            onChange={(e) => setAdminRideForm((p) => ({ ...p, seatsRequested: Math.max(1, Math.min(6, Number(e.target.value) || 1)) }))}
                          />
                        </div>
                      </div>

                      {adminRideForm.requestType === 'SCHEDULED' && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                          <div>
                            <label style={s.lbl}>Date</label>
                            <DateInputDMY
                              style={s.inp}
                              value={adminRideForm.scheduledDate}
                              onChange={(v) => setAdminRideForm((p) => ({ ...p, scheduledDate: v }))}
                            />
                          </div>
                          <div>
                            <label style={s.lbl}>Pickup Time</label>
                            <input
                              type="time"
                              style={s.inp}
                              value={adminRideForm.scheduledTime}
                              onChange={(e) => setAdminRideForm((p) => ({ ...p, scheduledTime: e.target.value }))}
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label style={s.lbl}>Assign Vehicle Now (Optional)</label>
                        <SearchableSelect
                          value={adminRideForm.driverId}
                          onChange={(v) => setAdminRideForm((p) => ({ ...p, driverId: v }))}
                          placeholder="Leave Pending (Club Later)"
                          searchPlaceholder="Search vehicle plate, model, or driver..."
                          options={[
                            { value: '', label: 'Leave Pending (Auto-Club Later)' },
                            ...activeCars.map((c) => {
                              const free = Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0));
                              return {
                                value: c.driverId,
                                label: `${c.vehicleModel || c.carType} • ${c.vehicleRegistration} (${c.driverName})`,
                                sublabel: `${c.carType || 'Sedan'} · ${free}/${c.totalSeats} seats free`,
                                disabled: free < adminRideForm.seatsRequested,
                              };
                            }),
                          ]}
                        />
                      </div>

                      <div>
                        <label style={s.lbl}>Issue / Note (Optional)</label>
                        <input
                          style={s.inp}
                          placeholder="e.g. Employee app issue — booked by Admin"
                          value={adminRideForm.notes}
                          onChange={(e) => setAdminRideForm((p) => ({ ...p, notes: e.target.value }))}
                        />
                      </div>

                      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                        <button type="button" style={s.btnLight} onClick={() => setShowAdminRideModal(false)} disabled={adminRideBusy}>
                          Cancel
                        </button>
                        <button type="submit" disabled={adminRideBusy} style={{ ...s.btnGreen, height: 40, padding: '0 18px' }}>
                          {adminRideBusy ? 'Creating...' : adminRideForm.driverId ? 'Create & Assign Ride' : 'Create Ride'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {empMoveModal && (
                  <div style={s.modalBackdrop} onClick={() => setEmpMoveModal(null)}>
                    <div
                      style={{
                        width: '100%',
                        maxWidth: 480,
                        background: 'var(--fp-surface, #fff)',
                        borderRadius: 20,
                        padding: 22,
                        boxShadow: '0 24px 60px rgba(15,23,42,0.28)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 14,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <div>
                          <strong style={{ fontSize: 17 }}>Move / Reassign Employee</strong>
                          <div style={{ ...s.muted, marginTop: 2 }}>
                            {empMoveModal.req.customerName} · {Number(empMoveModal.req.seatsRequested || 1)} seat(s) · Current: {empMoveModal.currentClubLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEmpMoveModal(null)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                        >
                          <X size={18} />
                        </button>
                      </div>

                      <div style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--fp-surface-2, #f8fafc)', border: '1px solid var(--fp-border, #e2e8f0)', fontSize: 12.5 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
                          <span>{empMoveModal.req.pickupAddress}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#ef4444', flexShrink: 0 }} />
                          <span style={{ color: '#475569' }}>{empMoveModal.req.dropAddress}</span>
                        </div>
                      </div>

                      {/* Option 1: Move to another Location Club */}
                      <div style={{ padding: 14, borderRadius: 14, border: '1px solid var(--fp-border, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={s.lbl}>Option 1 — Move to Another Location Club</div>
                        <SearchableSelect
                          value={empMoveModal.targetClubKey}
                          onChange={(v) => setEmpMoveModal((m) => (m ? { ...m, targetClubKey: v } : m))}
                          searchPlaceholder="Search club location..."
                          options={[
                            ...visibleClubs
                              .filter((cl) => cl.key !== empMoveModal.currentClubKey)
                              .map((cl) => ({
                                value: cl.key,
                                label: cl.label,
                                sublabel: `${cl.requests.length} user(s) · ${cl.seatsNeeded} seat(s)`,
                              })),
                            { value: '__NEW_CLUB__', label: '+ Move to New Custom Club', sublabel: 'Split into its own club' },
                          ]}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            moveEmployeesToClub([empMoveModal.req.id], empMoveModal.targetClubKey);
                            setEmpMoveModal(null);
                          }}
                          style={{ ...s.btnLight, height: 38, justifyContent: 'center', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        >
                          <ArrowRightLeft size={14} /> Move to Selected Club
                        </button>
                      </div>

                      {/* Option 2: Assign Directly to Another Vehicle */}
                      <div style={{ padding: 14, borderRadius: 14, border: '1px solid rgba(16,185,129,0.4)', background: 'rgba(16,185,129,0.05)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={s.lbl}>Option 2 — Assign Directly to Vehicle</div>
                        {activeCars.length === 0 ? (
                          <div style={s.muted}>No vehicles available.</div>
                        ) : (
                          <>
                            <SearchableSelect
                              value={empMoveModal.targetDriverId}
                              onChange={(v) => setEmpMoveModal((m) => (m ? { ...m, targetDriverId: v } : m))}
                              searchPlaceholder="Search vehicle plate, model, or driver..."
                              options={activeCars.map((c) => {
                                const free = Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0));
                                return {
                                  value: c.driverId,
                                  label: `${c.vehicleModel || c.carType} • ${c.vehicleRegistration} (${c.driverName})`,
                                  sublabel: `${c.carType || 'Sedan'} · ${free}/${c.totalSeats} seats free`,
                                  disabled: free < Number(empMoveModal.req.seatsRequested || 1),
                                };
                              })}
                            />
                            <button
                              type="button"
                              disabled={!empMoveModal.targetDriverId}
                              onClick={async () => {
                                const targetCar = activeCars.find((c) => c.driverId === empMoveModal.targetDriverId);
                                if (!targetCar) return;
                                try {
                                  const res = await adminApi.post(`/dispatch/requests/${empMoveModal.req.id}/assign`, { driverId: targetCar.driverId });
                                  const seats = (res.data?.data?.assignedSeats || []).join(', ');
                                  toast(`Assigned ${empMoveModal.req.customerName} to ${targetCar.vehicleRegistration} (Seat ${seats})`);
                                  setEmpMoveModal(null);
                                  loadAll();
                                } catch (err: any) {
                                  toast(err?.response?.data?.message || 'Unable to assign vehicle', 'error');
                                }
                              }}
                              style={{ ...s.btnGreen, height: 38, justifyContent: 'center' }}
                            >
                              Assign to Selected Vehicle
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {isMaster && activeNav === 'admins' && (() => {
            const companyAdmins = adminsList.filter((a) => a.adminRole !== 'MASTER_ADMIN');
            const totalRev = bookings.filter((b) => b.status !== 'NOT_COMING').reduce((acc, b) => acc + Number(b.fareAmount || seatFare), 0);
            const activeRidesCnt = rides.filter((r) => r.status === 'RIDE_STARTED').length;
            const totalCompanies = Array.from(new Set(companyAdmins.map((a) => a.companyName || 'WAQT Ride'))).length;
            return (
              <div className="fp-admin-page" style={{ ...s.page, maxWidth: 1280, margin: '0 auto', width: '100%' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Companies Directory</h2>
                  <div style={{ ...s.muted, marginTop: 4 }}>
                    Select any company card below to inspect its fleet, rides, users, drivers, and reports in Read-Only mode.
                  </div>
                </div>

                <div className="fp-kpi-grid" style={s.kpiGrid}>
                  <div style={s.kpiCard}><div style={s.lbl}>Companies</div><div style={{ fontSize: 24, fontWeight: 800, color: '#0284c7' }}>{totalCompanies}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>Company Admins</div><div style={{ fontSize: 24, fontWeight: 800 }}>{companyAdmins.length}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>All Users</div><div style={{ fontSize: 24, fontWeight: 800 }}>{customers.length}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>All Drivers</div><div style={{ fontSize: 24, fontWeight: 800, color: '#16a34a' }}>{drivers.length}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>Active Rides</div><div style={{ fontSize: 24, fontWeight: 800, color: '#16a34a' }}>{activeRidesCnt}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>Total Revenue</div><div style={{ fontSize: 24, fontWeight: 800, color: '#16a34a' }}>₹{totalRev.toFixed(2)}</div></div>
                </div>

                {companyAdmins.length === 0 ? (
                  <div style={{ ...s.panelBox, textAlign: 'center', padding: 36 }}>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>No companies registered yet</div>
                    <div style={{ ...s.muted, marginTop: 4 }}>Company admin accounts will appear here as cards once created.</div>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: 16 }}>
                    {companyAdmins.map((a) => {
                      const cname = a.companyName || 'WAQT Ride';
                      const initials = cname.split(/\s+/).map((w: string) => w[0]).join('').slice(0, 2).toUpperCase() || 'WR';
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setMasterScope(a.id);
                            switchNav('dashboard');
                          }}
                          style={{
                            ...s.panelBox,
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 14,
                            padding: 20,
                            transition: 'transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                              <div
                                style={{
                                  width: 46,
                                  height: 46,
                                  borderRadius: 14,
                                  background: 'linear-gradient(135deg, #10B981, #047857)',
                                  color: '#ffffff',
                                  fontWeight: 800,
                                  fontSize: 16,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {initials}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--fp-text, #0f172a)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {cname}
                                </div>
                                <div style={{ fontSize: 12.5, color: 'var(--fp-muted, #64748b)', marginTop: 2 }}>
                                  {a.fullName}
                                </div>
                              </div>
                            </div>
                            <span style={{ ...s.badge, background: a.isActive ? '#dcfce7' : '#fee2e2', color: a.isActive ? '#15803d' : '#b91c1c', flexShrink: 0 }}>
                              {a.isActive ? 'ACTIVE' : 'INACTIVE'}
                            </span>
                          </div>

                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(2, 1fr)',
                              gap: 10,
                              padding: '10px 12px',
                              borderRadius: 12,
                              background: 'var(--fp-surface-2, #f8fafc)',
                              border: '1px solid var(--fp-border, #e2e8f0)',
                              fontSize: 12,
                            }}
                          >
                            <div>
                              <div style={s.lbl}>Admin Mobile</div>
                              <div style={{ fontWeight: 700, marginTop: 2 }}>{a.mobileNumber}</div>
                            </div>
                            <div>
                              <div style={s.lbl}>Since</div>
                              <div style={{ fontWeight: 700, marginTop: 2 }}>{a.createdAt ? fmtDate(a.createdAt) : '—'}</div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 800,
                                color: '#b45309',
                                background: '#fef3c7',
                                padding: '4px 9px',
                                borderRadius: 999,
                              }}
                            >
                              READ-ONLY ACCESS
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 800, color: '#059669' }}>
                              Open Dashboard →
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {activeNav === 'dashboard' && (() => {
            const toIstDateKey = (raw?: string | null) => {
              if (!raw) return '';
              const s = String(raw).trim();
              if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
              const d = new Date(s);
              if (Number.isNaN(d.getTime())) return s.slice(0, 10);
              const ist = new Date(d.getTime() + 330 * 60 * 1000);
              return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
            };
            const todayKey = toIstDateKey(new Date().toISOString());
            const isToday = (raw?: string | null) => toIstDateKey(raw) === todayKey;

            const onlineDrvCount = drivers.filter((d) => d.internetConnected || d.rideStatus === 'RIDE_STARTED' || d.latitude != null).length;
            const totalVehCount = Math.max(fleetVehicles.length, drivers.filter((d) => d.vehicleRegistration).length);
            const activeVehCount = drivers.filter((d) => d.vehicleRegistration && (d.rideStatus === 'RIDE_STARTED' || d.internetConnected)).length;

            const todayDispatchReqs = dispatchRequests.filter((dr) => isToday(dr.scheduledAt || dr.createdAt));
            const todayCancelledDispatch = [
              ...cancelledDispatchReqs,
              ...dispatchRequests.filter((dr) => dr.status === 'CANCELLED' || dr.status === 'NOT_COMING'),
            ].filter((dr, idx, arr) => arr.findIndex((x) => x.id === dr.id) === idx && isToday(dr.updatedAt || dr.scheduledAt || dr.createdAt));

            const activeDispatchReqs = todayDispatchReqs.filter((dr) => dr.status === 'ASSIGNED' || dr.status === 'IN_PROGRESS');
            const pendingDispatchReqs = todayDispatchReqs.filter((dr) => dr.status === 'PENDING');
            const completedDispatchReqs = todayDispatchReqs.filter((dr) => dr.status === 'COMPLETED');

            // Group today's active rides by driver/vehicle
            const activeCarsMap = new Map<string, {
              driverId: string;
              driverName: string;
              vehicleRegistration: string;
              carType: string;
              totalSeats: number;
              passengers: any[];
            }>();
            activeDispatchReqs.forEach((dr) => {
              const key = dr.driverId || `unassigned-${dr.id}`;
              if (!activeCarsMap.has(key)) {
                activeCarsMap.set(key, {
                  driverId: dr.driverId || '',
                  driverName: dr.driverName || 'Assigned Driver',
                  vehicleRegistration: dr.vehicleRegistration || '—',
                  carType: dr.carType || 'Sedan',
                  totalSeats: Number(dr.totalSeats || 4),
                  passengers: [],
                });
              }
              activeCarsMap.get(key)!.passengers.push(dr);
            });
            rides.filter((r) => r.status === 'RIDE_STARTED' && isToday(r.startTime)).forEach((r) => {
              if (!activeCarsMap.has(r.driverId)) {
                activeCarsMap.set(r.driverId, {
                  driverId: r.driverId,
                  driverName: r.driverName,
                  vehicleRegistration: r.vehicleRegistration || '—',
                  carType: r.carType || 'Sedan',
                  totalSeats: Number(r.totalSeats || 4),
                  passengers: bookings
                    .filter((b) => b.rideId === r.id && b.status !== 'NOT_COMING')
                    .map((b) => ({
                      id: b.id,
                      customerName: b.customerName,
                      assignedSeats: b.seatNumber ? [b.seatNumber] : [],
                      pickupAddress: b.pickupStop,
                      dropAddress: b.dropStop,
                      status: b.status,
                    })),
                });
              }
            });
            const activeRideGroups = Array.from(activeCarsMap.values());

            const activeRidesCount = activeRideGroups.length;
            const completedRidesCount = rides.filter((r) => r.status === 'RIDE_ENDED' && isToday(r.endTime || r.startTime)).length + completedDispatchReqs.length;
            const cancelledBookingsCount = bookings.filter((b) => b.status === 'NOT_COMING' && isToday(b.createdAt)).length + todayCancelledDispatch.length;
            const todayBookings = bookings.filter((b) => isToday(b.createdAt));
            const todayRevenue = todayBookings
              .filter((b) => b.status !== 'NOT_COMING')
              .reduce((acc, b) => acc + Number(b.fareAmount || seatFare), 0);

            // Today's seat bookings (dispatch ride_requests + legacy ride_bookings)
            const recentSeatBookings = [
              ...todayDispatchReqs.map((dr) => ({
                id: dr.id,
                code: String(dr.id || '').toUpperCase().slice(0, 12),
                customerName: dr.customerName || 'Passenger',
                driverName: dr.driverName || 'Awaiting Driver',
                vehicleRegistration: dr.vehicleRegistration || '',
                seatsLabel: (dr.assignedSeats || []).length > 0 ? (dr.assignedSeats || []).join(', ') : `${dr.seatsRequested || 1} seat`,
                pickup: dr.pickupAddress || '',
                drop: dr.dropAddress || '',
                status: dr.status || 'PENDING',
                createdAt: dr.scheduledAt || dr.createdAt,
                fare: dr.status === 'CANCELLED' || dr.status === 'NOT_COMING' ? 0 : Number(seatFare),
              })),
              ...todayBookings.map((b) => ({
                id: b.id,
                code: `BK-${String(b.id).slice(0, 8).toUpperCase()}`,
                customerName: b.customerName || 'Passenger',
                driverName: b.driverName || 'Driver',
                vehicleRegistration: b.vehicleRegistration || '',
                seatsLabel: b.seatNumber || '1A',
                pickup: b.pickupStop || '',
                drop: b.dropStop || '',
                status: b.status || 'CONFIRMED',
                createdAt: b.createdAt,
                fare: b.status === 'NOT_COMING' ? 0 : Number(b.fareAmount || seatFare),
              })),
            ].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

            const days7 = Array.from({ length: 7 }).map((_, idx) => {
              const dt = new Date(Date.now() + 330 * 60 * 1000);
              dt.setUTCDate(dt.getUTCDate() - (6 - idx));
              const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
              const dayBookings = bookings.filter((b) => toIstDateKey(b.createdAt) === key && b.status !== 'NOT_COMING');
              const dayDispatch = dispatchRequests.filter(
                (dr) => toIstDateKey(dr.createdAt || dr.scheduledAt) === key && dr.status !== 'CANCELLED' && dr.status !== 'NOT_COMING'
              );
              const dayRev = dayBookings.reduce((acc, b) => acc + Number(b.fareAmount || seatFare), 0);
              return {
                key,
                label: dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }),
                count: dayBookings.length + dayDispatch.length,
                rev: dayRev,
              };
            });

            return (
              <div className="fp-admin-page" style={s.page}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Today&apos;s Overview ({fmtDate(todayKey)})</h2>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Live rides, drivers, passengers, and bookings for today. View all-time totals in Reports.</p>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {pendingDispatchReqs.length > 0 && (
                      <button type="button" style={s.btnGreen} onClick={() => switchNav('dispatch')}>
                        Assign Today&apos;s Pending ({pendingDispatchReqs.length})
                      </button>
                    )}
                    <button type="button" style={s.btnLight} onClick={() => switchNav('reports')}>
                      View All-Time Totals →
                    </button>
                  </div>
                </div>

                <div
                  className="fp-kpi-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                    gap: 8,
                  }}
                >
                  {([
                    { label: 'Online Drivers', value: onlineDrvCount, color: '#16a34a', onClick: () => switchNav('map') },
                    { label: 'Active Vehicles', value: `${activeVehCount} / ${totalVehCount}`, color: '#0284c7', onClick: () => switchNav('vehicles') },
                    { label: 'Active Rides', value: activeRidesCount, color: '#16a34a', onClick: () => { setStateFilter('RIDE_STARTED'); switchNav('explorer'); } },
                    { label: 'Pending', value: pendingDispatchReqs.length, color: '#d97706', onClick: () => switchNav('dispatch') },
                    { label: 'Completed', value: completedRidesCount, color: '#0f172a', onClick: () => { setStateFilter('RIDE_ENDED'); switchNav('explorer'); } },
                    { label: 'Cancelled', value: cancelledBookingsCount, color: '#dc2626', onClick: () => { setStateFilter('CANCELLED'); switchNav('explorer'); } },
                    { label: 'Revenue', value: `₹${todayRevenue.toFixed(0)}`, color: '#16a34a', onClick: () => switchNav('payments') },
                  ]).map((card) => (
                    <button
                      key={card.label}
                      type="button"
                      onClick={card.onClick}
                      style={{
                        ...s.kpiCard,
                        padding: '10px 12px',
                        borderRadius: 12,
                        textAlign: 'left',
                        cursor: 'pointer',
                        width: '100%',
                        minWidth: 0,
                        transition: 'transform 150ms ease, box-shadow 150ms ease',
                      }}
                    >
                      <div style={{ ...s.lbl, fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {card.label}
                      </div>
                      <div style={{ fontSize: 19, fontWeight: 800, marginTop: 3, color: card.color, whiteSpace: 'nowrap' }}>
                        {card.value}
                      </div>
                    </button>
                  ))}
                </div>

                {/* Primary Operational Row: Fits neatly in one screen with internal scroll per card */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 14, alignItems: 'stretch' }}>
                  <div
                    style={{
                      ...s.panelBox,
                      display: 'flex',
                      flexDirection: 'column',
                      height: 'clamp(320px, calc(100vh - 265px), 520px)',
                      padding: 14,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 14.5 }}>Active Rides — Drivers &amp; Passengers ({activeRideGroups.length})</h3>
                        <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 1 }}>Vehicles currently assigned or on trip</div>
                      </div>
                      <button type="button" style={s.btnLightSm} onClick={() => { setStateFilter('RIDE_STARTED'); switchNav('explorer'); }}>
                        View All Rides
                      </button>
                    </div>
                    <div style={{ flex: 1, overflowY: 'auto', paddingRight: 4 }}>
                    {activeRideGroups.length === 0 ? (
                      <div style={{ padding: '18px 0', color: '#64748b', fontSize: 13 }}>
                        No active rides right now. Assign a vehicle from <strong>Ride Requests &amp; Assign</strong> to see live driver &amp; passenger details here.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {activeRideGroups.map((grp) => {
                          const filled = grp.passengers.reduce((acc, p) => acc + Math.max(1, (p.assignedSeats || []).length), 0);
                          return (
                            <div key={grp.driverId || grp.vehicleRegistration} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#f8fafc' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                                <div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <strong style={{ fontSize: 14, color: '#0f172a' }}>{grp.driverName}</strong>
                                    {grp.driverId && (
                                      <VRCallButton
                                        tokenKey="fp_admin_token"
                                        targetRole="DRIVER"
                                        targetId={grp.driverId}
                                        targetName={grp.driverName}
                                        title="VR Call Driver"
                                        size={26}
                                      />
                                    )}
                                  </div>
                                  <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                                    <span style={{ fontFamily: 'monospace', fontWeight: 700, background: '#fef3c7', color: '#78350f', padding: '2px 6px', borderRadius: 5, marginRight: 6 }}>
                                      {grp.vehicleRegistration}
                                    </span>
                                    {grp.carType} · {filled}/{grp.totalSeats} seats filled
                                  </div>
                                </div>
                                {grp.driverId && (
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                    <button type="button" style={s.btnLightSm} onClick={() => { setSelectedDriverId(grp.driverId); switchNav('map'); }}>
                                      Live Map
                                    </button>
                                    {!isMaster && (
                                      <button
                                        type="button"
                                        style={{ ...s.btnLightSm, color: '#b45309', borderColor: '#fcd34d', background: '#fffbeb' }}
                                        onClick={() => {
                                          const reqIds = grp.passengers.map((p: any) => p.id).filter(Boolean);
                                          const needed = grp.passengers.reduce((acc: number, p: any) => acc + Math.max(1, Number(p.seatsRequested || 1)), 0);
                                          openReassignDriverModal(
                                            grp.driverId,
                                            grp.driverName,
                                            grp.vehicleRegistration || '',
                                            grp.passengers.length,
                                            needed,
                                            reqIds.length > 0 ? reqIds : undefined,
                                            'Vehicle breakdown',
                                            grp.passengers.map((p: any) => ({
                                              id: p.id,
                                              customerName: p.customerName || 'Employee',
                                              seatsRequested: Math.max(1, Number(p.seatsRequested || 1)),
                                              assignedSeats: Array.isArray(p.assignedSeats) ? p.assignedSeats : [],
                                              status: p.status,
                                            }))
                                          );
                                        }}
                                      >
                                        Reassign
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {grp.passengers.length === 0 ? (
                                  <div style={s.muted}>No passengers boarded yet.</div>
                                ) : (
                                  grp.passengers.map((p: any) => (
                                    <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '7px 9px', borderRadius: 9, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 12 }}>
                                      <div style={{ minWidth: 0, flex: 1 }}>
                                        <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                          {p.customerName || 'Passenger'}
                                          {(p.assignedSeats || []).length > 0 && (
                                            <span style={{ marginLeft: 6, padding: '1px 6px', borderRadius: 6, background: '#ede9fe', color: '#5b21b6', fontSize: 11, fontWeight: 800 }}>
                                              Seat {(p.assignedSeats || []).join(', ')}
                                            </span>
                                          )}
                                        </div>
                                        <div style={{ color: '#64748b', fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                                          {p.pickupAddress || '—'} → {p.dropAddress || '—'}
                                        </div>
                                      </div>
                                      <span style={{ ...s.badge, background: p.status === 'IN_PROGRESS' ? '#dbeafe' : '#dcfce7', color: p.status === 'IN_PROGRESS' ? '#1d4ed8' : '#15803d', flexShrink: 0 }}>
                                        {String(p.status || 'ASSIGNED').replace('_', ' ')}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    </div>
                  </div>

                  <div
                    style={{
                      ...s.panelBox,
                      display: 'flex',
                      flexDirection: 'column',
                      height: 'clamp(320px, calc(100vh - 265px), 520px)',
                      padding: 14,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexShrink: 0 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 14.5 }}>Recent Seat Bookings ({recentSeatBookings.length})</h3>
                        <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 1 }}>Latest passenger requests &amp; seat assignments</div>
                      </div>
                      {recentSeatBookings.length > 0 && (
                        <button type="button" style={s.btnLightSm} onClick={() => switchNav('dispatch')}>
                          View All
                        </button>
                      )}
                    </div>
                    <div style={{ flex: 1, overflowY: 'auto', paddingRight: 4 }}>
                    {recentSeatBookings.length === 0 ? (
                      <div style={{ padding: '18px 0', color: '#64748b', fontSize: 13 }}>No seat bookings recorded yet.</div>
                    ) : (
                      recentSeatBookings.map((b) => {
                        const isCancel = b.status === 'CANCELLED' || b.status === 'NOT_COMING';
                        const isPending = b.status === 'PENDING' || b.status === 'DELAYED';
                        const displayStatus = b.status === 'NOT_COMING' ? 'NO SHOW' : String(b.status).replace('_', ' ');
                        return (
                          <div key={b.id} style={{ padding: '9px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <strong style={{ fontSize: 13, color: '#0f172a' }}>
                                {b.customerName}
                                <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: '#5b21b6', background: '#ede9fe', padding: '1px 6px', borderRadius: 6 }}>
                                  Seat {b.seatsLabel}
                                </span>
                              </strong>
                              <span style={{ ...s.badge, background: isCancel ? '#fee2e2' : isPending ? '#fef3c7' : '#dcfce7', color: isCancel ? '#b91c1c' : isPending ? '#92400e' : '#15803d' }}>
                                {displayStatus}
                              </span>
                            </div>
                            <div style={{ fontSize: 12, color: '#475569', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {b.pickup || '—'} → {b.drop || '—'}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 3, fontSize: 11.5, color: '#64748b' }}>
                              <span>{b.driverName}{b.vehicleRegistration ? ` · ${b.vehicleRegistration}` : ''}</span>
                              <span>{b.createdAt ? `${fmtDate(b.createdAt)} ${fmtTime(b.createdAt)}` : ''}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                    </div>
                  </div>
                </div>

                {/* Trend Chart Moved Below Operational Info */}
                <div style={{ ...s.panelBox, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>7-Day Revenue &amp; Bookings Trend</h3>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#10b981' }}>
                      {days7.reduce((a, d) => a + d.count, 0)} bookings · ₹{days7.reduce((a, d) => a + d.rev, 0).toFixed(0)}
                    </span>
                  </div>
                  <div style={{ flex: 1, minHeight: 215, width: '100%' }}>
                    <ResponsiveContainer width="100%" height={215}>
                      <BarChart data={days7} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <RTooltip
                          contentStyle={{ background: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, color: '#f8fafc', fontSize: 12 }}
                          formatter={(val: unknown, name: unknown) => [name === 'rev' ? `₹${Number(val).toFixed(0)}` : String(val), name === 'rev' ? 'Revenue' : 'Bookings']}
                        />
                        <Bar dataKey="count" name="bookings" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={36} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            );
          })()}

          {activeNav === 'map' && (() => {
            const liveDrivers = drivers.filter((d) => d.rideStatus === 'RIDE_STARTED');
            const gpsDrivers = drivers.filter((d) => d.latitude != null && d.longitude != null);
            const idleDrivers = drivers.filter((d) => d.rideStatus !== 'RIDE_STARTED');
            const statusFiltered = mapFilterTab === 'LIVE' ? liveDrivers : mapFilterTab === 'IDLE' ? idleDrivers : drivers;
            const visibleDrivers = mapVehicleType ? statusFiltered.filter((d) => (d.carType || 'Sedan') === mapVehicleType) : statusFiltered;
            const carTypes = Array.from(new Set(['Sedan', 'SUV', 'Hatchback', '7 Seater', ...drivers.map((d) => d.carType).filter(Boolean)]));
            const drvRides = selectedDriver ? rides.filter((r) => r.driverId === selectedDriver.id) : [];
            const drvBookings = selectedDriver ? bookings.filter((b) => b.driverId === selectedDriver.id) : [];
            return (
              <div className="fp-admin-page" style={s.page}>
                <div className="fp-kpi-grid" style={s.kpiGrid}>
                  <div style={s.kpiCard}><div style={s.lbl}>Total Fleet</div><div style={{ fontSize: 22, fontWeight: 800 }}>{drivers.length}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>Live Ride</div><div style={{ fontSize: 22, fontWeight: 800, color: '#16a34a' }}>{liveDrivers.length}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>GPS Active</div><div style={{ fontSize: 22, fontWeight: 800, color: '#0369a1' }}>{gpsDrivers.length}</div></div>
                  <div style={s.kpiCard}><div style={s.lbl}>Idle</div><div style={{ fontSize: 22, fontWeight: 800, color: '#64748b' }}>{idleDrivers.length}</div></div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {([
                    { id: 'ALL' as const, label: `All (${drivers.length})` },
                    { id: 'LIVE' as const, label: `On Ride (${liveDrivers.length})` },
                    { id: 'IDLE' as const, label: `Idle (${idleDrivers.length})` },
                  ]).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setMapFilterTab(t.id)}
                      style={mapFilterTab === t.id ? s.btnDark : s.btnLight}
                    >
                      {t.label}
                    </button>
                  ))}
                  <SearchableSelect
                    style={{ width: 190 }}
                    value={mapVehicleType}
                    onChange={(v) => setMapVehicleType(v)}
                    ariaLabel="Filter by vehicle type"
                    searchPlaceholder="Search vehicle type..."
                    options={[
                      { value: '', label: 'All Vehicle Types' },
                      ...carTypes.map((ct) => ({ value: ct, label: ct })),
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 'min(100%, 240px)', maxWidth: 340, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {visibleDrivers.map((d) => {
                      const occCnt = Array.isArray(d.occupiedSeats) ? d.occupiedSeats.length : 0;
                      const totSeats = Number(d.totalSeats || 4);
                      const isFailedDrv = String(d.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE';
                      return (
                        <div key={d.id} onClick={() => setSelectedDriverId(d.id)} style={{ ...s.panelBox, cursor: 'pointer', borderColor: selectedDriverId === d.id ? '#111' : isFailedDrv ? '#FCA5A5' : '#e5e7eb', background: isFailedDrv ? '#FFFBFB' : undefined }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                              <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.fullName}</strong>
                              <VRCallButton
                                tokenKey="fp_admin_token"
                                targetRole="DRIVER"
                                targetId={d.id}
                                targetName={d.fullName}
                                title="VR Call Driver"
                                size={26}
                              />
                            </div>
                            <span
                              style={{
                                ...s.badge,
                                background: isFailedDrv ? '#FEE2E2' : d.rideStatus === 'RIDE_STARTED' ? '#dcfce7' : '#f1f5f9',
                                color: isFailedDrv ? '#B91C1C' : d.rideStatus === 'RIDE_STARTED' ? '#15803d' : '#475569',
                                border: isFailedDrv ? '1px solid #FCA5A5' : undefined,
                                flexShrink: 0,
                                fontWeight: 800,
                              }}
                            >
                              {isFailedDrv ? 'FAILED' : d.rideStatus === 'RIDE_STARTED' ? 'Live' : 'Idle'}
                            </span>
                          </div>
                          <div style={s.muted}>{d.vehicleRegistration || 'No Vehicle'} • {d.carType || 'Sedan'} • Seats: {occCnt}/{totSeats} filled</div>
                          <div style={s.muted}>GPS: {d.latitude ? `${d.latitude.toFixed(4)}, ${d.longitude.toFixed(4)}` : 'Waiting...'}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ flex: 2.5, minWidth: 'min(100%, 300px)', display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {(() => {
                      const selDispatch = selectedDriver
                        ? dispatchRequests.filter(
                            (dr) => dr.driverId === selectedDriver.id && (dr.status === 'ASSIGNED' || dr.status === 'IN_PROGRESS')
                          )
                        : [];
                      const selStops = [
                        ...selDispatch.map((dr, idx) => ({
                          id: `${dr.id}-p`,
                          pairId: dr.id,
                          kind: 'PICKUP' as const,
                          badgeText: `P${idx + 1}`,
                          customerName: dr.customerName || 'Passenger',
                          seats: Array.isArray(dr.assignedSeats) ? dr.assignedSeats : [],
                          label: dr.pickupAddress || 'Pickup',
                          lat: dr.pickupLat,
                          lng: dr.pickupLng,
                          status: dr.status,
                        })),
                        ...selDispatch.map((dr, idx) => ({
                          id: `${dr.id}-d`,
                          pairId: dr.id,
                          kind: 'DROP' as const,
                          badgeText: `D${idx + 1}`,
                          customerName: dr.customerName || 'Passenger',
                          seats: Array.isArray(dr.assignedSeats) ? dr.assignedSeats : [],
                          label: dr.dropAddress || 'Drop',
                          lat: dr.dropLat,
                          lng: dr.dropLng,
                          status: dr.status,
                        })),
                      ];
                      return (
                        <LiveFleetMap
                          drivers={visibleDrivers}
                          selectedDriverId={selectedDriverId}
                          stops={selStops}
                          onSelectDriver={(id) => setSelectedDriverId(id)}
                        />
                      );
                    })()}
                    {selectedDriver && (
                      <div style={s.panelBox}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <h3 style={{ margin: 0 }}>{selectedDriver.fullName}</h3>
                            {String(selectedDriver.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE' && (
                              <>
                                <span
                                  style={{
                                    padding: '3px 9px',
                                    borderRadius: 999,
                                    background: '#FEE2E2',
                                    color: '#B91C1C',
                                    border: '1px solid #FCA5A5',
                                    fontSize: 11,
                                    fontWeight: 900,
                                  }}
                                >
                                  FAILED / OUT OF SERVICE
                                </span>
                                {!isMaster && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await adminApi.patch(`/drivers/${selectedDriver.id}`, { availabilityStatus: 'AVAILABLE' });
                                        toast(`${selectedDriver.fullName} marked Back Online (Available)`);
                                        loadAll();
                                      } catch (err: any) {
                                        toast(err?.response?.data?.message || 'Unable to update vehicle status', 'error');
                                      }
                                    }}
                                    style={{
                                      ...s.btnLightSm,
                                      borderColor: '#6EE7B7',
                                      background: '#ECFDF5',
                                      color: '#047857',
                                      fontWeight: 800,
                                    }}
                                  >
                                    Mark Fixed / Online
                                  </button>
                                )}
                              </>
                            )}
                            <VRCallButton
                              tokenKey="fp_admin_token"
                              targetRole="DRIVER"
                              targetId={selectedDriver.id}
                              targetName={selectedDriver.fullName}
                              title="VR Call Driver (In-App)"
                            />
                            {selectedDriver.mobileNumber && (
                              <a
                                href={`tel:${String(selectedDriver.mobileNumber).replace(/[^\d+]/g, '')}`}
                                style={{ ...s.btnLightSm, textDecoration: 'none', color: '#059669', borderColor: 'rgba(16,185,129,0.4)', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                                title="Call driver directly via phone dialer"
                              >
                                Call {selectedDriver.mobileNumber}
                              </a>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {([
                              { id: 'OVERVIEW' as const, label: 'Overview' },
                              { id: 'RIDES' as const, label: `Recent Rides (${drvRides.length})` },
                              { id: 'BOOKINGS' as const, label: `Bookings (${drvBookings.length})` },
                            ]).map((dt) => (
                              <button
                                key={dt.id}
                                type="button"
                                onClick={() => setDriverDetailTab(dt.id)}
                                style={{
                                  ...s.btnLightSm,
                                  background: driverDetailTab === dt.id ? '#0f172a' : '#fff',
                                  color: driverDetailTab === dt.id ? '#fff' : '#111',
                                  borderColor: driverDetailTab === dt.id ? '#0f172a' : '#d4d4d8',
                                }}
                              >
                                {dt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {driverDetailTab === 'OVERVIEW' && (() => {
                          const occSeats: string[] = Array.isArray(selectedDriver.occupiedSeats) ? selectedDriver.occupiedSeats : [];
                          const totSeats = Number(selectedDriver.totalSeats || 4);
                          const legacyInCar = selectedDriver.activeRideId
                            ? bookings.filter((b) => b.rideId === selectedDriver.activeRideId && ['CONFIRMED', 'DELAYED', 'RESCHEDULED'].includes(b.status))
                            : [];
                          const dispatchInCar = dispatchRequests.filter(
                            (dr) => dr.driverId === selectedDriver.id && (dr.status === 'ASSIGNED' || dr.status === 'IN_PROGRESS')
                          );
                          const totalPassengers = legacyInCar.length + dispatchInCar.length;
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, fontSize: 13 }}>
                                <div><div style={s.lbl}>Contact</div><strong>{selectedDriver.mobileNumber}</strong></div>
                                <div><div style={s.lbl}>Vehicle</div><strong>{selectedDriver.vehicleRegistration || '—'} • {selectedDriver.carType || 'Sedan'}</strong></div>
                                <div><div style={s.lbl}>Seats Filled</div><strong>{occSeats.length} / {totSeats} filled</strong> <span style={s.muted}>({Math.max(0, totSeats - occSeats.length)} free)</span></div>
                                <div><div style={s.lbl}>GPS Coordinates</div><strong>{selectedDriver.latitude ? `${selectedDriver.latitude.toFixed(5)}, ${selectedDriver.longitude.toFixed(5)}` : 'Waiting...'}</strong></div>
                                <div><div style={s.lbl}>KYC Status</div><strong>{selectedDriver.kycStatus || 'PENDING'}</strong></div>
                                <div><div style={s.lbl}>Home Address</div><span>{selectedDriver.homeAddress || '—'}</span></div>
                                <div><div style={s.lbl}>Office Address</div><span>{selectedDriver.officeAddress || '—'}</span></div>
                              </div>
                              <div style={{ paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                                  <div style={{ ...s.lbl, marginBottom: 0 }}>In Car Now &amp; Passenger Stops ({totalPassengers})</div>
                                  {!isMaster && dispatchInCar.length > 0 && (() => {
                                    const seatsNeededAll = dispatchInCar.reduce(
                                      (acc, dr) => acc + Math.max(1, Number(dr.seatsRequested || 1)),
                                      0
                                    );
                                    const refLat = selectedDriver.latitude ?? dispatchInCar[0]?.pickupLat ?? null;
                                    const refLng = selectedDriver.longitude ?? dispatchInCar[0]?.pickupLng ?? null;
                                    const nearestCab = (dispatchCars.length > 0 ? dispatchCars : [])
                                      .filter((c) => {
                                        if (!c.driverId || c.driverId === selectedDriver.id || !c.vehicleId) return false;
                                        if (String(c.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE') return false;
                                        const free = Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0));
                                        return free >= seatsNeededAll;
                                      })
                                      .map((c) => ({
                                        ...c,
                                        free: Math.max(0, Number(c.totalSeats || 4) - Number(c.filledSeats || 0)),
                                        dist: calcRouteEst(refLat, refLng, c.latitude ?? null, c.longitude ?? null),
                                      }))
                                      .sort((a, b) => (a.dist?.km ?? 9999) - (b.dist?.km ?? 9999))[0];
                                    return (
                                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                        {nearestCab && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              askConfirm(
                                                'Assign All to Nearest Cab',
                                                `Move all ${dispatchInCar.length} user(s) (${seatsNeededAll} seat(s)) from ${selectedDriver.fullName} to nearest cab ${formatWaqtCode(nearestCab.vehicleRegistration, 'CAB')} (${nearestCab.driverName}${nearestCab.dist ? `, ${nearestCab.dist.label} away` : ''}), mark previous car as FAILED, and notify the new driver immediately?`,
                                                async () => {
                                                  const res = await adminApi.post('/dispatch/reassign-driver', {
                                                    fromDriverId: selectedDriver.id,
                                                    toDriverId: nearestCab.driverId,
                                                    requestIds: dispatchInCar.map((dr) => dr.id),
                                                    reason: 'Vehicle breakdown',
                                                    markFailed: true,
                                                  });
                                                  const d = res.data?.data || {};
                                                  toast(`Assigned all to nearest cab ${formatWaqtCode(d.newVehicleRegistration, 'CAB')} (${d.newDriverName}) — driver notified!`);
                                                  loadAll();
                                                },
                                                'warning',
                                                `Assign All to ${formatWaqtCode(nearestCab.vehicleRegistration, 'CAB')}`
                                              );
                                            }}
                                            style={{
                                              padding: '5px 10px',
                                              borderRadius: 9,
                                              border: '1px solid #10B981',
                                              background: '#059669',
                                              color: '#FFFFFF',
                                              fontSize: 11.5,
                                              fontWeight: 800,
                                              cursor: 'pointer',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: 5,
                                            }}
                                            title={`Nearest cab: ${nearestCab.driverName} (${nearestCab.free} free seats${nearestCab.dist ? `, ${nearestCab.dist.label} away` : ''})`}
                                          >
                                            ⚡ Assign All to Nearest ({formatWaqtCode(nearestCab.vehicleRegistration, 'CAB')}
                                            {nearestCab.dist ? ` · ${nearestCab.dist.km.toFixed(1)} km` : ''})
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            openReassignDriverModal(
                                              selectedDriver.id,
                                              selectedDriver.fullName,
                                              selectedDriver.vehicleRegistration || '',
                                              dispatchInCar.length,
                                              seatsNeededAll,
                                              dispatchInCar.map((dr) => dr.id),
                                              'Vehicle breakdown',
                                              dispatchInCar.map((dr) => ({
                                                id: dr.id,
                                                customerName: dr.customerName || 'Employee',
                                                seatsRequested: Math.max(1, Number(dr.seatsRequested || 1)),
                                                assignedSeats: Array.isArray(dr.assignedSeats) ? dr.assignedSeats : [],
                                                status: dr.status,
                                              }))
                                            );
                                          }}
                                          style={{
                                            padding: '5px 10px',
                                            borderRadius: 9,
                                            border: '1px solid #FCA5A5',
                                            background: '#FEF2F2',
                                            color: '#B91C1C',
                                            fontSize: 11.5,
                                            fontWeight: 800,
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 5,
                                          }}
                                        >
                                          <ArrowRightLeft size={12} /> Car Failed / Reassign ({dispatchInCar.length})
                                        </button>
                                      </div>
                                    );
                                  })()}
                                </div>
                                {totalPassengers === 0 ? (
                                  <div style={s.muted}>No passengers currently assigned to this vehicle.</div>
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    {dispatchInCar.map((dr, idx) => (
                                      <div key={dr.id} style={{ padding: '10px 12px', borderRadius: 12, border: '1px solid var(--fp-border, #e2e8f0)', background: 'var(--fp-surface-2, #f8fafc)', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            <span style={{ padding: '2px 7px', borderRadius: 999, background: '#10b981', color: '#fff', fontSize: 10.5, fontWeight: 800 }}>P{idx + 1}</span>
                                            <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800 }}>→</span>
                                            <span style={{ padding: '2px 7px', borderRadius: 999, background: '#ef4444', color: '#fff', fontSize: 10.5, fontWeight: 800 }}>D{idx + 1}</span>
                                            <strong>{dr.customerName || 'Passenger'}</strong>
                                            {Array.isArray(dr.assignedSeats) && dr.assignedSeats.length > 0 && (
                                              <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ede9fe', color: '#5b21b6', fontSize: 11, fontWeight: 700 }}>
                                                Seat {dr.assignedSeats.join(', ')}
                                              </span>
                                            )}
                                            {dr.scheduledAt && (
                                              <span style={s.muted}>{fmtDate(dr.scheduledAt)} · {fmtTime(dr.scheduledAt)}</span>
                                            )}
                                          </div>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                            {!isMaster && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  openReassignDriverModal(
                                                    selectedDriver.id,
                                                    selectedDriver.fullName,
                                                    selectedDriver.vehicleRegistration || '',
                                                    1,
                                                    Math.max(1, Number(dr.seatsRequested || 1)),
                                                    [dr.id],
                                                    'Vehicle breakdown',
                                                    [
                                                      {
                                                        id: dr.id,
                                                        customerName: dr.customerName || 'Employee',
                                                        seatsRequested: Math.max(1, Number(dr.seatsRequested || 1)),
                                                        assignedSeats: Array.isArray(dr.assignedSeats) ? dr.assignedSeats : [],
                                                        status: dr.status,
                                                      },
                                                    ]
                                                  )
                                                }
                                                style={{
                                                  padding: '3px 8px',
                                                  borderRadius: 8,
                                                  border: '1px solid #FCD34D',
                                                  background: '#FFFBEB',
                                                  color: '#B45309',
                                                  fontSize: 10.5,
                                                  fontWeight: 800,
                                                  cursor: 'pointer',
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  gap: 4,
                                                }}
                                              >
                                                <ArrowRightLeft size={10} /> Reassign
                                              </button>
                                            )}
                                            <span style={{ ...s.badge, background: dr.status === 'IN_PROGRESS' ? '#dcfce7' : '#dbeafe', color: dr.status === 'IN_PROGRESS' ? '#15803d' : '#1d4ed8' }}>
                                              {dr.status === 'IN_PROGRESS' ? 'On Trip' : 'Assigned'}
                                            </span>
                                          </div>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingLeft: 2 }}>
                                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10b981', marginTop: 5, flexShrink: 0 }} />
                                            <span><strong>Pickup:</strong> {dr.pickupAddress || '—'}</span>
                                          </div>
                                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#ef4444', marginTop: 5, flexShrink: 0 }} />
                                            <span><strong>Drop:</strong> {dr.dropAddress || '—'}</span>
                                          </div>
                                        </div>
                                      </div>
                                    ))}
                                    {legacyInCar.map((p) => (
                                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 10px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12 }}>
                                        <span>
                                          <strong>Seat {p.seatNumber}</strong> • <strong>{p.customerName}</strong> ({p.customerMobile}) — {p.pickupStop} → {p.dropStop}
                                        </span>
                                        <span style={s.badge}>{p.status}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {driverDetailTab === 'RIDES' && (
                          drvRides.length === 0 ? <div style={s.muted}>No rides yet.</div> : drvRides.slice(0, 8).map((r) => (
                            <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
                              <strong>{fmtDate(r.startTime)}</strong> — {r.pickupAddress || 'GPS'} → {r.destinationAddress || '—'}
                            </div>
                          ))
                        )}

                        {driverDetailTab === 'BOOKINGS' && (
                          drvBookings.length === 0 ? <div style={s.muted}>No passenger bookings yet.</div> : drvBookings.slice(0, 8).map((b) => (
                            <div key={b.id} style={{ padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                              <span><strong>{b.customerName}</strong> • Seat {b.seatNumber} ({b.pickupStop} → {b.dropStop})</span>
                              <span style={s.badge}>{b.status}</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {activeNav === 'users' && (
            <div className="fp-admin-page" style={s.page}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <input style={{ ...s.inp, maxWidth: 320, flex: 1 }} value={usrSearch} onChange={(e) => setUsrSearch(e.target.value)} placeholder="Search employee..." />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    ref={userImportRef}
                    type="file"
                    accept=".csv,text/csv"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) importUsersCsv(f);
                      e.target.value = '';
                    }}
                  />
                  {!isMaster && (
                    <button
                      type="button"
                      onClick={downloadUsersImportFormat}
                      title="Download CSV template for importing employees"
                      style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', fontSize: 13 }}
                    >
                      <FileSpreadsheet size={14} /> Download Format
                    </button>
                  )}
                  {!isMaster && (
                    <button
                      type="button"
                      disabled={importingCsv}
                      onClick={() => userImportRef.current?.click()}
                      style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', fontSize: 13 }}
                    >
                      <Upload size={14} /> {importingCsv ? 'Importing…' : 'Import CSV'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={exportUsersCsv}
                    style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', fontSize: 13 }}
                  >
                    <Download size={14} /> Export CSV
                  </button>
                  {!isMaster && (
                    <button type="button" onClick={() => { setEditingUserId(null); setUsrForm({ fullName: '', mobileNumber: '', email: '', gender: '', password: '', confirmPassword: '', dateOfBirth: '1996-04-12', preferredPickup: '', preferredDrop: '', preferredTime: '', preferredDropTime: '', preferredCarType: 'Sedan' }); setUsrErr(''); setShowUserModal(true); }} style={{ ...s.btnGreen, padding: '8px 14px', fontSize: 13 }}>
                      <Plus size={15} /> Create User
                    </button>
                  )}
                </div>
              </div>
              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Full Name</th><th style={s.th}>Mobile Number</th><th style={s.th}>Email</th><th style={s.th}>Date of Birth</th><th style={s.th}>Preferred Pickup</th><th style={s.th}>Preferred Drop</th><th style={s.th}>Preferred Car Type</th><th style={s.th}>Bookings</th><th style={s.th}>Action</th></tr></thead>
                  <tbody>
                    {customers.filter((c) => !debouncedUsrSearch || (c.fullName + c.mobileNumber + (c.email || '')).toLowerCase().includes(debouncedUsrSearch.toLowerCase())).map((c) => (
                      <tr key={c.id}>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}><strong>{c.fullName}</strong></td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{c.mobileNumber}</td>
                        <td style={{ ...s.td, maxWidth: 200, wordBreak: 'break-word' }}>{c.email || '—'}</td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{c.dateOfBirth ? fmtDate(c.dateOfBirth) : '—'}</td>
                        <td style={{ ...s.td, minWidth: 150, maxWidth: 240, lineHeight: 1.4 }}>
                          <div>{c.preferredPickup || '—'}</div>
                          {c.preferredTime && <div style={s.muted}>Time: {c.preferredTime}</div>}
                        </td>
                        <td style={{ ...s.td, minWidth: 150, maxWidth: 240, lineHeight: 1.4 }}>
                          <div>{c.preferredDrop || '—'}</div>
                          {c.preferredDropTime && <div style={s.muted}>Time: {c.preferredDropTime}</div>}
                        </td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{c.preferredCarType || 'Sedan'}</td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{c.bookingCount || 0}</td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
                            <button
                              type="button"
                              style={s.btnLightSm}
                              onClick={() => {
                                setEditingUserId(c.id);
                                setUsrForm({
                                  fullName: c.fullName || '',
                                  mobileNumber: c.mobileNumber || '',
                                  email: c.email || '',
                                  gender: c.gender || '',
                                  password: '',
                                  confirmPassword: '',
                                  dateOfBirth: c.dateOfBirth || '1996-04-12',
                                  preferredPickup: c.preferredPickup || '',
                                  preferredDrop: c.preferredDrop || '',
                                  preferredTime: c.preferredTime || '',
                                  preferredDropTime: c.preferredDropTime || '',
                                  preferredCarType: c.preferredCarType || 'Sedan',
                                });
                                setUsrErr('');
                                setShowUserModal(true);
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              style={{ ...s.btnLightSm, background: '#dc2626', color: '#fff', border: 'none' }}
                              onClick={() => askConfirm(`Delete User ${c.fullName}`, `Permanently delete user ${c.fullName}?`, async () => {
                                await adminApi.delete(`/admin/users/${c.id}`);
                                toast('User deleted', 'info');
                                loadAll();
                              }, 'danger', 'Delete User')}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>



              <div className="fp-mobile-cards">
                {customers.filter((c) => !usrSearch || (c.fullName + c.mobileNumber + (c.email || '')).toLowerCase().includes(usrSearch.toLowerCase())).map((c) => (
                  <div key={c.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 15 }}>{c.fullName}</strong>
                      <span style={s.badge}>{c.preferredCarType || 'Sedan'}</span>
                    </div>
                    <div style={{ ...s.muted, marginBottom: 4 }}>Mobile Number: {c.mobileNumber} • DOB: {c.dateOfBirth ? fmtDate(c.dateOfBirth) : '—'}</div>
                    {c.email && <div style={{ ...s.muted, marginBottom: 6 }}>Email: {c.email}</div>}
                    <div style={{ fontSize: 12, marginBottom: 6 }}>
                      <strong>Preferred Pickup → Drop:</strong> {c.preferredPickup || '—'} → {c.preferredDrop || '—'}
                      {(c.preferredTime || c.preferredDropTime) && (
                        <div style={s.muted}>Pickup Time: {c.preferredTime || '—'} • Drop Time: {c.preferredDropTime || '—'}</div>
                      )}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTop: '1px solid #f1f5f9' }}>
                      <span style={{ fontSize: 12, color: '#52525b' }}><strong>Bookings:</strong> {c.bookingCount || 0}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          style={s.btnLightSm}
                          onClick={() => {
                            setEditingUserId(c.id);
                            setUsrForm({
                              fullName: c.fullName || '',
                              mobileNumber: c.mobileNumber || '',
                              email: c.email || '',
                              gender: c.gender || '',
                              password: '',
                              confirmPassword: '',
                              dateOfBirth: c.dateOfBirth || '1996-04-12',
                              preferredPickup: c.preferredPickup || '',
                              preferredDrop: c.preferredDrop || '',
                              preferredTime: c.preferredTime || '',
                              preferredDropTime: c.preferredDropTime || '',
                              preferredCarType: c.preferredCarType || 'Sedan',
                            });
                            setUsrErr('');
                            setShowUserModal(true);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          style={{ ...s.btnLightSm, background: '#dc2626', color: '#fff', border: 'none' }}
                          onClick={() => askConfirm(`Delete User ${c.fullName}`, `Permanently delete user ${c.fullName}?`, async () => {
                            await adminApi.delete(`/admin/users/${c.id}`);
                            toast('User deleted', 'info');
                            loadAll();
                          }, 'danger', 'Delete User')}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeNav === 'drivers' && (
            <div className="fp-admin-page" style={s.page}>
              <div className="fp-kpi-grid" style={s.kpiGrid}>
                <div style={s.kpiCard}><div style={s.lbl}>Total Drivers</div><div style={{ fontSize: 22, fontWeight: 800 }}>{drivers.length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>KYC Verified</div><div style={{ fontSize: 22, fontWeight: 800, color: '#16a34a' }}>{drivers.filter((d) => d.kycStatus === 'VERIFIED').length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Pending Review</div><div style={{ fontSize: 22, fontWeight: 800, color: '#d97706' }}>{drivers.filter((d) => (d.kycStatus || 'PENDING') === 'PENDING').length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Rejected</div><div style={{ fontSize: 22, fontWeight: 800, color: '#dc2626' }}>{drivers.filter((d) => d.kycStatus === 'REJECTED').length}</div></div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <input style={{ ...s.inp, maxWidth: 340, flex: 1 }} value={drvSearch} onChange={(e) => setDrvSearch(e.target.value)} placeholder="Search driver by name, mobile, email, or DL..." />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    ref={driverImportRef}
                    type="file"
                    accept=".csv,text/csv"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) importDriversCsv(f);
                      e.target.value = '';
                    }}
                  />
                  {!isMaster && (
                    <button
                      type="button"
                      onClick={downloadDriversImportFormat}
                      title="Download CSV template for importing drivers"
                      style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', fontSize: 13 }}
                    >
                      <FileSpreadsheet size={14} /> Download Format
                    </button>
                  )}
                  {!isMaster && (
                    <button
                      type="button"
                      disabled={importingCsv}
                      onClick={() => driverImportRef.current?.click()}
                      style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', fontSize: 13 }}
                    >
                      <Upload size={14} /> {importingCsv ? 'Importing…' : 'Import CSV'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={exportDriversCsv}
                    style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', fontSize: 13 }}
                  >
                    <Download size={14} /> Export CSV
                  </button>
                  {!isMaster && (
                    <button type="button" onClick={() => { setRegErr(''); setShowRegModal(true); }} style={{ ...s.btnGreen, padding: '8px 14px', fontSize: 13 }}>
                      <Plus size={15} /> Add Driver
                    </button>
                  )}
                </div>
              </div>
              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Driver</th>
                      <th style={s.th}>Vehicle &amp; Status</th>
                      <th style={s.th}>KYC Documents</th>
                      <th style={s.th}>KYC Status</th>
                      <th style={s.th}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drivers.filter((d) => !debouncedDrvSearch || (d.fullName + d.mobileNumber + (d.email || '') + (d.licenseNumber || '')).toLowerCase().includes(debouncedDrvSearch.toLowerCase())).map((d) => {
                      const susp = d.accountStatus === 'SUSPENDED';
                      const kst = d.kycStatus || 'PENDING';
                      return (
                        <tr key={d.id}>
                          <td style={s.td}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong>{d.fullName}</strong>
                              <VRCallButton
                                tokenKey="fp_admin_token"
                                targetRole="DRIVER"
                                targetId={d.id}
                                targetName={d.fullName}
                                title="VR Call Driver (In-App)"
                                size={26}
                              />
                            </div>
                            <div style={s.muted}>
                              <a
                                href={`tel:${String(d.mobileNumber || '').replace(/[^\d+]/g, '')}`}
                                style={{ color: '#059669', fontWeight: 600, textDecoration: 'none' }}
                                title="Call driver directly via phone dialer"
                              >
                                {d.mobileNumber}
                              </a>
                              {d.email ? ` • ${d.email}` : ''}
                            </div>
                          </td>
                          <td style={s.td}>
                            <div style={{ fontWeight: 700, fontSize: 12.5 }}>{d.vehicleRegistration || '—'}</div>
                            <span style={{ ...s.badge, marginTop: 4, display: 'inline-block', background: susp ? '#fee2e2' : '#dcfce7', color: susp ? '#b91c1c' : '#15803d' }}>{d.accountStatus}</span>
                          </td>
                          <td style={s.td}>
                            <div style={{ fontSize: 12 }}><strong>DL:</strong> {d.licenseNumber || 'Not submitted'} • <strong>RC:</strong> {d.rcNumber || '—'}</div>
                            <div style={s.muted}><strong>Aadhaar:</strong> {d.aadharNumber || '—'} • <strong>PAN:</strong> {d.panNumber || '—'}</div>
                            {d.kycNotes && <div style={{ fontSize: 11, color: '#b91c1c' }}>Note: {d.kycNotes}</div>}
                            {d.kycDocUrl && (
                              <button type="button" style={{ ...s.btnLightSm, marginTop: 4 }} onClick={() => setKycPreview({ name: d.fullName, url: d.kycDocUrl })}>View Doc</button>
                            )}
                          </td>
                          <td style={s.td}>
                            <span style={{ ...s.badge, background: kst === 'VERIFIED' ? '#dcfce7' : kst === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: kst === 'VERIFIED' ? '#15803d' : kst === 'REJECTED' ? '#b91c1c' : '#92400e' }}>{kst}</span>
                          </td>
                          <td style={s.td}>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {!isMaster && (
                                <>
                                  <button type="button" style={{ ...s.btnLightSm, background: '#16a34a', color: '#fff', border: 'none' }} onClick={() => setVerifyDriverId(d.id)}>Verify</button>
                                  <button type="button" style={{ ...s.btnLightSm, background: '#dc2626', color: '#fff', border: 'none' }} onClick={() => setKycRejectModal({ id: d.id, name: d.fullName, note: '' })}>Reject</button>
                                  <button
                                    type="button"
                                    style={s.btnLightSm}
                                    onClick={() => {
                                      setEditDrvErr('');
                                      setEditDriver(d);
                                      setEditDrvForm({
                                        fullName: d.fullName || '',
                                        mobileNumber: d.mobileNumber || '',
                                        email: d.email || '',
                                        homeAddress: d.homeAddress || '',
                                        officeAddress: d.officeAddress || '',
                                        licenseNumber: d.licenseNumber || '',
                                        rcNumber: d.rcNumber || '',
                                        aadharNumber: d.aadharNumber || '',
                                        panNumber: d.panNumber || '',
                                      });
                                    }}
                                  >
                                    Edit
                                  </button>
                                  <button type="button" style={s.btnLightSm} onClick={() => toggleDriverStatus(d.id, susp ? 'ACTIVE' : 'SUSPENDED')}>{susp ? 'Activate' : 'Suspend'}</button>
                                  <button type="button" style={s.btnLightSm} onClick={() => { setPwDriver({ id: d.id, fullName: d.fullName }); setDrvNewPw(''); }}>Change Password</button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="fp-mobile-cards">
                {drivers.filter((d) => !drvSearch || (d.fullName + d.mobileNumber + (d.email || '') + (d.licenseNumber || '')).toLowerCase().includes(drvSearch.toLowerCase())).map((d) => {
                  const susp = d.accountStatus === 'SUSPENDED';
                  const kst = d.kycStatus || 'PENDING';
                  return (
                    <div key={d.id} style={s.panelBox}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: 15 }}>{d.fullName}</strong>
                            <VRCallButton
                              tokenKey="fp_admin_token"
                              targetRole="DRIVER"
                              targetId={d.id}
                              targetName={d.fullName}
                              title="VR Call Driver (In-App)"
                              size={26}
                            />
                          </div>
                          <div style={s.muted}>
                            <a
                              href={`tel:${String(d.mobileNumber || '').replace(/[^\d+]/g, '')}`}
                              style={{ color: '#059669', fontWeight: 600, textDecoration: 'none' }}
                              title="Call driver directly via phone dialer"
                            >
                              {d.mobileNumber}
                            </a>
                            {d.email ? ` • ${d.email}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <span style={{ ...s.badge, background: susp ? '#fee2e2' : '#dcfce7', color: susp ? '#b91c1c' : '#15803d' }}>{d.accountStatus}</span>
                          <span style={{ ...s.badge, background: kst === 'VERIFIED' ? '#dcfce7' : kst === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: kst === 'VERIFIED' ? '#15803d' : kst === 'REJECTED' ? '#b91c1c' : '#92400e' }}>{kst}</span>
                        </div>
                      </div>
                      <div style={{ fontSize: 12, marginBottom: 6 }}>
                        <div><strong>Vehicle:</strong> {d.vehicleRegistration || '—'}</div>
                        <div><strong>DL:</strong> {d.licenseNumber || 'Not submitted'} • <strong>RC:</strong> {d.rcNumber || '—'}</div>
                        <div style={s.muted}><strong>Aadhaar:</strong> {d.aadharNumber || '—'} • <strong>PAN:</strong> {d.panNumber || '—'}</div>
                        {d.kycNotes && <div style={{ fontSize: 11, color: '#b91c1c' }}>Note: {d.kycNotes}</div>}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid #f1f5f9' }}>
                        {d.kycDocUrl && <button type="button" style={s.btnLightSm} onClick={() => setKycPreview({ name: d.fullName, url: d.kycDocUrl })}>View Doc</button>}
                        {!isMaster && (
                          <>
                            <button type="button" style={{ ...s.btnLightSm, background: '#16a34a', color: '#fff', border: 'none' }} onClick={() => setVerifyDriverId(d.id)}>Verify</button>
                            <button type="button" style={{ ...s.btnLightSm, background: '#dc2626', color: '#fff', border: 'none' }} onClick={() => setKycRejectModal({ id: d.id, name: d.fullName, note: '' })}>Reject</button>
                            <button
                              type="button"
                              style={s.btnLightSm}
                              onClick={() => {
                                setEditDrvErr('');
                                setEditDriver(d);
                                setEditDrvForm({
                                  fullName: d.fullName || '',
                                  mobileNumber: d.mobileNumber || '',
                                  email: d.email || '',
                                  homeAddress: d.homeAddress || '',
                                  officeAddress: d.officeAddress || '',
                                  licenseNumber: d.licenseNumber || '',
                                  rcNumber: d.rcNumber || '',
                                  aadharNumber: d.aadharNumber || '',
                                  panNumber: d.panNumber || '',
                                });
                              }}
                            >
                              Edit
                            </button>
                            <button type="button" style={s.btnLightSm} onClick={() => toggleDriverStatus(d.id, susp ? 'ACTIVE' : 'SUSPENDED')}>{susp ? 'Activate' : 'Suspend'}</button>
                            <button type="button" style={s.btnLightSm} onClick={() => { setPwDriver({ id: d.id, fullName: d.fullName }); setDrvNewPw(''); }}>Change Password</button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeNav === 'vehicles' && (
            <div className="fp-admin-page" style={s.page}>
              <div className="fp-kpi-grid" style={s.kpiGrid}>
                {([
                  { key: '', label: 'Total Vehicles', count: fleetVehicles.length, color: '#0284c7' },
                  { key: 'Sedan', label: 'Sedan', count: fleetVehicles.filter((v) => (v.carType || 'Sedan').toLowerCase() === 'sedan').length, color: '#0f172a' },
                  { key: 'SUV', label: 'SUV', count: fleetVehicles.filter((v) => (v.carType || '').toLowerCase() === 'suv').length, color: '#16a34a' },
                  { key: 'Hatchback', label: 'Hatchback', count: fleetVehicles.filter((v) => (v.carType || '').toLowerCase() === 'hatchback').length, color: '#7c3aed' },
                  { key: '7 Seater', label: '7 Seater', count: fleetVehicles.filter((v) => (v.carType || '').toLowerCase() === '7 seater').length, color: '#d97706' },
                  { key: 'Bus', label: 'Bus', count: fleetVehicles.filter((v) => (v.carType || '').toLowerCase() === 'bus').length, color: '#dc2626' },
                ] as const).map((card) => {
                  const active = vehTypeFilter === card.key;
                  return (
                    <button
                      key={card.label}
                      type="button"
                      onClick={() => setVehTypeFilter(active && card.key !== '' ? '' : card.key)}
                      style={{
                        ...s.kpiCard,
                        textAlign: 'left',
                        cursor: 'pointer',
                        width: '100%',
                        borderColor: active ? '#10b981' : undefined,
                        boxShadow: active ? '0 0 0 2px rgba(16,185,129,0.22)' : undefined,
                      }}
                    >
                      <div style={s.lbl}>{card.label}</div>
                      <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: card.color }}>{card.count}</div>
                    </button>
                  );
                })}
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!vehForm.registrationNumber.trim() || !vehForm.model.trim()) return;
                  await adminApi.post('/admin/vehicles', {
                    registrationNumber: vehForm.registrationNumber.trim(),
                    model: vehForm.model.trim(),
                    colour: vehForm.colour.trim() || 'White',
                    carType: vehForm.carType,
                    fuelType: vehForm.fuelType,
                    totalSeats: vehForm.carType === 'Bus' ? vehForm.totalSeats : undefined,
                  });
                  toast('Vehicle added!');
                  setVehForm({ registrationNumber: '', model: '', colour: 'White', carType: 'Sedan', fuelType: 'Petrol', totalSeats: 20 });
                  loadAll();
                }}
                style={s.panelBox}
              >
                <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Add New Vehicle</h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                  <div><label style={s.lbl}>Registration No</label><input style={s.inp} placeholder="MH-12-PQ-2026" value={vehForm.registrationNumber} onChange={(e) => setVehForm({ ...vehForm, registrationNumber: e.target.value })} required /></div>
                  <div><label style={s.lbl}>Model</label><input style={s.inp} placeholder="Tata Nexon / Starbus" value={vehForm.model} onChange={(e) => setVehForm({ ...vehForm, model: e.target.value })} required /></div>
                  <div><label style={s.lbl}>Colour</label><input style={s.inp} placeholder="White" value={vehForm.colour} onChange={(e) => setVehForm({ ...vehForm, colour: e.target.value })} /></div>
                  <div>
                    <label style={s.lbl}>Vehicle Type</label>
                    <SearchableSelect
                      value={vehForm.carType}
                      onChange={(v) => setVehForm({ ...vehForm, carType: v })}
                      searchPlaceholder="Search vehicle type..."
                      options={[
                        { value: 'Sedan', label: 'Sedan (4 Seats)' },
                        { value: 'SUV', label: 'SUV (6 Seats)' },
                        { value: 'Hatchback', label: 'Hatchback (4 Seats)' },
                        { value: '7 Seater', label: '7 Seater (6 Seats)' },
                        { value: 'Bus', label: 'Bus (Seat Selection)' },
                      ]}
                    />
                  </div>
                  <div>
                    <label style={s.lbl}>Fuel Type</label>
                    <SearchableSelect
                      value={vehForm.fuelType}
                      onChange={(v) => setVehForm({ ...vehForm, fuelType: v })}
                      searchPlaceholder="Search fuel type..."
                      options={[
                        { value: 'Petrol', label: 'Petrol' },
                        { value: 'Diesel', label: 'Diesel' },
                        { value: 'CNG', label: 'CNG' },
                        { value: 'Electric (EV)', label: 'Electric (EV)' },
                        { value: 'Hybrid', label: 'Hybrid' },
                      ]}
                    />
                  </div>
                  {vehForm.carType === 'Bus' && (
                    <div>
                      <label style={s.lbl}>Bus Total Seats (4–60)</label>
                      <input
                        type="number"
                        min={4}
                        max={60}
                        step={1}
                        style={s.inp}
                        placeholder="Enter seats (e.g. 24, 40)"
                        value={vehForm.totalSeats}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const n = raw === '' ? 0 : Math.min(60, Math.max(1, Number(raw)));
                          setVehForm({ ...vehForm, totalSeats: n });
                        }}
                        required
                      />
                    </div>
                  )}
                </div>
                <button type="submit" style={{ ...s.btnDark, marginTop: 12 }}>+ Add Vehicle</button>
              </form>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 14 }}>
                {fleetVehicles
                  .filter((v) => !vehTypeFilter || (v.carType || 'Sedan').toLowerCase() === vehTypeFilter.toLowerCase())
                  .map((v) => {
                  const seats = getVehicleSeats(v.carType, v.totalSeats);
                  const occ: string[] = Array.isArray(v.occupiedSeats) ? v.occupiedSeats : [];
                  const totalS = seats.length;
                  const freeS = Math.max(0, totalS - occ.length);
                  const chosenDrv = assignDraft[v.id] || v.driverId || drivers[0]?.id || '';
                  const toggleVehSeat = async (sid: string) => {
                    if (isMaster || !v.driverId) return;
                    const next = occ.includes(sid) ? occ.filter((x) => x !== sid) : [...occ, sid];
                    await adminApi.patch(`/admin/drivers/${v.driverId}/seats`, { occupiedSeats: next });
                    toast(`Seat ${sid} updated`);
                    loadAll();
                  };
                  const renderVehSeat = (sid: string) => {
                    const taken = occ.includes(sid);
                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => toggleVehSeat(sid)}
                        title={v.driverId ? 'Click to toggle seat' : 'Assign driver first to toggle seats'}
                        style={{
                          minWidth: 50,
                          padding: '6px 8px',
                          borderRadius: 9,
                          border: '1px solid ' + (taken ? '#5b21b6' : '#bbf7d0'),
                          background: taken ? '#ede9fe' : '#ecfdf5',
                          color: taken ? '#5b21b6' : '#15803d',
                          fontWeight: 700,
                          fontSize: 11,
                          textAlign: 'center',
                          cursor: v.driverId && !isMaster ? 'pointer' : 'default',
                        }}
                      >
                        <div>{sid}</div>
                        <div style={{ fontSize: 10, fontWeight: 600 }}>{taken ? 'Taken' : 'Open'}</div>
                      </button>
                    );
                  };
                  const vDriver = v.driverId ? drivers.find((d) => d.id === v.driverId) : null;
                  const vMeta = getCarStatusMeta({
                    isFailed: String(vDriver?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE',
                    isBusy: vDriver?.rideStatus === 'RIDE_STARTED',
                    freeSeats: freeS,
                    isOffline: vDriver ? vDriver.internetConnected === false : false,
                    hasGps: Boolean(vDriver && vDriver.latitude != null && vDriver.longitude != null),
                  });
                  return (
                    <div key={v.id} style={s.panelBox}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <VehicleSvg carType={v.carType} size={42} color={vMeta.color} />
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 15 }}>{v.model}</strong>
                              <span className="fp-plate-badge">{v.registrationNumber}</span>
                            </div>
                            <div style={s.muted}>
                              {v.driverName ? `Driver: ${v.driverName}` : 'Unassigned'} • {v.carType || 'Sedan'} • {v.fuelType || 'Petrol'} • {v.colour || 'White'}
                            </div>
                          </div>
                        </div>
                        <StatusBadge status={v.driverId ? 'ASSIGNED' : 'PENDING'} label={v.driverId ? 'ASSIGNED' : 'UNASSIGNED'} />
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 10 }}>
                        <div style={{ background: '#f8fafc', padding: 8, borderRadius: 8, textAlign: 'center' }}><div style={s.lbl}>Total</div><strong>{totalS}</strong></div>
                        <div style={{ background: '#ecfdf5', padding: 8, borderRadius: 8, textAlign: 'center' }}><div style={s.lbl}>Available</div><strong style={{ color: '#15803d' }}>{freeS}</strong></div>
                        <div style={{ background: '#f5f3ff', padding: 8, borderRadius: 8, textAlign: 'center' }}><div style={s.lbl}>Occupied</div><strong style={{ color: '#5b21b6' }}>{occ.length}</strong></div>
                      </div>

                      <div style={{ background: '#f5f3ff', border: '1px solid #e9d5ff', borderRadius: 12, padding: 12, marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
                        {v.carType === 'Bus' ? (
                          <>
                            <div style={{ width: '100%', display: 'flex', justifyContent: 'flex-end' }}>
                              <div style={{ minWidth: 54, padding: '6px 8px', borderRadius: 9, background: '#e2e8f0', color: '#334155', fontWeight: 700, fontSize: 11, textAlign: 'center' }}>Driver</div>
                            </div>
                            {Array.from({ length: Math.ceil(seats.length / 4) }).map((_, rowIdx) => {
                              const rowSeats = seats.slice(rowIdx * 4, rowIdx * 4 + 4);
                              return (
                                <div key={rowIdx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  {rowSeats.slice(0, 2).map(renderVehSeat)}
                                  <div style={{ width: 14 }} />
                                  {rowSeats.slice(2, 4).map(renderVehSeat)}
                                </div>
                              );
                            })}
                          </>
                        ) : (
                          <>
                            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                              {renderVehSeat('1A')}
                              <div style={{ minWidth: 54, padding: '6px 8px', borderRadius: 9, background: '#e2e8f0', color: '#334155', fontWeight: 700, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Driver</div>
                            </div>
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                              {['2A', '2B', '2C'].map(renderVehSeat)}
                            </div>
                            {seats.includes('3A') && (
                              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                                {['3A', '3B'].map(renderVehSeat)}
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                        {(() => {
                          const selectedObj = drivers.find((d) => d.id === chosenDrv);
                          const isOpen = assignOpenId === v.id;
                          const q = assignSearch[v.id] ?? '';
                          const displayVal = isOpen ? q : (selectedObj ? `${selectedObj.fullName} (${selectedObj.mobileNumber})` : '');
                          const matchingDrivers = drivers.filter((d) => {
                            const needle = q.trim().toLowerCase();
                            if (!needle) return true;
                            return `${d.fullName || ''} ${d.mobileNumber || ''} ${d.email || ''}`.toLowerCase().includes(needle);
                          });
                          return (
                            <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                              <input
                                style={{ ...s.inp, width: '100%' }}
                                placeholder="Search driver by name or mobile..."
                                value={displayVal}
                                onFocus={() => {
                                  setAssignOpenId(v.id);
                                  setAssignSearch((p) => ({ ...p, [v.id]: '' }));
                                }}
                                onChange={(e) => {
                                  setAssignOpenId(v.id);
                                  setAssignSearch((p) => ({ ...p, [v.id]: e.target.value }));
                                }}
                                onBlur={() => {
                                  window.setTimeout(() => {
                                    setAssignOpenId((cur) => (cur === v.id ? null : cur));
                                  }, 160);
                                }}
                              />
                              {isOpen && (
                                <div
                                  style={{
                                    position: 'absolute',
                                    top: 'calc(100% + 4px)',
                                    left: 0,
                                    right: 0,
                                    maxHeight: 190,
                                    overflowY: 'auto',
                                    background: 'var(--fp-surface, #ffffff)',
                                    border: '1px solid var(--fp-border, #cbd5e1)',
                                    borderRadius: 12,
                                    boxShadow: '0 10px 26px rgba(15,23,42,0.14)',
                                    zIndex: 40,
                                  }}
                                >
                                  {matchingDrivers.length === 0 ? (
                                    <div style={{ padding: '10px 12px', fontSize: 12, color: '#64748b' }}>No matching drivers</div>
                                  ) : (
                                    matchingDrivers.map((d) => {
                                      const active = d.id === chosenDrv;
                                      return (
                                        <button
                                          key={d.id}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            setAssignDraft((p) => ({ ...p, [v.id]: d.id }));
                                            setAssignSearch((p) => ({ ...p, [v.id]: '' }));
                                            setAssignOpenId(null);
                                          }}
                                          style={{
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '9px 12px',
                                            border: 'none',
                                            borderBottom: '1px solid var(--fp-border, #f1f5f9)',
                                            background: active ? 'rgba(16,185,129,0.14)' : 'transparent',
                                            color: 'var(--fp-text, #0f172a)',
                                            fontSize: 13,
                                            fontWeight: active ? 700 : 500,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            gap: 8,
                                          }}
                                        >
                                          <span>{d.fullName}</span>
                                          <span style={{ fontSize: 11.5, color: '#64748b', fontFamily: 'monospace' }}>{d.mobileNumber}</span>
                                        </button>
                                      );
                                    })
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                        <button
                          type="button"
                          style={s.btnDark}
                          disabled={isMaster || !chosenDrv}
                          onClick={async () => {
                            if (!chosenDrv) return;
                            await adminApi.patch(`/admin/vehicles/${v.id}/assign`, { driverId: chosenDrv });
                            toast('Vehicle driver updated!');
                            loadAll();
                          }}
                        >
                          {v.driverId ? 'Reassign' : 'Assign Driver'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeNav === 'scheduled' && (
            <div className="fp-admin-page" style={s.page}>
              <div style={s.panelBox}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16 }}>
                      Available Time Slots ({timeSlots.filter((sl) => sl.isActive !== false).length} active)
                    </h3>
                    <div style={{ fontSize: 12, color: 'var(--fp-muted, #64748b)', marginTop: 2 }}>
                      Employees see these active slots when requesting a ride reschedule on Web &amp; Mobile.
                    </div>
                  </div>
                </div>

                {!isMaster && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!slotForm.slotTime) return;
                      setSlotBusy(true);
                      try {
                        await adminApi.post('/time-slots', {
                          slotTime: slotForm.slotTime,
                          label: slotForm.label.trim() || `${slotForm.slotType === 'PICKUP' ? 'Pickup' : slotForm.slotType === 'DROP' ? 'Drop' : 'Shift'} Slot (${slotForm.slotTime})`,
                          slotType: slotForm.slotType,
                        });
                        setSlotForm({ slotTime: '09:00', label: '', slotType: slotForm.slotType });
                        toast('Available slot added!');
                        loadAll();
                      } catch (err: any) {
                        toast(err?.response?.data?.message || 'Unable to add slot', 'error');
                      } finally {
                        setSlotBusy(false);
                      }
                    }}
                    style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 14 }}
                  >
                    <div>
                      <label style={s.lbl}>Slot Time *</label>
                      <input type="time" style={s.inp} value={slotForm.slotTime} onChange={(e) => setSlotForm({ ...slotForm, slotTime: e.target.value })} required />
                    </div>
                    <div>
                      <label style={s.lbl}>Shift / Slot Label</label>
                      <input style={s.inp} placeholder="e.g. Morning Shift 1" value={slotForm.label} onChange={(e) => setSlotForm({ ...slotForm, label: e.target.value })} />
                    </div>
                    <div>
                      <label style={s.lbl}>Type</label>
                      <SearchableSelect
                        value={slotForm.slotType}
                        onChange={(v) => setSlotForm({ ...slotForm, slotType: v })}
                        searchPlaceholder="Search slot type..."
                        options={[
                          { value: 'PICKUP', label: 'Pickup' },
                          { value: 'DROP', label: 'Drop' },
                          { value: 'BOTH', label: 'Both (Pickup & Drop)' },
                        ]}
                      />
                    </div>
                    <div>
                      <button type="submit" disabled={slotBusy} style={{ ...s.btnDark, width: '100%' }}>
                        {slotBusy ? 'Adding...' : '+ Add Slot'}
                      </button>
                    </div>
                  </form>
                )}

                {timeSlots.length === 0 ? (
                  <div style={s.muted}>No time slots configured yet.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                    {timeSlots.map((sl) => {
                      const active = sl.isActive !== false;
                      const [hhStr, mmStr] = String(sl.slotTime || '09:00').split(':');
                      const hh = Number(hhStr || 0);
                      const dispTime = `${String(hh % 12 || 12).padStart(2, '0')}:${mmStr || '00'} ${hh >= 12 ? 'PM' : 'AM'}`;
                      const typeColor = sl.slotType === 'PICKUP' ? '#059669' : sl.slotType === 'DROP' ? '#2563EB' : '#7C3AED';
                      const typeBg = sl.slotType === 'PICKUP' ? 'rgba(16,185,129,0.12)' : sl.slotType === 'DROP' ? 'rgba(37,99,235,0.12)' : 'rgba(124,58,237,0.12)';
                      return (
                        <div
                          key={sl.id}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 12,
                            border: `1px solid ${active ? 'var(--fp-border, #e2e8f0)' : '#fecaca'}`,
                            background: active ? 'var(--fp-surface-2, #f8fafc)' : 'rgba(239,68,68,0.05)',
                            opacity: active ? 1 : 0.72,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <strong style={{ fontSize: 15, color: 'var(--fp-text, #0f172a)' }}>{dispTime}</strong>
                            <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: typeBg, color: typeColor }}>
                              {sl.slotType || 'BOTH'}
                            </span>
                          </div>
                          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fp-muted, #475569)' }}>{sl.label}</div>
                          {!isMaster && (
                            <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                              <button
                                type="button"
                                style={{ ...s.btnLightSm, flex: 1, fontSize: 11 }}
                                onClick={async () => {
                                  await adminApi.patch(`/time-slots/${sl.id}`, { isActive: !active });
                                  toast(active ? 'Slot paused' : 'Slot activated');
                                  loadAll();
                                }}
                              >
                                {active ? 'Pause' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                style={{ ...s.btnLightSm, fontSize: 11, color: '#dc2626', borderColor: '#fecaca' }}
                                onClick={() =>
                                  askConfirm('Delete Time Slot', `Remove "${sl.label}" (${dispTime}) from available slots?`, async () => {
                                    await adminApi.delete(`/time-slots/${sl.id}`);
                                    toast('Slot removed');
                                    loadAll();
                                  }, 'danger', 'Delete')
                                }
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <form onSubmit={handleCreateSchedule} style={s.panelBox}>
                <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Schedule a Ride for Driver</h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={s.lbl}>Driver</label>
                    <SearchableSelect
                      value={schedForm.driverId || drivers[0]?.id || ''}
                      onChange={(v) => setSchedForm({ ...schedForm, driverId: v })}
                      searchPlaceholder="Search driver or vehicle..."
                      options={drivers.map((d) => ({ value: d.id, label: `${d.fullName} (${d.vehicleRegistration || 'No Veh'})` }))}
                    />
                  </div>
                  <div><label style={s.lbl}>Pickup Address</label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="e.g. Kharadi" value={schedForm.pickupAddress} onChange={(v) => setSchedForm({ ...schedForm, pickupAddress: v })} required /></div>
                  <div><label style={s.lbl}>Destination Address</label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="e.g. Hinjewadi" value={schedForm.destinationAddress} onChange={(v) => setSchedForm({ ...schedForm, destinationAddress: v })} required /></div>
                  <div><label style={s.lbl}>Middle Stops (comma sep)</label><input style={s.inp} placeholder="Viman Nagar, Baner" value={schedForm.stopsText} onChange={(e) => setSchedForm({ ...schedForm, stopsText: e.target.value })} /></div>
                  <div><label style={s.lbl}>Scheduled Date &amp; Time</label><input type="datetime-local" style={s.inp} value={schedForm.scheduledAt} onChange={(e) => setSchedForm({ ...schedForm, scheduledAt: e.target.value })} required /></div>
                  <div><label style={s.lbl}>Notes</label><input style={s.inp} placeholder="Optional instructions" value={schedForm.notes} onChange={(e) => setSchedForm({ ...schedForm, notes: e.target.value })} /></div>
                </div>
                <button type="submit" style={{ ...s.btnDark, marginTop: 12 }}>Create Scheduled Ride</button>
              </form>

              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Driver</th><th style={s.th}>Scheduled Time</th><th style={s.th}>Route</th><th style={s.th}>Status</th><th style={s.th}>Action</th></tr></thead>
                  <tbody>
                    {scheduledRides.length === 0 ? (
                      <tr><td colSpan={5} style={{ ...s.td, ...s.muted }}>No scheduled rides yet.</td></tr>
                    ) : scheduledRides.map((sr) => (
                      <tr key={sr.id}>
                        <td style={s.td}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong>{sr.driverName}</strong>
                            {sr.driverId && (
                              <VRCallButton
                                tokenKey="fp_admin_token"
                                targetRole="DRIVER"
                                targetId={sr.driverId}
                                targetName={sr.driverName}
                                title="VR Call Driver"
                                size={26}
                              />
                            )}
                          </div>
                          <div style={s.muted}>
                            {sr.vehicleRegistration || '—'}
                            {sr.driverMobile ? (
                              <>
                                {' • '}
                                <a
                                  href={`tel:${String(sr.driverMobile).replace(/[^\d+]/g, '')}`}
                                  style={{ color: '#059669', fontWeight: 600, textDecoration: 'none' }}
                                >
                                  {sr.driverMobile}
                                </a>
                              </>
                            ) : null}
                          </div>
                        </td>
                        <td style={s.td}>{new Date(sr.scheduledAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                        <td style={s.td}><strong>{sr.pickupAddress} → {sr.destinationAddress}</strong>{sr.stops?.length > 0 && <div style={s.muted}>Stops: {sr.stops.join(', ')}</div>}{sr.notes && <div style={s.muted}>{sr.notes}</div>}</td>
                        <td style={s.td}><span style={s.badge}>{sr.status}</span></td>
                        <td style={s.td}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                            <button
                              type="button"
                              style={s.btnLightSm}
                              onClick={() => {
                                const dt = String(sr.scheduledAt || '');
                                setAdminReschedId(sr.id);
                                setAdminResched({ date: dt.slice(0, 10) || new Date().toISOString().slice(0, 10), time: dt.slice(11, 16) || '09:00' });
                              }}
                            >
                              Reschedule
                            </button>
                            {sr.status === 'SCHEDULED' && (
                              <button type="button" style={s.btnLightSm} onClick={() => askConfirm('Cancel Scheduled Ride', 'Do you really want to cancel this scheduled ride?', async () => { await adminApi.patch(`/scheduled-rides/${sr.id}`, { status: 'CANCELLED' }); loadAll(); }, 'warning', 'Cancel Ride')}>Cancel</button>
                            )}
                            <button type="button" style={s.btnLightSm} onClick={() => askConfirm('Delete Scheduled Ride', 'Do you really want to delete this scheduled ride?', async () => { await adminApi.delete(`/scheduled-rides/${sr.id}`); loadAll(); }, 'danger', 'Delete')}>Delete</button>
                          </div>
                          {adminReschedId === sr.id && (
                            <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <div style={{ width: 140 }}><DateInputDMY style={s.inp} value={adminResched.date} onChange={(v) => setAdminResched((p) => ({ ...p, date: v }))} /></div>
                              <input type="time" style={{ ...s.inp, width: 110 }} value={adminResched.time} onChange={(e) => setAdminResched((p) => ({ ...p, time: e.target.value }))} />
                              <button type="button" style={s.btnDark} onClick={async () => { await adminApi.patch(`/scheduled-rides/${sr.id}`, { scheduledAt: `${adminResched.date}T${adminResched.time}`, status: 'SCHEDULED' }); setAdminReschedId(null); loadAll(); }}>Save</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {reschedReqs.length > 0 && (
                <div style={s.panelBox}>
                  <h3 style={{ margin: '0 0 10px', fontSize: 16 }}>Passenger Reschedule Requests ({reschedReqs.filter((r) => r.status === 'PENDING').length} pending)</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {reschedReqs.map((rr) => (
                      <div key={rr.id} style={{ padding: 10, borderRadius: 8, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ fontSize: 13 }}>
                          <strong>{rr.customerName}</strong> ({rr.customerMobile})
                          {rr.driverName ? ` • Driver: ${rr.driverName}` : ''} → <strong>{rr.pickupTime}{rr.dropTime ? ` / Drop ${rr.dropTime}` : ''}</strong>
                          {rr.effectiveDate ? ` from ${fmtDate(rr.effectiveDate)}` : ''} • {rr.reason}
                        </div>
                        {rr.status === 'PENDING' ? (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" style={{ ...s.btnLightSm, background: '#16a34a', color: '#fff', border: 'none' }} onClick={async () => { await adminApi.patch(`/reschedule-requests/${rr.id}`, { decision: 'APPROVED' }); toast('Reschedule approved!'); loadAll(); }}>Approve</button>
                            <button type="button" style={{ ...s.btnLightSm, background: '#dc2626', color: '#fff', border: 'none' }} onClick={async () => { await adminApi.patch(`/reschedule-requests/${rr.id}`, { decision: 'REJECTED' }); toast('Reschedule rejected', 'info'); loadAll(); }}>Reject</button>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, fontWeight: 700, color: rr.status === 'APPROVED' ? '#16a34a' : '#dc2626' }}>{rr.status} ({rr.resolvedBy})</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="fp-mobile-cards">
                {scheduledRides.map((sr) => (
                  <div key={sr.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 14 }}>{sr.driverName}</strong>
                        {sr.driverId && (
                          <VRCallButton
                            tokenKey="fp_admin_token"
                            targetRole="DRIVER"
                            targetId={sr.driverId}
                            targetName={sr.driverName}
                            title="VR Call Driver"
                            size={26}
                          />
                        )}
                      </div>
                      <span style={s.badge}>{sr.status}</span>
                    </div>
                    <div style={s.muted}>{new Date(sr.scheduledAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} • {sr.vehicleRegistration || '—'}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{sr.pickupAddress} → {sr.destinationAddress}</div>
                    {sr.stops?.length > 0 && <div style={s.muted}>Stops: {sr.stops.join(', ')}</div>}
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, paddingTop: 8, borderTop: '1px solid #f1f5f9', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        style={s.btnLightSm}
                        onClick={() => {
                          const dt = String(sr.scheduledAt || '');
                          setAdminReschedId(sr.id);
                          setAdminResched({ date: dt.slice(0, 10) || new Date().toISOString().slice(0, 10), time: dt.slice(11, 16) || '09:00' });
                        }}
                      >
                        Reschedule
                      </button>
                      {sr.status === 'SCHEDULED' && (
                        <button type="button" style={s.btnLightSm} onClick={() => askConfirm('Cancel Scheduled Ride', 'Do you really want to cancel this scheduled ride?', async () => { await adminApi.patch(`/scheduled-rides/${sr.id}`, { status: 'CANCELLED' }); loadAll(); }, 'warning', 'Cancel Ride')}>Cancel</button>
                      )}
                      <button type="button" style={s.btnLightSm} onClick={() => askConfirm('Delete Scheduled Ride', 'Do you really want to delete this scheduled ride?', async () => { await adminApi.delete(`/scheduled-rides/${sr.id}`); loadAll(); }, 'danger', 'Delete')}>Delete</button>
                    </div>
                    {adminReschedId === sr.id && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ width: 140 }}><DateInputDMY style={s.inp} value={adminResched.date} onChange={(v) => setAdminResched((p) => ({ ...p, date: v }))} /></div>
                        <input type="time" style={{ ...s.inp, width: 110 }} value={adminResched.time} onChange={(e) => setAdminResched((p) => ({ ...p, time: e.target.value }))} />
                        <button type="button" style={s.btnDark} onClick={async () => { await adminApi.patch(`/scheduled-rides/${sr.id}`, { scheduledAt: `${adminResched.date}T${adminResched.time}`, status: 'SCHEDULED' }); setAdminReschedId(null); loadAll(); }}>Save</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeNav === 'routesStops' && (() => {
            const curId = rsDriverId || drivers[0]?.id || '';
            const drv = drivers.find((d) => d.id === curId) || drivers[0];
            const drvRoutes = fixedRoutes.filter((fr) => fr.driverId === drv?.id);
            const activeFr = drvRoutes[0];
            const drvSched = scheduledRides.find((sr) => sr.driverId === drv?.id && sr.status === 'SCHEDULED');
            const stopList: Array<{ label: string; kind: 'ORIGIN' | 'STOP' | 'DEST'; members: any[] }> = [];
            if (activeFr) {
              stopList.push({ label: activeFr.originName, kind: 'ORIGIN', members: [] });
              (activeFr.stops || []).forEach((stItem: any) => {
                stopList.push({
                  label: stItem.stopName,
                  kind: 'STOP',
                  members: (activeFr.members || []).filter((m: any) => m.stopId === stItem.id || m.stopName === stItem.stopName),
                });
              });
              stopList.push({ label: activeFr.destinationName, kind: 'DEST', members: [] });
            } else if (drv?.pickupAddress || drv?.destinationAddress) {
              if (drv.pickupAddress) stopList.push({ label: drv.pickupAddress, kind: 'ORIGIN', members: [] });
              if (drv.destinationAddress) stopList.push({ label: drv.destinationAddress, kind: 'DEST', members: [] });
            } else if (drvSched) {
              stopList.push({ label: drvSched.pickupAddress, kind: 'ORIGIN', members: [] });
              (drvSched.stops || []).forEach((sn: string) => {
                stopList.push({ label: sn, kind: 'STOP', members: [] });
              });
              stopList.push({ label: drvSched.destinationAddress, kind: 'DEST', members: [] });
            } else if (drv?.homeAddress || drv?.officeAddress) {
              if (drv.homeAddress) stopList.push({ label: drv.homeAddress, kind: 'ORIGIN', members: [] });
              if (drv.officeAddress) stopList.push({ label: drv.officeAddress, kind: 'DEST', members: [] });
            }

            const genericWords = new Set(['pune', 'maharashtra', 'india', 'city', 'subdistrict', 'district', 'road', 'link', 'street', 'nagar', 'colony']);
            const matchesStop = (cust: any, stopLabel: string) => {
              const sLow = (stopLabel || '').toLowerCase();
              if (!sLow) return false;
              const tokens = sLow
                .split(/[\s,\-]+/)
                .map((t) => t.trim())
                .filter((t) => t.length >= 3 && !genericWords.has(t));
              const fields = [cust.preferredPickup, cust.preferredDrop, cust.homeAddress, cust.officeAddress]
                .filter(Boolean)
                .map((v) => String(v).toLowerCase());
              return fields.some((f) => f.includes(sLow) || sLow.includes(f) || tokens.some((t) => f.includes(t)));
            };

            const matchedCustomers = customers.filter((c) => stopList.some((st) => matchesStop(c, st.label)));
            const mapStops: RouteMapStop[] = [
              ...stopList.map((st) => ({ label: st.label, kind: st.kind })),
              ...(drv?.latitude != null && drv?.longitude != null
                ? [{ label: `${drv.fullName} (${drv.vehicleRegistration || 'Live'})`, kind: 'DRIVER' as const, lat: drv.latitude, lng: drv.longitude }]
                : []),
            ];

            return (
              <div className="fp-admin-page" style={s.page}>
                <div style={s.panelBox}>
                  <label style={s.lbl}>Select Driver &amp; Route</label>
                  <SearchableSelect
                    value={curId}
                    onChange={(v) => setRsDriverId(v)}
                    searchPlaceholder="Search driver, plate, or route..."
                    options={drivers.map((d) => {
                      const fr = fixedRoutes.find((r) => r.driverId === d.id);
                      const sr = scheduledRides.find((r) => r.driverId === d.id && r.status === 'SCHEDULED');
                      const routeTag = fr
                        ? `${fr.routeName}: ${fr.originName} → ${fr.destinationName}`
                        : d.pickupAddress && d.destinationAddress
                        ? `Live: ${d.pickupAddress} → ${d.destinationAddress}`
                        : sr
                        ? `Scheduled: ${sr.pickupAddress} → ${sr.destinationAddress}`
                        : d.homeAddress && d.officeAddress
                        ? `Home → Office: ${d.homeAddress} → ${d.officeAddress}`
                        : 'No route assigned';
                      return {
                        value: d.id,
                        label: `${d.fullName} • ${d.vehicleRegistration || 'No Vehicle'} (${d.carType || 'Sedan'})`,
                        sublabel: `${d.mobileNumber} — ${routeTag}`,
                      };
                    })}
                  />
                </div>

                {drv ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, alignItems: 'start' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={s.panelBox}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                          <div>
                            <h3 style={{ margin: 0, fontSize: 17 }}>{drv.fullName}</h3>
                            <div style={s.muted}>{drv.mobileNumber}{drv.email ? ` • ${drv.email}` : ''}</div>
                          </div>
                          <span style={{ ...s.badge, background: drv.rideStatus === 'RIDE_STARTED' ? '#dcfce7' : '#f1f5f9', color: drv.rideStatus === 'RIDE_STARTED' ? '#15803d' : '#475569' }}>
                            {drv.rideStatus === 'RIDE_STARTED' ? 'ON RIDE' : drv.accountStatus}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px solid #f1f5f9' }}>
                          <div><span style={s.muted}>Vehicle:</span> <strong>{drv.vehicleRegistration || '—'}</strong></div>
                          <div><span style={s.muted}>Type:</span> <strong>{drv.carType || 'Sedan'}</strong></div>
                          <div><span style={s.muted}>Model:</span> <strong>{drv.vehicleModel || '—'}</strong></div>
                          <div><span style={s.muted}>KYC:</span> <strong>{drv.kycStatus || 'PENDING'}</strong></div>
                        </div>
                        {(drv.homeAddress || drv.officeAddress) && (
                          <div style={{ fontSize: 12, marginTop: 8, color: '#64748b' }}>
                            {drv.homeAddress && <div>Home: {drv.homeAddress}</div>}
                            {drv.officeAddress && <div>Office: {drv.officeAddress}</div>}
                          </div>
                        )}
                      </div>

                      <div style={s.panelBox}>
                        <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>
                          Route Stops ({stopList.length})
                          {activeFr && <span style={{ ...s.muted, fontWeight: 500, marginLeft: 8 }}>{activeFr.routeName} • {activeFr.departureTime}</span>}
                        </h4>
                        {stopList.length === 0 ? (
                          <div style={s.muted}>No fixed or active route stops for this driver yet.</div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {stopList.map((st, idx) => {
                              const stopMatchedUsers = customers.filter((c) => matchesStop(c, st.label));
                              return (
                                <div key={`${st.label}-${idx}`} style={{ padding: 10, borderRadius: 10, border: '1px solid #e5e7eb' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                    <strong style={{ fontSize: 13 }}>{idx + 1}. {st.label}</strong>
                                    <span style={{ ...s.badge, background: st.kind === 'ORIGIN' ? '#dcfce7' : st.kind === 'DEST' ? '#fee2e2' : '#dbeafe', color: st.kind === 'ORIGIN' ? '#15803d' : st.kind === 'DEST' ? '#b91c1c' : '#1d4ed8' }}>
                                      {st.kind}
                                    </span>
                                  </div>
                                  {st.members.length > 0 && (
                                    <div style={{ marginTop: 6, fontSize: 12 }}>
                                      <span style={{ fontWeight: 700, color: '#10b981' }}>Assigned:</span>{' '}
                                      {st.members.map((m: any) => `${m.customerName} (${m.seatNumber})`).join(', ')}
                                    </div>
                                  )}
                                  {stopMatchedUsers.length > 0 && (
                                    <div style={{ marginTop: 4, fontSize: 12, color: '#6366f1' }}>
                                      <strong>Profile Match:</strong> {stopMatchedUsers.map((u) => `${u.fullName} (${u.mobileNumber})`).join(', ')}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div style={s.panelBox}>
                        <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>Users With Saved Locations on This Route ({matchedCustomers.length})</h4>
                        {matchedCustomers.length === 0 ? (
                          <div style={s.muted}>No users have saved matching pickup/drop locations in their profile for this route.</div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {matchedCustomers.map((u) => (
                              <div key={u.id} style={{ padding: 10, borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 12 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                  <strong style={{ fontSize: 13 }}>{u.fullName}</strong>
                                  <span style={s.badge}>{u.preferredCarType || 'Sedan'}</span>
                                </div>
                                <div style={s.muted}>{u.mobileNumber}{u.email ? ` • ${u.email}` : ''}</div>
                                <div style={{ marginTop: 4 }}><strong>Pickup → Drop:</strong> {u.preferredPickup || '—'} → {u.preferredDrop || '—'}</div>
                                {(u.preferredTime || u.preferredDropTime) && (
                                  <div style={s.muted}>Time: {u.preferredTime || '—'} → {u.preferredDropTime || '—'}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={s.panelBox}>
                      <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>Route &amp; Stops Map</h4>
                      <RouteStopsMap stops={mapStops} height={540} />
                    </div>
                  </div>
                ) : (
                  <div style={s.panelBox}>No drivers available.</div>
                )}
              </div>
            );
          })()}

          {activeNav === 'routes' && (
            <div className="fp-admin-page" style={s.page}>
              <form onSubmit={handleCreateFixedRoute} style={s.panelBox}>
                <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Assign Fixed Route to Driver</h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={s.lbl}>Driver</label>
                    <SearchableSelect
                      value={frForm.driverId || drivers[0]?.id || ''}
                      onChange={(v) => setFrForm({ ...frForm, driverId: v })}
                      searchPlaceholder="Search driver or vehicle..."
                      options={drivers.map((d) => ({ value: d.id, label: `${d.fullName} (${d.vehicleRegistration || 'No Veh'})` }))}
                    />
                  </div>
                  <div><label style={s.lbl}>Route Name</label><input style={s.inp} placeholder="e.g. Morning Kharadi Express" value={frForm.routeName} onChange={(e) => setFrForm({ ...frForm, routeName: e.target.value })} required /></div>
                  <div><label style={s.lbl}>Origin (Stop 1)</label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="e.g. Kharadi" value={frForm.originName} onChange={(v) => setFrForm({ ...frForm, originName: v })} required /></div>
                  <div><label style={s.lbl}>Destination (Last Stop)</label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="e.g. Hinjewadi" value={frForm.destinationName} onChange={(v) => setFrForm({ ...frForm, destinationName: v })} required /></div>
                  <div><label style={s.lbl}>Departure Time</label><input style={s.inp} placeholder="09:00 AM" value={frForm.departureTime} onChange={(e) => setFrForm({ ...frForm, departureTime: e.target.value })} /></div>
                </div>

                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <label style={{ ...s.lbl, marginBottom: 0 }}>Middle Stops ({frStops.length})</label>
                    <button type="button" style={s.btnLightSm} onClick={() => setFrStops((prev) => [...prev, ''])}>+ Add Stop</button>
                  </div>
                  {frStops.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
                      {frStops.map((stVal, idx) => (
                        <div key={idx} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <PlaceAutocompleteInput
                            tokenKey="fp_admin_token"
                            containerStyle={{ flex: 1 }}
                            style={s.inp}
                            placeholder={`Stop ${idx + 2} (e.g. Viman Nagar)`}
                            value={stVal}
                            onChange={(v) => setFrStops((prev) => prev.map((val, i) => (i === idx ? v : val)))}
                          />
                          <button type="button" style={s.btnLightSm} onClick={() => setFrStops((prev) => prev.filter((_, i) => i !== idx))}>✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #f1f5f9' }}>
                  <label style={s.lbl}>Assign Employees to Stops (Optional)</label>
                  {(() => {
                    const selDrv = drivers.find((d) => d.id === (frForm.driverId || drivers[0]?.id));
                    const drvSeats = SEATS_BY_TYPE[selDrv?.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
                    const stopChoices = [
                      frForm.originName.trim() || 'Origin (Stop 1)',
                      ...frStops.map((x) => x.trim()).filter(Boolean),
                      frForm.destinationName.trim() || 'Destination',
                    ];
                    const chosenCustomerId = frMemberPick.customerId || customers[0]?.id || '';
                    const chosenStopName = stopChoices.includes(frMemberPick.stopName) ? frMemberPick.stopName : stopChoices[0];
                    const chosenSeat = drvSeats.includes(frMemberPick.seatNumber) ? frMemberPick.seatNumber : drvSeats[0];
                    return (
                      <>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                          <div style={{ flex: 1, minWidth: 160 }}>
                            <SearchableSelect
                              value={chosenCustomerId}
                              onChange={(v) => setFrMemberPick((p) => ({ ...p, customerId: v }))}
                              searchPlaceholder="Search employee..."
                              options={customers.length === 0 ? [{ value: '', label: 'No employees yet' }] : customers.map((c) => ({ value: c.id, label: `${c.fullName} (${c.mobileNumber})` }))}
                            />
                          </div>
                          <div style={{ flex: 1, minWidth: 150 }}>
                            <SearchableSelect
                              value={chosenStopName}
                              onChange={(v) => setFrMemberPick((p) => ({ ...p, stopName: v }))}
                              searchPlaceholder="Search stop..."
                              options={stopChoices.map((sn, i) => ({ value: sn, label: `Stop ${i + 1}: ${sn}` }))}
                            />
                          </div>
                          <div style={{ width: 96 }}>
                            <SearchableSelect
                              value={chosenSeat}
                              onChange={(v) => setFrMemberPick((p) => ({ ...p, seatNumber: v }))}
                              searchPlaceholder="Search seat..."
                              options={drvSeats.map((sid) => ({ value: sid, label: sid }))}
                            />
                          </div>
                          <button
                            type="button"
                            style={s.btnLight}
                            disabled={!chosenCustomerId}
                            onClick={() => {
                              if (!chosenCustomerId) return;
                              setFrPendingMembers((prev) => [...prev.filter((m) => m.customerId !== chosenCustomerId), { customerId: chosenCustomerId, stopName: chosenStopName, seatNumber: chosenSeat }]);
                            }}
                          >
                            + Assign Employee
                          </button>
                        </div>
                        {frPendingMembers.length > 0 && (
                          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {frPendingMembers.map((pm) => {
                              const cust = customers.find((c) => c.id === pm.customerId);
                              return (
                                <div key={pm.customerId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: '#f8fafc', borderRadius: 8, fontSize: 12 }}>
                                  <span><strong>{cust?.fullName || pm.customerId}</strong> • Stop: {pm.stopName} • Seat: <strong>{pm.seatNumber}</strong></span>
                                  <button type="button" style={s.btnLightSm} onClick={() => setFrPendingMembers((prev) => prev.filter((x) => x.customerId !== pm.customerId))}>Remove</button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                <button type="submit" style={{ ...s.btnDark, marginTop: 14 }}>Save Fixed Route</button>
              </form>

              {fixedRoutes.map((fr) => {
                const seats = SEATS_BY_TYPE[fr.carType || 'Sedan'] || SEATS_BY_TYPE.Sedan;
                const dft = memberDraft[fr.id] || { customerId: customers[0]?.id || '', stopId: fr.stops?.[0]?.id || '', seatNumber: '1A' };
                return (
                  <div key={fr.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong style={{ fontSize: 15 }}>{fr.routeName}</strong> • <span style={s.muted}>{fr.driverName} ({fr.vehicleRegistration || '—'}) • {fr.departureTime || 'Scheduled'}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setFixedRouteMapModal(fr)}
                          style={{
                            ...s.btnLightSm,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            color: '#1d4ed8',
                            borderColor: 'rgba(37,99,235,0.35)',
                            background: 'rgba(37,99,235,0.08)',
                            fontWeight: 800,
                          }}
                        >
                          <MapPin size={13} /> Show Map
                        </button>
                        <button type="button" style={s.btnLightSm} onClick={() => askConfirm('Delete Fixed Route', 'Do you really want to delete this fixed route?', async () => { await adminApi.delete(`/admin/fixed-routes/${fr.id}`); loadAll(); }, 'danger', 'Delete Route')}>Delete Route</button>
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', margin: '8px 0' }}>
                      {(fr.stops || []).map((st: any) => `${st.stopOrder}. ${st.stopName}`).join(' → ')}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 10, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                      <div style={{ flex: 1, minWidth: 160 }}>
                        <label style={s.lbl}>Add User / Member</label>
                        <SearchableSelect
                          value={dft.customerId}
                          onChange={(v) => setMemberDraft((p) => ({ ...p, [fr.id]: { ...dft, customerId: v } }))}
                          searchPlaceholder="Search employee..."
                          options={customers.map((c) => ({ value: c.id, label: `${c.fullName} (${c.mobileNumber})` }))}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 150 }}>
                        <label style={s.lbl}>Boarding Stop</label>
                        <SearchableSelect
                          value={dft.stopId}
                          onChange={(v) => setMemberDraft((p) => ({ ...p, [fr.id]: { ...dft, stopId: v } }))}
                          searchPlaceholder="Search stop..."
                          options={(fr.stops || []).map((st: any) => ({ value: st.id, label: `${st.stopOrder}. ${st.stopName}` }))}
                        />
                      </div>
                      <div style={{ width: 100 }}>
                        <label style={s.lbl}>Seat</label>
                        <SearchableSelect
                          value={dft.seatNumber}
                          onChange={(v) => setMemberDraft((p) => ({ ...p, [fr.id]: { ...dft, seatNumber: v } }))}
                          searchPlaceholder="Search seat..."
                          options={seats.map((sid) => ({ value: sid, label: sid }))}
                        />
                      </div>
                      <button type="button" style={s.btnDark} onClick={() => handleAddStopMember(fr)}>+ Add Stop Member</button>
                    </div>
                    {(fr.members || []).length > 0 && (
                      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {(fr.members || []).map((m: any) => (
                          <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: '#f8fafc', borderRadius: 8, fontSize: 13 }}>
                            <span><strong>{m.customerName}</strong> ({m.customerMobile}) • Stop {m.stopOrder}: {m.stopName} • <strong>Seat {m.seatNumber}</strong></span>
                            <button type="button" style={s.btnLightSm} onClick={() => handleRemoveStopMember(m.id)}>Remove</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeNav === 'bookings' && (
            <div style={s.page}>
              <div className="fp-kpi-grid" style={s.kpiGrid}>
                <div style={s.kpiCard}><div style={s.lbl}>Total Bookings</div><div style={{ fontSize: 24, fontWeight: 800 }}>{bookings.length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Confirmed</div><div style={{ fontSize: 24, fontWeight: 800, color: '#16a34a' }}>{bookings.filter((b) => b.status === 'CONFIRMED').length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Delayed</div><div style={{ fontSize: 24, fontWeight: 800, color: '#d97706' }}>{bookings.filter((b) => b.status === 'DELAYED').length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>No Show</div><div style={{ fontSize: 24, fontWeight: 800, color: '#dc2626' }}>{bookings.filter((b) => b.status === 'NOT_COMING').length}</div></div>
              </div>
              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Employee</th><th style={s.th}>Driver &amp; Vehicle</th><th style={s.th}>Pickup Stop</th><th style={s.th}>Drop Stop</th><th style={s.th}>Seat</th><th style={s.th}>Status</th><th style={s.th}>Delay / Note</th></tr></thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b.id}>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}><strong>{b.customerName}</strong><div style={s.muted}>{b.customerMobile}</div></td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{b.driverName}<div style={s.muted}>{b.vehicleRegistration || '—'}</div></td>
                        <td style={{ ...s.td, minWidth: 140, maxWidth: 230, lineHeight: 1.4 }}>{b.pickupStop || '—'}</td>
                        <td style={{ ...s.td, minWidth: 140, maxWidth: 230, lineHeight: 1.4 }}>{b.dropStop || '—'}</td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}><strong>{b.seatNumber}</strong></td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{b.status}</td>
                        <td style={{ ...s.td, whiteSpace: 'nowrap' }}>{b.delayMinutes ? `+${b.delayMinutes}m` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>



              <div className="fp-mobile-cards">
                {bookings.map((b) => (
                  <div key={b.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                      <div>
                        <strong style={{ fontSize: 15 }}>{b.customerName}</strong>
                        <div style={s.muted}>{b.customerMobile}</div>
                      </div>
                      <span style={s.badge}>{b.status}</span>
                    </div>
                    <div style={{ fontSize: 12, marginBottom: 4 }}><strong>Driver:</strong> {b.driverName} ({b.vehicleRegistration || '—'})</div>
                    <div style={{ fontSize: 12, marginBottom: 4 }}><strong>Pickup Stop:</strong> {b.pickupStop || '—'}</div>
                    <div style={{ fontSize: 12, marginBottom: 4 }}><strong>Drop Stop:</strong> {b.dropStop || '—'}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, paddingTop: 6, borderTop: '1px solid #f1f5f9' }}>
                      <span>Seat: <strong>{b.seatNumber}</strong></span>
                      <span style={s.muted}>{b.delayMinutes ? `+${b.delayMinutes}m delay` : 'On time'}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeNav === 'payments' && (
            <div style={s.page}>
              <div className="fp-kpi-grid" style={s.kpiGrid}>
                <div style={s.kpiCard}><div style={s.lbl}>Paid Seat Bookings</div><div style={{ fontSize: 24, fontWeight: 800 }}>{bookings.filter((b) => b.status !== 'NOT_COMING').length}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Total Fare Collected</div><div style={{ fontSize: 24, fontWeight: 800, color: '#16a34a' }}>₹{bookings.filter((b) => b.status !== 'NOT_COMING').length * seatFare}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Cancelled / Zero Fare</div><div style={{ fontSize: 24, fontWeight: 800 }}>{bookings.filter((b) => b.status === 'NOT_COMING').length}</div></div>
              </div>
              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Payment Ref</th><th style={s.th}>Employee</th><th style={s.th}>Driver</th><th style={s.th}>Method</th><th style={s.th}>Seat</th><th style={s.th}>Amount</th><th style={s.th}>Payment Status</th></tr></thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b.id}><td style={s.td}><span style={{ fontFamily: 'monospace', fontSize: 12 }}>PAY-{String(b.id).slice(0, 8).toUpperCase()}</span></td><td style={s.td}>{b.customerName}</td><td style={s.td}>{b.driverName}</td><td style={s.td}>{b.paymentMethod || 'UPI'}</td><td style={s.td}>{b.seatNumber}</td><td style={s.td}><strong>₹{b.status === 'NOT_COMING' ? 0 : (b.fareAmount || seatFare)}</strong></td><td style={s.td}>{b.status === 'NOT_COMING' ? 'CANCELLED' : 'PAID'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>



              <div className="fp-mobile-cards">
                {bookings.map((b) => (
                  <div key={b.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700 }}>PAY-{String(b.id).slice(0, 8).toUpperCase()}</span>
                      <span style={{ ...s.badge, background: b.status === 'NOT_COMING' ? '#fee2e2' : '#dcfce7', color: b.status === 'NOT_COMING' ? '#b91c1c' : '#15803d' }}>
                        {b.status === 'NOT_COMING' ? 'CANCELLED' : 'PAID'}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, marginBottom: 4 }}><strong>{b.customerName}</strong> • Seat {b.seatNumber} • {b.paymentMethod || 'UPI'}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#52525b' }}>
                      <span>Driver: {b.driverName}</span>
                      <strong style={{ fontSize: 14, color: '#111' }}>₹{b.status === 'NOT_COMING' ? 0 : (b.fareAmount || seatFare)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeNav === 'earnings' && (
            <div style={s.page}>
              <div className="fp-kpi-grid" style={s.kpiGrid}>
                <div style={s.kpiCard}><div style={s.lbl}>Total Fleet Earnings</div><div style={{ fontSize: 24, fontWeight: 800, color: '#16a34a' }}>₹{bookings.filter((b) => b.status !== 'NOT_COMING').length * seatFare}</div></div>
                <div style={s.kpiCard}><div style={s.lbl}>Completed Rides</div><div style={{ fontSize: 24, fontWeight: 800 }}>{rides.filter((r) => r.status === 'RIDE_ENDED').length}</div></div>
              </div>
              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Driver</th><th style={s.th}>Vehicle</th><th style={s.th}>Completed Rides</th><th style={s.th}>Confirmed Seats</th><th style={s.th}>Driver Earnings</th></tr></thead>
                  <tbody>
                    {drivers.map((d) => {
                      const seatsCnt = bookings.filter((b) => b.driverId === d.id && b.status !== 'NOT_COMING').length;
                      const compRides = rides.filter((r) => r.driverId === d.id && r.status === 'RIDE_ENDED').length;
                      return (
                        <tr key={d.id}><td style={s.td}><strong>{d.fullName}</strong><div style={s.muted}>{d.mobileNumber}</div></td><td style={s.td}>{d.vehicleRegistration || '—'}</td><td style={s.td}>{compRides}</td><td style={s.td}>{seatsCnt}</td><td style={s.td}><strong>₹{seatsCnt * seatFare}</strong></td></tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>



              <div className="fp-mobile-cards">
                {drivers.map((d) => {
                  const seatsCnt = bookings.filter((b) => b.driverId === d.id && b.status !== 'NOT_COMING').length;
                  const compRides = rides.filter((r) => r.driverId === d.id && r.status === 'RIDE_ENDED').length;
                  return (
                    <div key={d.id} style={s.panelBox}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                        <div>
                          <strong style={{ fontSize: 15 }}>{d.fullName}</strong>
                          <div style={s.muted}>{d.mobileNumber} • {d.vehicleRegistration || '—'}</div>
                        </div>
                        <strong style={{ fontSize: 15, color: '#16a34a' }}>₹{seatsCnt * seatFare}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#52525b', paddingTop: 6, borderTop: '1px solid #f1f5f9' }}>
                        <span>Completed Rides: <strong>{compRides}</strong></span>
                        <span>Confirmed Seats: <strong>{seatsCnt}</strong></span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeNav === 'reports' && (() => {
            const totalRev = bookings.filter((b) => b.status !== 'NOT_COMING').reduce((acc, b) => acc + Number(b.fareAmount || seatFare), 0);
            const totalPending =
              dispatchRequests.filter((dr) => dr.status === 'PENDING').length +
              drivers.filter((d) => (d.kycStatus || 'PENDING') === 'PENDING').length +
              complaints.filter((c) => c.status !== 'RESOLVED').length;

            const toIstDateKey = (val?: string | null) => {
              if (!val) return '';
              const d = new Date(val);
              if (Number.isNaN(d.getTime())) return '';
              return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
            };
            const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—');

            const usersActive = customers.filter((c) => Number(c.bookingCount || 0) > 0).length;
            const driversVerified = drivers.filter((d) => d.kycStatus === 'VERIFIED').length;
            const driversPending = drivers.filter((d) => (d.kycStatus || 'PENDING') === 'PENDING').length;
            const driversRejected = drivers.filter((d) => d.kycStatus === 'REJECTED' || d.accountStatus === 'SUSPENDED').length;
            const vehTotal = Math.max(fleetVehicles.length, drivers.filter((d) => d.vehicleRegistration).length);
            const vehAssigned = fleetVehicles.filter((v) => !!v.driverId).length;
            const vehUnassigned = fleetVehicles.filter((v) => !v.driverId).length;
            const ridesActive = combinedRides.filter((r) => r.status === 'RIDE_STARTED').length;
            const ridesCompleted = combinedRides.filter((r) => r.status === 'RIDE_ENDED').length;
            const ridesCancelled = combinedRides.filter((r) => r.status === 'CANCELLED').length;
            const bookingsTotal = bookings.length + dispatchRequests.length;
            const bookingsPending = dispatchRequests.filter((r) => r.status === 'PENDING').length;
            const bookingsFulfilled = bookings.filter((b) => b.status === 'CONFIRMED').length + dispatchRequests.filter((r) => r.status === 'ASSIGNED' || r.status === 'COMPLETED').length;
            const bookingsCancelled = bookings.filter((b) => b.status === 'NOT_COMING').length + dispatchRequests.filter((r) => r.status === 'CANCELLED' || r.status === 'NOT_COMING' || r.status === 'ABSENT_HIDDEN').length;
            const complaintsOpen = complaints.filter((c) => c.status !== 'RESOLVED').length;
            const complaintsResolved = complaints.filter((c) => c.status === 'RESOLVED').length;

            const summaryRows = [
              {
                category: 'Users',
                total: customers.length,
                activePending: usersActive,
                completedVerified: customers.length,
                cancelledRejected: 0,
                rate: pct(usersActive, customers.length),
                insight: customers.length === 0 ? 'No registered passengers yet' : `${usersActive} of ${customers.length} passengers have booked rides`,
                actionLabel: 'Open Users',
                onAction: () => switchNav('users'),
              },
              {
                category: 'Drivers',
                total: drivers.length,
                activePending: driversPending,
                completedVerified: driversVerified,
                cancelledRejected: driversRejected,
                rate: pct(driversVerified, drivers.length),
                insight: drivers.length === 0 ? 'No drivers onboarded yet' : driversPending > 0 ? `${driversPending} driver KYC awaiting review` : 'All onboarded drivers reviewed',
                actionLabel: 'Open Drivers',
                onAction: () => switchNav('drivers'),
              },
              {
                category: 'Vehicles',
                total: vehTotal,
                activePending: vehUnassigned,
                completedVerified: vehAssigned,
                cancelledRejected: 0,
                rate: pct(vehAssigned, vehTotal),
                insight: vehTotal === 0 ? 'No fleet vehicles added yet' : `${vehAssigned} assigned, ${vehUnassigned} available for driver assignment`,
                actionLabel: 'Open Vehicles',
                onAction: () => switchNav('vehicles'),
              },
              {
                category: 'Rides',
                total: combinedRides.length,
                activePending: ridesActive,
                completedVerified: ridesCompleted,
                cancelledRejected: ridesCancelled,
                rate: pct(ridesCompleted, combinedRides.length),
                insight: combinedRides.length === 0 ? 'No rides recorded yet' : `${ridesCompleted} completed, ${ridesActive} live, ${ridesCancelled} cancelled`,
                actionLabel: 'Open Rides',
                onAction: () => { setStateFilter(''); switchNav('explorer'); },
              },
              {
                category: 'Bookings & Requests',
                total: bookingsTotal,
                activePending: bookingsPending,
                completedVerified: bookingsFulfilled,
                cancelledRejected: bookingsCancelled,
                rate: pct(bookingsFulfilled, bookingsTotal),
                insight: bookingsTotal === 0 ? 'No ride requests yet' : bookingsPending > 0 ? `${bookingsPending} request(s) awaiting car assignment` : 'All ride requests assigned/processed',
                actionLabel: 'Open Requests',
                onAction: () => switchNav('dispatch'),
              },
              {
                category: 'Complaints',
                total: complaints.length,
                activePending: complaintsOpen,
                completedVerified: complaintsResolved,
                cancelledRejected: 0,
                rate: pct(complaintsResolved, complaints.length),
                insight: complaints.length === 0 ? 'Zero complaints reported' : complaintsOpen > 0 ? `${complaintsOpen} open issue(s) need attention` : 'All complaints resolved',
                actionLabel: 'Open Complaints',
                onAction: () => switchNav('complaints'),
              },
            ];

            const nowIst = new Date(Date.now() + 330 * 60 * 1000);
            const todayIstKey = nowIst.toISOString().slice(0, 10);
            const hasCustomRange = Boolean(reportStartDate || reportEndDate);
            const endKey = reportEndDate || todayIstKey;
            const startKey = reportStartDate || new Date(new Date(`${endKey}T00:00:00Z`).getTime() - 6 * 86400000).toISOString().slice(0, 10);
            const startMs = new Date(`${startKey}T00:00:00Z`).getTime();
            const endMs = new Date(`${endKey}T00:00:00Z`).getTime();
            const minMs = Math.min(startMs, endMs);
            const maxMs = Math.max(startMs, endMs);
            const totalDays = Math.min(90, Math.max(1, Math.round((maxMs - minMs) / 86400000) + 1));
            const dailyRows = Array.from({ length: totalDays }, (_, idx) => {
              const dt = new Date(maxMs - idx * 86400000);
              const key = dt.toISOString().slice(0, 10);
              const label = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
              const dayRides = combinedRides.filter((r) => toIstDateKey(r.startedAt) === key);
              const dayCompleted = dayRides.filter((r) => r.status === 'RIDE_ENDED').length;
              const dayCancelled = dayRides.filter((r) => r.status === 'CANCELLED').length;
              const dayBookings = bookings.filter((b) => toIstDateKey(b.createdAt) === key);
              const dayReqs = dispatchRequests.filter((r) => toIstDateKey(r.scheduledFor || r.createdAt) === key);
              const dayRev = dayBookings.filter((b) => b.status !== 'NOT_COMING').reduce((acc, b) => acc + Number(b.fareAmount || seatFare), 0);
              return {
                key,
                label,
                rides: dayRides.length,
                completed: dayCompleted,
                cancelled: dayCancelled,
                rate: pct(dayCompleted, dayRides.length),
                bookings: dayBookings.length + dayReqs.length,
                revenue: dayRev,
              };
            });

            const sevenDayTotals = dailyRows.reduce(
              (acc, d) => ({
                rides: acc.rides + d.rides,
                completed: acc.completed + d.completed,
                cancelled: acc.cancelled + d.cancelled,
                bookings: acc.bookings + d.bookings,
                revenue: acc.revenue + d.revenue,
              }),
              { rides: 0, completed: 0, cancelled: 0, bookings: 0, revenue: 0 }
            );

            const exportOverallReportCsv = () => {
              const driverPerfRows = drivers.map((d) => {
                const dRides = combinedRides.filter((r) => r.driverId === d.id);
                const dAct = dRides.filter((r) => r.status === 'RIDE_STARTED').length;
                const dComp = dRides.filter((r) => r.status === 'RIDE_ENDED').length;
                const dCanc = dRides.filter((r) => r.status === 'CANCELLED').length;
                const dSeats = bookings.filter((b) => b.driverId === d.id && b.status !== 'NOT_COMING').length;
                const dRev = dSeats * seatFare;
                return [
                  d.id || '',
                  d.fullName || '',
                  d.mobileNumber || '',
                  d.vehicleRegistration || 'Unassigned',
                  d.vehicleModel || '',
                  d.carType || 'Sedan',
                  d.totalSeats ?? '',
                  d.kycStatus || 'PENDING',
                  d.accountStatus || 'ACTIVE',
                  dRides.length,
                  dAct,
                  dComp,
                  dCanc,
                  dSeats,
                  dRev.toFixed(2),
                ];
              });
              const csvRows = [
                ['REPORT OVERVIEW'],
                ['Generated At', new Date().toISOString(), 'Date Range', `${startKey} to ${endKey}`],
                ['Total Revenue (INR)', totalRev.toFixed(2), 'Pending Approvals', totalPending],
                ['Ride Completion Rate', pct(ridesCompleted, combinedRides.length), 'Fleet Assignment Rate', pct(vehAssigned, vehTotal)],
                [],
                ['PLATFORM OPERATIONS & HEALTH SUMMARY'],
                ['Category', 'Total', 'Active / Pending', 'Completed / Verified', 'Cancelled / Rejected', 'Health Rate', 'Operational Insight'],
                ...summaryRows.map((r) => [r.category, r.total, r.activePending, r.completedVerified, r.cancelledRejected, r.rate, r.insight]),
                [],
                ['DRIVER & FLEET PERFORMANCE'],
                ['Driver ID', 'Driver Name', 'Driver Mobile', 'Vehicle Registration', 'Vehicle Model', 'Car Type', 'Total Seats', 'KYC Status', 'Account Status', 'Total Rides', 'Active Rides', 'Completed Rides', 'Cancelled Rides', 'Seats Booked', 'Revenue (INR)'],
                ...driverPerfRows,
                [],
                ['DAILY ACTIVITY REPORT (IST)'],
                ['Date (IST)', 'ISO Date', 'Total Rides', 'Active Rides', 'Completed', 'Cancelled', 'Completion Rate', 'Bookings', 'Revenue (INR)'],
                ...dailyRows.map((d) => {
                  const dAct = combinedRides.filter((r) => toIstDateKey(r.startedAt || r.startTime) === d.key && r.status === 'RIDE_STARTED').length;
                  return [d.label, d.key, d.rides, dAct, d.completed, d.cancelled, d.rate, d.bookings, d.revenue.toFixed(2)];
                }),
                [
                  hasCustomRange ? 'Range Total' : '7-Day Total',
                  `${startKey} to ${endKey}`,
                  sevenDayTotals.rides,
                  '',
                  sevenDayTotals.completed,
                  sevenDayTotals.cancelled,
                  pct(sevenDayTotals.completed, sevenDayTotals.rides),
                  sevenDayTotals.bookings,
                  sevenDayTotals.revenue.toFixed(2),
                ],
              ];
              triggerCsvDownload('fleetpulse-overall-report.csv', csvRows);
              toast('Downloaded Overall Platform Report CSV with all sections & fields');
            };

            const reportTableCardStyle: React.CSSProperties = {
              ...s.tableWrap,
              flex: 'none',
              overflowX: 'auto',
              overflowY: 'visible',
            };

            return (
            <div className="fp-admin-page" style={{ ...s.page, overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Overall Platform Report</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Operational health, fleet utilization, driver performance, and 7-day activity insights.</p>
                </div>
                <button
                  type="button"
                  onClick={exportOverallReportCsv}
                  style={{ ...s.btnDark, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', fontSize: 13 }}
                >
                  <Download size={14} /> Export Overall Report CSV
                </button>
              </div>

              <div className="fp-kpi-grid" style={s.kpiGrid}>
                {([
                  { label: 'Total Revenue', value: `₹${totalRev.toFixed(2)}`, color: '#16a34a', onClick: () => switchNav('earnings') },
                  { label: 'Pending Approvals', value: totalPending, color: '#d97706', onClick: () => switchNav('drivers') },
                  { label: 'Ride Completion Rate', value: pct(ridesCompleted, combinedRides.length), color: '#0284c7', onClick: () => { setStateFilter('RIDE_ENDED'); switchNav('explorer'); } },
                  { label: 'Fleet Assignment Rate', value: pct(vehAssigned, vehTotal), color: '#7c3aed', onClick: () => switchNav('vehicles') },
                ]).map((card) => (
                  <button
                    key={card.label}
                    type="button"
                    onClick={card.onClick}
                    style={{ ...s.kpiCard, textAlign: 'left', cursor: 'pointer', width: '100%' }}
                  >
                    <div style={s.lbl}>{card.label}</div>
                    <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: card.color }}>{card.value}</div>
                  </button>
                ))}
              </div>

              <div className="fp-desktop-table" style={reportTableCardStyle}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 14 }}>Platform Operations &amp; Health Summary</strong>
                  <span style={s.muted}>All-time cumulative insights</span>
                </div>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Category</th>
                      <th style={s.th}>Total</th>
                      <th style={s.th}>Active / Pending</th>
                      <th style={s.th}>Completed / Verified</th>
                      <th style={s.th}>Cancelled / Rejected</th>
                      <th style={s.th}>Health Rate</th>
                      <th style={s.th}>Operational Insight</th>
                      <th style={s.th}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryRows.map((row) => (
                      <tr key={row.category}>
                        <td style={s.td}><strong>{row.category}</strong></td>
                        <td style={{ ...s.td, fontWeight: 700 }}>{row.total}</td>
                        <td style={{ ...s.td, color: '#d97706', fontWeight: 700 }}>{row.activePending}</td>
                        <td style={{ ...s.td, color: '#16a34a', fontWeight: 700 }}>{row.completedVerified}</td>
                        <td style={{ ...s.td, color: '#dc2626', fontWeight: 700 }}>{row.cancelledRejected}</td>
                        <td style={{ ...s.td, fontWeight: 700, color: '#0284c7' }}>{row.rate}</td>
                        <td style={{ ...s.td, color: '#475569', fontSize: 12.5 }}>{row.insight}</td>
                        <td style={s.td}>
                          <button type="button" onClick={row.onAction} style={s.btnLightSm}>{row.actionLabel}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="fp-mobile-cards">
                {summaryRows.map((row) => (
                  <div key={row.category} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 15 }}>{row.category}</strong>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#0284c7' }}>{row.rate}</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>{row.insight}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, fontSize: 12.5, marginBottom: 8 }}>
                      <div>Total: <strong>{row.total}</strong></div>
                      <div>Active/Pending: <strong style={{ color: '#d97706' }}>{row.activePending}</strong></div>
                      <div>Completed/Verified: <strong style={{ color: '#16a34a' }}>{row.completedVerified}</strong></div>
                      <div>Cancelled/Rejected: <strong style={{ color: '#dc2626' }}>{row.cancelledRejected}</strong></div>
                    </div>
                    <button type="button" onClick={row.onAction} style={s.btnLightSm}>{row.actionLabel}</button>
                  </div>
                ))}
              </div>

              <div className="fp-desktop-table" style={reportTableCardStyle}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 14 }}>Driver &amp; Fleet Performance</strong>
                  <span style={s.muted}>{drivers.length} driver(s) tracked</span>
                </div>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Driver</th>
                      <th style={s.th}>Vehicle &amp; Type</th>
                      <th style={s.th}>KYC Status</th>
                      <th style={s.th}>Total Rides</th>
                      <th style={s.th}>Completed</th>
                      <th style={s.th}>Cancelled</th>
                      <th style={s.th}>Seats Booked</th>
                      <th style={s.th}>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drivers.length === 0 ? (
                      <tr><td colSpan={8} style={{ ...s.td, ...s.muted }}>No drivers added yet. Add drivers to see per-driver performance insights.</td></tr>
                    ) : drivers.map((d) => {
                      const dRides = combinedRides.filter((r) => r.driverId === d.id);
                      const dComp = dRides.filter((r) => r.status === 'RIDE_ENDED').length;
                      const dCanc = dRides.filter((r) => r.status === 'CANCELLED').length;
                      const dSeats = bookings.filter((b) => b.driverId === d.id && b.status !== 'NOT_COMING').length;
                      const dRev = dSeats * seatFare;
                      const kst = d.kycStatus || 'PENDING';
                      return (
                        <tr key={d.id}>
                          <td style={s.td}><strong>{d.fullName}</strong><div style={s.muted}>{d.mobileNumber}</div></td>
                          <td style={s.td}>{d.vehicleRegistration || 'Unassigned'}<div style={s.muted}>{d.carType || 'Sedan'}</div></td>
                          <td style={s.td}>
                            <span style={{ ...s.badge, background: kst === 'VERIFIED' ? '#dcfce7' : kst === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: kst === 'VERIFIED' ? '#15803d' : kst === 'REJECTED' ? '#b91c1c' : '#b45309' }}>
                              {kst}
                            </span>
                          </td>
                          <td style={{ ...s.td, fontWeight: 700 }}>{dRides.length}</td>
                          <td style={{ ...s.td, color: '#16a34a', fontWeight: 700 }}>{dComp}</td>
                          <td style={{ ...s.td, color: '#dc2626', fontWeight: 700 }}>{dCanc}</td>
                          <td style={s.td}>{dSeats}</td>
                          <td style={{ ...s.td, color: '#16a34a', fontWeight: 700 }}>₹{dRev.toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="fp-desktop-table" style={reportTableCardStyle}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>
                      Daily Activity Report ({hasCustomRange ? `${dailyRows.length} Day${dailyRows.length > 1 ? 's' : ''}` : 'Last 7 Days'})
                    </strong>
                    <div style={s.muted}>IST date breakdown</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>From</span>
                      <input
                        type="date"
                        value={reportStartDate}
                        onChange={(e) => setReportStartDate(e.target.value)}
                        style={{ ...s.inp, width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>To</span>
                      <input
                        type="date"
                        value={reportEndDate}
                        onChange={(e) => setReportEndDate(e.target.value)}
                        style={{ ...s.inp, width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
                      />
                    </div>
                    {hasCustomRange && (
                      <button
                        type="button"
                        onClick={() => { setReportStartDate(''); setReportEndDate(''); }}
                        style={{ ...s.btnLightSm, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <RotateCcw size={13} /> Reset
                      </button>
                    )}
                  </div>
                </div>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Date</th>
                      <th style={s.th}>Total Rides</th>
                      <th style={s.th}>Completed</th>
                      <th style={s.th}>Cancelled</th>
                      <th style={s.th}>Completion Rate</th>
                      <th style={s.th}>Bookings</th>
                      <th style={s.th}>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyRows.map((d) => (
                      <tr key={d.key}>
                        <td style={s.td}><strong>{d.label}</strong></td>
                        <td style={s.td}>{d.rides}</td>
                        <td style={{ ...s.td, color: '#16a34a', fontWeight: 700 }}>{d.completed}</td>
                        <td style={{ ...s.td, color: '#dc2626', fontWeight: 700 }}>{d.cancelled}</td>
                        <td style={{ ...s.td, color: '#0284c7', fontWeight: 700 }}>{d.rate}</td>
                        <td style={s.td}>{d.bookings}</td>
                        <td style={{ ...s.td, color: '#16a34a', fontWeight: 700 }}>₹{d.revenue.toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr style={{ background: 'var(--fp-surface-2, #f8fafc)' }}>
                      <td style={s.td}><strong>{hasCustomRange ? 'Range Total' : '7-Day Total'}</strong></td>
                      <td style={{ ...s.td, fontWeight: 800 }}>{sevenDayTotals.rides}</td>
                      <td style={{ ...s.td, color: '#16a34a', fontWeight: 800 }}>{sevenDayTotals.completed}</td>
                      <td style={{ ...s.td, color: '#dc2626', fontWeight: 800 }}>{sevenDayTotals.cancelled}</td>
                      <td style={{ ...s.td, color: '#0284c7', fontWeight: 800 }}>{pct(sevenDayTotals.completed, sevenDayTotals.rides)}</td>
                      <td style={{ ...s.td, fontWeight: 800 }}>{sevenDayTotals.bookings}</td>
                      <td style={{ ...s.td, color: '#16a34a', fontWeight: 800 }}>₹{sevenDayTotals.revenue.toFixed(2)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}

          {activeNav === 'logs' && (() => {
            const q = logSearch.trim().toLowerCase();
            const filteredLogs = notifLogs.filter((n) => {
              if (logKindFilter && (n.kind || 'info') !== logKindFilter) return false;
              if (!q) return true;
              return `${n.title || ''} ${n.message || ''} ${n.kind || ''}`.toLowerCase().includes(q);
            });
            const exportLogsCsv = () => {
              const rows = [
                ['Log ID', 'Date (IST)', 'Time (IST)', 'Timestamp (ISO)', 'Recipient Role', 'Recipient ID', 'Type', 'Event Title', 'Details', 'Read Status', 'Cleared Status'],
                ...filteredLogs.map((n) => [
                  n.id || '',
                  n.createdAt ? fmtDate(n.createdAt) : '',
                  n.createdAt ? fmtTime(n.createdAt) : '',
                  n.createdAt || '',
                  n.recipientRole || '',
                  n.recipientId || '',
                  n.kind || 'info',
                  n.title || '',
                  n.message || '',
                  n.isRead ? 'Read' : 'Unread',
                  n.isCleared ? 'Cleared' : 'Active',
                ]),
              ];
              triggerCsvDownload('fleetpulse-notification-logs.csv', rows);
              toast(`Exported ${filteredLogs.length} notification log(s) with all fields`);
            };
            return (
              <div className="fp-admin-page" style={{ ...s.page, gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Notification &amp; Activity Logs</h2>
                    <div style={{ ...s.muted, marginTop: 2 }}>Complete history of ride requests, boarding OTP verifications, reschedules, cancellations, and alerts.</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" onClick={loadAll} style={{ ...s.btnLight, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', fontSize: 12.5 }}>
                      <RotateCcw size={14} /> Refresh
                    </button>
                    <button type="button" onClick={exportLogsCsv} style={{ ...s.btnDark, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', fontSize: 12.5 }}>
                      <Download size={14} /> Download Logs CSV ({filteredLogs.length})
                    </button>
                  </div>
                </div>

                <div className="fp-kpi-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
                  <div style={{ ...s.kpiCard, padding: '10px 14px', borderRadius: 12 }}><div style={{ ...s.lbl, fontSize: 10.5 }}>Total Logs</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{notifLogs.length}</div></div>
                  <div style={{ ...s.kpiCard, padding: '10px 14px', borderRadius: 12 }}><div style={{ ...s.lbl, fontSize: 10.5 }}>Unread</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 2, color: '#0284c7' }}>{notifLogs.filter((n) => !n.isRead).length}</div></div>
                  <div style={{ ...s.kpiCard, padding: '10px 14px', borderRadius: 12 }}><div style={{ ...s.lbl, fontSize: 10.5 }}>Boarded / Success</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 2, color: '#16a34a' }}>{notifLogs.filter((n) => n.kind === 'success').length}</div></div>
                  <div style={{ ...s.kpiCard, padding: '10px 14px', borderRadius: 12 }}><div style={{ ...s.lbl, fontSize: 10.5 }}>Warnings / Cancellations</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 2, color: '#d97706' }}>{notifLogs.filter((n) => n.kind === 'warning' || n.kind === 'error').length}</div></div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <input
                    style={{ ...s.inp, maxWidth: 340, flex: 1, height: 36, padding: '6px 11px', fontSize: 12.5 }}
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Search notification title, passenger, driver, ride ID..."
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {([
                      { k: '', lbl: 'All' },
                      { k: 'success', lbl: 'Success / Boarded' },
                      { k: 'warning', lbl: 'Warnings / Cancelled' },
                      { k: 'error', lbl: 'Critical / SOS' },
                      { k: 'info', lbl: 'Info' },
                    ]).map((f) => (
                      <button
                        key={f.k || 'all'}
                        type="button"
                        onClick={() => setLogKindFilter(f.k)}
                        style={{
                          padding: '6px 11px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: '1px solid ' + (logKindFilter === f.k ? '#0f172a' : '#cbd5e1'),
                          background: logKindFilter === f.k ? '#0f172a' : '#ffffff',
                          color: logKindFilter === f.k ? '#ffffff' : '#334155',
                        }}
                      >
                        {f.lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fp-desktop-table" style={{ ...s.tableWrap, flex: 'none', maxHeight: 'clamp(280px, calc(100vh - 285px), 620px)', overflowX: 'auto', overflowY: 'auto' }}>
                  <table style={s.table}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--fp-surface-2, #f8fafc)' }}>
                      <tr>
                        <th style={s.th}>Date &amp; Time</th>
                        <th style={s.th}>Type</th>
                        <th style={s.th}>Event Title</th>
                        <th style={s.th}>Details</th>
                        <th style={s.th}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLogs.length === 0 ? (
                        <tr><td colSpan={5} style={{ ...s.td, ...s.muted, textAlign: 'center', padding: 28 }}>No notification logs found.</td></tr>
                      ) : filteredLogs.map((n) => {
                        const k = n.kind || 'info';
                        const bg = k === 'error' ? '#fee2e2' : k === 'warning' ? '#fef3c7' : k === 'success' ? '#dcfce7' : '#dbeafe';
                        const fg = k === 'error' ? '#b91c1c' : k === 'warning' ? '#b45309' : k === 'success' ? '#15803d' : '#1d4ed8';
                        return (
                          <tr key={n.id}>
                            <td style={{ ...s.td, whiteSpace: 'nowrap' }}>
                              <strong>{fmtDate(n.createdAt)}</strong>
                              <div style={s.muted}>{fmtTime(n.createdAt)}</div>
                            </td>
                            <td style={{ ...s.td, whiteSpace: 'nowrap' }}>
                              <span style={{ ...s.badge, background: bg, color: fg }}>{k.toUpperCase()}</span>
                            </td>
                            <td style={{ ...s.td, whiteSpace: 'nowrap' }}><strong>{n.title}</strong></td>
                            <td style={{ ...s.td, maxWidth: 460, lineHeight: 1.4 }}>{n.message}</td>
                            <td style={{ ...s.td, whiteSpace: 'nowrap' }}>
                              <span style={{ ...s.badge, background: n.isRead ? '#f1f5f9' : '#dcfce7', color: n.isRead ? '#64748b' : '#15803d' }}>
                                {n.isRead ? 'Read' : 'New'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="fp-mobile-cards">
                  {filteredLogs.map((n) => (
                    <div key={n.id} style={s.panelBox}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <strong style={{ fontSize: 14 }}>{n.title}</strong>
                        <span style={s.muted}>{fmtDate(n.createdAt)} · {fmtTime(n.createdAt)}</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.4 }}>{n.message}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {activeNav === 'complaints' && (
            <div className="fp-admin-page" style={{ ...s.page, gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 15.5 }}>User &amp; Driver Complaints ({complaints.length})</h3>
                <div className="fp-desktop-table" style={{ ...s.tableWrap, flex: 'none', maxHeight: 'clamp(200px, calc(46vh - 68px), 340px)', overflowX: 'auto', overflowY: 'auto' }}>
                  <table style={s.table}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--fp-surface-2, #f8fafc)' }}><tr><th style={s.th}>Reporter</th><th style={s.th}>Category</th><th style={s.th}>Issue</th><th style={s.th}>Status</th><th style={s.th}>Action</th></tr></thead>
                    <tbody>
                      {complaints.length === 0 ? (
                        <tr><td colSpan={5} style={{ ...s.td, ...s.muted }}>No complaints submitted yet.</td></tr>
                      ) : complaints.map((c) => (
                        <tr key={c.id}>
                          <td style={s.td}><strong>{c.reporterName}</strong><div style={s.muted}>{c.reporterRole} • {c.reporterMobile}</div></td>
                          <td style={s.td}>{c.category}</td>
                          <td style={s.td}><strong>{c.subject}</strong><div style={{ ...s.muted, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{c.description}</div></td>
                          <td style={s.td}><span style={{ ...s.badge, background: c.status === 'RESOLVED' ? '#dcfce7' : '#fef3c7', color: c.status === 'RESOLVED' ? '#15803d' : '#92400e' }}>{c.status}</span></td>
                          <td style={s.td}>{c.status !== 'RESOLVED' ? <button type="button" style={s.btnLightSm} onClick={async () => { await adminApi.patch(`/admin/complaints/${c.id}`, { status: 'RESOLVED' }); loadAll(); }}>Resolve</button> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="fp-mobile-cards">
                {complaints.map((c) => (
                  <div key={c.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 14 }}>{c.subject}</strong>
                      <span style={{ ...s.badge, background: c.status === 'RESOLVED' ? '#dcfce7' : '#fef3c7', color: c.status === 'RESOLVED' ? '#15803d' : '#92400e' }}>{c.status}</span>
                    </div>
                    <div style={s.muted}>{c.reporterName} ({c.reporterRole}) • {c.category}</div>
                    <div style={{ fontSize: 12, marginTop: 4, marginBottom: 8, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{c.description}</div>
                    {c.status !== 'RESOLVED' && (
                      <button type="button" style={s.btnLightSm} onClick={async () => { await adminApi.patch(`/admin/complaints/${c.id}`, { status: 'RESOLVED' }); loadAll(); }}>Resolve</button>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 style={{ margin: '4px 0 0', fontSize: 15.5 }}>Seat Switch Requests ({switches.length})</h3>
                <div className="fp-desktop-table" style={{ ...s.tableWrap, flex: 'none', maxHeight: 'clamp(160px, calc(38vh - 64px), 280px)', overflowX: 'auto', overflowY: 'auto' }}>
                  <table style={s.table}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--fp-surface-2, #f8fafc)' }}><tr><th style={s.th}>Employee</th><th style={s.th}>Driver</th><th style={s.th}>Switch &amp; Reason</th><th style={s.th}>Status</th><th style={s.th}>Action</th></tr></thead>
                    <tbody>
                      {switches.length === 0 ? (
                        <tr><td colSpan={5} style={{ ...s.td, ...s.muted, textAlign: 'center', padding: 20 }}>No seat switch requests yet.</td></tr>
                      ) : switches.map((sw) => (
                        <tr key={sw.id}>
                          <td style={s.td}>{sw.customerName}</td>
                          <td style={s.td}>{sw.driverName}</td>
                          <td style={s.td}>{sw.fromSeat} → {sw.toSeat}: {sw.reason}</td>
                          <td style={s.td}>{sw.status}</td>
                          <td style={s.td}>{sw.status === 'PENDING' ? <><button type="button" style={s.btnLightSm} onClick={() => resolveSwitch(sw.id, 'APPROVED')}>Approve</button> <button type="button" style={s.btnLightSm} onClick={() => resolveSwitch(sw.id, 'REJECTED')}>Reject</button></> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>



              <div className="fp-mobile-cards">
                {switches.map((sw) => (
                  <div key={sw.id} style={s.panelBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 15 }}>{sw.customerName}</strong>
                      <span style={s.badge}>{sw.status}</span>
                    </div>
                    <div style={{ fontSize: 12, marginBottom: 4 }}><strong>Driver:</strong> {sw.driverName}</div>
                    <div style={{ fontSize: 12, marginBottom: 8 }}>{sw.fromSeat} → {sw.toSeat}: {sw.reason}</div>
                    {sw.status === 'PENDING' && (
                      <div style={{ display: 'flex', gap: 8, paddingTop: 6, borderTop: '1px solid #f1f5f9' }}>
                        <button type="button" style={s.btnLightSm} onClick={() => resolveSwitch(sw.id, 'APPROVED')}>Approve</button>
                        <button type="button" style={s.btnLightSm} onClick={() => resolveSwitch(sw.id, 'REJECTED')}>Reject</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeNav === 'settings' && (
            <div className="fp-admin-page" style={s.page}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Platform Settings &amp; Pricing</h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Configure discovery radius, seat hold TTL, and commission rates.</p>
                </div>
                <button
                  type="button"
                  style={{ ...s.btnGreen, padding: '10px 18px', fontSize: 13 }}
                  onClick={() => {
                    localStorage.setItem('fp_seat_fare', String(seatFare));
                    localStorage.setItem('fp_platform_settings', JSON.stringify(platformCfg));
                    toast('Platform settings saved!');
                  }}
                >
                  Save Settings
                </button>
              </div>

              <div className="fp-kpi-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                <div style={s.panelBox}>
                  <label style={s.lbl}>Nearby Search Radius (KM)</label>
                  <input type="number" step="0.5" style={s.inp} value={platformCfg.radiusKm} onChange={(e) => setPlatformCfg({ ...platformCfg, radiusKm: Number(e.target.value || 2) })} />
                </div>
                <div style={s.panelBox}>
                  <label style={s.lbl}>Seat Reservation Expiry (Seconds)</label>
                  <input type="number" style={s.inp} value={platformCfg.seatExpirySec} onChange={(e) => setPlatformCfg({ ...platformCfg, seatExpirySec: Number(e.target.value || 180) })} />
                </div>
                <div style={s.panelBox}>
                  <label style={s.lbl}>Default Seat Fare (₹)</label>
                  <input type="number" style={s.inp} value={seatFare} onChange={(e) => setSeatFare(Number(e.target.value || 250))} />
                </div>
              </div>

              <div className="fp-desktop-table" style={s.tableWrap}>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Vehicle Type</th>
                      <th style={s.th}>Base Fare (₹)</th>
                      <th style={s.th}>Per KM (₹)</th>
                      <th style={s.th}>Min Fare (₹)</th>
                      <th style={s.th}>Wait/Min (₹)</th>
                      <th style={s.th}>Commission (%)</th>
                      <th style={s.th}>Cancel Fee (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {platformCfg.pricing.map((row, idx) => {
                      const upd = (field: keyof typeof row, val: number) =>
                        setPlatformCfg((prev) => ({
                          ...prev,
                          pricing: prev.pricing.map((r, i) => (i === idx ? { ...r, [field]: val } : r)),
                        }));
                      return (
                        <tr key={row.type}>
                          <td style={s.td}><strong>{row.type}</strong></td>
                          <td style={s.td}><input type="number" step="0.5" style={{ ...s.inp, width: 84 }} value={row.baseFare} onChange={(e) => upd('baseFare', Number(e.target.value))} /></td>
                          <td style={s.td}><input type="number" step="0.5" style={{ ...s.inp, width: 84 }} value={row.perKm} onChange={(e) => upd('perKm', Number(e.target.value))} /></td>
                          <td style={s.td}><input type="number" step="0.5" style={{ ...s.inp, width: 84 }} value={row.minFare} onChange={(e) => upd('minFare', Number(e.target.value))} /></td>
                          <td style={s.td}><input type="number" step="0.5" style={{ ...s.inp, width: 84 }} value={row.waitMin} onChange={(e) => upd('waitMin', Number(e.target.value))} /></td>
                          <td style={s.td}><input type="number" step="0.5" style={{ ...s.inp, width: 84 }} value={row.commission} onChange={(e) => upd('commission', Number(e.target.value))} /></td>
                          <td style={s.td}><input type="number" step="0.5" style={{ ...s.inp, width: 84 }} value={row.cancelFee} onChange={(e) => upd('cancelFee', Number(e.target.value))} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="fp-mobile-cards">
                {platformCfg.pricing.map((row, idx) => {
                  const upd = (field: keyof typeof row, val: number) =>
                    setPlatformCfg((prev) => ({
                      ...prev,
                      pricing: prev.pricing.map((r, i) => (i === idx ? { ...r, [field]: val } : r)),
                    }));
                  return (
                    <div key={row.type} style={s.panelBox}>
                      <strong style={{ fontSize: 15, display: 'block', marginBottom: 8 }}>{row.type}</strong>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <div><label style={s.lbl}>Base Fare (₹)</label><input type="number" step="0.5" style={s.inp} value={row.baseFare} onChange={(e) => upd('baseFare', Number(e.target.value))} /></div>
                        <div><label style={s.lbl}>Per KM (₹)</label><input type="number" step="0.5" style={s.inp} value={row.perKm} onChange={(e) => upd('perKm', Number(e.target.value))} /></div>
                        <div><label style={s.lbl}>Min Fare (₹)</label><input type="number" step="0.5" style={s.inp} value={row.minFare} onChange={(e) => upd('minFare', Number(e.target.value))} /></div>
                        <div><label style={s.lbl}>Wait/Min (₹)</label><input type="number" step="0.5" style={s.inp} value={row.waitMin} onChange={(e) => upd('waitMin', Number(e.target.value))} /></div>
                        <div><label style={s.lbl}>Commission (%)</label><input type="number" step="0.5" style={s.inp} value={row.commission} onChange={(e) => upd('commission', Number(e.target.value))} /></div>
                        <div><label style={s.lbl}>Cancel Fee (%)</label><input type="number" step="0.5" style={s.inp} value={row.cancelFee} onChange={(e) => upd('cancelFee', Number(e.target.value))} /></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </main>
      </div>

      {verifyDriverId && (() => {
        const vd = drivers.find((x) => x.id === verifyDriverId);
        if (!vd) return null;
        const docList = [
          { key: 'drivingLicense', label: 'Driving Licence', fallback: 'https://placehold.co/600x400?text=DRIVING_LICENSE' },
          { key: 'medicalCertificate', label: 'Medical Certificate', fallback: 'https://placehold.co/600x400?text=MEDICAL_CERTIFICATE' },
          { key: 'panCard', label: 'PAN Card', fallback: 'https://placehold.co/600x400?text=PAN_CARD' },
          { key: 'aadharCard', label: 'Aadhaar Card', fallback: 'https://placehold.co/600x400?text=AADHAR_CARD' },
          { key: 'vehicleRc', label: 'Vehicle RC', fallback: 'https://placehold.co/600x400?text=VEHICLE_RC' },
          { key: 'insurance', label: 'Insurance', fallback: 'https://placehold.co/600x400?text=INSURANCE' },
          { key: 'profilePhoto', label: 'Profile Photo', fallback: 'https://placehold.co/600x400?text=PROFILE_PHOTO' },
        ];
        const docsMap = vd.kycDocs || {};
        return (
          <div style={s.modalBackdrop} onClick={() => setVerifyDriverId(null)}>
            <div style={{ ...s.loginCard, maxWidth: 620, maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0 }}>Verify KYC Documents — {vd.fullName}</h3>
                  <div style={s.muted}>{vd.mobileNumber} • Overall Status: <strong>{vd.kycStatus || 'PENDING'}</strong></div>
                </div>
                <button type="button" style={s.btnLightSm} onClick={() => setVerifyDriverId(null)}>✕</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {docList.map((doc) => {
                  const stObj = docsMap[doc.key] || {};
                  const docStatus = stObj.status || 'PENDING';
                  const docUrl = stObj.url || (doc.key === 'drivingLicense' && vd.kycDocUrl ? vd.kycDocUrl : doc.fallback);
                  return (
                    <div key={doc.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: 10, background: '#f8fafc' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <strong style={{ fontSize: 13 }}>{doc.label}</strong>
                        <a href={docUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700, color: '#0369a1' }}>View</a>
                        <span style={{ ...s.badge, background: docStatus === 'VERIFIED' ? '#dcfce7' : docStatus === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: docStatus === 'VERIFIED' ? '#15803d' : docStatus === 'REJECTED' ? '#b91c1c' : '#92400e' }}>
                          {docStatus}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {!isMaster && (
                          <label
                            style={{ ...s.btnLightSm, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', margin: 0 }}
                            title={`Upload ${doc.label}`}
                          >
                            <Upload size={12} />
                            <span>Upload</span>
                            <input
                              type="file"
                              accept=".png,.jpg,.jpeg,.webp,.pdf"
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                try {
                                  const fd = new FormData();
                                  fd.append('docKey', doc.key);
                                  fd.append('file', file);
                                  await adminApi.post(`/drivers/${vd.id}/kyc-upload`, fd, {
                                    headers: { 'Content-Type': 'multipart/form-data' },
                                  });
                                  toast(`${doc.label} uploaded!`);
                                  loadAll();
                                } catch (err: any) {
                                  toast(err?.response?.data?.message || `Failed to upload ${doc.label}`, 'error');
                                }
                              }}
                            />
                          </label>
                        )}
                        {!isMaster && (
                          <>
                            <button
                              type="button"
                              style={{ ...s.btnLightSm, background: '#16a34a', color: '#fff', border: 'none' }}
                              onClick={async () => {
                                await adminApi.patch(`/admin/drivers/${vd.id}/kyc`, { docKey: doc.key, docStatus: 'VERIFIED' });
                                toast(`${doc.label} verified!`);
                                loadAll();
                              }}
                            >
                              Verify
                            </button>
                            <button
                              type="button"
                              style={{ ...s.btnLightSm, background: '#dc2626', color: '#fff', border: 'none' }}
                              onClick={async () => {
                                await adminApi.patch(`/admin/drivers/${vd.id}/kyc`, { docKey: doc.key, docStatus: 'REJECTED' });
                                toast(`${doc.label} rejected`, 'error');
                                loadAll();
                              }}
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  style={{ ...s.btnDark, background: '#16a34a' }}
                  onClick={async () => {
                    await adminApi.patch(`/admin/drivers/${vd.id}/kyc`, { kycStatus: 'VERIFIED' });
                    toast(`${vd.fullName} — All KYC verified!`);
                    setVerifyDriverId(null);
                    loadAll();
                  }}
                >
                  Verify All &amp; Approve
                </button>
                <button type="button" style={s.btnLight} onClick={() => setVerifyDriverId(null)}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

      {kycPreview && (
        <div style={s.modalBackdrop} onClick={() => setKycPreview(null)}>
          <div style={{ ...s.loginCard, maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>KYC Document — {kycPreview.name}</h3>
              <button type="button" style={s.btnLightSm} onClick={() => setKycPreview(null)}>✕</button>
            </div>
            <img loading="lazy" src={kycPreview.url} alt="KYC Document" style={{ width: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 10, border: '1px solid #e5e7eb' }} />
          </div>
        </div>
      )}

      {showAllBookingsLog && (
        <div style={s.modalBackdrop} onClick={() => setShowAllBookingsLog(false)}>
          <div style={{ ...s.loginCard, maxWidth: 860, maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0 }}>All Seat Booking Logs ({bookings.length})</h2>
              <button type="button" style={s.btnLightSm} onClick={() => setShowAllBookingsLog(false)}>✕</button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {bookings.map((b) => (
                <div key={b.id} style={{ padding: 12, borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <strong style={{ fontFamily: 'monospace', fontSize: 12 }}>BK-{String(b.id).slice(0, 8).toUpperCase()}</strong>
                      <span style={{ ...s.muted, marginLeft: 8 }}>{b.createdAt ? `${fmtDate(b.createdAt)} ${fmtTime(b.createdAt)}` : '—'}</span>
                    </div>
                    <span style={{ ...s.badge, background: b.status === 'NOT_COMING' ? '#fee2e2' : b.status === 'DELAYED' ? '#fef3c7' : '#dcfce7', color: b.status === 'NOT_COMING' ? '#b91c1c' : b.status === 'DELAYED' ? '#92400e' : '#15803d' }}>
                      {b.status === 'NOT_COMING' ? 'NO SHOW' : b.status}
                    </span>
                  </div>
                  <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <span><strong>{b.customerName}</strong> ({b.customerMobile}) · Seat <strong>{b.seatNumber}</strong></span>
                    <strong>₹{b.status === 'NOT_COMING' ? '0.00' : Number(b.fareAmount || seatFare).toFixed(2)} ({b.paymentMethod || 'UPI'})</strong>
                  </div>
                  <div style={{ ...s.muted, marginTop: 4 }}>
                    Driver: {b.driverName} ({b.vehicleRegistration || '—'}) • {b.pickupStop} → {b.dropStop}
                    {b.delayMinutes ? ` • +${b.delayMinutes}m delay` : ''}
                    {b.delayReason ? ` • Note: ${b.delayReason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showUserModal && (
        <div style={s.modalBackdrop} onClick={() => setShowUserModal(false)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setUsrErr('');
              if (usrForm.fullName.trim().length < 2 || usrForm.mobileNumber.trim().length < 6 || (!editingUserId && usrForm.password.length < 6) || (editingUserId && usrForm.password && usrForm.password.length < 6)) {
                setUsrErr(editingUserId ? 'Name, mobile, and optional password (6+ chars) must be valid.' : 'Name, mobile, and password (6+ chars) are required.');
                return;
              }
              if ((!editingUserId || usrForm.password) && usrForm.password !== usrForm.confirmPassword) {
                setUsrErr('Password and Confirm Password do not match.');
                return;
              }
              if (!usrForm.gender || !usrForm.dateOfBirth || !usrForm.preferredPickup.trim() || !usrForm.preferredDrop.trim() || !usrForm.preferredTime.trim() || !usrForm.preferredDropTime.trim()) {
                setUsrErr('Please fill all required (*) fields.');
                return;
              }
              try {
                if (editingUserId) {
                  await adminApi.patch(`/admin/users/${editingUserId}`, {
                    fullName: usrForm.fullName.trim(),
                    mobileNumber: usrForm.mobileNumber.trim(),
                    email: usrForm.email.trim() || undefined,
                    gender: usrForm.gender || undefined,
                    password: usrForm.password || undefined,
                    dateOfBirth: usrForm.dateOfBirth,
                    preferredPickup: usrForm.preferredPickup.trim() || undefined,
                    preferredDrop: usrForm.preferredDrop.trim() || undefined,
                    preferredTime: usrForm.preferredTime.trim() || undefined,
                    preferredDropTime: usrForm.preferredDropTime.trim() || undefined,
                    preferredCarType: usrForm.preferredCarType,
                  });
                  toast('User updated!');
                } else {
                  await adminApi.post('/auth/register', {
                    role: 'CUSTOMER',
                    fullName: usrForm.fullName.trim(),
                    mobileNumber: usrForm.mobileNumber.trim(),
                    email: usrForm.email.trim() || undefined,
                    gender: usrForm.gender || undefined,
                    password: usrForm.password,
                    dateOfBirth: usrForm.dateOfBirth,
                    acceptedTerms: true,
                    preferredPickup: usrForm.preferredPickup.trim() || undefined,
                    preferredDrop: usrForm.preferredDrop.trim() || undefined,
                    preferredTime: usrForm.preferredTime.trim() || undefined,
                    preferredDropTime: usrForm.preferredDropTime.trim() || undefined,
                    preferredCarType: usrForm.preferredCarType,
                  });
                  toast('User created!');
                }
                setShowUserModal(false);
                setEditingUserId(null);
                setUsrForm({ fullName: '', mobileNumber: '', email: '', gender: '', password: '', confirmPassword: '', dateOfBirth: '1996-04-12', preferredPickup: '', preferredDrop: '', preferredTime: '', preferredDropTime: '', preferredCarType: 'Sedan' });
                loadAll();
              } catch (err: any) {
                setUsrErr(err?.response?.data?.message || 'Failed to save user');
              }
            }}
            style={{ ...s.loginCard, maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>{editingUserId ? 'Edit User' : 'Create New User'}</h2>
              <button type="button" style={s.btnLightSm} onClick={() => setShowUserModal(false)}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div><label style={s.lbl}>Full Name <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} placeholder="Full Name" value={usrForm.fullName} onChange={(e) => setUsrForm({ ...usrForm, fullName: e.target.value })} required /></div>
              <div><label style={s.lbl}>Mobile Number <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} placeholder="+91..." value={usrForm.mobileNumber} onChange={(e) => setUsrForm({ ...usrForm, mobileNumber: e.target.value })} required /></div>
              <div><label style={s.lbl}>Email (Optional)</label><input style={s.inp} type="email" placeholder="user@example.com" value={usrForm.email} onChange={(e) => setUsrForm({ ...usrForm, email: e.target.value })} /></div>
              <div>
                <label style={s.lbl}>Gender <span style={{ color: '#dc2626' }}>*</span></label>
                <SearchableSelect
                  value={usrForm.gender}
                  onChange={(v) => setUsrForm({ ...usrForm, gender: v })}
                  placeholder="Select Gender"
                  searchPlaceholder="Search gender..."
                  options={[
                    { value: 'Female', label: 'Female' },
                    { value: 'Male', label: 'Male' },
                    { value: 'Other', label: 'Other' },
                  ]}
                />
              </div>
              <div>
                <label style={s.lbl}>{editingUserId ? 'New Password (Optional, 6+ chars)' : <>Password (min 6 chars) <span style={{ color: '#dc2626' }}>*</span></>}</label>
                <input style={s.inp} type="password" placeholder={editingUserId ? 'Leave blank to keep current' : 'Password'} value={usrForm.password} onChange={(e) => setUsrForm({ ...usrForm, password: e.target.value })} required={!editingUserId} />
              </div>
              <div>
                <label style={s.lbl}>{editingUserId ? 'Confirm New Password' : <>Confirm Password <span style={{ color: '#dc2626' }}>*</span></>}</label>
                <input style={s.inp} type="password" placeholder="Re-enter password" value={usrForm.confirmPassword} onChange={(e) => setUsrForm({ ...usrForm, confirmPassword: e.target.value })} required={!editingUserId || Boolean(usrForm.password)} />
              </div>
              <div><label style={s.lbl}>Date of Birth <span style={{ color: '#dc2626' }}>*</span></label><DateInputDMY style={s.inp} value={usrForm.dateOfBirth} onChange={(v) => setUsrForm({ ...usrForm, dateOfBirth: v })} /></div>
              <div><label style={s.lbl}>Preferred Pickup <span style={{ color: '#dc2626' }}>*</span></label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="e.g. Kharadi" value={usrForm.preferredPickup} onChange={(v) => setUsrForm({ ...usrForm, preferredPickup: v })} /></div>
              <div><label style={s.lbl}>Preferred Drop <span style={{ color: '#dc2626' }}>*</span></label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="e.g. Hinjewadi" value={usrForm.preferredDrop} onChange={(v) => setUsrForm({ ...usrForm, preferredDrop: v })} /></div>
              <div><label style={s.lbl}>Pickup Time <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} type="time" value={usrForm.preferredTime} onChange={(e) => setUsrForm({ ...usrForm, preferredTime: e.target.value })} required /></div>
              <div><label style={s.lbl}>Drop Time <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} type="time" value={usrForm.preferredDropTime} onChange={(e) => setUsrForm({ ...usrForm, preferredDropTime: e.target.value })} required /></div>
              <div>
                <label style={s.lbl}>Preferred Car Type (Optional)</label>
                <SearchableSelect
                  value={usrForm.preferredCarType}
                  onChange={(v) => setUsrForm({ ...usrForm, preferredCarType: v })}
                  placeholder="Any (Optional)"
                  searchPlaceholder="Search car type..."
                  options={[
                    { value: '', label: 'Any (Optional)' },
                    { value: 'Sedan', label: 'Sedan' },
                    { value: 'SUV', label: 'SUV' },
                    { value: 'Hatchback', label: 'Hatchback' },
                    { value: '7 Seater', label: '7 Seater' },
                    { value: 'Bus', label: 'Bus' },
                  ]}
                />
              </div>
            </div>
            {usrErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{usrErr}</div> : null}
            <button type="submit" style={{ ...s.btnDark, marginTop: 14, width: '100%' }}>{editingUserId ? 'Save Changes' : 'Create User Account'}</button>
          </form>
        </div>
      )}

      {pwDriver && (
        <div style={s.modalBackdrop} onClick={() => setPwDriver(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (drvNewPw.length < 6) {
                toast('Password must be at least 6 characters', 'error');
                return;
              }
              try {
                await adminApi.patch(`/drivers/${pwDriver.id}`, { password: drvNewPw });
                toast(`Password updated for ${pwDriver.fullName}!`);
                setPwDriver(null);
                setDrvNewPw('');
              } catch (err: any) {
                toast(err?.response?.data?.message || 'Failed to update password', 'error');
              }
            }}
            style={{ ...s.loginCard, maxWidth: 400 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Change Driver Password</h3>
              <button type="button" style={s.btnLightSm} onClick={() => setPwDriver(null)}>✕</button>
            </div>
            <div style={{ ...s.muted, marginBottom: 10 }}>Driver: <strong>{pwDriver.fullName}</strong></div>
            <label style={s.lbl}>New Password (min 6 chars)</label>
            <input style={s.inp} type="password" placeholder="Enter new password" value={drvNewPw} onChange={(e) => setDrvNewPw(e.target.value)} required />
            <button type="submit" style={{ ...s.btnDark, width: '100%', marginTop: 14 }}>Update Password</button>
          </form>
        </div>
      )}

      {editDriver && (
        <div style={s.modalBackdrop}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setEditDrvErr('');
              if (!editDrvForm.fullName.trim() || !editDrvForm.mobileNumber.trim()) {
                setEditDrvErr('Full Name and Mobile Number are required.');
                return;
              }
              try {
                await adminApi.patch(`/drivers/${editDriver.id}`, {
                  fullName: editDrvForm.fullName.trim(),
                  mobileNumber: editDrvForm.mobileNumber.trim(),
                  email: editDrvForm.email.trim(),
                  homeAddress: editDrvForm.homeAddress.trim(),
                  officeAddress: editDrvForm.officeAddress.trim(),
                  licenseNumber: editDrvForm.licenseNumber.trim(),
                  rcNumber: editDrvForm.rcNumber.trim(),
                  aadharNumber: editDrvForm.aadharNumber.trim(),
                  panNumber: editDrvForm.panNumber.trim(),
                });
                toast('Driver details updated!');
                setEditDriver(null);
                loadAll();
              } catch (err: any) {
                const m = err?.response?.data?.message || 'Failed to update driver details';
                setEditDrvErr(m);
                toast(m, 'error');
              }
            }}
            style={{ ...s.loginCard, maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Edit Driver Info</h2>
              <button type="button" style={s.btnLightSm} onClick={() => setEditDriver(null)}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div><label style={s.lbl}>Full Name</label><input style={s.inp} value={editDrvForm.fullName} onChange={(e) => setEditDrvForm({ ...editDrvForm, fullName: e.target.value })} required /></div>
              <div><label style={s.lbl}>Mobile Number</label><input style={s.inp} value={editDrvForm.mobileNumber} onChange={(e) => setEditDrvForm({ ...editDrvForm, mobileNumber: e.target.value })} required /></div>
              <div><label style={s.lbl}>Email</label><input style={s.inp} type="email" placeholder="driver@example.com" value={editDrvForm.email} onChange={(e) => setEditDrvForm({ ...editDrvForm, email: e.target.value })} /></div>
              <div><label style={s.lbl}>Home Address</label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="Home Address" value={editDrvForm.homeAddress} onChange={(v) => setEditDrvForm({ ...editDrvForm, homeAddress: v })} /></div>
              <div><label style={s.lbl}>Office Address</label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="Office Address" value={editDrvForm.officeAddress} onChange={(v) => setEditDrvForm({ ...editDrvForm, officeAddress: v })} /></div>
              <div><label style={s.lbl}>DL Number</label><input style={s.inp} placeholder="MH12-..." value={editDrvForm.licenseNumber} onChange={(e) => setEditDrvForm({ ...editDrvForm, licenseNumber: e.target.value })} /></div>
              <div><label style={s.lbl}>RC Number</label><input style={s.inp} placeholder="MH-12-..." value={editDrvForm.rcNumber} onChange={(e) => setEditDrvForm({ ...editDrvForm, rcNumber: e.target.value })} /></div>
              <div><label style={s.lbl}>Aadhaar Number</label><input style={s.inp} placeholder="XXXX-XXXX-XXXX" value={editDrvForm.aadharNumber} onChange={(e) => setEditDrvForm({ ...editDrvForm, aadharNumber: e.target.value })} /></div>
              <div><label style={s.lbl}>PAN Number</label><input style={s.inp} placeholder="ABCDE1234F" value={editDrvForm.panNumber} onChange={(e) => setEditDrvForm({ ...editDrvForm, panNumber: e.target.value })} /></div>
            </div>
            {editDrvErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{editDrvErr}</div> : null}
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button type="submit" style={{ ...s.btnDark, flex: 1 }}>Save Changes</button>
              <button type="button" style={s.btnLight} onClick={() => setEditDriver(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {showRegModal && (
        <div style={s.modalBackdrop}>
          <form onSubmit={handleRegisterDriver} style={{ ...s.loginCard, maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Register New Driver</h2>
              <button type="button" style={s.btnLightSm} onClick={() => setShowRegModal(false)}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div><label style={s.lbl}>Full Name <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} placeholder="Full Name" value={regForm.fullName} onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })} required /></div>
              <div><label style={s.lbl}>Mobile Number <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} placeholder="Mobile (+91...)" value={regForm.mobileNumber} onChange={(e) => setRegForm({ ...regForm, mobileNumber: e.target.value })} required /></div>
              <div><label style={s.lbl}>Email (Optional)</label><input style={s.inp} type="email" placeholder="driver@example.com" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} /></div>
              <div><label style={s.lbl}>Password (min 6 chars) <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} type="password" placeholder="Password (6+ chars)" value={regForm.password} onChange={(e) => setRegForm({ ...regForm, password: e.target.value })} required /></div>
              <div><label style={s.lbl}>Confirm Password <span style={{ color: '#dc2626' }}>*</span></label><input style={s.inp} type="password" placeholder="Re-enter password" value={regForm.confirmPassword} onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })} required /></div>
              <div><label style={s.lbl}>Date of Birth (18+) <span style={{ color: '#dc2626' }}>*</span></label><DateInputDMY style={s.inp} value={regForm.dateOfBirth} onChange={(v) => setRegForm({ ...regForm, dateOfBirth: v })} /></div>
              <div><label style={s.lbl}>Home Address <span style={{ color: '#dc2626' }}>*</span></label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="Home Address" value={regForm.homeAddress} onChange={(v) => setRegForm({ ...regForm, homeAddress: v })} /></div>
              <div><label style={s.lbl}>Office Address <span style={{ color: '#dc2626' }}>*</span></label><PlaceAutocompleteInput tokenKey="fp_admin_token" style={s.inp} placeholder="Office Address" value={regForm.officeAddress} onChange={(v) => setRegForm({ ...regForm, officeAddress: v })} /></div>
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>
              Vehicles are added and assigned separately in the <strong>Vehicles</strong> tab.
            </div>
            {regErr ? <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{regErr}</div> : null}
            <button type="submit" style={{ ...s.btnDark, marginTop: 14, width: '100%' }}>Create Driver Account</button>
          </form>
        </div>
      )}

      {kycRejectModal && (
        <div style={s.modalBackdrop} onClick={() => setKycRejectModal(null)}>
          <form
            className="fp-floating-card"
            style={{ width: '100%', maxWidth: 420, padding: 22 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await adminApi.patch(`/admin/drivers/${kycRejectModal.id}/kyc`, {
                kycStatus: 'REJECTED',
                kycNotes: kycRejectModal.note.trim(),
              });
              toast('Driver KYC rejected', 'error');
              setKycRejectModal(null);
              loadAll();
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Reject Driver KYC</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#64748b' }}>
              Provide an optional rejection reason for <strong>{kycRejectModal.name}</strong>.
            </p>
            <label style={s.lbl}>Rejection Reason (Optional)</label>
            <input
              style={s.inp}
              placeholder="e.g., Blurry driving licence photo"
              value={kycRejectModal.note}
              onChange={(e) => setKycRejectModal((p) => (p ? { ...p, note: e.target.value } : null))}
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button type="button" style={s.btnLight} onClick={() => setKycRejectModal(null)}>Cancel</button>
              <button type="submit" style={{ ...s.btnDark, background: '#dc2626' }}>Reject KYC</button>
            </div>
          </form>
        </div>
      )}

      {viewRideDetail && (
        <UberTripDetailsModal
          detail={viewRideDetail}
          isMaster={isMaster}
          driverFailed={
            Boolean(viewRideDetail?.r?.driverId) &&
            String(drivers.find((dr) => dr.id === viewRideDetail.r.driverId)?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE'
          }
          copiedId={copiedId}
          onCopy={(id) => {
            navigator.clipboard?.writeText(id);
            setCopiedId(id);
            setTimeout(() => setCopiedId(null), 1200);
          }}
          onClose={() => setViewRideDetail(null)}
          onOpenLiveMap={(driverId) => {
            setViewRideDetail(null);
            setSelectedDriverId(driverId);
            switchNav('map');
          }}
          onReassignDriver={openReassignDriverModal}
        />
      )}

      <RidesStatusLegendModal
        open={showRidesLegend}
        onClose={() => setShowRidesLegend(false)}
      />

      {fixedRouteMapModal && (
        <FixedRouteMapModal
          route={fixedRouteMapModal}
          driver={
            drivers.find(
              (d) =>
                (fixedRouteMapModal.driverId && d.id === fixedRouteMapModal.driverId) ||
                (fixedRouteMapModal.vehicleRegistration && d.vehicleRegistration === fixedRouteMapModal.vehicleRegistration) ||
                (fixedRouteMapModal.driverName && d.fullName === fixedRouteMapModal.driverName)
            ) || null
          }
          onClose={() => setFixedRouteMapModal(null)}
        />
      )}

      {clubRoutePreview && (
        <ClubRoutePreviewModal
          club={clubRoutePreview.club}
          cars={drivers
            .filter((d) => d.vehicleRegistration && d.latitude != null && d.longitude != null)
            .map((d) => {
              const dc = dispatchCars.find((c) => c.driverId === d.id);
              return {
                driverId: d.id,
                driverName: d.fullName || dc?.driverName || 'Driver',
                mobileNumber: d.mobileNumber || dc?.mobileNumber || null,
                vehicleRegistration: d.vehicleRegistration || dc?.vehicleRegistration || null,
                vehicleModel: d.vehicleModel || dc?.vehicleModel || null,
                carType: d.carType || dc?.carType || 'Sedan',
                totalSeats: Number(dc?.totalSeats ?? d.totalSeats ?? 4),
                filledSeats: Number(dc?.filledSeats ?? 0),
                lat: Number(d.latitude),
                lng: Number(d.longitude),
                isBusy: d.rideStatus === 'RIDE_STARTED' || d.availabilityStatus === 'ON_RIDE',
                isOffline: d.internetConnected === false,
                isFailed: String(d.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE',
                photoUrl: d.photoUrl || null,
              };
            })}
          initialReqId={clubRoutePreview.initialReqId}
          onClose={() => setClubRoutePreview(null)}
        />
      )}

      <ConfirmModal
        open={!!confirmDlg}
        title={confirmDlg?.title || ''}
        description={confirmDlg?.description || ''}
        confirmLabel={confirmDlg?.confirmLabel || 'Confirm'}
        variant={confirmDlg?.variant || 'danger'}
        isLoading={confirmBusy}
        onCancel={() => { if (!confirmBusy) setConfirmDlg(null); }}
        onConfirm={async () => {
          if (!confirmDlg || confirmBusy) return;
          setConfirmBusy(true);
          try {
            await confirmDlg.onConfirm();
            setConfirmDlg(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />

      {reassignModal && (() => {
        const carList = (dispatchCars.length > 0
          ? dispatchCars
          : drivers
              .filter((d) => Boolean(d.vehicleRegistration))
              .map((d) => ({
                driverId: d.id,
                driverName: d.fullName,
                vehicleRegistration: d.vehicleRegistration,
                vehicleModel: d.vehicleModel || d.carType || 'Vehicle',
                carType: d.carType || 'Sedan',
                totalSeats: Number(d.totalSeats || 4),
                filledSeats: 0,
                availabilityStatus: d.availabilityStatus,
                latitude: d.latitude,
                longitude: d.longitude,
              }))) as any[];
        const availItems = reassignModal.availableItems || [];
        const checkedIds = reassignModal.requestIds || [];
        const activeSeatsNeeded =
          availItems.length > 0
            ? availItems
                .filter((it) => checkedIds.includes(it.id))
                .reduce((acc, it) => acc + Math.max(1, Number(it.seatsRequested || 1)), 0)
            : reassignModal.seatsNeeded;
        const activePaxCount = availItems.length > 0 ? checkedIds.length : reassignModal.passengerCount;

        // Compute distance from failed car's live GPS (or first employee pickup) to rank replacement cars NEAREST first
        const fromDriverObj = drivers.find((d) => d.id === reassignModal.fromDriverId);
        const firstCheckedReq = availItems.length > 0 ? dispatchRequests.find((dr) => dr.id === checkedIds[0]) : null;
        const refLat = fromDriverObj?.latitude ?? firstCheckedReq?.pickupLat ?? null;
        const refLng = fromDriverObj?.longitude ?? firstCheckedReq?.pickupLng ?? null;

        const enrichedCandidates = carList
          .filter((c) => c.driverId && c.driverId !== reassignModal.fromDriverId && (c.vehicleId || c.vehicleRegistration))
          .map((c) => {
            const drvFallback = drivers.find((d) => d.id === c.driverId);
            const total = Number(c.totalSeats || drvFallback?.totalSeats || 4);
            const filled = Number(c.filledSeats || 0);
            const free = Math.max(0, total - filled);
            const cLat = c.latitude ?? drvFallback?.latitude ?? null;
            const cLng = c.longitude ?? drvFallback?.longitude ?? null;
            const isFailedCand = String(c.availabilityStatus || drvFallback?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE';
            const dist = calcRouteEst(refLat, refLng, cLat, cLng);
            const waqt = formatWaqtCode(c.vehicleRegistration, 'CAB');
            const enoughSeats = activeSeatsNeeded <= 0 || free >= activeSeatsNeeded;
            return {
              ...c,
              total,
              filled,
              free,
              dist,
              waqt,
              isFailedCand,
              enoughSeats,
            };
          })
          .sort((a, b) => {
            if (a.isFailedCand !== b.isFailedCand) return a.isFailedCand ? 1 : -1;
            if (a.enoughSeats !== b.enoughSeats) return a.enoughSeats ? -1 : 1;
            return (a.dist?.km ?? 9999) - (b.dist?.km ?? 9999);
          });

        const nearestEligible = enrichedCandidates.find((c) => !c.isFailedCand && c.enoughSeats) || null;
        const nearestForAllSeats =
          enrichedCandidates.find((c) => {
            const allSeats = availItems.length > 0
              ? availItems.reduce((acc, it) => acc + Math.max(1, Number(it.seatsRequested || 1)), 0)
              : reassignModal.seatsNeeded;
            return !c.isFailedCand && c.free >= allSeats;
          }) || null;

        const targetOptions = enrichedCandidates.map((c) => {
          const isNearest = nearestEligible && c.driverId === nearestEligible.driverId;
          const distLabel = c.dist ? ` · ${c.dist.km.toFixed(1)} km (~${c.dist.mins} min away)` : '';
          const statusTag = c.isFailedCand ? ' · FAILED' : isNearest ? ' · ★ NEAREST' : '';
          return {
            value: c.driverId,
            label: `${c.waqt} • ${c.driverName} (${c.vehicleRegistration || c.carType || 'Sedan'})${isNearest ? ' ★ Nearest' : ''}`,
            sublabel: `${c.free}/${c.total} seats free${distLabel}${statusTag}`,
            disabled: c.isFailedCand || !c.enoughSeats,
          };
        });
        const isFromFailed =
          String(fromDriverObj?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE' ||
          Boolean(reassignModal.markFailed);
        const validSelectedTarget = targetOptions.some((o) => o.value === reassignModal.toDriverId && !o.disabled)
          ? reassignModal.toDriverId
          : nearestEligible?.driverId || '';
        const REASSIGN_REASONS = ['Vehicle breakdown', 'Driver delay', 'Driver unavailable', 'Route adjustment'];
        const submitReassign = async (overrideDriverId?: string, overrideAllIds?: string[], overrideMarkFailed?: boolean) => {
          const targetId = overrideDriverId || validSelectedTarget;
          const sendIds = overrideAllIds || reassignModal.requestIds;
          if (!overrideAllIds && availItems.length > 0 && checkedIds.length === 0) {
            toast('Please select at least one employee to reassign', 'error');
            return;
          }
          if (!targetId) {
            toast('Please select a new car / driver', 'error');
            return;
          }
          setReassignBusy(true);
          try {
            const res = await adminApi.post('/dispatch/reassign-driver', {
              fromDriverId: reassignModal.fromDriverId,
              toDriverId: targetId,
              requestIds: sendIds,
              reason: reassignModal.reason.trim() || 'Vehicle breakdown',
              markFailed: overrideMarkFailed ?? reassignModal.markFailed,
            });
            const d = res.data?.data || {};
            const notifyNote = d.newDriverNotified ? ' · Driver notified!' : '';
            const msg =
              d.remainingCount > 0
                ? `Moved ${d.reassignedCount} user(s) to ${formatWaqtCode(d.newVehicleRegistration, 'CAB')} (${d.newDriverName})${notifyNote}`
                : `All ${d.reassignedCount || ''} user(s) assigned to ${formatWaqtCode(d.newVehicleRegistration, 'CAB')} (${d.newDriverName})${notifyNote}`;
            toast(msg);
            setReassignModal(null);
            setViewRideDetail(null);
            loadAll();
          } catch (err: any) {
            toast(err?.response?.data?.message || 'Unable to reassign ride', 'error');
          } finally {
            setReassignBusy(false);
          }
        };
        return (
          <div style={{ ...s.modalBackdrop, zIndex: 2200 }} onClick={() => !reassignBusy && setReassignModal(null)}>
            <form
              style={{
                width: '100%',
                maxWidth: 500,
                maxHeight: '90vh',
                overflowY: 'auto',
                background: 'var(--fp-surface, #fff)',
                borderRadius: 20,
                padding: 22,
                boxShadow: '0 24px 60px rgba(15,23,42,0.28)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                submitReassign();
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <strong style={{ fontSize: 17 }}>Reassign Users to Another Car</strong>
                  <div style={{ ...s.muted, marginTop: 3 }}>
                    Sorted nearest-first — notifies the new driver &amp; all employees instantly.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !reassignBusy && setReassignModal(null)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                  aria-label="Close reassign modal"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Select Replacement Car & Driver Dropdown (pre-selected with nearest!) */}
              <div>
                <label style={s.lbl}>Select Replacement Car &amp; Driver <span style={{ color: '#dc2626' }}>*</span></label>
                {targetOptions.length === 0 ? (
                  <div style={{ ...s.muted, padding: '8px 0' }}>No other drivers with an assigned vehicle are available.</div>
                ) : (
                  <SearchableSelect
                    value={validSelectedTarget}
                    onChange={(v) => setReassignModal((m) => (m ? { ...m, toDriverId: v } : m))}
                    placeholder="Choose replacement car..."
                    searchPlaceholder="Search WAQT code, driver name, or plate..."
                    options={targetOptions}
                  />
                )}
              </div>

              {/* Dynamic Selected / Nearest Cab Banner (updates as dropdown changes!) */}
              {(() => {
                const bannerCab =
                  enrichedCandidates.find((c) => c.driverId === validSelectedTarget) || nearestForAllSeats;
                if (!bannerCab) return null;
                const isBannerNearest =
                  Boolean(nearestForAllSeats) && bannerCab.driverId === nearestForAllSeats?.driverId;
                return (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: isBannerNearest ? '#ECFDF5' : '#EFF6FF',
                      border: isBannerNearest ? '1.5px solid #10B981' : '1.5px solid #3B82F6',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 10.5,
                          fontWeight: 900,
                          color: isBannerNearest ? '#047857' : '#1D4ED8',
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                        }}
                      >
                        {isBannerNearest ? '★ Nearest Available Cab' : 'Selected Replacement Cab'}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A', marginTop: 2 }}>
                        <span style={{ fontFamily: 'monospace', color: isBannerNearest ? '#059669' : '#2563EB' }}>
                          {bannerCab.waqt}
                        </span>{' '}
                        · {bannerCab.driverName}
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: isBannerNearest ? '#065F46' : '#1E40AF', marginTop: 1 }}>
                        {bannerCab.dist ? `${bannerCab.dist.km.toFixed(1)} km away (~${bannerCab.dist.mins} min) · ` : ''}
                        {bannerCab.free}/{bannerCab.total} seats free
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={reassignBusy || !bannerCab.enoughSeats}
                      onClick={() =>
                        submitReassign(
                          bannerCab.driverId,
                          availItems.length > 0 ? availItems.map((it) => it.id) : reassignModal.requestIds,
                          true
                        )
                      }
                      style={{
                        padding: '8px 12px',
                        borderRadius: 10,
                        border: 'none',
                        background: isBannerNearest ? '#059669' : '#2563EB',
                        color: '#FFFFFF',
                        fontSize: 12,
                        fontWeight: 800,
                        cursor: bannerCab.enoughSeats ? 'pointer' : 'not-allowed',
                        opacity: bannerCab.enoughSeats ? 1 : 0.5,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isBannerNearest ? '⚡ Assign All to Nearest' : `⚡ Assign All to ${bannerCab.waqt}`}
                    </button>
                  </div>
                );
              })()}

              <div
                style={{
                  padding: '11px 13px',
                  borderRadius: 12,
                  background: isFromFailed ? '#FEF2F2' : '#FFFBEB',
                  border: isFromFailed ? '1.5px solid #FCA5A5' : '1px solid #FDE68A',
                  fontSize: 12.5,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 10.5, fontWeight: 900, color: isFromFailed ? '#B91C1C' : '#92400E', textTransform: 'uppercase' }}>
                      {isFromFailed ? 'Failed Vehicle / Driver' : 'Previous Car / Driver'}
                    </span>
                    {isFromFailed && (
                      <span style={{ padding: '1px 6px', borderRadius: 999, background: '#DC2626', color: '#FFFFFF', fontSize: 9.5, fontWeight: 900 }}>
                        FAILED
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 800, color: '#0F172A', marginTop: 3 }}>{reassignModal.fromDriverName}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: isFromFailed ? '#FEE2E2' : '#FEF3C7',
                      color: isFromFailed ? '#B91C1C' : '#78350F',
                      border: isFromFailed ? '1px solid #FCA5A5' : undefined,
                      fontWeight: 900,
                      fontSize: 11.5,
                      fontFamily: 'monospace',
                    }}
                  >
                    {formatWaqtCode(reassignModal.fromVehicleReg, reassignModal.fromVehicleReg)}
                  </span>
                  <div style={{ fontSize: 11, color: isFromFailed ? '#B91C1C' : '#92400E', marginTop: 3, fontWeight: 700 }}>
                    {activePaxCount} selected · {activeSeatsNeeded} seat(s) needed
                  </div>
                </div>
              </div>

              {availItems.length > 0 && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ ...s.lbl, marginBottom: 0 }}>
                      Employees to Move ({checkedIds.length}/{availItems.length})
                    </label>
                    {availItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allChecked = checkedIds.length === availItems.length;
                          setReassignModal((m) =>
                            m ? { ...m, requestIds: allChecked ? [] : availItems.map((it) => it.id) } : m
                          );
                        }}
                        style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        {checkedIds.length === availItems.length ? 'Clear all' : 'Select all'}
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 150, overflowY: 'auto' }}>
                    {availItems.map((it) => {
                      const isSel = checkedIds.includes(it.id);
                      return (
                        <label
                          key={it.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '7px 10px',
                            borderRadius: 10,
                            border: isSel ? '1.5px solid #d97706' : '1px solid var(--fp-border, #e2e8f0)',
                            background: isSel ? '#fffbeb' : 'var(--fp-surface-2, #f8fafc)',
                            cursor: 'pointer',
                            fontSize: 12.5,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => {
                                setReassignModal((m) => {
                                  if (!m) return m;
                                  const cur = m.requestIds || [];
                                  const next = cur.includes(it.id) ? cur.filter((x) => x !== it.id) : [...cur, it.id];
                                  return { ...m, requestIds: next };
                                });
                              }}
                              style={{ width: 15, height: 15, accentColor: '#d97706' }}
                            />
                            <strong>{it.customerName}</strong>
                            {it.assignedSeats && it.assignedSeats.length > 0 && (
                              <span style={{ fontSize: 10.5, fontWeight: 700, color: '#5b21b6', background: '#ede9fe', padding: '1px 6px', borderRadius: 6 }}>
                                Seat {it.assignedSeats.join(', ')}
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>
                            {it.seatsRequested} seat{it.seatsRequested > 1 ? 's' : ''}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label style={s.lbl}>Reason</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {REASSIGN_REASONS.map((preset) => {
                    const active = reassignModal.reason === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setReassignModal((m) =>
                            m
                              ? {
                                  ...m,
                                  reason: active ? '' : preset,
                                  markFailed: !active && preset === 'Vehicle breakdown' ? true : m.markFailed,
                                }
                              : m
                          )
                        }
                        style={{
                          padding: '4px 10px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: active ? '1.5px solid #d97706' : '1px solid var(--fp-border, #cbd5e1)',
                          background: active ? '#fef3c7' : 'var(--fp-surface, #fff)',
                          color: active ? '#92400e' : '#334155',
                        }}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
                <input
                  style={s.inp}
                  placeholder="Enter reason for reassignment..."
                  value={reassignModal.reason}
                  onChange={(e) => setReassignModal((m) => (m ? { ...m, reason: e.target.value } : m))}
                />
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 11px',
                  borderRadius: 10,
                  background: reassignModal.markFailed ? '#fef2f2' : 'var(--fp-surface-2, #f8fafc)',
                  border: reassignModal.markFailed ? '1px solid #fecaca' : '1px solid var(--fp-border, #e2e8f0)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: reassignModal.markFailed ? '#b91c1c' : '#334155',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={reassignModal.markFailed}
                  onChange={(e) => setReassignModal((m) => (m ? { ...m, markFailed: e.target.checked } : m))}
                  style={{ width: 15, height: 15, accentColor: '#dc2626' }}
                />
                Mark previous car as Failed / Out of Service (Unavailable)
              </label>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" style={s.btnLight} disabled={reassignBusy} onClick={() => setReassignModal(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reassignBusy || !validSelectedTarget || (availItems.length > 0 && checkedIds.length === 0)}
                  style={{ ...s.btnDark, background: '#d97706', display: 'inline-flex', alignItems: 'center', gap: 6, opacity: !validSelectedTarget || (availItems.length > 0 && checkedIds.length === 0) ? 0.5 : 1 }}
                >
                  <ArrowRightLeft size={14} /> {reassignBusy ? 'Reassigning...' : `Confirm Reassign (${activePaxCount})`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      <nav className="fp-mobile-bottom-nav" aria-label="Quick Actions">
        {(isMaster
          ? [
              { key: 'admins' as NavKey, label: 'Overview', icon: ShieldCheck },
              { key: 'dashboard' as NavKey, label: 'Dashboard', icon: LayoutDashboard },
              { key: 'dispatch' as NavKey, label: 'Dispatch', icon: Ticket },
              { key: 'map' as NavKey, label: 'Live Map', icon: MapPin },
            ]
          : [
              { key: 'dispatch' as NavKey, label: 'Dispatch', icon: Ticket },
              { key: 'dashboard' as NavKey, label: 'Dashboard', icon: LayoutDashboard },
              { key: 'map' as NavKey, label: 'Live Map', icon: MapPin },
              { key: 'vehicles' as NavKey, label: 'Vehicles', icon: Car },
            ]
        ).map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`fp-mobile-bottom-btn ${active ? 'active' : ''}`}
              onClick={() => {
                setActiveNav(item.key);
                localStorage.setItem('fp_admin_view', item.key);
                setSidebarOpen(false);
              }}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`fp-mobile-bottom-btn ${sidebarOpen ? 'active' : ''}`}
          onClick={() => setSidebarOpen((v) => !v)}
        >
          <Menu size={18} />
          <span>More</span>
        </button>
      </nav>
      <VRVoiceCallHost socket={liveSocket} />
    </div>
  );
};

const s: Record<string, React.CSSProperties> = {
  shell: { display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--fp-canvas, #f8fafc)', fontFamily: 'var(--fp-font-body, system-ui, sans-serif)' },
  header: { background: '#0f172a', color: '#fff', padding: '0 20px', height: 56, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, borderBottom: '1px solid rgba(255,255,255,0.08)' },
  menuBtn: { background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 10, padding: '6px 9px', cursor: 'pointer', display: 'inline-flex' },
  pill: { padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: '#fff' },
  workspace: { flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' },
  sidebar: { width: 240, background: '#090d16', color: '#cbd5e1', display: 'flex', flexDirection: 'column', flexShrink: 0, overflowY: 'auto', borderRight: '1px solid rgba(255,255,255,0.06)' },
  sbNav: { flex: 1, padding: '10px 8px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 2 },
  sbItem: { display: 'flex', alignItems: 'center', gap: 11, padding: '7px 12px', borderRadius: 12, border: '1px solid transparent', background: 'transparent', color: '#94a3b8', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', textAlign: 'left', width: '100%', transition: 'all 0.16s ease' },
  sbItemActive: { background: 'rgba(16,185,129,0.16)', borderColor: 'rgba(16,185,129,0.38)', color: '#34d399' },
  main: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 },
  page: { flex: 1, padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 },
  filterTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  searchPanel: { background: 'var(--fp-surface, #fff)', border: '1px solid var(--fp-border, #e2e8f0)', borderRadius: 16, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', boxShadow: 'var(--fp-shadow, 0 10px 30px rgba(15,23,42,0.06))' },
  tableWrap: { flex: 1, background: 'var(--fp-surface, #fff)', border: '1px solid var(--fp-border, #e2e8f0)', borderRadius: 16, overflow: 'auto', boxShadow: 'var(--fp-shadow, 0 10px 30px rgba(15,23,42,0.06))' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'left' },
  th: { position: 'sticky', top: 0, background: 'var(--fp-surface-2, #f8fafc)', borderBottom: '1px solid var(--fp-border, #e2e8f0)', padding: '11px 12px', fontSize: 11, fontWeight: 700, color: '#52525b', textTransform: 'uppercase', whiteSpace: 'nowrap' },
  td: { padding: 12, borderBottom: '1px solid #f1f5f9', verticalAlign: 'middle' },
  muted: { fontSize: 12, color: 'var(--fp-muted, #64748b)' },
  lbl: { display: 'block', fontSize: 11, fontWeight: 700, color: '#52525b', textTransform: 'uppercase', marginBottom: 4, letterSpacing: '0.03em' },
  inp: { width: '100%', height: 40, padding: '0 12px', border: '1px solid #d4d4d8', borderRadius: 12, fontSize: 13, background: '#fff', boxSizing: 'border-box' },
  btnDark: { background: '#0f172a', color: '#fff', border: 'none', borderRadius: 12, padding: '0 16px', height: 40, fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  btnLight: { background: '#fff', color: '#0f172a', border: '1px solid #d4d4d8', borderRadius: 12, padding: '0 14px', height: 40, fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  btnLightSm: { background: '#fff', color: '#0f172a', border: '1px solid #d4d4d8', borderRadius: 10, padding: '5px 11px', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  btnGreen: { background: '#10b981', color: '#052e16', border: 'none', borderRadius: 10, padding: '7px 13px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 },
  btnOutlineDark: { background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.16)', borderRadius: 10, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  copyBtn: { background: 'none', border: '1px solid #e5e7eb', borderRadius: 7, padding: '2px 7px', fontSize: 11, cursor: 'pointer' },
  badge: { display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700 },
  kpiGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 14 },
  kpiCard: { background: 'var(--fp-surface, #fff)', border: '1px solid var(--fp-border, #e2e8f0)', borderRadius: 16, padding: 16, boxShadow: 'var(--fp-shadow, 0 10px 30px rgba(15,23,42,0.06))' },
  panelBox: { background: 'var(--fp-surface, #fff)', border: '1px solid var(--fp-border, #e2e8f0)', borderRadius: 16, padding: 18, boxShadow: 'var(--fp-shadow, 0 10px 30px rgba(15,23,42,0.06))' },
  loginWrap: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--fp-canvas, #f8fafc)', padding: 20 },
  loginCard: { width: '100%', maxWidth: 400, background: 'var(--fp-surface, #fff)', border: '1px solid var(--fp-border, #e2e8f0)', borderRadius: 22, padding: 28, boxShadow: '0 20px 50px rgba(15,23,42,0.10)' },
  modalBackdrop: { position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', backdropFilter: 'blur(4px)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
};
