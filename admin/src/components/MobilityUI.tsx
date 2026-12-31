import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';

export function formatWaqtCode(reg?: string | null, fallback = ''): string {
  const raw = (reg || '').trim();
  if (!raw) return fallback;
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 4) return `WAQT${digits.slice(-4)}`;
  const alnum = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (alnum.length >= 4) return `WAQT${alnum.slice(-4)}`;
  return `WAQT${digits || alnum}`;
}

export interface CarStatusMeta {
  key: 'FAILED' | 'AVAILABLE' | 'ON_RIDE' | 'FULL' | 'OFFLINE' | 'NO_GPS';
  label: string;
  color: string;
  bg: string;
  text: string;
  border: string;
}

export function getCarStatusMeta(opts: {
  isFailed?: boolean;
  isBusy?: boolean;
  freeSeats?: number;
  isOffline?: boolean;
  hasGps?: boolean;
}): CarStatusMeta {
  if (opts.isFailed) {
    return {
      key: 'FAILED',
      label: 'Failed',
      color: '#DC2626',
      bg: '#FEE2E2',
      text: '#B91C1C',
      border: '#FCA5A5',
    };
  }
  if (opts.hasGps === false) {
    return {
      key: 'NO_GPS',
      label: 'No GPS',
      color: '#64748B',
      bg: '#F1F5F9',
      text: '#475569',
      border: '#CBD5E1',
    };
  }
  if (opts.isOffline) {
    return {
      key: 'OFFLINE',
      label: 'Offline',
      color: '#DC2626',
      bg: '#FEE2E2',
      text: '#B91C1C',
      border: '#FCA5A5',
    };
  }
  if (typeof opts.freeSeats === 'number' && opts.freeSeats <= 0) {
    return {
      key: 'FULL',
      label: 'Full',
      color: '#D97706',
      bg: '#FEF3C7',
      text: '#B45309',
      border: '#FCD34D',
    };
  }
  if (opts.isBusy) {
    return {
      key: 'ON_RIDE',
      label: 'On Ride',
      color: '#2563EB',
      bg: '#DBEAFE',
      text: '#1D4ED8',
      border: '#93C5FD',
    };
  }
  return {
    key: 'AVAILABLE',
    label: 'Available',
    color: '#059669',
    bg: '#DCFCE7',
    text: '#047857',
    border: '#6EE7B7',
  };
}

export function calcRouteEst(
  lat1?: number | null,
  lng1?: number | null,
  lat2?: number | null,
  lng2?: number | null
): { km: number; mins: number; label: string } | null {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLng = toRad(Number(lng2) - Number(lng1));
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(Number(lat1))) * Math.cos(toRad(Number(lat2))) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const mins = Math.max(2, Math.round((km / 28) * 60));
  const kmText = km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
  return { km, mins, label: `${kmText} · ~${mins} min` };
}

export function needsNightGuard(gender?: string | null, timeRef?: string | null): boolean {
  if ((gender || '').trim().toLowerCase() !== 'female') return false;
  let hour: number | null = null;
  if (timeRef) {
    const hm = String(timeRef).match(/(?:T|\s|^)(\d{2}):(\d{2})/);
    const d = new Date(timeRef);
    if (!Number.isNaN(d.getTime())) {
      hour = d.getHours();
    } else if (hm) {
      hour = Number(hm[1]);
    }
  } else {
    hour = new Date().getHours();
  }
  if (hour === null || Number.isNaN(hour)) return false;
  return hour >= 19 || hour < 7;
}

export const GuardBadge: React.FC = () => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      padding: '3px 9px',
      borderRadius: 999,
      fontSize: 11,
      fontWeight: 700,
      background: 'rgba(139,92,246,0.16)',
      color: '#7c3aed',
      border: '1px solid rgba(139,92,246,0.32)',
      whiteSpace: 'nowrap',
    }}
  >
    <ShieldCheck size={12} />
    Guard Assigned
  </span>
);

export const StatusBadge: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  const s = (status || '').toUpperCase();
  let bg = 'rgba(148,163,184,0.16)';
  let color = '#475569';
  if (['ASSIGNED', 'ACTIVE', 'COMING', 'LIVE', 'COMPLETED'].includes(s)) {
    bg = 'rgba(16,185,129,0.15)';
    color = '#059669';
  } else if (['IN_PROGRESS', 'STARTED'].includes(s)) {
    bg = 'rgba(59,130,246,0.15)';
    color = '#2563EB';
  } else if (['PENDING', 'SCHEDULED', 'DELAYED', 'READ-ONLY', 'MASTER_ADMIN'].includes(s)) {
    bg = 'rgba(245,158,11,0.16)';
    color = '#D97706';
  } else if (['CANCELLED', 'NOT_COMING', 'SUSPENDED', 'REJECTED'].includes(s)) {
    bg = 'rgba(239,68,68,0.15)';
    color = '#DC2626';
  }
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '0.02em',
        background: bg,
        color,
        whiteSpace: 'nowrap',
      }}
    >
      {label || (s === 'NOT_COMING' ? 'NO SHOW' : status)}
    </span>
  );
};

export function SegmentedControl<T extends string>({
  layoutId,
  options,
  value,
  onChange,
}: {
  layoutId: string;
  options: Array<{ id: T; label: string; icon?: React.ReactNode }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div
      style={{
        display: 'inline-flex',
        padding: 4,
        borderRadius: 14,
        background: 'var(--fp-surface-2, #f1f5f9)',
        border: '1px solid var(--fp-border, #e2e8f0)',
        gap: 4,
      }}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            style={{
              position: 'relative',
              border: 'none',
              background: 'transparent',
              padding: '8px 14px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              color: active ? '#fff' : 'var(--fp-text-2, #475569)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              zIndex: 1,
            }}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 10,
                  background: '#0F172A',
                  zIndex: -1,
                }}
              />
            )}
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export const RouteTimeline: React.FC<{ pickup: string; drop: string }> = ({ pickup, drop }) => (
  <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 4, paddingBottom: 4 }}>
      <span style={{ width: 10, height: 10, borderRadius: 999, background: '#10B981', boxShadow: '0 0 0 3px rgba(16,185,129,0.2)' }} />
      <span style={{ flex: 1, width: 0, borderLeft: '2px dashed #94A3B8', margin: '4px 0' }} />
      <span style={{ width: 10, height: 10, borderRadius: 3, background: '#EF4444', boxShadow: '0 0 0 3px rgba(239,68,68,0.2)' }} />
    </div>
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div>
        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: '#10B981', letterSpacing: '0.04em' }}>Pickup</div>
        <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.35 }}>{pickup}</div>
      </div>
      <div>
        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: '#EF4444', letterSpacing: '0.04em' }}>Drop</div>
        <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.35 }}>{drop}</div>
      </div>
    </div>
  </div>
);

export const CapacityProgress: React.FC<{ filled: number; total: number }> = ({ filled, total }) => {
  const pct = total > 0 ? Math.min(100, Math.round((filled / total) * 100)) : 0;
  const full = filled >= total;
  return (
    <div style={{ minWidth: 160 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
        <span>{filled} / {total} Seats Filled</span>
        <span style={{ color: full ? '#EF4444' : '#10B981' }}>{Math.max(0, total - filled)} free</span>
      </div>
      <div style={{ width: '100%', height: 7, borderRadius: 999, background: 'var(--fp-surface-2, #e2e8f0)', overflow: 'hidden' }}>
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.35 }}
          style={{
            height: '100%',
            borderRadius: 999,
            background: full ? '#EF4444' : 'linear-gradient(90deg, #10B981 0%, #059669 100%)',
          }}
        />
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; subtitle: string }> = ({ icon, title, subtitle }) => (
  <div
    className="fp-floating-card"
    style={{
      padding: '32px 20px',
      textAlign: 'center',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 8,
    }}
  >
    <div
      style={{
        width: 48,
        height: 48,
        borderRadius: 14,
        background: 'rgba(16,185,129,0.12)',
        color: '#10B981',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {icon}
    </div>
    <div style={{ fontSize: 16, fontWeight: 700 }}>{title}</div>
    <div style={{ fontSize: 13, color: 'var(--fp-muted, #64748b)', maxWidth: 380 }}>{subtitle}</div>
  </div>
);
