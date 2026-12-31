import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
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
}

export const LeafletMap: React.FC<LeafletMapProps> = ({
  vehicleCoord,
  startCoord,
  destCoord,
  routeCoords = [],
  active = false,
  offline = false,
  recenterSignal = 0,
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
    .pin {
      color: #fff; padding: 4px 9px; border-radius: 999px; font-size: 10px; font-weight: 800;
      letter-spacing: 0.4px; border: 2px solid #fff; box-shadow: 0 3px 10px rgba(15,23,42,0.28); font-family: system-ui, sans-serif;
    }
    .pin.start { background: #10b981; color: #052e16; }
    .pin.end { background: #0f172a; color: #fff; }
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
      zoom: 15,
      attributionControl: true
    });

    let styleReady = false;
    let pendingRoute = [];
    let cabMarker = null;
    let cabEl = null;
    let startMarker = null;
    let destMarker = null;
    let lastBoundsKey = '';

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

    function setCabClass(el, isActive, isOffline) {
      const cls = isOffline ? 'cab-dot offline' : (isActive ? 'cab-dot active' : 'cab-dot');
      el.innerHTML = '<div class="' + cls + '">🚕</div>';
    }

    window.updateMapState = function(payload) {
      if (!payload || !payload.vehicle) return;
      const v = payload.vehicle;
      if (cabMarker && cabEl) {
        setCabClass(cabEl, payload.active, payload.offline);
        cabMarker.setLngLat([v.longitude, v.latitude]);
      } else {
        cabEl = document.createElement('div');
        setCabClass(cabEl, payload.active, payload.offline);
        cabMarker = new maplibregl.Marker({ element: cabEl }).setLngLat([v.longitude, v.latitude]).addTo(map);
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
          el.innerHTML = '<div class="pin end">END</div>';
          destMarker = new maplibregl.Marker({ element: el }).setLngLat([payload.dest.longitude, payload.dest.latitude]).addTo(map);
        }
      } else if (destMarker) {
        destMarker.remove(); destMarker = null;
      }

      const pts = (payload.route || []).map(function(p) { return [p.longitude, p.latitude]; });
      syncRoute(pts);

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

    window.recenterCab = function(lat, lng) {
      map.flyTo({ center: [lng, lat], zoom: 15, duration: 500 });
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
  ]);

  useEffect(() => {
    if (recenterSignal > 0) {
      webRef.current?.injectJavaScript(
        `window.recenterCab && window.recenterCab(${vehicleCoord.latitude}, ${vehicleCoord.longitude}); true;`
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterSignal]);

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
        style={styles.webview}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eef2f6' },
  webview: { flex: 1, backgroundColor: 'transparent' },
});
