import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  MapPin,
  Pause,
  Play,
  XCircle,
} from 'lucide-react';
import { RouteMapStop, RouteStopsMap } from './RouteStopsMap';
import { VRCallButton } from './VRCallButton';
import { GuardBadge, needsNightGuard } from './MobilityUI';
import { DriverAvatar, EmployeeAvatar } from './RidesStatusLegendModal';

interface UberTripDetailsModalProps {
  detail: any;
  isMaster: boolean;
  driverFailed?: boolean;
  copiedId: string | null;
  onCopy: (id: string) => void;
  onClose: () => void;
  onOpenLiveMap: (driverId: string) => void;
  onReassignDriver: (
    driverId: string,
    driverName: string,
    vehicleReg: string,
    passengerCount: number,
    seatsNeeded: number,
    requestIds?: string[],
    defaultReason?: string,
    itemsList?: Array<{ id: string; customerName: string; seatsRequested: number; assignedSeats?: string[]; status?: string }>
  ) => void;
}

function fmtHM(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const m = String(raw).match(/(\d{2}:\d{2})/);
    return m ? m[1] : '—';
  }
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function fmtDateShort(raw?: string | null): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function diffMinutesFromTime(actualIso?: string | null, scheduledTimeOrIso?: string | null): number | null {
  if (!actualIso || !scheduledTimeOrIso) return null;
  const actual = new Date(actualIso);
  if (Number.isNaN(actual.getTime())) return null;

  let sched: Date | null = null;
  const hmMatch = String(scheduledTimeOrIso).match(/^(\d{2}):(\d{2})$/);
  if (hmMatch) {
    sched = new Date(actual);
    sched.setHours(Number(hmMatch[1]), Number(hmMatch[2]), 0, 0);
  } else {
    const parsed = new Date(scheduledTimeOrIso);
    if (!Number.isNaN(parsed.getTime())) sched = parsed;
  }
  if (!sched) return null;
  return Math.round((actual.getTime() - sched.getTime()) / 60000);
}

export const UberTripDetailsModal: React.FC<UberTripDetailsModalProps> = ({
  detail,
  isMaster,
  driverFailed = false,
  copiedId,
  onCopy,
  onClose,
  onOpenLiveMap,
  onReassignDriver,
}) => {
  const { uniqueRideId, r, items = [], totalS = 4, takenList = [], statusBg, statusFg, statusLabel } = detail;

  const [selectedEmpIdx, setSelectedEmpIdx] = useState<number | 'ALL'>('ALL');
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayIdx, setReplayIdx] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2>(1);

  const visibleItems: any[] =
    selectedEmpIdx === 'ALL' ? items : items[selectedEmpIdx] ? [items[selectedEmpIdx]] : items;

  const mapStops = useMemo<RouteMapStop[]>(() => {
    const list: RouteMapStop[] = [];
    if (r.driverLat != null && r.driverLng != null) {
      list.push({
        label: r.driverName || 'Driver',
        kind: 'DRIVER',
        lat: Number(r.driverLat),
        lng: Number(r.driverLng),
      });
    }
    visibleItems.forEach((it: any) => {
      if (it.pickupAddress) {
        list.push({
          label: it.pickupAddress,
          kind: 'PICKUP',
          lat: it.pickupLat ?? null,
          lng: it.pickupLng ?? null,
          sublabel: `${it.customerName || 'Employee'} · Pickup`,
        });
      }
      if (it.destinationAddress) {
        list.push({
          label: it.destinationAddress,
          kind: 'DROP',
          lat: it.dropLat ?? null,
          lng: it.dropLng ?? null,
          sublabel: `${it.customerName || 'Employee'} · Drop-off`,
        });
      }
    });
    return list;
  }, [r.driverLat, r.driverLng, r.driverName, visibleItems]);

  const stopLabels = useMemo(
    () => mapStops.filter((s) => s.kind !== 'DRIVER'),
    [mapStops]
  );

  // Playback scrubber stepping through stop timeline
  useEffect(() => {
    if (!replayPlaying || stopLabels.length < 2) return;
    const ms = replaySpeed === 2 ? 1100 : 2000;
    const t = window.setInterval(() => {
      setReplayIdx((prev) => {
        if (prev + 1 >= stopLabels.length) {
          setReplayPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(t);
  }, [replayPlaying, replaySpeed, stopLabels.length]);

  const durationMin = useMemo(() => {
    if (!r.startTime || !r.endTime) return null;
    const st = new Date(r.startTime).getTime();
    const en = new Date(r.endTime).getTime();
    if (Number.isNaN(st) || Number.isNaN(en) || en <= st) return null;
    return Math.round((en - st) / 60000);
  }, [r.startTime, r.endTime]);

  const focusedMapStops = useMemo<RouteMapStop[]>(() => {
    if (!replayPlaying && replayIdx === 0) return mapStops;
    const nonDriver = mapStops.filter((s) => s.kind !== 'DRIVER');
    const drv = mapStops.filter((s) => s.kind === 'DRIVER');
    return [...drv, ...nonDriver.slice(0, Math.max(2, replayIdx + 1))];
  }, [mapStops, replayPlaying, replayIdx]);

  const lateBadge = (mins: number | null) => {
    if (mins === null) return null;
    if (mins > 2) {
      return (
        <span style={{ fontSize: 11, fontWeight: 700, color: '#DC2626' }}>
          {mins} min late
        </span>
      );
    }
    if (mins < -2) {
      return (
        <span style={{ fontSize: 11, fontWeight: 700, color: '#059669' }}>
          {Math.abs(mins)} min early
        </span>
      );
    }
    return (
      <span style={{ fontSize: 11, fontWeight: 700, color: '#059669' }}>
        On time
      </span>
    );
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.62)',
        backdropFilter: 'blur(6px)',
        zIndex: 2100,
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
          maxWidth: 1140,
          height: 'min(88vh, 760px)',
          background: 'var(--fp-surface, #FFFFFF)',
          borderRadius: 24,
          overflow: 'hidden',
          boxShadow: '0 32px 80px rgba(0,0,0,0.38)',
          border: '1px solid var(--fp-border, #E2E8F0)',
          display: 'flex',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* LEFT PANEL — Uber Central Stop-wise Timeline & Rider Activity */}
        <div
          className="fp-uber-left"
          style={{
            width: 440,
            minWidth: 340,
            maxWidth: '100%',
            height: '100%',
            overflowY: 'auto',
            borderRight: '1px solid var(--fp-border, #E2E8F0)',
            display: 'flex',
            flexDirection: 'column',
            padding: '20px 20px 22px',
            gap: 16,
            boxSizing: 'border-box',
          }}
        >
          {/* Top Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close trip details"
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
              <div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: '-0.02em', color: 'var(--fp-text, #0F172A)' }}>
                  Trip details
                </h2>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fp-muted, #64748B)', marginTop: 2 }}>
                  {fmtDateShort(r.startTime)} · {fmtHM(r.startTime)} – {r.endTime ? fmtHM(r.endTime) : 'Live'}
                  {durationMin ? ` · ${durationMin} min` : ''}
                </div>
              </div>
            </div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 11px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 800,
                background: statusBg,
                color: statusFg,
                flexShrink: 0,
              }}
            >
              {statusLabel === 'Completed' && <CheckCircle2 size={13} />}
              {statusLabel}
            </span>
          </div>

          {/* Driver Card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '12px 14px',
              borderRadius: 16,
              background: 'var(--fp-surface-2, #F8FAFC)',
              border: '1px solid var(--fp-border, #E2E8F0)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
              <DriverAvatar name={r.driverName || 'Driver'} photoUrl={r.driverPhotoUrl} size={46} />
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 15, color: 'var(--fp-text, #0F172A)' }}>{r.driverName}</strong>
                  {r.driverId && r.driverName !== 'Unassigned' && (
                    <VRCallButton
                      tokenKey="fp_admin_token"
                      targetRole="DRIVER"
                      targetId={r.driverId}
                      targetName={r.driverName}
                      title="VR Call Driver"
                      size={26}
                    />
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--fp-muted, #64748B)' }}>
                  <button
                    type="button"
                    onClick={() => onCopy(uniqueRideId)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontFamily: 'monospace',
                      fontWeight: 800,
                      fontSize: 11.5,
                      color: '#334155',
                      cursor: 'pointer',
                    }}
                    title="Click to copy Ride ID"
                  >
                    {copiedId === uniqueRideId ? 'Copied!' : `ID ${uniqueRideId}`}
                  </button>
                  {r.vehicleRegistration && (
                    <span className="fp-plate-badge" style={{ padding: '1px 6px', fontSize: 10.5 }}>
                      {r.vehicleRegistration}
                    </span>
                  )}
                  {driverFailed && (
                    <span
                      style={{
                        padding: '1px 7px',
                        borderRadius: 999,
                        background: '#FEE2E2',
                        color: '#B91C1C',
                        border: '1px solid #FCA5A5',
                        fontSize: 10,
                        fontWeight: 900,
                        letterSpacing: '0.03em',
                      }}
                    >
                      FAILED
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', width: '100%' }}>
              {r.mobileNumber && (
                <a
                  href={`tel:${String(r.mobileNumber).replace(/[^\d+]/g, '')}`}
                  style={{
                    flex: 1,
                    textAlign: 'center',
                    padding: '6px 10px',
                    borderRadius: 10,
                    fontSize: 11.5,
                    fontWeight: 700,
                    textDecoration: 'none',
                    color: '#059669',
                    border: '1px solid rgba(16,185,129,0.4)',
                    background: 'rgba(16,185,129,0.08)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Call {r.mobileNumber}
                </a>
              )}
              {r.driverId && (
                <button
                  type="button"
                  onClick={() => onOpenLiveMap(r.driverId)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 10,
                    fontSize: 11.5,
                    fontWeight: 700,
                    border: '1px solid var(--fp-border, #CBD5E1)',
                    background: 'var(--fp-surface, #FFF)',
                    color: 'var(--fp-text, #0F172A)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Live Map
                </button>
              )}
              {r.status !== 'CANCELLED' && r.status !== 'RIDE_ENDED' && r.driverId && !isMaster && (
                <button
                  type="button"
                  onClick={() => {
                    const activeItems = items.filter(
                      (it: any) => it._source === 'DISPATCH' && it.id && it.status !== 'CANCELLED' && it.status !== 'RIDE_ENDED'
                    );
                    const dispatchIds = activeItems.map((it: any) => it.id);
                    const seatsNeeded = activeItems.reduce((acc: number, it: any) => acc + Math.max(1, Number(it.seatsRequested || 1)), 0);
                    onReassignDriver(
                      r.driverId,
                      r.driverName,
                      r.vehicleRegistration || '',
                      dispatchIds.length || items.length,
                      seatsNeeded || 1,
                      dispatchIds.length > 0 ? dispatchIds : undefined,
                      'Vehicle breakdown',
                      activeItems.map((it: any) => ({
                        id: it.id,
                        customerName: it.customerName || 'Employee',
                        seatsRequested: Math.max(1, Number(it.seatsRequested || 1)),
                        assignedSeats: Array.isArray(it.occupiedSeats) ? it.occupiedSeats : [],
                        status: it.rawStatus || it.status,
                      }))
                    );
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 10,
                    fontSize: 11.5,
                    fontWeight: 700,
                    border: '1px solid #FCD34D',
                    background: '#FFFBEB',
                    color: '#B45309',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <ArrowRightLeft size={12} /> Reassign Car
                </button>
              )}
            </div>
          </div>

          {/* Seat Occupancy Strip */}
          {r.vehicleRegistration && r.status !== 'CANCELLED' && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, padding: '8px 12px', borderRadius: 10, background: '#F5F3FF', color: '#5B21B6', fontWeight: 700 }}>
              <span>{[r.vehicleModel, r.carType || 'Sedan'].filter(Boolean).join(' · ')}</span>
              <span>{takenList.length}/{totalS} occupied · {Math.max(0, totalS - takenList.length)} free</span>
            </div>
          )}

          {/* Employee Stop-wise Filter Chips */}
          {items.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                onClick={() => { setSelectedEmpIdx('ALL'); setReplayIdx(0); setReplayPlaying(false); }}
                style={{
                  padding: '5px 11px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: selectedEmpIdx === 'ALL' ? '1.5px solid #0F172A' : '1px solid var(--fp-border, #CBD5E1)',
                  background: selectedEmpIdx === 'ALL' ? '#0F172A' : 'var(--fp-surface, #FFF)',
                  color: selectedEmpIdx === 'ALL' ? '#FFFFFF' : 'var(--fp-text, #0F172A)',
                }}
              >
                All Stops ({items.length})
              </button>
              {items.map((it: any, idx: number) => {
                const active = selectedEmpIdx === idx;
                const empStatus = it.status === 'CANCELLED' ? 'CANCELLED' : it.rawStatus || it.status;
                return (
                  <button
                    key={it.id || idx}
                    type="button"
                    onClick={() => { setSelectedEmpIdx(idx); setReplayIdx(0); setReplayPlaying(false); }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '3px 9px 3px 4px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: active ? '1.5px solid #2563EB' : '1px solid var(--fp-border, #CBD5E1)',
                      background: active ? '#EFF6FF' : 'var(--fp-surface, #FFF)',
                      color: active ? '#1D4ED8' : 'var(--fp-text, #0F172A)',
                    }}
                  >
                    <EmployeeAvatar
                      name={it.customerName || 'Employee'}
                      gender={it.customerGender}
                      status={empStatus}
                      size={20}
                    />
                    <span>{(it.customerName || `Stop ${idx + 1}`).split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Stop-Wise Uber Timeline Per Employee */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {visibleItems.map((it: any, idx: number) => {
              const isCancel = it.status === 'CANCELLED';
              const isDone = it.status === 'RIDE_ENDED' || it.rawStatus === 'COMPLETED';
              const isBoarded = Boolean(it.otpVerified) || it.rawStatus === 'IN_PROGRESS';
              const empStatus = isCancel
                ? it.rawStatus === 'NOT_COMING' || it.rawStatus === 'ABSENT_HIDDEN'
                  ? 'NOT_COMING'
                  : 'CANCELLED'
                : isDone
                ? 'COMPLETED'
                : isBoarded
                ? 'IN_PROGRESS'
                : 'ASSIGNED';

              const actualPickupIso = it.actualPickupAt || (isBoarded || isDone ? it.startTime : null);
              const actualArrivedIso = it.actualArrivedAt || (isDone ? it.endTime : null);
              const actualDropIso = it.actualDropAt || (isDone ? it.endTime : null);

              const pickupDiff = diffMinutesFromTime(
                it.actualPickupAt || null,
                it.scheduledPickupTime || it.scheduledAt || null
              );
              const dropDiff = diffMinutesFromTime(
                it.actualDropAt || it.actualArrivedAt || null,
                it.scheduledDropTime || null
              );

              const seats = Array.isArray(it.occupiedSeats) ? it.occupiedSeats : [];
              const nightGuard = needsNightGuard(it.customerGender, it.scheduledAt || it.startTime);

              return (
                <div
                  key={it.id || idx}
                  style={{
                    borderTop: idx > 0 ? '1px solid var(--fp-border, #E2E8F0)' : undefined,
                    paddingTop: idx > 0 ? 16 : 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  {/* Employee Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <EmployeeAvatar
                        name={it.customerName || 'Employee'}
                        gender={it.customerGender}
                        status={empStatus}
                        delayed={(pickupDiff !== null && pickupDiff > 2) || (dropDiff !== null && dropDiff > 2)}
                        seat={seats.join(', ')}
                        size={36}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 14, color: 'var(--fp-text, #0F172A)' }}>
                            {it.customerName || `Employee ${idx + 1}`}
                          </strong>
                          {seats.length > 0 && (
                            <span style={{ padding: '1px 7px', borderRadius: 6, background: '#EDE9FE', color: '#5B21B6', fontSize: 10.5, fontWeight: 800 }}>
                              Seat {seats.join(', ')}
                            </span>
                          )}
                          {nightGuard && <GuardBadge />}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--fp-muted, #64748B)' }}>
                          Stop #{idx + 1} · {it.customerMobile || 'Employee'}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      {!isCancel && !isDone && it._source === 'DISPATCH' && it.id && r.driverId && !isMaster && (
                        <button
                          type="button"
                          onClick={() =>
                            onReassignDriver(
                              r.driverId,
                              r.driverName,
                              r.vehicleRegistration || '',
                              1,
                              Math.max(1, Number(it.seatsRequested || 1)),
                              [it.id],
                              'Vehicle breakdown',
                              [
                                {
                                  id: it.id,
                                  customerName: it.customerName || 'Employee',
                                  seatsRequested: Math.max(1, Number(it.seatsRequested || 1)),
                                  assignedSeats: seats,
                                  status: it.rawStatus || it.status,
                                },
                              ]
                            )
                          }
                          title={`Move ${it.customerName || 'employee'} to another car`}
                          style={{
                            padding: '4px 8px',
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
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <ArrowRightLeft size={11} /> Reassign
                        </button>
                      )}
                      {it.customerId && (
                        <VRCallButton
                          tokenKey="fp_admin_token"
                          targetRole="CUSTOMER"
                          targetId={it.customerId}
                          targetName={it.customerName || 'Employee'}
                          title="VR Call Employee"
                          size={28}
                        />
                      )}
                    </div>
                  </div>

                  {/* Vertical Uber Pickup → Drop Timeline */}
                  <div style={{ display: 'grid', gridTemplateColumns: '18px 1fr auto', columnGap: 12, rowGap: 0 }}>
                    {/* Pickup Marker + Connector */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ width: 10, height: 10, borderRadius: 999, border: '2.5px solid #0F172A', background: '#FFFFFF', marginTop: 4 }} />
                      <div style={{ width: 2, flex: 1, minHeight: 34, background: '#0F172A', margin: '3px 0' }} />
                    </div>
                    <div style={{ paddingBottom: 14, minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--fp-muted, #64748B)' }}>
                        Pickup{it.scheduledPickupTime ? ` · Scheduled ${it.scheduledPickupTime}` : ''}
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--fp-text, #0F172A)', marginTop: 1, lineHeight: 1.35 }}>
                        {it.pickupAddress || '—'}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', paddingBottom: 14 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 900, color: 'var(--fp-text, #0F172A)' }}>
                        {actualPickupIso ? fmtHM(actualPickupIso) : it.scheduledPickupTime || 'Pending'}
                      </div>
                      {lateBadge(pickupDiff)}
                    </div>

                    {/* Drop Marker */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ width: 10, height: 10, border: '2.5px solid #0F172A', background: '#FFFFFF', marginTop: 4 }} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--fp-muted, #64748B)' }}>
                        Drop-off{it.scheduledDropTime ? ` · Scheduled ${it.scheduledDropTime}` : ''}
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--fp-text, #0F172A)', marginTop: 1, lineHeight: 1.35 }}>
                        {it.destinationAddress || '—'}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 14.5, fontWeight: 900, color: 'var(--fp-text, #0F172A)' }}>
                        {actualDropIso ? fmtHM(actualDropIso) : it.scheduledDropTime || 'Pending'}
                      </div>
                      {lateBadge(dropDiff)}
                    </div>
                  </div>

                  {/* Cancelled / No Show Alert Card */}
                  {isCancel && (
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 12px', borderRadius: 12, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 12.5 }}>
                      <XCircle size={16} style={{ marginTop: 1, flexShrink: 0 }} />
                      <div>
                        <strong>{empStatus === 'NOT_COMING' ? 'No Show · Seat Empty' : 'Seat Empty · Booking Cancelled'}</strong>
                        {it.cancelledAt ? ` · ${fmtDateShort(it.cancelledAt)} ${fmtHM(it.cancelledAt)}` : ''}
                        <div style={{ marginTop: 2, fontWeight: 600 }}>{it.cancelReason || 'Booking cancelled — seat is now empty'}</div>
                      </div>
                    </div>
                  )}

                  {/* Rider Activity Table (Uber Style!) */}
                  <div style={{ paddingTop: 10, borderTop: '1px solid var(--fp-border, #F1F5F9)' }}>
                    <div style={{ fontSize: 14.5, fontWeight: 900, color: 'var(--fp-text, #0F172A)', marginBottom: 8 }}>
                      Rider activity
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, color: 'var(--fp-text-2, #334155)', fontWeight: 600 }}>
                          <LogIn size={15} color={it.actualPickupAt || isBoarded ? '#059669' : '#64748B'} /> Check-in
                        </span>
                        <strong style={{ fontFamily: 'monospace', fontSize: 13, color: it.actualPickupAt || isBoarded ? '#0F172A' : '#94A3B8' }}>
                          {it.actualPickupAt ? fmtHM(it.actualPickupAt) : isBoarded ? fmtHM(actualPickupIso) : 'Pending'}
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, color: 'var(--fp-text-2, #334155)', fontWeight: 600 }}>
                          <MapPin size={15} color={actualArrivedIso ? '#2563EB' : '#64748B'} /> Reached
                        </span>
                        <strong style={{ fontFamily: 'monospace', fontSize: 13, color: actualArrivedIso ? '#0F172A' : '#94A3B8' }}>
                          {actualArrivedIso ? fmtHM(actualArrivedIso) : 'Pending'}
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, color: 'var(--fp-text-2, #334155)', fontWeight: 600 }}>
                          <LogOut size={15} color={actualDropIso ? '#059669' : '#64748B'} /> Check-out
                        </span>
                        <strong style={{ fontFamily: 'monospace', fontSize: 13, color: actualDropIso ? '#0F172A' : '#94A3B8' }}>
                          {actualDropIso ? fmtHM(actualDropIso) : 'Pending'}
                        </strong>
                      </div>
                      {it.driverAcceptedAt && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, color: 'var(--fp-text-2, #334155)', fontWeight: 600 }}>
                            <Clock size={15} color="#10B981" /> Driver Accepted
                          </span>
                          <strong style={{ fontFamily: 'monospace', fontSize: 13 }}>
                            {fmtHM(it.driverAcceptedAt)}
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT PANEL — Full-Height Live Ola Maps + Route Replay Scrubber */}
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
            <RouteStopsMap stops={focusedMapStops} height="100%" hideSummaryBar />
          </div>

          {/* Bottom Floating Route Replay Scrubber Bar (Uber Style!) */}
          <div
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 16,
              background: 'var(--fp-surface, #FFFFFF)',
              borderRadius: 16,
              padding: '10px 14px',
              border: '1px solid var(--fp-border, #E2E8F0)',
              boxShadow: '0 10px 30px rgba(15,23,42,0.18)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              disabled={stopLabels.length < 2}
              onClick={() => {
                if (replayIdx + 1 >= stopLabels.length) setReplayIdx(0);
                setReplayPlaying((p) => !p);
              }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 999,
                background: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: stopLabels.length < 2 ? 'not-allowed' : 'pointer',
                opacity: stopLabels.length < 2 ? 0.45 : 1,
                flexShrink: 0,
              }}
              aria-label={replayPlaying ? 'Pause route replay' : 'Play route replay'}
            >
              {replayPlaying ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 2 }} />}
            </button>

            <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--fp-text, #0F172A)', whiteSpace: 'nowrap' }}>
              Route replay
            </span>

            <span style={{ fontSize: 11.5, fontWeight: 700, fontFamily: 'monospace', color: 'var(--fp-muted, #64748B)' }}>
              {fmtHM(r.startTime)}
            </span>

            <input
              type="range"
              min={0}
              max={Math.max(1, stopLabels.length - 1)}
              step={1}
              value={Math.min(replayIdx, Math.max(0, stopLabels.length - 1))}
              onChange={(e) => {
                setReplayPlaying(false);
                setReplayIdx(Number(e.target.value));
              }}
              style={{ flex: 1, minWidth: 90, accentColor: '#0F172A', cursor: 'pointer' }}
              aria-label="Scrub through trip stops"
            />

            <span style={{ fontSize: 11.5, fontWeight: 700, fontFamily: 'monospace', color: 'var(--fp-muted, #64748B)' }}>
              {r.endTime ? fmtHM(r.endTime) : 'Live'}
            </span>

            <button
              type="button"
              onClick={() => setReplaySpeed((s) => (s === 1 ? 2 : 1))}
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                border: '1px solid var(--fp-border, #CBD5E1)',
                background: 'var(--fp-surface-2, #F8FAFC)',
                color: 'var(--fp-text, #0F172A)',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {replaySpeed}x
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
