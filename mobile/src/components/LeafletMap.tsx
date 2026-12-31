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

    function renderCabHtml(isActive, isOffline, navMode, headingDeg) {
      if (navMode) {
        const cls = isOffline ? 'nav-arrow offline' : 'nav-arrow';
        const rot = 0; // map rotates in navigation mode so arrow points up along heading
        return '<div class="' + cls + '" style="transform:rotate(' + rot + 'deg)"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2L4.5 20.5L12 16.5L19.5 20.5L12 2Z" fill="' + (isOffline ? '#ef4444' : '#2563EB') + '"/></svg></div>';
      }
      const cls = isOffline ? 'cab-dot offline' : (isActive ? 'cab-dot active' : 'cab-dot');
      return '<div class="' + cls + '">🚕</div>';
    }

    window.updateMapState = function(payload) {
      if (!payload || !payload.vehicle) return;
      const v = payload.vehicle;
      const navMode = Boolean(payload.navigationMode);
      const hdg = typeof payload.heading === 'number' && isFinite(payload.heading) ? payload.heading : 0;

      if (cabMarker && cabEl) {
        cabEl.innerHTML = renderCabHtml(payload.active, payload.offline, navMode, hdg);
        cabMarker.setLngLat([v.longitude, v.latitude]);
      } else {
        cabEl = document.createElement('div');
        cabEl.innerHTML = renderCabHtml(payload.active, payload.offline, navMode, hdg);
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
