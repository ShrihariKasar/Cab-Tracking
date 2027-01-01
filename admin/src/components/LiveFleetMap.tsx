import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Info,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Search,
  X,
} from 'lucide-react';
import { formatWaqtCode, getCarStatusMeta } from './MobilityUI';
import { RidesStatusLegendModal } from './RidesStatusLegendModal';
import { computeBearingDeg, getTopDownCarSvgHtml, TopDownCarSvg } from './VehicleSvg';

interface DriverItem {
  id: string;
  fullName: string;
  vehicleRegistration?: string;
  carType?: string;
  latitude?: number;
  longitude?: number;
  capturedAt?: string;
  rideStatus?: string;
  pickupAddress?: string;
  destinationAddress?: string;
  internetConnected?: boolean;
  availabilityStatus?: string;
  totalSeats?: number;
  occupiedSeats?: string[];
  filledSeats?: number;
}

export interface FleetPassengerStop {
  id: string;
  kind: 'PICKUP' | 'DROP';
  badgeText?: string;
  pairId?: string;
  customerName: string;
  seats?: string[];
  label: string;
  lat?: number | null;
  lng?: number | null;
  status?: string;
}

interface PlaceSearchResult {
  placeId: string;
  displayName: string;
  category?: string;
  latitude: number;
  longitude: number;
  distanceKm?: number;
}

const PUNE_LOCALITY_COORDS: Array<[string, number, number]> = [
  ['hinjawadi', 18.5913, 73.7389],
  ['hinjewadi', 18.5913, 73.7389],
  ['kharadi', 18.5515, 73.9417],
  ['eon', 18.5515, 73.951],
  ['lohegaon', 18.5993, 73.9242],
  ['viman nagar', 18.5679, 73.9143],
  ['kalyani nagar', 18.5463, 73.9033],
  ['yerawada', 18.5529, 73.8797],
  ['koregaon park', 18.5362, 73.894],
  ['hadapsar', 18.5089, 73.926],
  ['magarpatta', 18.5158, 73.9272],
  ['wagholi', 18.5808, 73.9787],
  ['baner', 18.559, 73.7868],
  ['balewadi', 18.576, 73.7798],
  ['wakad', 18.5987, 73.7611],
  ['aundh', 18.558, 73.8075],
  ['kothrud', 18.5074, 73.8077],
  ['vanaz', 18.5106, 73.8042],
  ['shivajinagar', 18.5308, 73.8475],
  ['deccan', 18.5167, 73.8414],
  ['swargate', 18.5018, 73.8636],
  ['katraj', 18.4575, 73.8677],
  ['pimpri', 18.6298, 73.7997],
  ['chinchwad', 18.6279, 73.7868],
  ['ravet', 18.6492, 73.7453],
  ['tathawade', 18.6186, 73.7489],
  ['bavdhan', 18.5135, 73.7795],
  ['pashan', 18.5415, 73.7925],
  ['warje', 18.4865, 73.7968],
  ['kondhwa', 18.4695, 73.889],
  ['undri', 18.4526, 73.9136],
  ['ghorpuri', 18.5236, 73.8902],
  ['camp', 18.5122, 73.88],
  ['airport', 18.5822, 73.9197],
];

function getAuthToken(): string {
  return (
    localStorage.getItem('fp_admin_token') ||
    localStorage.getItem('fp_driver_token') ||
    localStorage.getItem('fp_cust_token') ||
    ''
  );
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveStopCoordsLocal(st: FleetPassengerStop): [number, number] | null {
  if (st.lat != null && st.lng != null && !Number.isNaN(Number(st.lat)) && !Number.isNaN(Number(st.lng))) {
    return [Number(st.lat), Number(st.lng)];
  }
  const low = (st.label || '').toLowerCase();
  for (const [kw, lat, lng] of PUNE_LOCALITY_COORDS) {
    if (low.includes(kw)) return [lat, lng];
  }
  return null;
}

function dedupeRouteWaypoints(pts: Array<{ lat: number; lng: number }>): Array<{ lat: number; lng: number }> {
  const out: Array<{ lat: number; lng: number }> = [];
  for (const pt of pts) {
    if (out.length === 0) {
      out.push(pt);
      continue;
    }
    const prev = out[out.length - 1];
    if (Math.abs(prev.lat - pt.lat) > 0.0002 || Math.abs(prev.lng - pt.lng) > 0.0002) {
      out.push(pt);
    }
  }
  return out;
}

/**
 * Precedence-aware nearest-neighbor stop order so each passenger's Pickup (P#)
 * stays strictly before their Drop (D#), avoiding huge cross-city zig-zags.
 */
function optimizeStopOrder<T extends { st: FleetPassengerStop; coords: [number, number] }>(
  items: T[],
  startCoord: [number, number] | null
): T[] {
  if (items.length <= 2) return items;

  const getPairKey = (st: FleetPassengerStop) =>
    st.pairId || st.id.replace(/-(p|d)$/i, '');

  const pickedUp = new Set<string>();
  const remaining = new Set(items.map((_, i) => i));
  const pickupExists = new Set(
    items.filter((x) => x.st.kind === 'PICKUP').map((x) => getPairKey(x.st))
  );

  // If no live driver position, start from the first pickup
  let curCoord = startCoord || items[0].coords;
  const ordered: T[] = [];

  while (remaining.size > 0) {
    let bestIdx = -1;
    let bestDist = Infinity;

    for (const idx of remaining) {
      const it = items[idx];
      const pk = getPairKey(it.st);
      // Drop is eligible only after its Pickup is done (or if its Pickup isn't in the list, e.g. already boarded)
      if (it.st.kind === 'DROP' && pickupExists.has(pk) && !pickedUp.has(pk)) {
        continue;
      }
      const d = haversineKm(curCoord[0], curCoord[1], it.coords[0], it.coords[1]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    }

    if (bestIdx === -1) {
      // Safety fallback (should never happen)
      bestIdx = Array.from(remaining)[0];
    }

    const chosen = items[bestIdx];
    remaining.delete(bestIdx);
    if (chosen.st.kind === 'PICKUP') {
      pickedUp.add(getPairKey(chosen.st));
    }
    ordered.push(chosen);
    curCoord = chosen.coords;
  }

  return ordered;
}

/** Build GeoJSON point features along a road polyline for directional arrows */
function buildDirectionArrowsGeoJson(coords: [number, number][]) {
  const features: any[] = [];
  if (coords.length < 6) {
    return { type: 'FeatureCollection', features };
  }
  const step = Math.max(8, Math.floor(coords.length / 8));
  for (let i = Math.floor(step / 2); i < coords.length - 2; i += step) {
    const [lng1, lat1] = coords[i];
    const [lng2, lat2] = coords[i + 1];
    if (Math.abs(lng2 - lng1) < 1e-6 && Math.abs(lat2 - lat1) < 1e-6) continue;
    const bearing = (Math.atan2(lng2 - lng1, lat2 - lat1) * 180) / Math.PI;
    features.push({
      type: 'Feature',
      properties: { bearing },
      geometry: { type: 'Point', coordinates: [lng1, lat1] },
    });
  }
  return { type: 'FeatureCollection', features };
}

const ROUTE_SRC_ID = 'fp-live-route';
const ROUTE_CASING_ID = 'fp-live-route-casing';
const ROUTE_LAYER_ID = 'fp-live-route-line';
const ROUTE_ARROW_SRC_ID = 'fp-live-route-arrows';
const ROUTE_ARROW_LAYER_ID = 'fp-live-route-arrows-layer';

export const LiveFleetMap: React.FC<{
  drivers: DriverItem[];
  selectedDriverId: string | null;
  stops?: FleetPassengerStop[];
  onSelectDriver?: (driverId: string) => void;
}> = ({ drivers, selectedDriverId, stops = [], onSelectDriver }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<Record<string, any>>({});
  const prevPositionsRef = useRef<Record<string, [number, number]>>({});
  const headingsRef = useRef<Record<string, number>>({});
  const stopMarkersRef = useRef<any[]>([]);
  const searchMarkerRef = useRef<any>(null);
  const pendingLineRef = useRef<[number, number][]>([]);
  const lastRouteKeyRef = useRef<string>('');
  const lastRoadCoordsRef = useRef<[number, number][]>([]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLegend, setShowLegend] = useState(false);
  const [routeSummary, setRouteSummary] = useState<{
    totalKm: number;
    totalMin: number;
    provider: string;
    sequence: string[];
  } | null>(null);

  // India-wide Place Search state
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<PlaceSearchResult[]>([]);
  const [placeBusy, setPlaceBusy] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [pinnedPlace, setPinnedPlace] = useState<PlaceSearchResult | null>(null);

  const syncRouteLine = (map: any, lngLatPts: [number, number][]) => {
    pendingLineRef.current = lngLatPts;
    if (!map) return;
    if (!styleReadyRef.current && map.isStyleLoaded?.()) {
      styleReadyRef.current = true;
    }
    if (!styleReadyRef.current) return;

    const lineGeo = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: lngLatPts.length >= 2 ? lngLatPts : [],
      },
    };
    const existing = map.getSource(ROUTE_SRC_ID);
    if (existing) {
      existing.setData(lineGeo);
    } else {
      map.addSource(ROUTE_SRC_ID, { type: 'geojson', data: lineGeo });
      map.addLayer({
        id: ROUTE_CASING_ID,
        type: 'line',
        source: ROUTE_SRC_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#1e3a8a',
          'line-width': 9,
          'line-opacity': 0.34,
        },
      });
      map.addLayer({
        id: ROUTE_LAYER_ID,
        type: 'line',
        source: ROUTE_SRC_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#2563eb',
          'line-width': 5,
          'line-opacity': 0.96,
        },
      });
    }

    const arrowsGeo = buildDirectionArrowsGeoJson(lngLatPts);
    const arrowSrc = map.getSource(ROUTE_ARROW_SRC_ID);
    if (arrowSrc) {
      arrowSrc.setData(arrowsGeo);
    } else {
      map.addSource(ROUTE_ARROW_SRC_ID, { type: 'geojson', data: arrowsGeo });
      map.addLayer({
        id: ROUTE_ARROW_LAYER_ID,
        type: 'symbol',
        source: ROUTE_ARROW_SRC_ID,
        layout: {
          'text-field': '▲',
          'text-size': 12,
          'text-rotate': ['get', 'bearing'],
          'text-rotation-alignment': 'map',
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': '#1d4ed8',
          'text-halo-width': 1.2,
        },
      });
    }
  };

  // Init MapLibre + Ola Maps style
  useEffect(() => {
    const maplibregl = (window as any).maplibregl;
    if (!maplibregl || !containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: '/api/places/ola-style.json',
      center: [73.8567, 18.5204],
      zoom: 12,
      attributionControl: true,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    map.on('load', () => {
      styleReadyRef.current = true;
      syncRouteLine(map, pendingLineRef.current);
      map.resize();
    });
    mapRef.current = map;
    const t = setTimeout(() => map.resize(), 180);
    return () => {
      clearTimeout(t);
      styleReadyRef.current = false;
      Object.values(markersRef.current).forEach((m: any) => m?.remove?.());
      stopMarkersRef.current.forEach((m: any) => m?.remove?.());
      searchMarkerRef.current?.remove?.();
      searchMarkerRef.current = null;
      markersRef.current = {};
      stopMarkersRef.current = [];
      lastRouteKeyRef.current = '';
      lastRoadCoordsRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Resize map smoothly whenever Full Map toggles + Esc to exit fullscreen
  useEffect(() => {
    const map = mapRef.current;
    const t1 = setTimeout(() => map?.resize?.(), 60);
    const t2 = setTimeout(() => map?.resize?.(), 220);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false);
    };
    if (isFullscreen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKey);
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [isFullscreen]);

  // Debounced pan-India place search
  useEffect(() => {
    const q = placeQuery.trim();
    if (q.length < 2) {
      setPlaceResults([]);
      setPlaceBusy(false);
      return;
    }
    let cancelled = false;
    setPlaceBusy(true);
    const timer = setTimeout(async () => {
      try {
        const tok = getAuthToken();
        const resp = await fetch(`/api/places/search?q=${encodeURIComponent(q)}`, {
          headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        });
        if (!resp.ok || cancelled) return;
        const payload = await resp.json();
        const rows = Array.isArray(payload?.data) ? payload.data : [];
        if (!cancelled) {
          setPlaceResults(rows);
          setPlaceOpen(true);
        }
      } catch {
        if (!cancelled) setPlaceResults([]);
      } finally {
        if (!cancelled) setPlaceBusy(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placeQuery]);

  const selectSearchedPlace = (item: PlaceSearchResult) => {
    const maplibregl = (window as any).maplibregl;
    const map = mapRef.current;
    setPinnedPlace(item);
    setPlaceQuery(item.displayName);
    setPlaceOpen(false);
    if (!maplibregl || !map) return;

    searchMarkerRef.current?.remove?.();
    const el = document.createElement('div');
    el.innerHTML = `<div style="width:30px;height:30px;border-radius:999px;background:#7c3aed;color:#fff;font-size:15px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 4px 14px rgba(124,58,237,0.45);cursor:pointer;">📍</div>`;
    const popup = new maplibregl.Popup({ offset: 18 }).setHTML(
      `<div style="font-size:12px;line-height:1.4"><b>${item.displayName}</b><br/><span style="color:#64748b;font-family:monospace">${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}</span></div>`
    );
    searchMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([item.longitude, item.latitude])
      .setPopup(popup)
      .addTo(map);
    searchMarkerRef.current.togglePopup();
    map.flyTo({ center: [item.longitude, item.latitude], zoom: item.category === 'city' ? 11 : 15, duration: 750 });
  };

  const clearSearchedPlace = () => {
    setPlaceQuery('');
    setPlaceResults([]);
    setPlaceOpen(false);
    setPinnedPlace(null);
    searchMarkerRef.current?.remove?.();
    searchMarkerRef.current = null;
  };

  const fitAllCars = () => {
    const maplibregl = (window as any).maplibregl;
    const map = mapRef.current;
    if (!maplibregl || !map) return;
    const bounds = new maplibregl.LngLatBounds();
    let count = 0;
    drivers.forEach((d) => {
      if (d.latitude != null && d.longitude != null) {
        bounds.extend([Number(d.longitude), Number(d.latitude)]);
        count++;
      }
    });
    if (lastRoadCoordsRef.current.length > 1) {
      lastRoadCoordsRef.current.forEach((pt) => bounds.extend(pt));
      count++;
    }
    if (count > 0) {
      map.fitBounds(bounds, { padding: 54, maxZoom: 15, duration: 600 });
    }
  };

  const driverCountWithGps = useMemo(
    () => drivers.filter((d) => d.latitude != null && d.longitude != null).length,
    [drivers]
  );

  // Sync driver markers, passenger stops & optimized Ola Maps road route
  useEffect(() => {
    const maplibregl = (window as any).maplibregl;
    const map = mapRef.current;
    if (!maplibregl || !map) return;

    let cancelled = false;

    const activeIds = new Set<string>();
    drivers.forEach((d) => {
      if (d.latitude == null || d.longitude == null) return;
      activeIds.add(d.id);
      const isBusy = d.rideStatus === 'RIDE_STARTED';
      const isFailed = String(d.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE';
      const isOffline = d.internetConnected === false;
      const totalSeats = Number(d.totalSeats || 4);
      const occLen = Array.isArray(d.occupiedSeats) ? d.occupiedSeats.length : d.filledSeats;
      const stMeta = getCarStatusMeta({
        isFailed,
        isBusy,
        freeSeats: occLen != null ? Math.max(0, totalSeats - occLen) : undefined,
        isOffline,
        hasGps: true,
      });
      const waqt = formatWaqtCode(d.vehicleRegistration, 'CAB');
      const isSelected = d.id === selectedDriverId;
      const latNum = Number(d.latitude);
      const lngNum = Number(d.longitude);
      const prevPos = prevPositionsRef.current[d.id];
      if (prevPos) {
        const b = computeBearingDeg(prevPos[0], prevPos[1], latNum, lngNum);
        if (b !== null) headingsRef.current[d.id] = b;
      }
      prevPositionsRef.current[d.id] = [latNum, lngNum];
      const headingDeg = headingsRef.current[d.id] ?? 0;

      const label = `<div style="font-size:12px;line-height:1.45"><b>${waqt} · ${d.fullName}</b><br/><span style="color:${stMeta.color};font-weight:700">${stMeta.label}</span> · ${d.vehicleRegistration || ''} (${
        d.carType || 'Sedan'
      })<br/>Updated: ${d.capturedAt ? new Date(d.capturedAt).toLocaleTimeString() : 'Live'}</div>`;
      const haloHtml = isSelected
        ? `<span style="position:absolute;inset:-4px;border-radius:999px;border:2.5px solid ${stMeta.color};background:${stMeta.color}22;pointer-events:none;"></span>`
        : '';
      const carSvg = getTopDownCarSvgHtml(d.carType || 'Sedan', stMeta.color, isSelected ? 46 : 40, headingDeg);
      const markerHtml = `<div style="position:relative;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;">${haloHtml}<div style="position:relative;z-index:1;display:flex;align-items:center;justify-content:center;transition:transform 0.16s ease;${isSelected ? 'transform:scale(1.08);' : ''}">${carSvg}</div><div data-waqt="1" style="position:absolute;bottom:calc(100% + 4px);left:50%;transform:translateX(-50%) translateY(4px);padding:2px 7px;border-radius:6px;background:${stMeta.color};color:#fff;font-family:monospace;font-size:10.5px;font-weight:800;white-space:nowrap;border:1.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.28);opacity:0;pointer-events:none;transition:opacity 0.14s ease,transform 0.14s ease;z-index:60;">${waqt} · ${d.carType || 'Sedan'}</div></div>`;
      const attachHover = (container: HTMLElement | null) => {
        if (!container || container.dataset.hoverBound === '1') return;
        container.dataset.hoverBound = '1';
        container.addEventListener('mouseenter', () => {
          const t = container.querySelector('[data-waqt]') as HTMLElement | null;
          if (t) {
            t.style.opacity = '1';
            t.style.transform = 'translateX(-50%) translateY(0)';
          }
        });
        container.addEventListener('mouseleave', () => {
          const t = container.querySelector('[data-waqt]') as HTMLElement | null;
          if (t) {
            t.style.opacity = '0';
            t.style.transform = 'translateX(-50%) translateY(4px)';
          }
        });
      };
      if (markersRef.current[d.id]) {
        markersRef.current[d.id].setLngLat([Number(d.longitude), Number(d.latitude)]);
        markersRef.current[d.id].getPopup()?.setHTML(label);
        const curEl = markersRef.current[d.id].getElement?.() as HTMLElement | null;
        if (curEl && curEl.innerHTML !== markerHtml) curEl.innerHTML = markerHtml;
        attachHover(curEl);
      } else {
        const el = document.createElement('div');
        el.innerHTML = markerHtml;
        attachHover(el);
        const popup = new maplibregl.Popup({ offset: 20 }).setHTML(label);
        markersRef.current[d.id] = new maplibregl.Marker({ element: el })
          .setLngLat([Number(d.longitude), Number(d.latitude)])
          .setPopup(popup)
          .addTo(map);
      }
    });

    Object.keys(markersRef.current).forEach((id) => {
      if (!activeIds.has(id)) {
        markersRef.current[id]?.remove?.();
        delete markersRef.current[id];
      }
    });

    stopMarkersRef.current.forEach((m) => m?.remove?.());
    stopMarkersRef.current = [];

    const drawStopsAndRoadRoute = async () => {
      const tok = getAuthToken();
      const sel = drivers.find((d) => d.id === selectedDriverId);

      // Resolve stops (prefer exact coords, else local table, else pan-India Ola/Nominatim search)
      const resolvedStops: Array<{ st: FleetPassengerStop; coords: [number, number] }> = [];
      for (const st of stops) {
        let coords = resolveStopCoordsLocal(st);
        if (!coords && st.label && tok) {
          try {
            const resp = await fetch(`/api/places/search?q=${encodeURIComponent(st.label)}`, {
              headers: { Authorization: `Bearer ${tok}` },
            });
            if (resp.ok) {
              const payload = await resp.json();
              const first = (payload?.data || [])[0];
              const fLat = first?.lat ?? first?.latitude;
              const fLng = first?.lng ?? first?.longitude;
              if (fLat != null && fLng != null) coords = [Number(fLat), Number(fLng)];
            }
          } catch {
            // ignore
          }
        }
        if (coords) resolvedStops.push({ st, coords });
      }
      if (cancelled) return;

      // Optimize stop visit sequence respecting Pickup -> Drop precedence for each passenger
      const driverStart: [number, number] | null =
        sel && sel.latitude != null && sel.longitude != null
          ? [Number(sel.latitude), Number(sel.longitude)]
          : null;
      const orderedStops = optimizeStopOrder(resolvedStops, driverStart);

      const rawWaypoints: Array<{ lat: number; lng: number }> = [];
      const markerBoundsPts: [number, number][] = [];
      const coordUsage: Record<string, number> = {};
      const seqLabels: string[] = [];

      if (driverStart) {
        rawWaypoints.push({ lat: driverStart[0], lng: driverStart[1] });
        markerBoundsPts.push([driverStart[1], driverStart[0]]);
        coordUsage[`${driverStart[0].toFixed(3)},${driverStart[1].toFixed(3)}`] = 1;
        seqLabels.push(formatWaqtCode(sel?.vehicleRegistration, 'CAB'));
      }

      let pickupIdx = 0;
      let dropIdx = 0;
      orderedStops.forEach(({ st, coords }) => {
        const [baseLat, baseLng] = coords;
        rawWaypoints.push({ lat: baseLat, lng: baseLng });

        const bucket = `${baseLat.toFixed(3)},${baseLng.toFixed(3)}`;
        const seen = coordUsage[bucket] || 0;
        coordUsage[bucket] = seen + 1;
        const angle = seen * 2.2;
        const offset = seen === 0 ? 0 : 0.00045 * Math.ceil(seen / 2);
        const pinLat = baseLat + Math.cos(angle) * offset;
        const pinLng = baseLng + Math.sin(angle) * offset;
        markerBoundsPts.push([pinLng, pinLat]);

        const isPickup = st.kind === 'PICKUP';
        const badgeTxt = st.badgeText || (isPickup ? `P${++pickupIdx}` : `D${++dropIdx}`);
        seqLabels.push(badgeTxt);
        const bg = isPickup ? '#10b981' : '#ef4444';
        const el = document.createElement('div');
        el.innerHTML = `<div style="background:${bg};color:#fff;min-width:28px;height:28px;padding:0 6px;border-radius:999px;border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:800;box-shadow:0 3px 9px rgba(15,23,42,0.35);cursor:pointer">${badgeTxt}</div>`;
        const seatStr = st.seats && st.seats.length > 0 ? ` • Seat ${st.seats.join(', ')}` : '';
        const popupHtml = `<div style="font-size:12px;line-height:1.4"><b>${isPickup ? 'Pickup' : 'Drop'} (${badgeTxt})</b><br/>${
          st.customerName
        }${seatStr}<br/><span style="color:#475569">${st.label}</span></div>`;
        const m = new maplibregl.Marker({ element: el })
          .setLngLat([pinLng, pinLat])
          .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(popupHtml))
          .addTo(map);
        stopMarkersRef.current.push(m);
      });

      const waypoints = dedupeRouteWaypoints(rawWaypoints);
      if (waypoints.length >= 2) {
        const routeKey = waypoints.map((w) => `${w.lat.toFixed(4)},${w.lng.toFixed(4)}`).join('|');
        if (routeKey === lastRouteKeyRef.current && lastRoadCoordsRef.current.length > 1) {
          syncRouteLine(map, lastRoadCoordsRef.current);
          setRouteSummary((prev) => (prev ? { ...prev, sequence: seqLabels } : prev));
          return;
        }
        let roadLngLats: [number, number][] = [];
        if (tok) {
          try {
            const resp = await fetch('/api/places/route', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${tok}`,
              },
              body: JSON.stringify({ points: waypoints }),
            });
            if (resp.ok) {
              const payload = await resp.json();
              const d = payload?.data;
              if (Array.isArray(d?.coordinates) && d.coordinates.length > 1 && !cancelled) {
                roadLngLats = d.coordinates.map((c: [number, number]) => [Number(c[1]), Number(c[0])] as [number, number]);
                setRouteSummary({
                  totalKm: Number(d.totalKm || 0),
                  totalMin: Math.max(1, Number(d.totalMin || 1)),
                  provider: String(d.provider || 'ola'),
                  sequence: seqLabels,
                });
              }
            }
          } catch {
            // ignore
          }
        }
        if (cancelled) return;

        if (roadLngLats.length > 1) {
          lastRouteKeyRef.current = routeKey;
          lastRoadCoordsRef.current = roadLngLats;
          syncRouteLine(map, roadLngLats);
          const bounds = new maplibregl.LngLatBounds();
          roadLngLats.forEach((pt) => bounds.extend(pt));
          markerBoundsPts.forEach((pt) => bounds.extend(pt));
          map.fitBounds(bounds, { padding: 54, maxZoom: 15, duration: 500 });
        } else {
          lastRoadCoordsRef.current = [];
          syncRouteLine(map, []);
          setRouteSummary(null);
          if (markerBoundsPts.length >= 2 && routeKey !== lastRouteKeyRef.current) {
            lastRouteKeyRef.current = routeKey;
            const bounds = new maplibregl.LngLatBounds();
            markerBoundsPts.forEach((pt) => bounds.extend(pt));
            map.fitBounds(bounds, { padding: 54, maxZoom: 15, duration: 500 });
          }
        }
      } else {
        lastRouteKeyRef.current = '';
        lastRoadCoordsRef.current = [];
        syncRouteLine(map, []);
        setRouteSummary(null);
        if (sel && sel.latitude != null && sel.longitude != null) {
          map.flyTo({ center: [Number(sel.longitude), Number(sel.latitude)], zoom: 15, duration: 500 });
          const mk = markersRef.current[sel.id];
          if (mk && !mk.getPopup()?.isOpen?.()) mk.togglePopup();
        }
      }
    };

    drawStopsAndRoadRoute();
    return () => {
      cancelled = true;
    };
  }, [drivers, selectedDriverId, stops]);

  const wrapperStyle: React.CSSProperties = isFullscreen
    ? {
        position: 'fixed',
        inset: 0,
        zIndex: 2200,
        width: '100vw',
        height: '100vh',
        borderRadius: 0,
        border: 'none',
        background: '#e2e8f0',
        overflow: 'hidden',
      }
    : {
        position: 'relative',
        width: '100%',
        height: 460,
        borderRadius: 16,
        overflow: 'hidden',
        border: '1px solid #e2e8f0',
        background: '#e2e8f0',
      };

  const controlBtnStyle: React.CSSProperties = {
    height: 32,
    padding: '0 10px',
    borderRadius: 10,
    border: '1px solid rgba(148,163,184,0.45)',
    background: 'rgba(255,255,255,0.96)',
    color: '#0f172a',
    fontSize: 11.5,
    fontWeight: 800,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    cursor: 'pointer',
    boxShadow: '0 4px 12px rgba(15,23,42,0.16)',
    whiteSpace: 'nowrap',
  };

  return (
    <>
      <div style={wrapperStyle}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        {/* Top Bar: Pan-India Place Search */}
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 52,
            right: isFullscreen ? 260 : 210,
            maxWidth: 420,
            zIndex: 30,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              height: 34,
              padding: '0 10px',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.97)',
              border: '1px solid rgba(148,163,184,0.5)',
              boxShadow: '0 4px 14px rgba(15,23,42,0.16)',
            }}
          >
            {placeBusy ? <Loader2 size={14} color="#2563eb" className="fp-spin" /> : <Search size={14} color="#475569" />}
            <input
              type="text"
              value={placeQuery}
              onFocus={() => placeResults.length > 0 && setPlaceOpen(true)}
              onChange={(e) => setPlaceQuery(e.target.value)}
              placeholder="Search any place or PIN code in India..."
              style={{
                flex: 1,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: 12,
                fontWeight: 600,
                color: '#0f172a',
                minWidth: 0,
              }}
            />
            {(placeQuery || pinnedPlace) && (
              <button
                type="button"
                onClick={clearSearchedPlace}
                aria-label="Clear place search"
                style={{ border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer', display: 'inline-flex', padding: 2 }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {placeOpen && placeResults.length > 0 && (
            <div
              style={{
                marginTop: 5,
                maxHeight: 260,
                overflowY: 'auto',
                borderRadius: 12,
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                boxShadow: '0 14px 32px rgba(15,23,42,0.22)',
              }}
            >
              {placeResults.map((item) => (
                <button
                  key={item.placeId}
                  type="button"
                  onClick={() => selectSearchedPlace(item)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    border: 'none',
                    borderBottom: '1px solid #f1f5f9',
                    background: '#fff',
                    padding: '8px 11px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                  }}
                >
                  <MapPin size={14} color="#7c3aed" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>
                      {item.displayName}
                    </div>
                    <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 1 }}>
                      {item.category ? `${item.category} · ` : ''}
                      {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                      {item.distanceKm != null ? ` · ${item.distanceKm} km` : ''}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top-Right Controls: Fit All, Info Legend, Full Map Toggle, Ola Badge */}
        <div
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            zIndex: 30,
          }}
        >
          {driverCountWithGps > 0 && (
            <button type="button" onClick={fitAllCars} style={controlBtnStyle} title="Fit all cars & route">
              <Crosshair size={13} />
              <span>Fit</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLegend(true)}
            style={{ ...controlBtnStyle, padding: '0 8px' }}
            title="Car status colors & legend"
            aria-label="Open status legend"
          >
            <Info size={14} />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            style={{
              ...controlBtnStyle,
              background: isFullscreen ? '#0f172a' : 'rgba(255,255,255,0.96)',
              color: isFullscreen ? '#ffffff' : '#0f172a',
              borderColor: isFullscreen ? '#0f172a' : 'rgba(148,163,184,0.45)',
            }}
            title={isFullscreen ? 'Exit Full Map (Esc)' : 'Open Full Map View'}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{isFullscreen ? 'Exit Full' : 'Full Map'}</span>
          </button>
        </div>

        {/* Subtle Ola Maps attribution pill */}
        <div
          style={{
            position: 'absolute',
            right: 10,
            bottom: 30,
            background: 'rgba(15,23,42,0.82)',
            color: '#fff',
            fontSize: 10,
            fontWeight: 700,
            padding: '3px 9px',
            borderRadius: 999,
            pointerEvents: 'none',
            letterSpacing: 0.3,
          }}
        >
          Ola Maps · India
        </div>

        {/* Bottom-Left Optimized Route Summary & Sequence Bar */}
        {routeSummary && (
          <div
            style={{
              position: 'absolute',
              left: 10,
              bottom: 10,
              maxWidth: 'calc(100% - 120px)',
              background: 'rgba(15,23,42,0.92)',
              color: '#fff',
              fontSize: 11.5,
              fontWeight: 700,
              padding: '7px 12px',
              borderRadius: 11,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              boxShadow: '0 6px 18px rgba(0,0,0,0.32)',
            }}
          >
            <span style={{ color: '#34D399' }}>● Optimized Route</span>
            <span>{routeSummary.totalKm} km</span>
            <span>·</span>
            <span>~{routeSummary.totalMin} min</span>
            {routeSummary.sequence.length >= 2 && (
              <>
                <span style={{ opacity: 0.4 }}>|</span>
                <span style={{ color: '#93C5FD', fontFamily: 'monospace', fontSize: 11 }}>
                  {routeSummary.sequence.join(' → ')}
                </span>
              </>
            )}
          </div>
        )}

        {/* Full-Screen Driver Switcher Rail */}
        {isFullscreen && onSelectDriver && drivers.length > 0 && (
          <div
            style={{
              position: 'absolute',
              left: 12,
              bottom: routeSummary ? 58 : 14,
              maxWidth: 'calc(100vw - 140px)',
              display: 'flex',
              gap: 6,
              overflowX: 'auto',
              padding: '4px 2px',
              zIndex: 25,
            }}
          >
            {drivers
              .filter((d) => d.latitude != null && d.longitude != null)
              .map((d) => {
                const isSel = d.id === selectedDriverId;
                const occLen = Array.isArray(d.occupiedSeats) ? d.occupiedSeats.length : d.filledSeats;
                const stMeta = getCarStatusMeta({
                  isFailed: String(d.availabilityStatus || '').toUpperCase() === 'UNAVAILABLE',
                  isBusy: d.rideStatus === 'RIDE_STARTED',
                  freeSeats: occLen != null ? Math.max(0, Number(d.totalSeats || 4) - occLen) : undefined,
                  isOffline: d.internetConnected === false,
                  hasGps: true,
                });
                const waqt = formatWaqtCode(d.vehicleRegistration, 'CAB');
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onSelectDriver(d.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      borderRadius: 999,
                      border: isSel ? `2px solid ${stMeta.color}` : '1px solid rgba(148,163,184,0.45)',
                      background: isSel ? '#0f172a' : 'rgba(255,255,255,0.96)',
                      color: isSel ? '#fff' : '#0f172a',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 4px 12px rgba(15,23,42,0.16)',
                    }}
                  >
                    <TopDownCarSvg carType={d.carType || 'Sedan'} color={stMeta.color} size={18} />
                    <span style={{ fontFamily: 'monospace' }}>{waqt}</span>
                    <span style={{ fontWeight: 600, opacity: 0.85 }}>{d.fullName.split(' ')[0]}</span>
                  </button>
                );
              })}
          </div>
        )}
      </div>

      <RidesStatusLegendModal open={showLegend} onClose={() => setShowLegend(false)} />
    </>
  );
};
