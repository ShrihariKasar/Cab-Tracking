import React from 'react';

export type VehicleModelKey = 'bus' | 'mpv' | 'suv' | 'hatchback' | 'sedan';

export function normalizeVehicleModel(carType?: string | null): VehicleModelKey {
  const ct = (carType || 'Sedan').toLowerCase().trim();
  if (ct.includes('bus') || ct.includes('shuttle') || ct.includes('tempo') || ct.includes('traveller') || ct.includes('coach')) {
    return 'bus';
  }
  if (
    ct.includes('7') ||
    ct.includes('mpv') ||
    ct.includes('muv') ||
    ct.includes('innova') ||
    ct.includes('ertiga') ||
    ct.includes('xl6') ||
    ct.includes('marazzo') ||
    ct.includes('van')
  ) {
    return 'mpv';
  }
  if (ct.includes('suv') || ct.includes('xuv') || ct.includes('creta') || ct.includes('scorpio') || ct.includes('safari') || ct.includes('nexon')) {
    return 'suv';
  }
  if (
    ct.includes('hatch') ||
    ct.includes('swift') ||
    ct.includes('wagon') ||
    ct.includes('alto') ||
    ct.includes('baleno') ||
    ct.includes('i20') ||
    ct.includes('i10') ||
    ct.includes('tiago') ||
    ct.includes('mini')
  ) {
    return 'hatchback';
  }
  return 'sedan';
}

export function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number | null {
  const dLat = lat2 - lat1;
  const dLng = lng2 - lng1;
  if (Math.hypot(dLat, dLng) < 0.00003) return null; // ignore < ~3m GPS jitter
  const toRad = (d: number) => (d * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const lam = toRad(lng2 - lng1);
  const y = Math.sin(lam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(lam);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function safeColor(color?: string | null): string {
  const c = (color || '').trim();
  if (/^#[0-9A-Fa-f]{3,8}$/.test(c)) return c;
  return '#059669';
}

function buildTopDownSvgMarkup(model: VehicleModelKey, fill: string, w: number, h: number): string {
  const dropShadow = `style="display:block;overflow:visible;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.42))"`;

  if (model === 'bus') {
    return `<svg width="${w}" height="${h}" viewBox="0 0 36 64" fill="none" xmlns="http://www.w3.org/2000/svg" ${dropShadow}>
      <!-- Side mirrors -->
      <rect x="1.5" y="10" width="3.5" height="6" rx="1.5" fill="${fill}" stroke="#FFFFFF" stroke-width="1.2"/>
      <rect x="31" y="10" width="3.5" height="6" rx="1.5" fill="${fill}" stroke="#FFFFFF" stroke-width="1.2"/>
      <!-- Bus coach body -->
      <rect x="4.5" y="2.5" width="27" height="59" rx="6" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
      <!-- Front curved windshield -->
      <path d="M7.5 11.5C7.5 8 10 6.5 18 6.5C26 6.5 28.5 8 28.5 11.5L27.5 15.5C24.5 14.3 11.5 14.3 8.5 15.5L7.5 11.5Z" fill="#0F172A"/>
      <path d="M10.5 8.8L16.5 8.8L14 13.4L9.2 13.4Z" fill="#FFFFFF" fill-opacity="0.18"/>
      <!-- Roof surface + AC pods -->
      <rect x="7.5" y="17" width="21" height="39" rx="3" fill="#FFFFFF" fill-opacity="0.14"/>
      <rect x="11.5" y="20" width="13" height="10" rx="2.5" fill="#0F172A" fill-opacity="0.26" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="0.9"/>
      <line x1="14" y1="23.5" x2="22" y2="23.5" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="0.8"/>
      <line x1="14" y1="26.5" x2="22" y2="26.5" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="0.8"/>
      <rect x="12" y="34" width="12" height="8" rx="2" fill="#0F172A" fill-opacity="0.22" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="0.8"/>
      <rect x="12" y="45.5" width="12" height="7" rx="2" fill="#0F172A" fill-opacity="0.2" stroke="#FFFFFF" stroke-opacity="0.4" stroke-width="0.8"/>
      <!-- Rear glass -->
      <rect x="8.5" y="56.5" width="19" height="2.8" rx="1.2" fill="#0F172A"/>
      <!-- Headlights & tail lights -->
      <rect x="7" y="3.2" width="5.5" height="2" rx="1" fill="#FEF9C3"/>
      <rect x="23.5" y="3.2" width="5.5" height="2" rx="1" fill="#FEF9C3"/>
      <rect x="7" y="59.4" width="5.5" height="1.8" rx="0.9" fill="#FCA5A5"/>
      <rect x="23.5" y="59.4" width="5.5" height="1.8" rx="0.9" fill="#FCA5A5"/>
    </svg>`;
  }

  if (model === 'mpv') {
    // 7-Seater / Innova / Ertiga — longer 3-row body with panoramic roof rails
    return `<svg width="${w}" height="${h}" viewBox="0 0 36 62" fill="none" xmlns="http://www.w3.org/2000/svg" ${dropShadow}>
      <!-- Tires hint -->
      <rect x="3" y="12" width="3" height="8" rx="1.3" fill="#0F172A"/>
      <rect x="30" y="12" width="3" height="8" rx="1.3" fill="#0F172A"/>
      <rect x="3" y="43" width="3" height="8" rx="1.3" fill="#0F172A"/>
      <rect x="30" y="43" width="3" height="8" rx="1.3" fill="#0F172A"/>
      <!-- Side mirrors -->
      <ellipse cx="3.3" cy="20.5" rx="2.4" ry="1.5" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
      <ellipse cx="32.7" cy="20.5" rx="2.4" ry="1.5" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
      <!-- Long MPV body -->
      <path d="M8.5 5C10.2 3 13.5 2.4 18 2.4C22.5 2.4 25.8 3 27.5 5C29.4 7.3 30.8 11.2 30.8 17V50C30.8 55 29.2 58.6 26.8 59.3C24 60 12 60 9.2 59.3C6.8 58.6 5.2 55 5.2 50V17C5.2 11.2 6.6 7.3 8.5 5Z" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
      <!-- Hood crease -->
      <line x1="12" y1="7.5" x2="11" y2="14.5" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="1"/>
      <line x1="24" y1="7.5" x2="25" y2="14.5" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="1"/>
      <!-- Front windshield -->
      <path d="M8.5 17.8C9.8 15 13 14.3 18 14.3C23 14.3 26.2 15 27.5 17.8L26.2 22.8C22.8 21.8 13.2 21.8 9.8 22.8L8.5 17.8Z" fill="#0F172A"/>
      <path d="M11.5 16L16.8 16L14.5 21.3L10.3 21.3Z" fill="#FFFFFF" fill-opacity="0.22"/>
      <!-- Long 3-row roof + side glass hint -->
      <rect x="9.6" y="23.8" width="16.8" height="27.2" rx="3" fill="#0F172A" fill-opacity="0.16"/>
      <line x1="11.2" y1="25" x2="11.2" y2="50" stroke="#FFFFFF" stroke-opacity="0.58" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="24.8" y1="25" x2="24.8" y2="50" stroke="#FFFFFF" stroke-opacity="0.58" stroke-width="1.1" stroke-linecap="round"/>
      <!-- Side windows -->
      <rect x="7.4" y="24.5" width="1.6" height="8" rx="0.7" fill="#0F172A"/>
      <rect x="27" y="24.5" width="1.6" height="8" rx="0.7" fill="#0F172A"/>
      <rect x="7.4" y="34" width="1.6" height="7.5" rx="0.7" fill="#0F172A"/>
      <rect x="27" y="34" width="1.6" height="7.5" rx="0.7" fill="#0F172A"/>
      <rect x="7.4" y="43" width="1.6" height="6.5" rx="0.7" fill="#0F172A"/>
      <rect x="27" y="43" width="1.6" height="6.5" rx="0.7" fill="#0F172A"/>
      <!-- Rear glass + subtle spoiler -->
      <path d="M9.6 52H26.4L27.4 55.8C24.2 56.8 11.8 56.8 8.6 55.8L9.6 52Z" fill="#0F172A"/>
      <rect x="9.5" y="50.4" width="17" height="1.6" rx="0.8" fill="#FFFFFF" fill-opacity="0.4"/>
      <!-- Headlights & tail lights -->
      <path d="M8.5 5.4L13 4.2L12.3 6.2L8.1 7.2Z" fill="#FEF9C3"/>
      <path d="M27.5 5.4L23 4.2L23.7 6.2L27.9 7.2Z" fill="#FEF9C3"/>
      <rect x="8.2" y="57.4" width="5.2" height="1.7" rx="0.8" fill="#FCA5A5"/>
      <rect x="22.6" y="57.4" width="5.2" height="1.7" rx="0.8" fill="#FCA5A5"/>
    </svg>`;
  }

  if (model === 'suv') {
    // Muscular boxy SUV with strong roof rails
    return `<svg width="${w}" height="${h}" viewBox="0 0 36 58" fill="none" xmlns="http://www.w3.org/2000/svg" ${dropShadow}>
      <!-- Tires hint -->
      <rect x="2.6" y="10.5" width="3.2" height="8.5" rx="1.4" fill="#0F172A"/>
      <rect x="30.2" y="10.5" width="3.2" height="8.5" rx="1.4" fill="#0F172A"/>
      <rect x="2.6" y="39" width="3.2" height="8.5" rx="1.4" fill="#0F172A"/>
      <rect x="30.2" y="39" width="3.2" height="8.5" rx="1.4" fill="#0F172A"/>
      <!-- Side mirrors -->
      <ellipse cx="3.2" cy="19.5" rx="2.5" ry="1.6" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
      <ellipse cx="32.8" cy="19.5" rx="2.5" ry="1.6" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
      <!-- SUV wide muscular body -->
      <path d="M8.5 4.8C10.5 3.1 13.5 2.5 18 2.5C22.5 2.5 25.5 3.1 27.5 4.8C29.8 6.8 31 10 31 15V47.5C31 52.5 29.2 55 26.2 55.4H9.8C6.8 55 5 52.5 5 47.5V15C5 10 6.2 6.8 8.5 4.8Z" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
      <!-- Sculpted hood lines -->
      <line x1="11.5" y1="6.8" x2="10.8" y2="14" stroke="#FFFFFF" stroke-opacity="0.34" stroke-width="1.1"/>
      <line x1="24.5" y1="6.8" x2="25.2" y2="14" stroke="#FFFFFF" stroke-opacity="0.34" stroke-width="1.1"/>
      <!-- Windshield -->
      <path d="M8.4 17C9.8 14.4 13 13.8 18 13.8C23 13.8 26.2 14.4 27.6 17L26.2 22.4C22.8 21.5 13.2 21.5 9.8 22.4L8.4 17Z" fill="#0F172A"/>
      <path d="M11.3 15.3L16.5 15.3L14.2 20.8L10.2 20.8Z" fill="#FFFFFF" fill-opacity="0.22"/>
      <!-- Roof & rails -->
      <rect x="9.8" y="23.4" width="16.4" height="22.8" rx="3" fill="#0F172A" fill-opacity="0.16"/>
      <line x1="11.6" y1="25" x2="11.6" y2="44.8" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="1.35" stroke-linecap="round"/>
      <line x1="24.4" y1="25" x2="24.4" y2="44.8" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="1.35" stroke-linecap="round"/>
      <!-- Side windows -->
      <rect x="7.2" y="24.5" width="1.7" height="9" rx="0.7" fill="#0F172A"/>
      <rect x="27.1" y="24.5" width="1.7" height="9" rx="0.7" fill="#0F172A"/>
      <rect x="7.2" y="35.2" width="1.7" height="8.5" rx="0.7" fill="#0F172A"/>
      <rect x="27.1" y="35.2" width="1.7" height="8.5" rx="0.7" fill="#0F172A"/>
      <!-- Rear hatch glass -->
      <path d="M9.6 47.2H26.4L27.2 51.4C24.2 52.3 11.8 52.3 8.8 51.4L9.6 47.2Z" fill="#0F172A"/>
      <!-- Headlights & tail lights -->
      <path d="M8.4 5.2L13.2 4L12.5 6.1L8 7.1Z" fill="#FEF9C3"/>
      <path d="M27.6 5.2L22.8 4L23.5 6.1L28 7.1Z" fill="#FEF9C3"/>
      <rect x="8" y="53.1" width="5.5" height="1.7" rx="0.8" fill="#FCA5A5"/>
      <rect x="22.5" y="53.1" width="5.5" height="1.7" rx="0.8" fill="#FCA5A5"/>
    </svg>`;
  }

  if (model === 'hatchback') {
    // Compact rounded hatchback with stubby tail
    return `<svg width="${w}" height="${h}" viewBox="0 0 34 50" fill="none" xmlns="http://www.w3.org/2000/svg" ${dropShadow}>
      <!-- Tires hint -->
      <rect x="3.5" y="10" width="2.6" height="7" rx="1.2" fill="#0F172A"/>
      <rect x="27.9" y="10" width="2.6" height="7" rx="1.2" fill="#0F172A"/>
      <rect x="3.5" y="33.5" width="2.6" height="7" rx="1.2" fill="#0F172A"/>
      <rect x="27.9" y="33.5" width="2.6" height="7" rx="1.2" fill="#0F172A"/>
      <!-- Side mirrors -->
      <ellipse cx="4" cy="17.5" rx="2.2" ry="1.4" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
      <ellipse cx="30" cy="17.5" rx="2.2" ry="1.4" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
      <!-- Compact rounded body -->
      <path d="M8.8 5.2C10.8 3.2 13.8 2.6 17 2.6C20.2 2.6 23.2 3.2 25.2 5.2C27.2 7.2 28.4 10.6 28.4 15.2V38.2C28.4 43.2 26 47 22.5 47.4H11.5C8 47 5.6 43.2 5.6 38.2V15.2C5.6 10.6 6.8 7.2 8.8 5.2Z" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
      <!-- Windshield -->
      <path d="M8.8 15.6C10.2 12.8 13.2 12.2 17 12.2C20.8 12.2 23.8 12.8 25.2 15.6L23.8 20.6C20.8 19.8 13.2 19.8 10.2 20.6L8.8 15.6Z" fill="#0F172A"/>
      <path d="M11.6 13.8L16.2 13.8L14.2 19L10.4 19Z" fill="#FFFFFF" fill-opacity="0.22"/>
      <!-- Compact roof -->
      <rect x="10.2" y="21.6" width="13.6" height="16.2" rx="3.2" fill="#0F172A" fill-opacity="0.16"/>
      <!-- Side windows -->
      <rect x="7.4" y="22.4" width="1.6" height="7" rx="0.7" fill="#0F172A"/>
      <rect x="25" y="22.4" width="1.6" height="7" rx="0.7" fill="#0F172A"/>
      <rect x="7.4" y="30.6" width="1.6" height="6" rx="0.7" fill="#0F172A"/>
      <rect x="25" y="30.6" width="1.6" height="6" rx="0.7" fill="#0F172A"/>
      <!-- Stubby rear hatch glass -->
      <path d="M10.2 38.8H23.8L25 43C22 44.2 12 44.2 9 43L10.2 38.8Z" fill="#0F172A"/>
      <!-- Headlights & tail lights -->
      <ellipse cx="10.6" cy="5.4" rx="2.4" ry="1.2" transform="rotate(-18 10.6 5.4)" fill="#FEF9C3"/>
      <ellipse cx="23.4" cy="5.4" rx="2.4" ry="1.2" transform="rotate(18 23.4 5.4)" fill="#FEF9C3"/>
      <rect x="8.8" y="44.8" width="4.5" height="1.5" rx="0.7" fill="#FCA5A5"/>
      <rect x="20.7" y="44.8" width="4.5" height="1.5" rx="0.7" fill="#FCA5A5"/>
    </svg>`;
  }

  // Sedan default — sleek 3-box profile with visible hood AND rear trunk deck
  return `<svg width="${w}" height="${h}" viewBox="0 0 34 58" fill="none" xmlns="http://www.w3.org/2000/svg" ${dropShadow}>
    <!-- Tires hint -->
    <rect x="3.2" y="11" width="2.6" height="7.5" rx="1.2" fill="#0F172A"/>
    <rect x="28.2" y="11" width="2.6" height="7.5" rx="1.2" fill="#0F172A"/>
    <rect x="3.2" y="39" width="2.6" height="7.5" rx="1.2" fill="#0F172A"/>
    <rect x="28.2" y="39" width="2.6" height="7.5" rx="1.2" fill="#0F172A"/>
    <!-- Side mirrors -->
    <ellipse cx="3.8" cy="19.5" rx="2.3" ry="1.4" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
    <ellipse cx="30.2" cy="19.5" rx="2.3" ry="1.4" fill="${fill}" stroke="#FFFFFF" stroke-width="1"/>
    <!-- Sleek sedan body -->
    <path d="M8.5 5.4C10.5 3.2 13.6 2.5 17 2.5C20.4 2.5 23.5 3.2 25.5 5.4C27.5 7.6 28.6 11.4 28.6 16.5V43C28.6 48.8 27.2 53.6 24.4 54.8C22 55.6 12 55.6 9.6 54.8C6.8 53.6 5.4 48.8 5.4 43V16.5C5.4 11.4 6.5 7.6 8.5 5.4Z" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
    <!-- Hood crease -->
    <line x1="11.4" y1="7.5" x2="10.6" y2="14.8" stroke="#FFFFFF" stroke-opacity="0.3" stroke-width="1"/>
    <line x1="22.6" y1="7.5" x2="23.4" y2="14.8" stroke="#FFFFFF" stroke-opacity="0.3" stroke-width="1"/>
    <!-- Front windshield -->
    <path d="M8.6 17.6C10 14.8 13.2 14.2 17 14.2C20.8 14.2 24 14.8 25.4 17.6L24 22.8C20.8 21.8 13.2 21.8 10 22.8L8.6 17.6Z" fill="#0F172A"/>
    <path d="M11.3 15.8L16.2 15.8L14 21.1L10.3 21.1Z" fill="#FFFFFF" fill-opacity="0.22"/>
    <!-- Cabin roof -->
    <rect x="9.8" y="23.8" width="14.4" height="17" rx="3" fill="#0F172A" fill-opacity="0.16"/>
    <!-- Side windows -->
    <rect x="7.2" y="24.5" width="1.6" height="7.5" rx="0.7" fill="#0F172A"/>
    <rect x="25.2" y="24.5" width="1.6" height="7.5" rx="0.7" fill="#0F172A"/>
    <rect x="7.2" y="33.2" width="1.6" height="6.8" rx="0.7" fill="#0F172A"/>
    <rect x="25.2" y="33.2" width="1.6" height="6.8" rx="0.7" fill="#0F172A"/>
    <!-- Slanted rear windshield (leaving trunk deck below) -->
    <path d="M9.8 41.8H24.2L25.4 46.8C22.2 47.9 11.8 47.9 8.6 46.8L9.8 41.8Z" fill="#0F172A"/>
    <!-- Trunk deck crease -->
    <line x1="9.6" y1="50.4" x2="24.4" y2="50.4" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="0.9"/>
    <!-- Headlights & tail lights -->
    <ellipse cx="10.4" cy="5.6" rx="2.4" ry="1.2" transform="rotate(-18 10.4 5.6)" fill="#FEF9C3"/>
    <ellipse cx="23.6" cy="5.6" rx="2.4" ry="1.2" transform="rotate(18 23.6 5.6)" fill="#FEF9C3"/>
    <rect x="8.2" y="52.6" width="5" height="1.6" rx="0.8" fill="#FCA5A5"/>
    <rect x="20.8" y="52.6" width="5" height="1.6" rx="0.8" fill="#FCA5A5"/>
  </svg>`;
}

export function getTopDownCarSvgHtml(
  carType?: string | null,
  color = '#059669',
  size = 44,
  headingDeg = 0
): string {
  const model = normalizeVehicleModel(carType);
  const fill = safeColor(color);
  const dims: Record<VehicleModelKey, [number, number]> = {
    bus: [Math.round(size * 0.62), Math.round(size * 1.1)],
    mpv: [Math.round(size * 0.62), Math.round(size * 1.06)],
    suv: [Math.round(size * 0.62), Math.round(size * 1.0)],
    hatchback: [Math.round(size * 0.58), Math.round(size * 0.86)],
    sedan: [Math.round(size * 0.58), Math.round(size * 0.98)],
  };
  const [w, h] = dims[model];
  const rot = Number.isFinite(headingDeg) ? headingDeg : 0;
  return `<div style="transform:rotate(${rot.toFixed(1)}deg);transition:transform 0.35s ease;display:flex;align-items:center;justify-content:center;width:${Math.max(w, h)}px;height:${Math.max(w, h)}px;">${buildTopDownSvgMarkup(model, fill, w, h)}</div>`;
}

export const TopDownCarSvg: React.FC<{
  carType?: string | null;
  color?: string;
  size?: number;
  headingDeg?: number;
}> = ({ carType = 'Sedan', color = '#059669', size = 36, headingDeg = 0 }) => {
  const model = normalizeVehicleModel(carType);
  const fill = safeColor(color);
  const dims: Record<VehicleModelKey, [number, number]> = {
    bus: [Math.round(size * 0.62), Math.round(size * 1.1)],
    mpv: [Math.round(size * 0.62), Math.round(size * 1.06)],
    suv: [Math.round(size * 0.62), Math.round(size * 1.0)],
    hatchback: [Math.round(size * 0.58), Math.round(size * 0.86)],
    sedan: [Math.round(size * 0.58), Math.round(size * 0.98)],
  };
  const [w, h] = dims[model];
  const rot = Number.isFinite(headingDeg) ? headingDeg : 0;
  const html = buildTopDownSvgMarkup(model, fill, w, h);
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: w + 4,
        height: h + 4,
        transform: `rotate(${rot}deg)`,
        flexShrink: 0,
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

export const VehicleSvg: React.FC<{ carType?: string; size?: number; color?: string }> = ({
  carType = 'Sedan',
  size = 44,
  color = '#10B981',
}) => {
  const model = normalizeVehicleModel(carType);
  const stroke = safeColor(color);
  if (model === 'bus') {
    return (
      <svg width={size} height={size * 0.68} viewBox="0 0 64 44" fill="none" aria-hidden="true">
        <rect x="3" y="6" width="58" height="28" rx="6" fill={stroke} fillOpacity="0.16" stroke={stroke} strokeWidth="2.2" />
        <rect x="8" y="11" width="10" height="8" rx="2" fill={stroke} fillOpacity="0.45" />
        <rect x="21" y="11" width="10" height="8" rx="2" fill={stroke} fillOpacity="0.45" />
        <rect x="34" y="11" width="10" height="8" rx="2" fill={stroke} fillOpacity="0.45" />
        <rect x="47" y="11" width="9" height="12" rx="2" fill={stroke} fillOpacity="0.6" />
        <circle cx="16" cy="36" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
        <circle cx="48" cy="36" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
      </svg>
    );
  }
  if (model === 'suv' || model === 'mpv') {
    return (
      <svg width={size} height={size * 0.65} viewBox="0 0 64 42" fill="none" aria-hidden="true">
        <path
          d="M8 24L13 12C14.2 9.5 16.5 8 19.2 8H42C45 8 47.4 9.6 48.8 12.2L53 19L58 21C59.8 21.6 61 23.2 61 25V30C61 31.7 59.7 33 58 33H6C4.3 33 3 31.7 3 30V26C3 24.9 3.8 24 5 24H8Z"
          fill={stroke}
          fillOpacity="0.16"
          stroke={stroke}
          strokeWidth="2.2"
        />
        <path d="M16 12H30V19H13L16 12Z" fill={stroke} fillOpacity="0.45" />
        <path d="M33 12H43L46 19H33V12Z" fill={stroke} fillOpacity="0.45" />
        <circle cx="16" cy="34" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
        <circle cx="48" cy="34" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
      </svg>
    );
  }
  if (model === 'hatchback') {
    return (
      <svg width={size} height={size * 0.65} viewBox="0 0 64 42" fill="none" aria-hidden="true">
        <path
          d="M9 24L14 13C15.2 10.5 17.5 9 20.2 9H36C39.2 9 42 10.8 43.5 13.5L47 19L56 21C58.2 21.6 60 23.4 60 25.8V30C60 31.7 58.7 33 57 33H7C5.3 33 4 31.7 4 30V26.5C4 25.1 5.1 24 6.5 24H9Z"
          fill={stroke}
          fillOpacity="0.16"
          stroke={stroke}
          strokeWidth="2.2"
        />
        <path d="M17 13H35L41 19H14L17 13Z" fill={stroke} fillOpacity="0.45" />
        <circle cx="16" cy="34" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
        <circle cx="47" cy="34" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size * 0.65} viewBox="0 0 64 42" fill="none" aria-hidden="true">
      <path
        d="M7 24L14 13C15.5 10.5 18 9 21 9H38C41 9 43.5 10.5 45 13L50 19L58 21.5C59.8 22.1 61 23.7 61 25.5V30C61 31.7 59.7 33 58 33H6C4.3 33 3 31.7 3 30V26.5C3 25.1 4.1 24 5.5 24H7Z"
        fill={stroke}
        fillOpacity="0.16"
        stroke={stroke}
        strokeWidth="2.2"
      />
      <path d="M18 13H38L44 19H14L18 13Z" fill={stroke} fillOpacity="0.45" />
      <circle cx="16" cy="34" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
      <circle cx="48" cy="34" r="4.5" fill="#0F172A" stroke={stroke} strokeWidth="2" />
    </svg>
  );
};
