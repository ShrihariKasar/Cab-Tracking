import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ENV } from '../config/env';
import type { LatLngPoint } from '../utils/routing';

export interface LeafletMapProps {
  vehicleCoord: LatLngPoint;
  startCoord?: LatLngPoint | null;
  destCoord?: LatLngPoint | null;
  routeCoords?: LatLngPoint[];
  active?: boolean;
  offline?: boolean;
  carType?: string;
  recenterSignal?: number;
  heading?: number | null;
  navigationMode?: boolean;
  onUserPan?: () => void;
}

export const LeafletMap: React.FC<LeafletMapProps> = ({
  vehicleCoord,
  startCoord,
  destCoord,
  routeCoords = [],
  active = false,
  offline = false,
  carType = 'Sedan',
  recenterSignal = 0,
  heading = null,
  navigationMode = false,
  onUserPan,
}) => {
  const webRef = useRef<WebView | null>(null);
  const olaStyleUrl = `${ENV.SOCKET_URL.replace(/\/$/, '')}/api/places/ola-style.json`;

  const initialHtml = useMemo(
    () => `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #f1f5f9; }
    .cab-dot {
      width: 34px; height: 34px; border-radius: 50%; background: #0f172a; color: #fff;
      border: 3px solid #fff; box-shadow: 0 4px 14px rgba(15,23,42,0.35);
      display: flex; align-items: center; justify-content: center; font-size: 16px;
    }
    .cab-dot.active { border-color: #10b981; box-shadow: 0 0 0 4px rgba(16,185,129,0.28), 0 4px 14px rgba(15,23,42,0.35); }
    .cab-dot.offline { border-color: #ef4444; }
    .nav-arrow {
      width: 42px; height: 42px; border-radius: 50%; background: #ffffff;
      border: 3px solid #2563EB; box-shadow: 0 0 0 6px rgba(37,99,235,0.20), 0 6px 16px rgba(15,23,42,0.35);
      display: flex; align-items: center; justify-content: center;
      transition: transform 0.25s linear;
    }
    .nav-arrow.offline { border-color: #ef4444; box-shadow: 0 0 0 6px rgba(239,68,68,0.22), 0 6px 16px rgba(15,23,42,0.35); }
    .nav-arrow svg { width: 22px; height: 22px; display: block; }
    .pin {
      color: #fff; padding: 4px 9px; border-radius: 999px; font-size: 10px; font-weight: 800;
      letter-spacing: 0.4px; border: 2px solid #fff; box-shadow: 0 3px 10px rgba(15,23,42,0.28); font-family: system-ui, sans-serif;
    }
    .pin.start { background: #10b981; color: #052e16; }
    .pin.end { background: #dc2626; color: #fff; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <script>
    const map = new maplibregl.Map({
      container: 'map',
      style: ${JSON.stringify(olaStyleUrl)},
      center: [${vehicleCoord.longitude}, ${vehicleCoord.latitude}],
      zoom: ${navigationMode ? 17 : 15},
      pitch: ${navigationMode ? 45 : 0},
      attributionControl: true
    });

    let styleReady = false;
    let pendingRoute = [];
    let cabMarker = null;
    let cabEl = null;
    let startMarker = null;
    let destMarker = null;
    let lastBoundsKey = '';
    let userPanned = false;

    map.on('dragstart', function() {
      userPanned = true;
      try {
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage('USER_PANNED');
      } catch (e) {}
    });

    function syncRoute(pts) {
      pendingRoute = pts;
      if (!styleReady && map.isStyleLoaded && map.isStyleLoaded()) {
        styleReady = true;
      }
      if (!styleReady) return;
      const geojson = {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: pts.length > 1 ? pts : [] }
      };
      const src = map.getSource('fp-route');
      if (src) {
        src.setData(geojson);
      } else {
        map.addSource('fp-route', { type: 'geojson', data: geojson });
        map.addLayer({
          id: 'fp-route-casing',
          type: 'line',
          source: 'fp-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#1e3a8a', 'line-width': 8, 'line-opacity': 0.35 }
        });
        map.addLayer({
          id: 'fp-route-line',
          type: 'line',
          source: 'fp-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#2563EB', 'line-width': 5, 'line-opacity': 0.96 }
        });
      }
    }

    map.on('load', function() {
      styleReady = true;
      syncRoute(pendingRoute);
    });

    function buildTopDownCar(carType, fill, hdg) {
      const ct = String(carType || 'Sedan').toLowerCase();
      const rot = (typeof hdg === 'number' && isFinite(hdg)) ? hdg : 0;
      let inner = '';
      if (ct.includes('bus') || ct.includes('shuttle') || ct.includes('tempo')) {
        inner = '<svg width="26" height="46" viewBox="0 0 36 64" fill="none"><rect x="4.5" y="2.5" width="27" height="59" rx="6" fill="' + fill + '" stroke="#fff" stroke-width="2"/><path d="M7.5 11.5C7.5 8 10 6.5 18 6.5C26 6.5 28.5 8 28.5 11.5L27.5 15.5C24.5 14.3 11.5 14.3 8.5 15.5L7.5 11.5Z" fill="#0F172A"/><rect x="11.5" y="20" width="13" height="10" rx="2.5" fill="#0F172A" fill-opacity="0.25"/><rect x="12" y="35" width="12" height="8" rx="2" fill="#0F172A" fill-opacity="0.2"/><rect x="8.5" y="56.5" width="19" height="2.8" rx="1.2" fill="#0F172A"/><rect x="7" y="3.2" width="5.5" height="2" rx="1" fill="#FEF9C3"/><rect x="23.5" y="3.2" width="5.5" height="2" rx="1" fill="#FEF9C3"/><rect x="7" y="59.4" width="5.5" height="1.8" rx="0.9" fill="#FCA5A5"/><rect x="23.5" y="59.4" width="5.5" height="1.8" rx="0.9" fill="#FCA5A5"/></svg>';
      } else if (ct.includes('7') || ct.includes('mpv') || ct.includes('innova') || ct.includes('ertiga')) {
        inner = '<svg width="26" height="44" viewBox="0 0 36 62" fill="none"><path d="M8.5 5C10.2 3 13.5 2.4 18 2.4C22.5 2.4 25.8 3 27.5 5C29.4 7.3 30.8 11.2 30.8 17V50C30.8 55 29.2 58.6 26.8 59.3C24 60 12 60 9.2 59.3C6.8 58.6 5.2 55 5.2 50V17C5.2 11.2 6.6 7.3 8.5 5Z" fill="' + fill + '" stroke="#fff" stroke-width="2"/><path d="M8.5 17.8C9.8 15 13 14.3 18 14.3C23 14.3 26.2 15 27.5 17.8L26.2 22.8C22.8 21.8 13.2 21.8 9.8 22.8L8.5 17.8Z" fill="#0F172A"/><rect x="9.6" y="23.8" width="16.8" height="27.2" rx="3" fill="#0F172A" fill-opacity="0.16"/><line x1="11.2" y1="25" x2="11.2" y2="50" stroke="#fff" stroke-opacity="0.6" stroke-width="1.2"/><line x1="24.8" y1="25" x2="24.8" y2="50" stroke="#fff" stroke-opacity="0.6" stroke-width="1.2"/><path d="M9.6 52H26.4L27.4 55.8C24.2 56.8 11.8 56.8 8.6 55.8L9.6 52Z" fill="#0F172A"/><rect x="8.2" y="57.4" width="5.2" height="1.7" rx="0.8" fill="#FCA5A5"/><rect x="22.6" y="57.4" width="5.2" height="1.7" rx="0.8" fill="#FCA5A5"/></svg>';
      } else if (ct.includes('suv')) {
        inner = '<svg width="26" height="42" viewBox="0 0 36 58" fill="none"><path d="M8.5 4.8C10.5 3.1 13.5 2.5 18 2.5C22.5 2.5 25.5 3.1 27.5 4.8C29.8 6.8 31 10 31 15V47.5C31 52.5 29.2 55 26.2 55.4H9.8C6.8 55 5 52.5 5 47.5V15C5 10 6.2 6.8 8.5 4.8Z" fill="' + fill + '" stroke="#fff" stroke-width="2"/><path d="M8.4 17C9.8 14.4 13 13.8 18 13.8C23 13.8 26.2 14.4 27.6 17L26.2 22.4C22.8 21.5 13.2 21.5 9.8 22.4L8.4 17Z" fill="#0F172A"/><rect x="9.8" y="23.4" width="16.4" height="22.8" rx="3" fill="#0F172A" fill-opacity="0.16"/><line x1="11.6" y1="25" x2="11.6" y2="44.8" stroke="#fff" stroke-opacity="0.7" stroke-width="1.4"/><line x1="24.4" y1="25" x2="24.4" y2="44.8" stroke="#fff" stroke-opacity="0.7" stroke-width="1.4"/><path d="M9.6 47.2H26.4L27.2 51.4C24.2 52.3 11.8 52.3 8.8 51.4L9.6 47.2Z" fill="#0F172A"/><rect x="8" y="53.1" width="5.5" height="1.7" rx="0.8" fill="#FCA5A5"/><rect x="22.5" y="53.1" width="5.5" height="1.7" rx="0.8" fill="#FCA5A5"/></svg>';
      } else if (ct.includes('hatch')) {
        inner = '<svg width="24" height="36" viewBox="0 0 34 50" fill="none"><path d="M8.8 5.2C10.8 3.2 13.8 2.6 17 2.6C20.2 2.6 23.2 3.2 25.2 5.2C27.2 7.2 28.4 10.6 28.4 15.2V38.2C28.4 43.2 26 47 22.5 47.4H11.5C8 47 5.6 43.2 5.6 38.2V15.2C5.6 10.6 6.8 7.2 8.8 5.2Z" fill="' + fill + '" stroke="#fff" stroke-width="2"/><path d="M8.8 15.6C10.2 12.8 13.2 12.2 17 12.2C20.8 12.2 23.8 12.8 25.2 15.6L23.8 20.6C20.8 19.8 13.2 19.8 10.2 20.6L8.8 15.6Z" fill="#0F172A"/><rect x="10.2" y="21.6" width="13.6" height="16.2" rx="3.2" fill="#0F172A" fill-opacity="0.16"/><path d="M10.2 38.8H23.8L25 43C22 44.2 12 44.2 9 43L10.2 38.8Z" fill="#0F172A"/><rect x="8.8" y="44.8" width="4.5" height="1.5" rx="0.7" fill="#FCA5A5"/><rect x="20.7" y="44.8" width="4.5" height="1.5" rx="0.7" fill="#FCA5A5"/></svg>';
      } else {
        inner = '<svg width="24" height="42" viewBox="0 0 34 58" fill="none"><path d="M8.5 5.4C10.5 3.2 13.6 2.5 17 2.5C20.4 2.5 23.5 3.2 25.5 5.4C27.5 7.6 28.6 11.4 28.6 16.5V43C28.6 48.8 27.2 53.6 24.4 54.8C22 55.6 12 55.6 9.6 54.8C6.8 53.6 5.4 48.8 5.4 43V16.5C5.4 11.4 6.5 7.6 8.5 5.4Z" fill="' + fill + '" stroke="#fff" stroke-width="2"/><path d="M8.6 17.6C10 14.8 13.2 14.2 17 14.2C20.8 14.2 24 14.8 25.4 17.6L24 22.8C20.8 21.8 13.2 21.8 10 22.8L8.6 17.6Z" fill="#0F172A"/><rect x="9.8" y="23.8" width="14.4" height="17" rx="3" fill="#0F172A" fill-opacity="0.16"/><path d="M9.8 41.8H24.2L25.4 46.8C22.2 47.9 11.8 47.9 8.6 46.8L9.8 41.8Z" fill="#0F172A"/><rect x="8.2" y="52.6" width="5" height="1.6" rx="0.8" fill="#FCA5A5"/><rect x="20.8" y="52.6" width="5" height="1.6" rx="0.8" fill="#FCA5A5"/></svg>';
      }
      return '<div style="transform:rotate(' + rot.toFixed(1) + 'deg);transition:transform 0.3s ease;filter:drop-shadow(0 3px 6px rgba(15,23,42,0.42));display:flex;align-items:center;justify-content:center;">' + inner + '</div>';
    }

    function renderCabHtml(isActive, isOffline, navMode, headingDeg, carType) {
      if (navMode) {
        const cls = isOffline ? 'nav-arrow offline' : 'nav-arrow';
        const rot = 0; // map rotates in navigation mode so arrow points up along heading
        return '<div class="' + cls + '" style="transform:rotate(' + rot + 'deg)"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2L4.5 20.5L12 16.5L19.5 20.5L12 2Z" fill="' + (isOffline ? '#ef4444' : '#2563EB') + '"/></svg></div>';
      }
      const fill = isOffline ? '#DC2626' : (isActive ? '#2563EB' : '#059669');
      return buildTopDownCar(carType, fill, headingDeg);
    }

    window.updateMapState = function(payload) {
      if (!payload || !payload.vehicle) return;
      const v = payload.vehicle;
      const navMode = Boolean(payload.navigationMode);
      const hdg = typeof payload.heading === 'number' && isFinite(payload.heading) ? payload.heading : 0;

      if (cabMarker && cabEl) {
        cabEl.innerHTML = renderCabHtml(payload.active, payload.offline, navMode, hdg, payload.carType);
        cabMarker.setLngLat([v.longitude, v.latitude]);
      } else {
        cabEl = document.createElement('div');
        cabEl.innerHTML = renderCabHtml(payload.active, payload.offline, navMode, hdg, payload.carType);
        cabMarker = new maplibregl.Marker({ element: cabEl, rotationAlignment: 'viewport' }).setLngLat([v.longitude, v.latitude]).addTo(map);
      }

      if (payload.start) {
        if (startMarker) startMarker.setLngLat([payload.start.longitude, payload.start.latitude]);
        else {
          const el = document.createElement('div');
          el.innerHTML = '<div class="pin start">START</div>';
          startMarker = new maplibregl.Marker({ element: el }).setLngLat([payload.start.longitude, payload.start.latitude]).addTo(map);
        }
      } else if (startMarker) {
        startMarker.remove(); startMarker = null;
      }

      if (payload.dest) {
        if (destMarker) destMarker.setLngLat([payload.dest.longitude, payload.dest.latitude]);
        else {
          const el = document.createElement('div');
          el.innerHTML = '<div class="pin end">DROP</div>';
          destMarker = new maplibregl.Marker({ element: el }).setLngLat([payload.dest.longitude, payload.dest.latitude]).addTo(map);
        }
      } else if (destMarker) {
        destMarker.remove(); destMarker = null;
      }

      const pts = (payload.route || []).map(function(p) { return [p.longitude, p.latitude]; });
      syncRoute(pts);

      if (navMode) {
        if (!userPanned) {
          map.easeTo({
            center: [v.longitude, v.latitude],
            zoom: 17,
            pitch: 45,
            bearing: hdg,
            duration: 600
          });
        }
        return;
      }

      if (pts.length > 1) {
        const bKey = pts.length + ':' + pts[0][1].toFixed(3) + ',' + pts[pts.length - 1][1].toFixed(3);
        if (bKey !== lastBoundsKey) {
          lastBoundsKey = bKey;
          const bounds = new maplibregl.LngLatBounds();
          pts.forEach(function(pt) { bounds.extend(pt); });
          bounds.extend([v.longitude, v.latitude]);
          if (payload.start) bounds.extend([payload.start.longitude, payload.start.latitude]);
          if (payload.dest) bounds.extend([payload.dest.longitude, payload.dest.latitude]);
          map.fitBounds(bounds, { padding: 45, maxZoom: 16, duration: 500 });
        }
      } else {
        lastBoundsKey = '';
        map.easeTo({ center: [v.longitude, v.latitude], duration: 350 });
      }
    };

    window.recenterCab = function(lat, lng, headingDeg, navMode) {
      userPanned = false;
      const hdg = typeof headingDeg === 'number' && isFinite(headingDeg) ? headingDeg : 0;
      map.flyTo({
        center: [lng, lat],
        zoom: navMode ? 17 : 15,
        pitch: navMode ? 45 : 0,
        bearing: navMode ? hdg : 0,
        duration: 500
      });
    };
  </script>
</body>
</html>`,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const pushStateToWebView = () => {
    const payload = JSON.stringify({
      vehicle: vehicleCoord,
      start: startCoord || null,
      dest: destCoord || null,
      route: routeCoords,
      active,
      offline,
      carType,
      heading: heading != null && Number.isFinite(heading) ? heading : 0,
      navigationMode,
    });
    webRef.current?.injectJavaScript(`window.updateMapState && window.updateMapState(${payload}); true;`);
  };

  useEffect(() => {
    pushStateToWebView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    vehicleCoord.latitude,
    vehicleCoord.longitude,
    startCoord?.latitude,
    startCoord?.longitude,
    destCoord?.latitude,
    destCoord?.longitude,
    routeCoords,
    active,
    offline,
    carType,
    heading,
    navigationMode,
  ]);

  useEffect(() => {
    if (recenterSignal > 0) {
      const hdg = heading != null && Number.isFinite(heading) ? heading : 0;
      webRef.current?.injectJavaScript(
        `window.recenterCab && window.recenterCab(${vehicleCoord.latitude}, ${vehicleCoord.longitude}, ${hdg}, ${navigationMode ? 'true' : 'false'}); true;`
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterSignal]);

  const handleWebMessage = (evt: WebViewMessageEvent) => {
    if (evt.nativeEvent?.data === 'USER_PANNED') {
      onUserPan?.();
    }
  };

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        source={{ html: initialHtml }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        allowsInlineMediaPlayback
        onLoadEnd={pushStateToWebView}
        onMessage={handleWebMessage}
        style={styles.webview}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eef2f6' },
  webview: { flex: 1, backgroundColor: 'transparent' },
});
