import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Car,
  Clock,
  GripVertical,
  Info,
  MapPin,
  Navigation,
  Phone,
  Users,
  X,
} from 'lucide-react';
import { RouteMapStop, RouteStopsMap, RouteTripMetrics } from './RouteStopsMap';
import { calcRouteEst, formatWaqtCode, getCarStatusMeta, GuardBadge, needsNightGuard } from './MobilityUI';
import { DriverAvatar, EmployeeAvatar, RidesStatusLegendModal } from './RidesStatusLegendModal';
import { VRCallButton } from './VRCallButton';

export interface ClubPreviewCar {
  driverId: string;
  driverName: string;
  mobileNumber?: string | null;
  vehicleRegistration?: string | null;
  vehicleModel?: string | null;
  carType?: string | null;
  totalSeats?: number;
  filledSeats?: number;
  lat?: number | null;
  lng?: number | null;
  isBusy?: boolean;
  isOffline?: boolean;
  isFailed?: boolean;
  photoUrl?: string | null;
}

export interface ClubPreviewData {
  key: string;
  pickupArea: string;
  dropArea: string;
  label: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropLat?: number | null;
  dropLng?: number | null;
  seatsNeeded: number;
  isCustom?: boolean;
  requests: any[];
}

interface ClubRoutePreviewModalProps {
  club: ClubPreviewData;
  cars?: ClubPreviewCar[];
  initialReqId?: string | null;
  onClose: () => void;
}

function fmtHMFromDate(d: Date): string {
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function fmtDuration(mins: number): string {
  const m = Math.max(1, Math.round(mins));
  if (m < 60) return `~${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `~${h} hr ${rem} min` : `~${h} hr`;
}

function getScheduleParts(raw?: string | null, estMins?: number | null): {
  dateLabel: string;
  pickupTime: string;
  estDropTime: string | null;
} {
  if (!raw) {
    return { dateLabel: 'Now', pickupTime: 'ASAP', estDropTime: estMins ? `~${estMins} min trip` : null };
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return { dateLabel: '', pickupTime: 'ASAP', estDropTime: null };
  }
  const dateLabel = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const pickupTime = fmtHMFromDate(d);
  const estDropTime = estMins ? fmtHMFromDate(new Date(d.getTime() + estMins * 60000)) : null;
  return { dateLabel, pickupTime, estDropTime };
}

export const ClubRoutePreviewModal: React.FC<ClubRoutePreviewModalProps> = ({
  club,
  cars = [],
  initialReqId = null,
  onClose,
}) => {
  const [hoveredOwnerId, setHoveredOwnerId] = useState<string | null>(null);
  const [selectedReqId, setSelectedReqId] = useState<string | null>(initialReqId);
  const [showCars, setShowCars] = useState(true);
  const [showLegend, setShowLegend] = useState(false);
  const [routeMetrics, setRouteMetrics] = useState<RouteTripMetrics | null>(null);
  const [orderedIds, setOrderedIds] = useState<string[]>(() => club.requests.map((r) => r.id));
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const defaultIds = useMemo(() => club.requests.map((r) => r.id), [club.requests]);
  const defaultIdsKey = defaultIds.join('|');

  useEffect(() => {
    setSelectedReqId(initialReqId);
    setHoveredOwnerId(null);
    setOrderedIds(defaultIds);
    setDragId(null);
    setDragOverId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [club.key, initialReqId, defaultIdsKey]);

  const orderedRequests = useMemo(() => {
    const byId = new Map(club.requests.map((r) => [r.id, r]));
    const list: any[] = [];
    orderedIds.forEach((id) => {
      const r = byId.get(id);
      if (r) {
        list.push(r);
        byId.delete(id);
      }
    });
    byId.forEach((r) => list.push(r));
    return list;
  }, [club.requests, orderedIds]);

  const isCustomOrder = useMemo(() => {
    if (orderedRequests.length !== club.requests.length) return false;
    return orderedRequests.some((r, i) => r.id !== club.requests[i]?.id);
  }, [orderedRequests, club.requests]);

  const movePerson = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= orderedRequests.length) return;
    const ids = orderedRequests.map((r) => r.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(nextIdx, 0, moved);
    setOrderedIds(ids);
  };

  const dropPersonOn = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const ids = orderedRequests.map((r) => r.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    setOrderedIds(ids);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activeOwnerId = hoveredOwnerId || selectedReqId || null;

  const anchorLat = club.pickupLat ?? club.requests.find((r) => r.pickupLat != null)?.pickupLat ?? null;
  const anchorLng = club.pickupLng ?? club.requests.find((r) => r.pickupLng != null)?.pickupLng ?? null;

  const enrichedCars = useMemo(() => {
    return cars
      .filter((c) => c.lat != null && c.lng != null)
      .map((c) => {
        const waqt = formatWaqtCode(c.vehicleRegistration, 'WAQT');
        const totalSeats = Math.max(1, Number(c.totalSeats || 4));
        const filledSeats = Math.max(0, Number(c.filledSeats || 0));
        const freeSeats = Math.max(0, totalSeats - filledSeats);
        const distEst = calcRouteEst(Number(c.lat), Number(c.lng), anchorLat, anchorLng);
        const statusMeta = getCarStatusMeta({
          isFailed: c.isFailed,
          isBusy: c.isBusy,
          freeSeats,
          isOffline: c.isOffline,
          hasGps: true,
        });
        return {
          ...c,
          ownerId: `car:${c.driverId}`,
          waqt,
          totalSeats,
          filledSeats,
          freeSeats,
          distEst,
          statusMeta,
        };
      })
      .sort((a, b) => (a.distEst?.km ?? 9999) - (b.distEst?.km ?? 9999));
  }, [cars, anchorLat, anchorLng]);

  const enrichedPersons = useMemo(() => {
    return orderedRequests.map((r, idx) => {
      const est = calcRouteEst(r.pickupLat, r.pickupLng, r.dropLat, r.dropLng);
      const sched = getScheduleParts(
        r.requestType === 'SCHEDULED' ? r.scheduledAt : r.scheduledAt || r.createdAt,
        est?.mins ?? null
      );
      const isNightFemale = needsNightGuard(r.customerGender, r.scheduledAt || r.createdAt);
      const seats = Math.max(1, Number(r.seatsRequested || 1));
      return {
        req: r,
        stopNum: idx + 1,
        est,
        sched,
        isNightFemale,
        seats,
      };
    });
  }, [orderedRequests]);

  const activeCar = useMemo(
    () => (activeOwnerId?.startsWith('car:') ? enrichedCars.find((c) => c.ownerId === activeOwnerId) || null : null),
    [enrichedCars, activeOwnerId]
  );

  const activePerson = useMemo(
    () =>
      activeOwnerId && !activeOwnerId.startsWith('car:')
        ? enrichedPersons.find((p) => p.req.id === activeOwnerId) || null
        : null,
    [enrichedPersons, activeOwnerId]
  );

  // Order all pickups first (P1, P2, ...), then all drops (D1, D2, ...) + live cars (excluded from road line)
  const mapStops = useMemo<RouteMapStop[]>(() => {
    const pickups: RouteMapStop[] = [];
    const drops: RouteMapStop[] = [];
    enrichedPersons.forEach(({ req: r, stopNum, est, sched }) => {
      const etaText = est ? `${est.km.toFixed(1)} km · ~${est.mins} min` : 'Est. pending';
      const timeText = sched.estDropTime
        ? `${sched.dateLabel ? `${sched.dateLabel} · ` : ''}${sched.pickupTime} → ETA ${sched.estDropTime}`
        : `${sched.dateLabel ? `${sched.dateLabel} · ` : ''}${sched.pickupTime}`;
      if (r.pickupAddress || (r.pickupLat != null && r.pickupLng != null)) {
        pickups.push({
          id: `${r.id}-pickup`,
          ownerId: r.id,
          ownerName: r.customerName || `Employee ${stopNum}`,
          badge: `P${stopNum}`,
          label: r.pickupAddress || club.pickupArea || 'Pickup',
          kind: 'PICKUP',
          lat: r.pickupLat ?? null,
          lng: r.pickupLng ?? null,
          etaText,
          timeText,
          sublabel: `${r.customerName || 'Employee'} · Pickup`,
        });
      }
      if (r.dropAddress || (r.dropLat != null && r.dropLng != null)) {
        drops.push({
          id: `${r.id}-drop`,
          ownerId: r.id,
          ownerName: r.customerName || `Employee ${stopNum}`,
          badge: `D${stopNum}`,
          label: r.dropAddress || club.dropArea || 'Drop-off',
          kind: 'DROP',
          lat: r.dropLat ?? null,
          lng: r.dropLng ?? null,
          etaText,
          timeText,
          sublabel: `${r.customerName || 'Employee'} · Drop-off`,
        });
      }
    });
    const carStops: RouteMapStop[] = showCars
      ? enrichedCars.map((c) => ({
          id: `drv-${c.driverId}`,
          ownerId: c.ownerId,
          ownerName: c.driverName,
          badge: c.waqt,
          markerColor: c.statusMeta.color,
          carType: c.carType || c.vehicleModel || 'Sedan',
          kind: 'DRIVER',
          lat: c.lat,
          lng: c.lng,
          label: `${c.vehicleModel || c.carType || 'Vehicle'} · ${c.vehicleRegistration || c.waqt}`,
          etaText: c.distEst ? `${c.distEst.km.toFixed(1)} km from pickup · ~${c.distEst.mins} min` : 'Live GPS',
          sublabel: `${c.statusMeta.label} · ${c.freeSeats}/${c.totalSeats} seats free`,
        }))
      : [];
    return [...pickups, ...drops, ...carStops];
  }, [enrichedPersons, enrichedCars, showCars, club.pickupArea, club.dropArea]);

  const clubDirectEst = useMemo(
    () => calcRouteEst(club.pickupLat, club.pickupLng, club.dropLat, club.dropLng),
    [club.pickupLat, club.pickupLng, club.dropLat, club.dropLng]
  );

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
          maxWidth: 1160,
          height: 'min(88vh, 770px)',
          background: 'var(--fp-surface, #FFFFFF)',
          borderRadius: 24,
          overflow: 'hidden',
          boxShadow: '0 32px 80px rgba(0,0,0,0.38)',
          border: '1px solid var(--fp-border, #E2E8F0)',
          display: 'flex',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* LEFT PANEL — Club Route Header + All Persons with Hover ETAs */}
        <div
          className="fp-uber-left"
          style={{
            width: 448,
            minWidth: 340,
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
                aria-label="Close club route preview"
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
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 900, letterSpacing: '-0.02em', color: 'var(--fp-text, #0F172A)' }}>
                  Club route preview
                </h2>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--fp-muted, #64748B)', marginTop: 3, lineHeight: 1.35 }}>
                  {club.pickupArea}
                  {club.dropArea ? ` → ${club.dropArea}` : ''}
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

          {/* Summary KPI Strip */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            <div style={{ padding: '10px 11px', borderRadius: 12, background: '#EFF6FF', border: '1px solid #BFDBFE' }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, color: '#1D4ED8', textTransform: 'uppercase' }}>Total Road</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: '#0F172A', marginTop: 2 }}>
                {routeMetrics ? `${routeMetrics.totalKm} km` : clubDirectEst ? `${clubDirectEst.km.toFixed(1)} km` : '—'}
              </div>
            </div>
            <div style={{ padding: '10px 11px', borderRadius: 12, background: '#ECFDF5', border: '1px solid #A7F3D0' }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, color: '#047857', textTransform: 'uppercase' }}>Est. Time</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: '#0F172A', marginTop: 2 }}>
                {routeMetrics ? fmtDuration(routeMetrics.totalMin) : clubDirectEst ? fmtDuration(clubDirectEst.mins) : '—'}
              </div>
            </div>
            <div style={{ padding: '10px 11px', borderRadius: 12, background: '#F5F3FF', border: '1px solid #DDD6FE' }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, color: '#6D28D9', textTransform: 'uppercase' }}>Capacity</div>
              <div style={{ fontSize: 14, fontWeight: 900, color: '#0F172A', marginTop: 2 }}>
                {club.requests.length} / {club.seatsNeeded} seat{club.seatsNeeded === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {/* Instruction Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '8px 11px',
              borderRadius: 10,
              background: 'var(--fp-surface-2, #F8FAFC)',
              border: '1px solid var(--fp-border, #E2E8F0)',
              fontSize: 11.5,
              fontWeight: 600,
              color: '#475569',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} color="#2563EB" />
              Drag or use ↑↓ to reorder stops
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {isCustomOrder && (
                <button
                  type="button"
                  onClick={() => setOrderedIds(defaultIds)}
                  style={{
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#334155',
                    borderRadius: 999,
                    padding: '3px 9px',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Reset Order
                </button>
              )}
              {selectedReqId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedReqId(null);
                    setHoveredOwnerId(null);
                  }}
                  style={{
                    border: 'none',
                    background: '#0F172A',
                    color: '#FFFFFF',
                    borderRadius: 999,
                    padding: '3px 9px',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Show All
                </button>
              )}
            </div>
          </div>

          {/* All Persons List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {enrichedPersons.length === 0 ? (
              <div style={{ padding: '24px 14px', textAlign: 'center', borderRadius: 14, border: '1px dashed #CBD5E1', color: '#64748B', fontSize: 13 }}>
                No employees in this club yet.
              </div>
            ) : (
              enrichedPersons.map(({ req: r, stopNum, est, sched, isNightFemale, seats }, idx) => {
                const isActive = activeOwnerId === r.id;
                const isLocked = selectedReqId === r.id;
                const isDragging = dragId === r.id;
                const isDragOver = dragOverId === r.id && dragId !== r.id;
                const canMoveUp = idx > 0;
                const canMoveDown = idx < enrichedPersons.length - 1;
                return (
                  <div
                    key={r.id}
                    draggable={enrichedPersons.length > 1}
                    onDragStart={(e) => {
                      setDragId(r.id);
                      e.dataTransfer.effectAllowed = 'move';
                      try {
                        e.dataTransfer.setData('text/plain', r.id);
                      } catch {
                        // ignore
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverId !== r.id) setDragOverId(r.id);
                    }}
                    onDragLeave={() => {
                      setDragOverId((curr) => (curr === r.id ? null : curr));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const src = dragId || e.dataTransfer.getData('text/plain');
                      dropPersonOn(src, r.id);
                      setDragId(null);
                      setDragOverId(null);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDragOverId(null);
                    }}
                    onMouseEnter={() => setHoveredOwnerId(r.id)}
                    onMouseLeave={() => setHoveredOwnerId((curr) => (curr === r.id ? null : curr))}
                    onClick={() => setSelectedReqId((curr) => (curr === r.id ? null : r.id))}
                    style={{
                      position: 'relative',
                      padding: '12px 13px',
                      borderRadius: 16,
                      border: isDragOver
                        ? '2px dashed #2563EB'
                        : isActive
                        ? '1.5px solid #2563EB'
                        : '1px solid var(--fp-border, #E2E8F0)',
                      background: isDragOver
                        ? '#DBEAFE'
                        : isActive
                        ? '#EFF6FF'
                        : 'var(--fp-surface, #FFFFFF)',
                      boxShadow: isActive ? '0 8px 22px rgba(37,99,235,0.14)' : '0 1px 3px rgba(15,23,42,0.04)',
                      opacity: isDragging ? 0.55 : 1,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {/* Top Row: Drag Handle + Avatar + Name + Badges + Reorder & Call */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                        {enrichedPersons.length > 1 && (
                          <span
                            title="Drag to reorder stop"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#94A3B8',
                              cursor: 'grab',
                              flexShrink: 0,
                              marginLeft: -4,
                            }}
                          >
                            <GripVertical size={15} />
                          </span>
                        )}
                        <EmployeeAvatar
                          name={r.customerName || 'Employee'}
                          gender={r.customerGender}
                          status="ASSIGNED"
                          size={38}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 14, color: 'var(--fp-text, #0F172A)' }}>
                              {r.customerName || `Employee ${stopNum}`}
                            </strong>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                fontSize: 10.5,
                                fontWeight: 800,
                                padding: '1px 6px',
                                borderRadius: 6,
                                background: '#DCFCE7',
                                color: '#166534',
                              }}
                            >
                              P{stopNum}
                            </span>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                fontSize: 10.5,
                                fontWeight: 800,
                                padding: '1px 6px',
                                borderRadius: 6,
                                background: '#FEE2E2',
                                color: '#991B1B',
                              }}
                            >
                              D{stopNum}
                            </span>
                            {isNightFemale && <GuardBadge />}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--fp-muted, #64748B)', marginTop: 2 }}>
                            {seats} seat{seats > 1 ? 's' : ''}
                            {r.customerMobile ? ` · ${r.customerMobile}` : ''}
                            {sched.dateLabel ? ` · ${sched.dateLabel}` : ''}
                          </div>
                        </div>
                      </div>

                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {enrichedPersons.length > 1 && (
                          <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
                            <button
                              type="button"
                              disabled={!canMoveUp}
                              onClick={() => movePerson(idx, -1)}
                              title="Move up"
                              aria-label="Move employee up"
                              style={{
                                width: 22,
                                height: 18,
                                borderRadius: 5,
                                border: '1px solid #CBD5E1',
                                background: canMoveUp ? '#FFFFFF' : '#F1F5F9',
                                color: canMoveUp ? '#0F172A' : '#CBD5E1',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: canMoveUp ? 'pointer' : 'not-allowed',
                                padding: 0,
                              }}
                            >
                              <ArrowUp size={11} />
                            </button>
                            <button
                              type="button"
                              disabled={!canMoveDown}
                              onClick={() => movePerson(idx, 1)}
                              title="Move down"
                              aria-label="Move employee down"
                              style={{
                                width: 22,
                                height: 18,
                                borderRadius: 5,
                                border: '1px solid #CBD5E1',
                                background: canMoveDown ? '#FFFFFF' : '#F1F5F9',
                                color: canMoveDown ? '#0F172A' : '#CBD5E1',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: canMoveDown ? 'pointer' : 'not-allowed',
                                padding: 0,
                              }}
                            >
                              <ArrowDown size={11} />
                            </button>
                          </div>
                        )}
                        {r.customerId && (
                          <VRCallButton
                            tokenKey="fp_admin_token"
                            targetRole="CUSTOMER"
                            targetId={r.customerId}
                            targetName={r.customerName || 'Employee'}
                            size={26}
                          />
                        )}
                      </div>
                    </div>

                    {/* Vertical Compact Pickup → Drop */}
                    <div style={{ display: 'grid', gridTemplateColumns: '14px 1fr auto', columnGap: 9, marginTop: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <span style={{ width: 8, height: 8, borderRadius: 999, background: '#16A34A', marginTop: 4 }} />
                        <div style={{ width: 1.5, flex: 1, minHeight: 18, background: '#CBD5E1', margin: '2px 0' }} />
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--fp-text, #0F172A)', lineHeight: 1.35, paddingBottom: 6 }}>
                        {r.pickupAddress || '—'}
                      </div>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap' }}>
                        {sched.pickupTime}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <span style={{ width: 8, height: 8, borderRadius: 2, background: '#DC2626', marginTop: 4 }} />
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--fp-text, #0F172A)', lineHeight: 1.35 }}>
                        {r.dropAddress || '—'}
                      </div>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: '#2563EB', whiteSpace: 'nowrap' }}>
                        {sched.estDropTime ? `~${sched.estDropTime}` : '—'}
                      </div>
                    </div>

                    {/* Footer ETA Strip */}
                    <div
                      style={{
                        marginTop: 9,
                        paddingTop: 8,
                        borderTop: isActive ? '1px solid rgba(37,99,235,0.2)' : '1px solid var(--fp-border, #F1F5F9)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        fontSize: 11.5,
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 800, color: '#2563EB' }}>
                        <Navigation size={12} />
                        {est ? est.label : 'Distance pending'}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: isLocked ? '#1D4ED8' : '#64748B' }}>
                        {isLocked ? 'Pinned on map' : isActive ? 'Highlighted on map' : 'Hover / Click'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Nearby Cars With Live GPS */}
          {enrichedCars.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 10, borderTop: '1px solid var(--fp-border, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  <Car size={13} color="#059669" />
                  Live Cars ({enrichedCars.length})
                  <button
                    type="button"
                    onClick={() => setShowLegend(true)}
                    title="View car status colors & legend"
                    aria-label="View car status colors legend"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#64748B',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: 2,
                    }}
                  >
                    <Info size={13} />
                  </button>
                </span>
                <button
                  type="button"
                  onClick={() => setShowCars((v) => !v)}
                  style={{
                    border: '1px solid var(--fp-border, #CBD5E1)',
                    background: showCars ? '#ECFDF5' : 'var(--fp-surface-2, #F8FAFC)',
                    color: showCars ? '#047857' : '#64748B',
                    borderRadius: 999,
                    padding: '2px 9px',
                    fontSize: 10.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {showCars ? 'Showing on map' : 'Hidden'}
                </button>
              </div>
              {enrichedCars.map((c) => {
                const isCarActive = activeOwnerId === c.ownerId;
                return (
                  <div
                    key={c.driverId}
                    onMouseEnter={() => {
                      if (!showCars) setShowCars(true);
                      setHoveredOwnerId(c.ownerId);
                    }}
                    onMouseLeave={() => setHoveredOwnerId((curr) => (curr === c.ownerId ? null : curr))}
                    style={{
                      padding: '9px 11px',
                      borderRadius: 12,
                      border: isCarActive ? `1.5px solid ${c.statusMeta.color}` : '1px solid var(--fp-border, #E2E8F0)',
                      background: isCarActive ? c.statusMeta.bg : 'var(--fp-surface-2, #F8FAFC)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
                      <DriverAvatar name={c.driverName} photoUrl={c.photoUrl} size={32} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <span
                            title={c.vehicleRegistration || c.waqt}
                            style={{
                              fontSize: 11,
                              fontWeight: 900,
                              fontFamily: 'monospace',
                              padding: '1px 6px',
                              borderRadius: 6,
                              background: c.statusMeta.color,
                              color: '#FFFFFF',
                            }}
                          >
                            {c.waqt}
                          </span>
                          <strong style={{ fontSize: 12.5, color: '#0F172A' }}>{c.driverName}</strong>
                        </div>
                        <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                          <strong style={{ color: c.statusMeta.text }}>{c.statusMeta.label}</strong> · {c.freeSeats}/{c.totalSeats} free · {c.carType || 'Sedan'}
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: c.statusMeta.color }}>
                        {c.distEst ? `${c.distEst.km.toFixed(1)} km` : 'Live'}
                      </div>
                      <div style={{ fontSize: 10.5, fontWeight: 600, color: '#64748B' }}>
                        {c.distEst ? `~${c.distEst.mins} min away` : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT PANEL — Full-Height Interactive Ola Maps + Hover ETA Card */}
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
              highlightedOwnerId={activeOwnerId}
              onHoverOwner={setHoveredOwnerId}
              hideSummaryBar
              onMetrics={setRouteMetrics}
            />
          </div>

          {/* Top-Left Cars Overlay Toggle + Legend Info Button */}
          {enrichedCars.length > 0 && (
            <div style={{ position: 'absolute', top: 10, left: 52, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                onClick={() => setShowCars((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: showCars ? '1.5px solid #059669' : '1px solid #CBD5E1',
                  background: showCars ? 'rgba(5,150,105,0.95)' : 'rgba(255,255,255,0.95)',
                  color: showCars ? '#FFFFFF' : '#334155',
                  fontSize: 11.5,
                  fontWeight: 800,
                  boxShadow: '0 4px 14px rgba(15,23,42,0.18)',
                  cursor: 'pointer',
                }}
              >
                <Car size={13} />
                <span>{showCars ? `Cars Live (${enrichedCars.length})` : `Show Cars (${enrichedCars.length})`}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLegend(true)}
                title="View car status colors & legend"
                aria-label="View car status colors legend"
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 999,
                  border: '1px solid #CBD5E1',
                  background: 'rgba(255,255,255,0.96)',
                  color: '#0F172A',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 14px rgba(15,23,42,0.18)',
                  cursor: 'pointer',
                }}
              >
                <Info size={14} />
              </button>
            </div>
          )}

          {/* Floating Map Bottom Card — Shows hovered car OR hovered person's ETA details OR full club summary */}
          <div
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 16,
              pointerEvents: 'auto',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            {activeCar ? (
              <div
                style={{
                  width: '100%',
                  background: 'var(--fp-surface, #FFFFFF)',
                  borderRadius: 18,
                  padding: '13px 16px',
                  border: `1.5px solid ${activeCar.statusMeta.color}`,
                  boxShadow: '0 14px 36px rgba(15,23,42,0.22)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 200, flex: 1 }}>
                  <DriverAvatar name={activeCar.driverName} photoUrl={activeCar.photoUrl} size={42} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11, fontWeight: 900, fontFamily: 'monospace', padding: '2px 7px', borderRadius: 6, background: activeCar.statusMeta.color, color: '#FFF' }}>
                        {activeCar.waqt}
                      </span>
                      <strong style={{ fontSize: 14.5, color: '#0F172A' }}>{activeCar.driverName}</strong>
                      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: activeCar.statusMeta.bg, color: activeCar.statusMeta.text }}>
                        {activeCar.statusMeta.label}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span>{activeCar.vehicleModel || activeCar.carType || 'Vehicle'} · {activeCar.vehicleRegistration || activeCar.waqt}</span>
                      {activeCar.mobileNumber && (
                        <a
                          href={`tel:${String(activeCar.mobileNumber).replace(/[^\d+]/g, '')}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#059669', fontWeight: 700, textDecoration: 'none' }}
                        >
                          <Phone size={11} /> {activeCar.mobileNumber}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ padding: '6px 11px', borderRadius: 10, background: '#ECFDF5', border: '1px solid #A7F3D0', textAlign: 'right' }}>
                    <div style={{ fontSize: 10, fontWeight: 800, color: '#047857', textTransform: 'uppercase' }}>To Club Pickup</div>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: '#0F172A' }}>
                      {activeCar.distEst ? activeCar.distEst.label : 'Live GPS'}
                    </div>
                  </div>
                  <div style={{ padding: '6px 11px', borderRadius: 10, background: '#F5F3FF', border: '1px solid #DDD6FE', textAlign: 'right' }}>
                    <div style={{ fontSize: 10, fontWeight: 800, color: '#6D28D9', textTransform: 'uppercase' }}>Seats</div>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: '#0F172A' }}>
                      {activeCar.freeSeats}/{activeCar.totalSeats} free
                    </div>
                  </div>
                </div>
              </div>
            ) : activePerson ? (
              <div
                style={{
                  width: '100%',
                  background: 'var(--fp-surface, #FFFFFF)',
                  borderRadius: 18,
                  padding: '13px 16px',
                  border: '1.5px solid #2563EB',
                  boxShadow: '0 14px 36px rgba(15,23,42,0.22)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 200, flex: 1 }}>
                  <EmployeeAvatar
                    name={activePerson.req.customerName || 'Employee'}
                    gender={activePerson.req.customerGender}
                    status="ASSIGNED"
                    size={42}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14.5, color: '#0F172A' }}>
                        {activePerson.req.customerName}
                      </strong>
                      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 6px', borderRadius: 6, background: '#DCFCE7', color: '#166534' }}>
                        P{activePerson.stopNum}
                      </span>
                      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 6px', borderRadius: 6, background: '#FEE2E2', color: '#991B1B' }}>
                        D{activePerson.stopNum}
                      </span>
                      {activePerson.isNightFemale && <GuardBadge />}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <MapPin size={12} color="#16A34A" />
                        {(activePerson.req.pickupAddress || '').split(',')[0]} → {(activePerson.req.dropAddress || '').split(',')[0]}
                      </span>
                      {activePerson.req.customerMobile && (
                        <a
                          href={`tel:${String(activePerson.req.customerMobile).replace(/[^\d+]/g, '')}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#059669', fontWeight: 700, textDecoration: 'none' }}
                        >
                          <Phone size={11} /> {activePerson.req.customerMobile}
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ padding: '6px 11px', borderRadius: 10, background: '#EFF6FF', border: '1px solid #BFDBFE', textAlign: 'right' }}>
                    <div style={{ fontSize: 10, fontWeight: 800, color: '#1D4ED8', textTransform: 'uppercase' }}>Est. Trip</div>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: '#0F172A' }}>
                      {activePerson.est ? activePerson.est.label : '—'}
                    </div>
                  </div>
                  <div style={{ padding: '6px 11px', borderRadius: 10, background: '#ECFDF5', border: '1px solid #A7F3D0', textAlign: 'right' }}>
                    <div style={{ fontSize: 10, fontWeight: 800, color: '#047857', textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Clock size={10} /> Pickup → ETA
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 900, color: '#0F172A' }}>
                      {activePerson.sched.pickupTime}
                      {activePerson.sched.estDropTime ? ` → ~${activePerson.sched.estDropTime}` : ''}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div
                style={{
                  background: 'var(--fp-surface, #FFFFFF)',
                  borderRadius: 14,
                  padding: '10px 14px',
                  border: '1px solid var(--fp-border, #E2E8F0)',
                  boxShadow: '0 10px 30px rgba(15,23,42,0.18)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  fontSize: 12.5,
                  width: '100%',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 900, color: '#059669' }}>
                    Full Club Route: {routeMetrics ? `${routeMetrics.totalKm} km · ${fmtDuration(routeMetrics.totalMin)}` : clubDirectEst ? clubDirectEst.label : 'Calculating...'}
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>
                    {enrichedPersons.length} {enrichedPersons.length === 1 ? 'person' : 'persons'} · {mapStops.length} stops (P1…P{enrichedPersons.length} → D1…D{enrichedPersons.length})
                  </span>
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#2563EB' }}>
                  Hover a person or pin for individual ETA
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <RidesStatusLegendModal open={showLegend} onClose={() => setShowLegend(false)} />
    </div>
  );
};
