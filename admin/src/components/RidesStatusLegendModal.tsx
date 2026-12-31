import React from 'react';
import {
  Car,
  Check,
  Clock,
  Info,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  User,
  X,
} from 'lucide-react';

export interface EmployeeAvatarProps {
  name?: string;
  gender?: string | null;
  status?: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NOT_COMING' | string;
  delayed?: boolean;
  photoUrl?: string | null;
  seat?: string;
  size?: number;
  title?: string;
}

export const EmployeeAvatar: React.FC<EmployeeAvatarProps> = ({
  name = 'Employee',
  gender,
  status = 'ASSIGNED',
  delayed = false,
  photoUrl,
  seat,
  size = 34,
  title,
}) => {
  const st = (status || '').toUpperCase();
  const isCancel = ['CANCELLED', 'NOT_COMING', 'ABSENT_HIDDEN'].includes(st);
  const isDone = st === 'COMPLETED' || st === 'RIDE_ENDED';
  const isBoarded = st === 'IN_PROGRESS';
  const isFemale = (gender || '').trim().toLowerCase() === 'female';

  const bg = isCancel
    ? '#FEE2E2'
    : isFemale
    ? '#FCE7F3'
    : isDone
    ? '#DCFCE7'
    : '#DBEAFE';

  const fg = isCancel
    ? '#DC2626'
    : isFemale
    ? '#DB2777'
    : isDone
    ? '#15803D'
    : '#1D4ED8';

  const ring = isCancel
    ? '#EF4444'
    : isDone
    ? delayed
      ? '#F59E0B'
      : '#10B981'
    : isBoarded
    ? '#2563EB'
    : isFemale
    ? '#F472B6'
    : '#60A5FA';

  const badgeSize = Math.max(13, Math.round(size * 0.42));
  const statusLabel = isCancel
    ? st === 'CANCELLED'
      ? 'Cancelled'
      : 'No Show'
    : isDone
    ? delayed
      ? 'Dropped (Delayed)'
      : 'Dropped (On Time)'
    : isBoarded
    ? 'Checked In / Boarded'
    : 'Scheduled';

  const tooltip =
    title ||
    `${name}${seat ? ` · Seat ${seat}` : ''}${gender ? ` (${gender})` : ''} — ${statusLabel}`;

  return (
    <div
      title={tooltip}
      style={{
        position: 'relative',
        width: size,
        height: size,
        borderRadius: 999,
        background: bg,
        border: `2px solid ${ring}`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        boxShadow: isCancel
          ? '0 0 0 2px rgba(239,68,68,0.18)'
          : '0 2px 6px rgba(15,23,42,0.08)',
      }}
    >
      {photoUrl ? (
        <img
          src={photoUrl}
          alt={name}
          style={{
            width: '100%',
            height: '100%',
            borderRadius: 999,
            objectFit: 'cover',
            opacity: isCancel ? 0.55 : 1,
          }}
        />
      ) : (
        <User size={Math.round(size * 0.54)} color={fg} strokeWidth={2.2} />
      )}

      {isCancel ? (
        <span
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: badgeSize,
            height: badgeSize,
            borderRadius: 999,
            background: '#DC2626',
            color: '#FFFFFF',
            border: '2px solid #FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={Math.max(8, badgeSize - 6)} strokeWidth={3.2} />
        </span>
      ) : isDone ? (
        <span
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: badgeSize,
            height: badgeSize,
            borderRadius: 999,
            background: delayed ? '#D97706' : '#10B981',
            color: '#FFFFFF',
            border: '2px solid #FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Check size={Math.max(8, badgeSize - 6)} strokeWidth={3.2} />
        </span>
      ) : isBoarded ? (
        <span
          style={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            width: Math.max(10, Math.round(size * 0.3)),
            height: Math.max(10, Math.round(size * 0.3)),
            borderRadius: 999,
            background: '#2563EB',
            border: '2px solid #FFFFFF',
          }}
        />
      ) : null}
    </div>
  );
};

export const RidesStatusLegendModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;

  const sectionCard: React.CSSProperties = {
    background: 'var(--fp-surface-2, #F8FAFC)',
    border: '1px solid var(--fp-border, #E2E8F0)',
    borderRadius: 16,
    padding: '14px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  };

  const sectionTitle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 800,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    color: 'var(--fp-muted, #64748B)',
  };

  const itemGrid: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
    gap: 12,
    alignItems: 'center',
  };

  const legendRow: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    fontSize: 12.5,
    fontWeight: 600,
    color: 'var(--fp-text, #0F172A)',
  };

  const statusPill = (bg: string, color: string, label: string) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '4px 11px',
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 800,
        background: bg,
        color,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );

  const circleTag = (bg: string, border: string, color: string, text: string) => (
    <span
      style={{
        width: 26,
        height: 26,
        borderRadius: 999,
        background: bg,
        border: `1.5px solid ${border}`,
        color,
        fontSize: 10,
        fontWeight: 800,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {text}
    </span>
  );

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.58)',
        backdropFilter: 'blur(5px)',
        zIndex: 2300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          maxHeight: '88vh',
          overflowY: 'auto',
          background: 'var(--fp-surface, #FFFFFF)',
          border: '1px solid var(--fp-border, #E2E8F0)',
          borderRadius: 22,
          padding: 22,
          boxShadow: '0 28px 70px rgba(15,23,42,0.32)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                background: 'rgba(16,185,129,0.14)',
                color: '#059669',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Info size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--fp-text, #0F172A)' }}>
                Rides &amp; Status Legend
              </h3>
              <div style={{ fontSize: 12.5, color: 'var(--fp-muted, #64748B)', marginTop: 1 }}>
                Quick reference for trip states, live tracking indicators, guard safety, and employee avatars.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legend"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              border: '1px solid var(--fp-border, #CBD5E1)',
              background: 'var(--fp-surface-2, #F8FAFC)',
              color: 'var(--fp-text, #0F172A)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* 1. Trip Status */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Trip Status</div>
          <div style={itemGrid}>
            <div style={legendRow}>{statusPill('#FEE2E2', '#B91C1C', 'Not Started')}<span>Assigned, awaiting trip start</span></div>
            <div style={legendRow}>{statusPill('#DBEAFE', '#1D4ED8', 'In Progress')}<span>Trip live / employee boarded</span></div>
            <div style={legendRow}>{statusPill('#DCFCE7', '#15803D', 'Completed')}<span>All stops dropped</span></div>
            <div style={legendRow}>{statusPill('#FFE4E6', '#BE123C', 'Cancelled / No Show')}<span>Cancelled or marked no show</span></div>
            <div style={legendRow}>{circleTag('#FEF3C7', '#D97706', '#92400E', 'FPD')}<span>First Point Delayed</span></div>
            <div style={legendRow}>{circleTag('#FFF7ED', '#EA580C', '#C2410C', 'D')}<span>Stop / Arrival Delayed</span></div>
            <div style={legendRow}>{circleTag('#F1F5F9', '#0F172A', '#0F172A', 'VC')}<span>Vehicle / Driver Reassigned</span></div>
            <div style={legendRow}>
              <span style={{ width: 26, height: 26, borderRadius: 999, background: '#EDE9FE', color: '#6D28D9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <RefreshCw size={13} />
              </span>
              <span>Multi-Stop / Shared Cab</span>
            </div>
          </div>
        </div>

        {/* 2. Shift & Device Status */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Shift &amp; Device Status</div>
          <div style={itemGrid}>
            <div style={legendRow}><Smartphone size={18} color="#10B981" /><span>Driver App Online</span></div>
            <div style={legendRow}><Smartphone size={18} color="#EF4444" /><span>Driver App Offline / Idle</span></div>
            <div style={legendRow}><Smartphone size={18} color="#94A3B8" /><span>App Status Unavailable</span></div>
            <div style={legendRow}><Car size={18} color="#10B981" /><span>Live GPS Active</span></div>
            <div style={legendRow}><Car size={18} color="#EF4444" /><span>GPS Offline / Stale</span></div>
            <div style={legendRow}><Car size={18} color="#94A3B8" /><span>No GPS Device / Unassigned</span></div>
          </div>
        </div>

        {/* 3. Guard Status */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Night Shift Guard Status</div>
          <div style={itemGrid}>
            <div style={legendRow}><Shield size={18} color="#94A3B8" /><span>Guard Not Required</span></div>
            <div style={legendRow}><ShieldCheck size={18} color="#10B981" /><span>Guard Checked In</span></div>
            <div style={legendRow}><Shield size={18} color="#F59E0B" /><span>Guard Required (Pending)</span></div>
            <div style={legendRow}><Clock size={18} color="#7C3AED" /><span>7 PM – 7 AM Female Safety</span></div>
          </div>
        </div>

        {/* 4. Employee Status (Actual Person Avatars) */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Employee Avatar Status</div>
          <div style={itemGrid}>
            <div style={legendRow}>
              <EmployeeAvatar name="Female Employee" gender="Female" status="ASSIGNED" size={30} />
              <span>Female Employee (Scheduled)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Female Boarded" gender="Female" status="IN_PROGRESS" size={30} />
              <span>Female Checked In</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Female On-Time" gender="Female" status="COMPLETED" size={30} />
              <span>Female Dropped (On-Time)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Female Delayed" gender="Female" status="COMPLETED" delayed size={30} />
              <span>Female Dropped (Delayed)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Female Cancelled" gender="Female" status="CANCELLED" size={30} />
              <span>Female Cancelled / No Show</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Male Employee" gender="Male" status="ASSIGNED" size={30} />
              <span>Male Employee (Scheduled)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Male Boarded" gender="Male" status="IN_PROGRESS" size={30} />
              <span>Male Checked In</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Male On-Time" gender="Male" status="COMPLETED" size={30} />
              <span>Male Dropped (On-Time)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Male Delayed" gender="Male" status="COMPLETED" delayed size={30} />
              <span>Male Dropped (Delayed)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Male Cancelled" gender="Male" status="CANCELLED" size={30} />
              <span>Male Cancelled / No Show</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
