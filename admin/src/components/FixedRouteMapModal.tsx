import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import { RouteMapStop, RouteStopsMap, RouteTripMetrics } from './RouteStopsMap';
import { formatWaqtCode, getCarStatusMeta } from './MobilityUI';
import { DriverAvatar, EmployeeAvatar } from './RidesStatusLegendModal';
import { VRCallButton } from './VRCallButton';

interface FixedRouteMapModalProps {
  route: any;
  driver?: any | null;
  onClose: () => void;
}

function fmtDuration(mins: number): string {
  const m = Math.max(1, Math.round(mins));
  if (m < 60) return `~${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `~${h} hr ${rem} min` : `~${h} hr`;
}

export const FixedRouteMapModal: React.FC<FixedRouteMapModalProps> = ({
  route,
  driver = null,
  onClose,
}) => {
  const [hoveredStopId, setHoveredStopId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<RouteTripMetrics | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const stops: any[] = useMemo(
    () =>
      [...(route?.stops || [])].sort(
        (a, b) => Number(a.stopOrder || 0) - Number(b.stopOrder || 0)
      ),
    [route]
  );

  const members: any[] = useMemo(() => route?.members || [], [route]);

  const membersByStopOrder = useMemo(() => {
    const map: Record<string, any[]> = {};
    members.forEach((m) => {
      const k = String(m.stopOrder ?? m.stopId ?? '');
      if (!map[k]) map[k] = [];
      map[k].push(m);
    });
    return map;
  }, [members]);

  const waqt = formatWaqtCode(route?.vehicleRegistration || driver?.vehicleRegistration, 'CAB');
  const carMeta = getCarStatusMeta({
    isFailed: String(driver?.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE',
    isBusy: driver?.rideStatus === 'RIDE_STARTED',
    isOffline: driver?.internetConnected === false,
    hasGps: driver?.latitude != null && driver?.longitude != null,
  });

  const mapStops = useMemo<RouteMapStop[]>(() => {
    const list: RouteMapStop[] = [];
    stops.forEach((st, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === stops.length - 1;
      const sMembers = membersByStopOrder[String(st.stopOrder)] || [];
      const memberNames = sMembers.map((m) => m.customerName).filter(Boolean).join(', ');
      list.push({
        id: `fr-stop-${st.id || idx}`,
        ownerId: `stop-${st.stopOrder ?? idx + 1}`,
        ownerName: `Stop ${st.stopOrder ?? idx + 1}`,
        badge: String(st.stopOrder ?? idx + 1),
        label: st.stopName || `Stop ${idx + 1}`,
        kind: isFirst ? 'ORIGIN' : isLast ? 'DEST' : 'STOP',
        etaText:
          st.etaOffsetMins != null
            ? `+${st.etaOffsetMins} min from start`
            : undefined,
        sublabel: memberNames
          ? `Members: ${memberNames}`
          : 'Scheduled shuttle stop',
      });
    });

    if (driver?.latitude != null && driver?.longitude != null) {
      list.push({
        id: `fr-drv-${driver.id}`,
        ownerId: `car:${driver.id}`,
        ownerName: driver.fullName || route?.driverName || 'Driver',
        badge: waqt,
        markerColor: carMeta.color,
        carType: route?.carType || driver?.carType || 'Sedan',
        kind: 'DRIVER',
        lat: Number(driver.latitude),
        lng: Number(driver.longitude),
        label: `${driver.vehicleModel || route?.carType || 'Vehicle'} · ${route?.vehicleRegistration || waqt}`,
        sublabel: `${carMeta.label} · Live Driver GPS`,
      });
    }
    return list;
  }, [stops, membersByStopOrder, driver, route, waqt, carMeta]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.62)',
        backdropFilter: 'blur(6px)',
        zIndex: 2150,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="fp-uber-modal"
        style={{
          width: '100%',
          maxWidth: 1120,
          height: 'min(86vh, 740px)',
          background: 'var(--fp-surface, #FFFFFF)',
          borderRadius: 24,
          overflow: 'hidden',
          boxShadow: '0 32px 80px rgba(0,0,0,0.38)',
          border: '1px solid var(--fp-border, #E2E8F0)',
          display: 'flex',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* LEFT PANEL — Route Summary + Stop-by-Stop Timeline & Members */}
        <div
          className="fp-uber-left"
          style={{
            width: 420,
            minWidth: 320,
            maxWidth: '100%',
            height: '100%',
            overflowY: 'auto',
            borderRight: '1px solid var(--fp-border, #E2E8F0)',
            display: 'flex',
            flexDirection: 'column',
            padding: '20px 20px 22px',
            gap: 14,
            boxSizing: 'border-box',
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close fixed route map"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: '1px solid var(--fp-border, #E2E8F0)',
                  background: 'var(--fp-surface-2, #F8FAFC)',
                  color: 'var(--fp-text, #0F172A)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                  marginTop: 2,
                }}
              >
                <ArrowLeft size={16} />
              </button>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900, letterSpacing: '-0.02em', color: 'var(--fp-text, #0F172A)' }}>
                  {route?.routeName || 'Fixed Route'}
                </h2>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--fp-muted, #64748B)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Clock size={12} /> Departs {route?.departureTime || 'Scheduled'}
                  </span>
                  <span>·</span>
                  <span>{stops.length} Stops</span>
                  <span>·</span>
                  <span>{members.length} Member{members.length === 1 ? '' : 's'}</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{
                width: 30,
                height: 30,
                borderRadius: 999,
                border: '1px solid var(--fp-border, #E2E8F0)',
                background: 'var(--fp-surface-2, #F8FAFC)',
                color: '#475569',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <X size={15} />
            </button>
          </div>

          {/* Assigned Driver & Vehicle Card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '11px 13px',
              borderRadius: 14,
              background: 'var(--fp-surface-2, #F8FAFC)',
              border: '1px solid var(--fp-border, #E2E8F0)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <DriverAvatar name={route?.driverName || 'Driver'} photoUrl={driver?.photoUrl} size={40} />
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13.5, color: '#0F172A' }}>{route?.driverName || 'Unassigned'}</strong>
                  <span
                    title={route?.vehicleRegistration || waqt}
                    style={{
                      fontSize: 10.5,
                      fontWeight: 900,
                      fontFamily: 'monospace',
                      padding: '1px 6px',
                      borderRadius: 6,
                      background: carMeta.color,
                      color: '#FFFFFF',
                    }}
                  >
                    {waqt}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                  {route?.vehicleRegistration || '—'} · {route?.carType || 'Sedan'} · <strong style={{ color: carMeta.text }}>{carMeta.label}</strong>
                </div>
              </div>
            </div>
            {(driver?.id || route?.driverId) && (
              <VRCallButton
                tokenKey="fp_admin_token"
                targetRole="DRIVER"
                targetId={driver?.id || route?.driverId}
                targetName={route?.driverName || 'Driver'}
                title="VR Call Driver"
                size={28}
              />
            )}
          </div>

          {/* KPI Summary Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            <div style={{ padding: '9px 11px', borderRadius: 12, background: '#EFF6FF', border: '1px solid #BFDBFE' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: '#1D4ED8', textTransform: 'uppercase' }}>Total Road</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: '#0F172A', marginTop: 2 }}>
                {metrics ? `${metrics.totalKm} km` : '—'}
              </div>
            </div>
            <div style={{ padding: '9px 11px', borderRadius: 12, background: '#ECFDF5', border: '1px solid #A7F3D0' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: '#047857', textTransform: 'uppercase' }}>Est. Time</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: '#0F172A', marginTop: 2 }}>
                {metrics ? fmtDuration(metrics.totalMin) : '—'}
              </div>
            </div>
            <div style={{ padding: '9px 11px', borderRadius: 12, background: '#F5F3FF', border: '1px solid #DDD6FE' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: '#6D28D9', textTransform: 'uppercase' }}>Members</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: '#0F172A', marginTop: 2 }}>
                {members.length} boarded
              </div>
            </div>
          </div>

          {/* Stop-by-Stop Vertical Timeline */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748B', marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <MapPin size={12} color="#10B981" /> Route Stops &amp; Members
            </div>
            {stops.map((st, idx) => {
              const ownerId = `stop-${st.stopOrder ?? idx + 1}`;
              const isActive = hoveredStopId === ownerId;
              const isFirst = idx === 0;
              const isLast = idx === stops.length - 1;
              const dotColor = isFirst ? '#16A34A' : isLast ? '#DC2626' : '#2563EB';
              const sMembers = membersByStopOrder[String(st.stopOrder)] || [];
              const legInfo = metrics?.legs?.find((lg) => lg.from === idx + 1);

              return (
                <div
                  key={st.id || idx}
                  onMouseEnter={() => setHoveredStopId(ownerId)}
                  onMouseLeave={() => setHoveredStopId((cur) => (cur === ownerId ? null : cur))}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '28px 1fr',
                    columnGap: 10,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 999,
                        background: dotColor,
                        color: '#FFFFFF',
                        fontSize: 11,
                        fontWeight: 900,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: isActive ? `0 0 0 4px ${dotColor}33` : 'none',
                        transition: 'box-shadow 0.14s ease',
                        flexShrink: 0,
                      }}
                    >
                      {st.stopOrder ?? idx + 1}
                    </span>
                    {!isLast && <div style={{ width: 2, flex: 1, minHeight: 26, background: '#CBD5E1', margin: '3px 0' }} />}
                  </div>

                  <div
                    style={{
                      marginBottom: isLast ? 0 : 12,
                      padding: '8px 11px',
                      borderRadius: 12,
                      border: isActive ? `1.5px solid ${dotColor}` : '1px solid var(--fp-border, #E2E8F0)',
                      background: isActive ? '#EFF6FF' : 'var(--fp-surface-2, #F8FAFC)',
                      transition: 'all 0.14s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{st.stopName}</strong>
                      {st.etaOffsetMins != null && (
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>
                          +{st.etaOffsetMins}m
                        </span>
                      )}
                    </div>
                    {legInfo && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#2563EB', marginTop: 2 }}>
                        Next leg → Stop {legInfo.to}: {legInfo.km} km · ~{legInfo.min} min
                      </div>
                    )}
                    {sMembers.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 7, paddingTop: 7, borderTop: '1px solid rgba(148,163,184,0.28)' }}>
                        {sMembers.map((m) => (
                          <div key={m.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                              <EmployeeAvatar name={m.customerName || 'Employee'} size={22} status="ASSIGNED" />
                              <span style={{ fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {m.customerName}
                              </span>
                            </div>
                            <span style={{ padding: '1px 6px', borderRadius: 6, background: '#EDE9FE', color: '#5B21B6', fontSize: 10.5, fontWeight: 800, flexShrink: 0 }}>
                              Seat {m.seatNumber}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT PANEL — Full-Height Interactive Ola Maps */}
        <div
          className="fp-uber-right"
          style={{
            flex: 1,
            position: 'relative',
            minHeight: 360,
            background: '#E2E8F0',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ flex: 1, minHeight: 320 }}>
            <RouteStopsMap
              stops={mapStops}
              height="100%"
              highlightedOwnerId={hoveredStopId}
              onHoverOwner={setHoveredStopId}
              hideSummaryBar
              onMetrics={setMetrics}
            />
          </div>

          {/* Clean Bottom Floating Summary Pill */}
          <div
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 16,
              background: 'var(--fp-surface, #FFFFFF)',
              borderRadius: 14,
              padding: '10px 14px',
              border: '1px solid var(--fp-border, #E2E8F0)',
              boxShadow: '0 10px 30px rgba(15,23,42,0.18)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              fontSize: 12.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 900, color: '#059669' }}>
                {metrics ? `Full Route: ${metrics.totalKm} km · ${fmtDuration(metrics.totalMin)}` : 'Calculating road route...'}
              </span>
              {metrics?.legs?.map((lg) => (
                <span
                  key={`${lg.from}-${lg.to}`}
                  style={{
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(37,99,235,0.12)',
                    color: '#1D4ED8',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {lg.from} → {lg.to}: {lg.km} km · ~{lg.min}m
                </span>
              ))}
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#64748B' }}>
              <Users size={13} /> Hover stop to highlight
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
