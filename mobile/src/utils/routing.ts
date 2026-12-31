import { api } from '../services/api';

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

export interface NavigationStep {
  instruction: string;
  maneuver: string;
  distanceMeters: number;
  durationSeconds: number;
  lat?: number | null;
  lng?: number | null;
}

export interface NavigationRoute {
  provider: string;
  coordinates: LatLngPoint[];
  totalKm: number;
  totalMin: number;
  steps: NavigationStep[];
}

const routeCache = new Map<string, LatLngPoint[]>();
const navRouteCache = new Map<string, { ts: number; data: NavigationRoute }>();
const NAV_CACHE_TTL_MS = 45_000;

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function pointToSegmentMeters(p: LatLngPoint, a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const cosLat = Math.cos(toRad(p.latitude));
  const ax = toRad(a.longitude - p.longitude) * cosLat * R;
  const ay = toRad(a.latitude - p.latitude) * R;
  const bx = toRad(b.longitude - p.longitude) * cosLat * R;
  const by = toRad(b.latitude - p.latitude) * R;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(ax, ay);
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function minDistanceToPolylineMeters(
  p: LatLngPoint,
  polyline: LatLngPoint[]
): { distanceMeters: number; closestIndex: number } {
  if (polyline.length === 0) return { distanceMeters: 0, closestIndex: 0 };
  if (polyline.length === 1) return { distanceMeters: haversineMeters(p, polyline[0]), closestIndex: 0 };
  let bestDist = Infinity;
  let bestIdx = 0;
  for (let i = 0; i < polyline.length - 1; i++) {
    const d = pointToSegmentMeters(p, polyline[i], polyline[i + 1]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return { distanceMeters: bestDist, closestIndex: bestIdx };
}

export function remainingPolylineMeters(
  p: LatLngPoint,
  polyline: LatLngPoint[],
  closestIndex: number
): number {
  if (polyline.length === 0) return 0;
  const startIdx = Math.max(0, Math.min(closestIndex, polyline.length - 1));
  let total = haversineMeters(p, polyline[startIdx]);
  for (let i = startIdx; i < polyline.length - 1; i++) {
    total += haversineMeters(polyline[i], polyline[i + 1]);
  }
  return total;
}

export function computeBearingDeg(from: LatLngPoint, to: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);
  const dLng = toRad(to.longitude - from.longitude);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function formatDistanceMeters(meters: number): string {
  const m = Math.max(0, Math.round(meters));
  if (m < 1000) {
    if (m < 50) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
    return `${Math.round(m / 10) * 10} m`;
  }
  return `${(m / 1000).toFixed(1)} km`;
}

export function formatEtaClockTime(minutesFromNow: number): string {
  const dt = new Date(Date.now() + Math.max(1, Math.round(minutesFromNow)) * 60_000);
  const hh = dt.getHours();
  const mm = dt.getMinutes();
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
}

/**
 * Fetches a full turn-by-turn navigation route via FleetPulse backend (Ola Maps Directions,
 * with automatic OSRM fallback) and falls back to straight-line estimate if offline.
 */
export async function fetchNavigationRoute(points: LatLngPoint[], forceRefresh = false): Promise<NavigationRoute> {
  if (points.length < 2) {
    return { provider: 'none', coordinates: points, totalKm: 0, totalMin: 0, steps: [] };
  }
  const key = points.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('->');
  const cached = navRouteCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.ts < NAV_CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const res = await api.post('/places/route', {
      points: points.map((p) => ({ lat: p.latitude, lng: p.longitude })),
    });
    const d = res.data?.data;
    if (d && Array.isArray(d.coordinates) && d.coordinates.length > 1) {
      const coords: LatLngPoint[] = d.coordinates.map((c: [number, number]) => ({
        latitude: Number(c[0]),
        longitude: Number(c[1]),
      }));
      const steps: NavigationStep[] = Array.isArray(d.steps)
        ? d.steps.map((s: any) => ({
            instruction: String(s.instruction || 'Continue straight'),
            maneuver: String(s.maneuver || 'straight'),
            distanceMeters: Number(s.distanceMeters || 0),
            durationSeconds: Number(s.durationSeconds || 0),
            lat: s.lat != null ? Number(s.lat) : null,
            lng: s.lng != null ? Number(s.lng) : null,
          }))
        : [];
      const out: NavigationRoute = {
        provider: String(d.provider || 'ola'),
        coordinates: coords,
        totalKm: Number(d.totalKm || 0),
        totalMin: Math.max(1, Number(d.totalMin || 1)),
        steps,
      };
      navRouteCache.set(key, { ts: Date.now(), data: out });
      return out;
    }
  } catch {
    // fallback below
  }

  // Fallback straight-line estimate
  const start = points[0];
  const end = points[points.length - 1];
  const meters = haversineMeters(start, end);
  const km = Number((meters / 1000).toFixed(1));
  const mins = Math.max(1, Math.round((km / 24) * 60));
  return {
    provider: 'estimate',
    coordinates: points,
    totalKm: km,
    totalMin: mins,
    steps: [
      {
        instruction: 'Head toward destination',
        maneuver: 'straight',
        distanceMeters: Math.round(meters),
        durationSeconds: mins * 60,
        lat: start.latitude,
        lng: start.longitude,
      },
      {
        instruction: 'Arrive at destination',
        maneuver: 'arrive',
        distanceMeters: 0,
        durationSeconds: 0,
        lat: end.latitude,
        lng: end.longitude,
      },
    ],
  };
}

/**
 * Fetches a road-following driving route between two coordinates.
 */
export async function fetchRoadRoute(start: LatLngPoint, end: LatLngPoint): Promise<LatLngPoint[]> {
  const key = `${start.latitude.toFixed(5)},${start.longitude.toFixed(5)}->${end.latitude.toFixed(5)},${end.longitude.toFixed(5)}`;
  const cached = routeCache.get(key);
  if (cached) return cached;

  const nav = await fetchNavigationRoute([start, end]);
  if (nav.coordinates.length > 1) {
    routeCache.set(key, nav.coordinates);
    return nav.coordinates;
  }
  return [start, end];
}
