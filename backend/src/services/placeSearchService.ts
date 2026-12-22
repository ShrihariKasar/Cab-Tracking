export interface PlaceSuggestion {
  placeId: string;
  displayName: string;
  category?: string;
  latitude: number;
  longitude: number;
  distanceKm?: number;
}

const MAHARASHTRA_BBOX = '72.6,15.6,80.9,22.1'; // minLon,minLat,maxLon,maxLat
const PUNE_DEFAULT = { latitude: 18.5204, longitude: 73.8567 };
const cache = new Map<string, { ts: number; items: PlaceSuggestion[] }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function haversineKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h = s1 * s1 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function escapeOverpassRegex(q: string): string {
  return q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/"/g, '\\"');
}

function formatTagsLabel(tags: Record<string, string> = {}): string {
  const parts = [
    tags.name,
    tags['addr:housename'] && tags['addr:housename'] !== tags.name ? tags['addr:housename'] : '',
    [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:locality'] || tags['addr:village'],
    tags['addr:city'] || tags['addr:district'] || 'Maharashtra',
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).join(', ');
}

export async function searchMaharashtraPlaces(
  query: string,
  near?: { latitude: number; longitude: number }
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const origin = near || PUNE_DEFAULT;
  const cacheKey = `${trimmed.toLowerCase()}|${origin.latitude.toFixed(2)},${origin.longitude.toFixed(2)}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);

  const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=12&lat=${origin.latitude}&lon=${origin.longitude}&location_bias_scale=0.6&bbox=${MAHARASHTRA_BBOX}`;
  const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&addressdetails=1&extratags=1&dedupe=0&limit=12&viewbox=72.6,22.1,80.9,15.6&bounded=0&q=${encodeURIComponent(trimmed)}`;

  const safeRegex = escapeOverpassRegex(trimmed);
  const overpassQuery = `[out:json][timeout:4];(nwr["name"~"${safeRegex}",i](around:65000,${origin.latitude},${origin.longitude}););out center 15;`;
  const overpassUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;

  const [photonRes, nomRes, overRes] = await Promise.allSettled([
    fetch(photonUrl, { headers: { 'User-Agent': 'FleetPulseCabApp/1.0' }, signal: controller.signal }).then((r) =>
      r.ok ? r.json() : null
    ),
    fetch(nominatimUrl, { headers: { 'User-Agent': 'FleetPulseCabApp/1.0' }, signal: controller.signal }).then((r) =>
      r.ok ? r.json() : null
    ),
    trimmed.length >= 3
      ? fetch(overpassUrl, { headers: { 'User-Agent': 'FleetPulseCabApp/1.0' }, signal: controller.signal }).then((r) =>
          r.ok ? r.json() : null
        )
      : Promise.resolve(null),
  ]);
  clearTimeout(timer);

  interface Scored extends PlaceSuggestion {
    score: number;
  }
  const candidates: Scored[] = [];
  const seen = new Set<string>();
  const qLower = trimmed.toLowerCase();

  const addCandidate = (
    placeId: string,
    label: string,
    lat: number,
    lon: number,
    category?: string,
    isBroad = false
  ) => {
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (seen.has(key)) return;
    seen.add(key);

    const dist = haversineKm(origin, { latitude: lat, longitude: lon });
    const lLower = label.toLowerCase();
    const first = lLower.split(',')[0]?.trim() || '';

    let score = 0;
    if (first === qLower) score += 130;
    else if (first.startsWith(qLower)) score += 90;
    else if (lLower.includes(qLower)) score += 40;
    if (isBroad) score -= 45;
    score -= Math.min(dist, 600) * 0.25;

    candidates.push({
      placeId,
      displayName: label,
      category,
      latitude: lat,
      longitude: lon,
      distanceKm: Math.round(dist * 10) / 10,
      score,
    });
  };

  if (overRes.status === 'fulfilled' && Array.isArray(overRes.value?.elements)) {
    for (const el of overRes.value.elements as Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (lat == null || lon == null || !el.tags?.name) continue;
      const cat =
        el.tags.building ||
        el.tags.residential ||
        el.tags.landuse ||
        el.tags.highway ||
        el.tags.office ||
        el.tags.shop ||
        el.tags.amenity;
      addCandidate(`osm-${el.type}-${el.id}`, formatTagsLabel(el.tags), lat, lon, cat, false);
    }
  }

  if (photonRes.status === 'fulfilled' && Array.isArray(photonRes.value?.features)) {
    for (const f of photonRes.value.features as Array<{
      properties?: Record<string, string>;
      geometry?: { coordinates?: [number, number] };
    }>) {
      const c = f.geometry?.coordinates;
      const p = f.properties;
      if (!c || c.length < 2 || !p) continue;
      const label = [
        p.name,
        [p.housenumber, p.street].filter(Boolean).join(' '),
        p.suburb || p.locality || p.village || p.town,
        p.city || p.county,
        p.state,
      ]
        .map((s) => (s || '').trim())
        .filter(Boolean);
      const uniqueLabel = Array.from(new Set(label)).join(', ');
      const broad = p.osm_key === 'boundary' || p.type === 'administrative' || p.type === 'state';
      addCandidate(`ph-${p.osm_id || c[1]}`, uniqueLabel, c[1], c[0], p.osm_value || p.osm_key, broad);
    }
  }

  if (nomRes.status === 'fulfilled' && Array.isArray(nomRes.value)) {
    for (const n of nomRes.value as Array<{
      place_id: number | string;
      display_name: string;
      lat: string;
      lon: string;
      class?: string;
      type?: string;
    }>) {
      const broad = n.class === 'boundary' || n.type === 'administrative' || n.type === 'state';
      addCandidate(
        `nom-${n.place_id}`,
        n.display_name,
        parseFloat(n.lat),
        parseFloat(n.lon),
        n.type || n.class,
        broad
      );
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const result = candidates.slice(0, 15).map(({ score: _s, ...rest }) => rest);
  cache.set(cacheKey, { ts: Date.now(), items: result });
  return result;
}
