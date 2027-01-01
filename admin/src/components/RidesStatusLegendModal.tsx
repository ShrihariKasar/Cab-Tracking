import React from 'react';
import {
  Car,
  Check,
  Clock,
  Info,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import { TopDownCarSvg } from './VehicleSvg';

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

const SKIN_TONES = ['#F2C9A0', '#E0AC69', '#C68642', '#F5D0B5'];
const MALE_HAIR = ['#1E293B', '#3B2F2F', '#2C221E', '#0F172A'];
const FEMALE_HAIR = ['#1F2937', '#3E2723', '#2B1B17', '#4A2C2A'];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

const CharacterSvg: React.FC<{
  variant: 'male' | 'female' | 'driver' | 'guard';
  seed: number;
  shirtColor: string;
  collarColor: string;
  capColor?: string;
  badgeColor?: string;
  muted?: boolean;
}> = ({ variant, seed, shirtColor, collarColor, capColor, badgeColor, muted = false }) => {
  const skin = SKIN_TONES[seed % SKIN_TONES.length];
  const hair = variant === 'female' ? FEMALE_HAIR[seed % FEMALE_HAIR.length] : MALE_HAIR[seed % MALE_HAIR.length];
  const op = muted ? 0.62 : 1;

  if (variant === 'female') {
    return (
      <svg viewBox="0 0 64 64" width="100%" height="100%" style={{ display: 'block', opacity: op }}>
        {/* Back Hair */}
        <path d="M16 30c0-11 7-18 16-18s16 7 16 18v11c0 2-2 4-4 4H20c-2 0-4-2-4-4V30z" fill={hair} />
        {/* Shoulders / Top */}
        <path d="M10 64c2-11 11-17 22-17s20 6 22 17H10z" fill={shirtColor} />
        {/* Neckline / Collar */}
        <path d="M24 47c2 4 5 6 8 6s6-2 8-6c-2-1-5-1.5-8-1.5s-6 .5-8 1.5z" fill={collarColor} />
        {/* Neck */}
        <rect x="27.5" y="38" width="9" height="10" rx="4" fill={skin} />
        {/* Face */}
        <ellipse cx="32" cy="29.5" rx="11.5" ry="12.5" fill={skin} />
        {/* Front Hair Bangs */}
        <path d="M20.5 27c1-8 5.5-12 11.5-12 6.2 0 10.6 4.2 11.5 12-2.6-4.2-6.2-6.4-10.2-6.4-4.2 0-8.2 2.2-12.8 6.4z" fill={hair} />
        {/* Side hair strands */}
        <path d="M19.5 29c0 6-1 11-2 14 2.5-.5 4.2-2.2 4.6-6.2-.7-2.6-1.8-5.4-2.6-7.8z" fill={hair} />
        <path d="M44.5 29c0 6 1 11 2 14-2.5-.5-4.2-2.2-4.6-6.2.7-2.6 1.8-5.4 2.6-7.8z" fill={hair} />
        {/* Eyes & Smile */}
        <circle cx="27.5" cy="30" r="1.4" fill="#1E293B" />
        <circle cx="36.5" cy="30" r="1.4" fill="#1E293B" />
        <path d="M28.5 35.2c1.2 1.4 5.8 1.4 7 0" fill="none" stroke="#9A3412" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
      </svg>
    );
  }

  if (variant === 'driver' || variant === 'guard') {
    const cap = capColor || (variant === 'guard' ? '#334155' : '#0F172A');
    const emblem = badgeColor || (variant === 'guard' ? '#F59E0B' : '#10B981');
    return (
      <svg viewBox="0 0 64 64" width="100%" height="100%" style={{ display: 'block', opacity: op }}>
        {/* Uniform Shirt */}
        <path d="M8 64c2-12 12-18 24-18s22 6 24 18H8z" fill={shirtColor} />
        {/* Shoulder Epaulettes for Guard */}
        {variant === 'guard' && (
          <>
            <rect x="13" y="48.5" width="9" height="3.2" rx="1.5" fill={emblem} />
            <rect x="42" y="48.5" width="9" height="3.2" rx="1.5" fill={emblem} />
          </>
        )}
        {/* Collar V + Tie */}
        <polygon points="24,46 32,56 40,46" fill={collarColor} />
        <polygon points="32,48 29.5,57 32,62 34.5,57" fill="#0F172A" />
        {/* Neck */}
        <rect x="27" y="38" width="10" height="10" rx="4" fill={skin} />
        {/* Face */}
        <ellipse cx="32" cy="30.5" rx="11.5" ry="12" fill={skin} />
        {/* Ears */}
        <circle cx="20.5" cy="31" r="2.6" fill={skin} />
        <circle cx="43.5" cy="31" r="2.6" fill={skin} />
        {/* Uniform Cap */}
        <path d="M19 23c1.5-8 6.5-12 13-12s11.5 4 13 12H19z" fill={cap} />
        <path d="M17.5 22.5h29c.5 1.8-.8 3.2-2.6 3.2H20.1c-1.8 0-3.1-1.4-2.6-3.2z" fill="#1E293B" />
        <rect x="29.5" y="15.5" width="5" height="3.2" rx="1" fill={emblem} />
        {/* Eyes & Smile */}
        <circle cx="27.5" cy="30.5" r="1.4" fill="#1E293B" />
        <circle cx="36.5" cy="30.5" r="1.4" fill="#1E293B" />
        <path d="M28.5 35.8c1.5 1.3 5.5 1.3 7 0" fill="none" stroke="#7C2D12" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
      </svg>
    );
  }

  // Male character avatar
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" style={{ display: 'block', opacity: op }}>
      {/* Shoulders / Shirt */}
      <path d="M9 64c2-11.5 11.5-17.5 23-17.5s21 6 23 17.5H9z" fill={shirtColor} />
      {/* Collar */}
      <path d="M24.5 46.5L32 54l7.5-7.5c-2.2-1-4.8-1.5-7.5-1.5s-5.3.5-7.5 1.5z" fill={collarColor} />
      {/* Neck */}
      <rect x="27" y="38" width="10" height="10" rx="4" fill={skin} />
      {/* Ears */}
      <circle cx="20.2" cy="30.5" r="2.6" fill={skin} />
      <circle cx="43.8" cy="30.5" r="2.6" fill={skin} />
      {/* Face */}
      <ellipse cx="32" cy="29.5" rx="11.5" ry="12.5" fill={skin} />
      {/* Short Hair */}
      <path d="M20 27c.5-9 5.5-14 12-14 6.8 0 11.8 4.8 12 14-1.5-3.8-4.8-6.4-9.8-6.8-4.2-.3-8.6 1.2-14.2 6.8z" fill={hair} />
      <path d="M20 25c0-2 1-4 2.5-5.5 0 2.5 1 4.5 1.8 6L20 27v-2z" fill={hair} />
      <path d="M44 25c0-2-1-4-2.5-5.5 0 2.5-1 4.5-1.8 6L44 27v-2z" fill={hair} />
      {/* Eyes & Smile */}
      <circle cx="27.5" cy="30" r="1.4" fill="#1E293B" />
      <circle cx="36.5" cy="30" r="1.4" fill="#1E293B" />
      <path d="M28.5 35.3c1.4 1.3 5.6 1.3 7 0" fill="none" stroke="#7C2D12" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
};

export const GuardAvatar: React.FC<{
  status?: 'NONE' | 'CHECKED_IN' | 'PENDING';
  size?: number;
  title?: string;
}> = ({ status = 'NONE', size = 34, title }) => {
  const isChecked = status === 'CHECKED_IN';
  const isPending = status === 'PENDING';
  const bg = isChecked ? '#DCFCE7' : isPending ? '#FEF3C7' : '#F1F5F9';
  const ring = isChecked ? '#10B981' : isPending ? '#F59E0B' : '#94A3B8';
  const shirt = isChecked ? '#059669' : isPending ? '#D97706' : '#64748B';
  const cap = isChecked ? '#065F46' : isPending ? '#92400E' : '#475569';
  const badgeColor = isChecked ? '#34D399' : isPending ? '#FBBF24' : '#CBD5E1';
  const badgeSize = Math.max(12, Math.round(size * 0.42));
  const tip =
    title ||
    (isChecked
      ? 'Night Shift Guard Checked In'
      : isPending
      ? 'Night Shift Guard Required (Pending)'
      : 'Guard Not Required');

  return (
    <div
      title={tip}
      style={{
        position: 'relative',
        width: size,
        height: size,
        borderRadius: 999,
        display: 'inline-flex',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 999,
          overflow: 'hidden',
          background: bg,
          border: `2px solid ${ring}`,
          boxSizing: 'border-box',
        }}
      >
        <CharacterSvg
          variant="guard"
          seed={status === 'CHECKED_IN' ? 1 : status === 'PENDING' ? 2 : 0}
          shirtColor={shirt}
          collarColor="#FFFFFF"
          capColor={cap}
          badgeColor={badgeColor}
          muted={status === 'NONE'}
        />
      </div>
      {isChecked ? (
        <span
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: badgeSize,
            height: badgeSize,
            borderRadius: 999,
            background: '#10B981',
            color: '#FFFFFF',
            border: '2px solid #FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Check size={Math.max(8, badgeSize - 6)} strokeWidth={3.2} />
        </span>
      ) : isPending ? (
        <span
          style={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            width: Math.max(9, Math.round(size * 0.3)),
            height: Math.max(9, Math.round(size * 0.3)),
            borderRadius: 999,
            background: '#F59E0B',
            border: '2px solid #FFFFFF',
          }}
        />
      ) : null}
    </div>
  );
};

export const DriverAvatar: React.FC<{
  name?: string;
  photoUrl?: string | null;
  size?: number;
}> = ({ name = 'Driver', photoUrl, size = 44 }) => (
  <div
    title={name}
    style={{
      width: size,
      height: size,
      borderRadius: 999,
      overflow: 'hidden',
      background: '#DCFCE7',
      border: '2px solid #10B981',
      flexShrink: 0,
      boxShadow: '0 2px 8px rgba(16,185,129,0.2)',
    }}
  >
    {photoUrl ? (
      <img src={photoUrl} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
    ) : (
      <CharacterSvg variant="driver" seed={hashName(name)} shirtColor="#1E293B" collarColor="#FFFFFF" />
    )}
  </div>
);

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
    : isDone
    ? delayed
      ? '#FEF3C7'
      : '#DCFCE7'
    : isBoarded
    ? '#DBEAFE'
    : isFemale
    ? '#FCE7F3'
    : '#E0F2FE';

  const ring = isCancel
    ? '#EF4444'
    : isDone
    ? delayed
      ? '#F59E0B'
      : '#10B981'
    : isBoarded
    ? '#2563EB'
    : isFemale
    ? '#EC4899'
    : '#3B82F6';

  const shirtColor = isCancel
    ? '#DC2626'
    : isDone
    ? delayed
      ? '#D97706'
      : '#059669'
    : isBoarded
    ? '#2563EB'
    : isFemale
    ? '#DB2777'
    : '#0284C7';

  const collarColor = isCancel ? '#FECACA' : '#FFFFFF';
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
        display: 'inline-flex',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 999,
          overflow: 'hidden',
          background: bg,
          border: `2px solid ${ring}`,
          boxSizing: 'border-box',
          boxShadow: isCancel
            ? '0 0 0 2px rgba(239,68,68,0.22)'
            : '0 2px 6px rgba(15,23,42,0.10)',
        }}
      >
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={name}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: isCancel ? 0.55 : 1,
            }}
          />
        ) : (
          <CharacterSvg
            variant={isFemale ? 'female' : 'male'}
            seed={hashName(name)}
            shirtColor={shirtColor}
            collarColor={collarColor}
            muted={isCancel}
          />
        )}
      </div>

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
    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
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
                Quick reference for trip states, live tracking indicators, guard safety, and character avatars.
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

        {/* 2b. Map Car Marker Colors & Top-Down Models (WAQT) */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Map Car Colors &amp; Top-Down Models (Hover car for WAQT number)</div>
          <div style={itemGrid}>
            {[
              { color: '#059669', carType: 'Sedan', code: 'WAQT1004', text: 'Available — Free seats, ready to assign (Sedan)' },
              { color: '#2563EB', carType: 'SUV', code: 'WAQT1002', text: 'On Ride — Active trip with free seats (SUV)' },
              { color: '#D97706', carType: '7 Seater', code: 'WAQT1006', text: 'Full — 0 seats remaining (7 Seater / MPV)' },
              { color: '#DC2626', carType: 'Hatchback', code: 'WAQT1008', text: 'Failed / Offline — Breakdown or disconnected (Hatchback)' },
              { color: '#64748B', carType: 'Bus', code: 'WAQT1005', text: 'No GPS / Unassigned — Location unavailable (Bus / Shuttle)' },
            ].map((item) => (
              <div key={item.code} style={legendRow}>
                <span
                  title={item.code}
                  style={{
                    width: 34,
                    height: 36,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <TopDownCarSvg carType={item.carType} color={item.color} size={30} />
                </span>
                <span>{item.text}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Guard Status */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Night Shift Guard Status</div>
          <div style={itemGrid}>
            <div style={legendRow}><GuardAvatar status="NONE" size={36} /><span>Guard Not Required</span></div>
            <div style={legendRow}><GuardAvatar status="CHECKED_IN" size={36} /><span>Guard Checked In</span></div>
            <div style={legendRow}><GuardAvatar status="PENDING" size={36} /><span>Guard Required (Pending)</span></div>
            <div style={legendRow}><Clock size={18} color="#7C3AED" /><span>7 PM – 7 AM Female Safety</span></div>
          </div>
        </div>

        {/* 4. Employee & Driver Character Avatars */}
        <div style={sectionCard}>
          <div style={sectionTitle}>Character Avatar Status</div>
          <div style={itemGrid}>
            <div style={legendRow}>
              <EmployeeAvatar name="Priya" gender="Female" status="ASSIGNED" size={38} />
              <span>Female Employee (Scheduled)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Sneha" gender="Female" status="IN_PROGRESS" size={38} />
              <span>Female Checked In</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Neha" gender="Female" status="COMPLETED" size={38} />
              <span>Female Dropped (On-Time)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Tanvi" gender="Female" status="COMPLETED" delayed size={38} />
              <span>Female Dropped (Delayed)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Pooja" gender="Female" status="CANCELLED" size={38} />
              <span>Female Cancelled / No Show</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Aarav" gender="Male" status="ASSIGNED" size={38} />
              <span>Male Employee (Scheduled)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Rohan" gender="Male" status="IN_PROGRESS" size={38} />
              <span>Male Checked In</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Omkar" gender="Male" status="COMPLETED" size={38} />
              <span>Male Dropped (On-Time)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Kunal" gender="Male" status="COMPLETED" delayed size={38} />
              <span>Male Dropped (Delayed)</span>
            </div>
            <div style={legendRow}>
              <EmployeeAvatar name="Siddharth" gender="Male" status="CANCELLED" size={38} />
              <span>Male Cancelled / No Show</span>
            </div>
            <div style={legendRow}>
              <DriverAvatar name="Rajesh" size={38} />
              <span>Cab Driver</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
