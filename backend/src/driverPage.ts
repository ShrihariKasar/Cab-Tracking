export const DRIVER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>FleetPulse — Driver Live Tracker</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #f5f5f5; color: #111; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    header { background: #fff; color: #111; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e5e5e5; flex-shrink: 0; }
    .hdr-left { display: flex; align-items: center; gap: 10px; }
    .avatar { width: 42px; height: 42px; border-radius: 21px; background: #000; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; }
    .greeting { font-size: 11px; color: #717171; font-weight: 600; }
    .drv-title { font-size: 16px; font-weight: 800; color: #111; line-height: 1.2; }
    .drv-sub { font-size: 12px; color: #717171; }
    .hdr-right { display: flex; align-items: center; gap: 8px; }
    .pill { padding: 5px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #f3f4f6; color: #111; }
    .pill.live { background: #dcfce7; color: #15803d; }
    .pill.err { background: #fee2e2; color: #dc2626; }

    #loginView { flex: 1; display: flex; align-items: center; justify-content: center; padding: 16px; overflow-y: auto; }
    .card { background: #fff; border-radius: 18px; padding: 20px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); display: flex; flex-direction: column; gap: 10px; width: 100%; max-width: 420px; }
    input { width: 100%; padding: 11px 12px; border: 1px solid #e5e5e5; background: #f3f4f6; border-radius: 10px; font-size: 14px; color: #111; }
    .btn { width: 100%; min-height: 48px; border: none; border-radius: 12px; font-size: 15px; font-weight: 800; cursor: pointer; color: #fff; background: #000; }
    .btn.end { background: #dc2626; }
    .btn.sec { background: #f3f4f6; color: #111; min-height: 42px; font-size: 13px; }

    #appShell { flex: 1; display: none; flex-direction: column; min-height: 0; }
    #homeTab { flex: 1; display: flex; flex-direction: column; min-height: 0; position: relative; }
    #mapWrap { flex: 1; position: relative; min-height: 180px; }
    #map { width: 100%; height: 100%; }
    .map-pills { position: absolute; top: 12px; left: 14px; display: flex; gap: 8px; z-index: 600; }
    .map-pill { background: #fff; padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 700; box-shadow: 0 2px 8px rgba(0,0,0,0.12); }
    .map-pill.ok { background: #dcfce7; color: #15803d; }
    .map-pill.err { background: #fee2e2; color: #dc2626; }

    .sheet { background: #fff; border-top-left-radius: 22px; border-top-right-radius: 22px; padding: 12px 16px 14px; box-shadow: 0 -4px 16px rgba(0,0,0,0.08); max-width: 560px; width: 100%; margin: 0 auto; z-index: 700; }
    .handle { width: 38px; height: 4px; border-radius: 2px; background: #d4d4d4; margin: 0 auto 10px; }
    .sheet-hdr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    .eyebrow { font-size: 11px; font-weight: 800; color: #717171; letter-spacing: 0.7px; }
    .sheet-title { font-size: 17px; font-weight: 800; }
    .pickup-row { display: flex; gap: 8px; align-items: center; }
    .gps-btn { width: 42px; height: 42px; border-radius: 10px; border: none; background: #f3f4f6; font-size: 18px; cursor: pointer; flex-shrink: 0; }
    .preset-row { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
    .preset-btn { padding: 5px 10px; border-radius: 999px; border: 1px solid #d4d4d4; background: #f8fafc; font-size: 11px; font-weight: 700; cursor: pointer; color: #111; }
    .sugg-box { max-height: 140px; overflow-y: auto; border: 1px solid #e5e5e5; border-radius: 10px; background: #fff; display: none; flex-direction: column; margin-top: 6px; }
    .sugg-item { text-align: left; padding: 9px 12px; border: none; border-bottom: 1px solid #f0f0f0; background: #fff; cursor: pointer; font-size: 13px; color: #111; }
    .muted { font-size: 12px; color: #717171; }

    #profileTab { flex: 1; display: none; overflow-y: auto; padding: 16px; }
    .profile-wrap { max-width: 520px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .row { display: flex; justify-content: space-between; font-size: 13px; padding: 4px 0; gap: 8px; }

    .tabbar { background: #fff; border-top: 1px solid #e5e5e5; height: 52px; display: flex; align-items: center; justify-content: space-around; flex-shrink: 0; }
    .tab-btn { background: none; border: none; font-size: 13px; font-weight: 700; color: #717171; cursor: pointer; padding: 8px 20px; }
    .tab-btn.active { color: #000; }

    .cab-dot { width: 34px; height: 34px; border-radius: 50%; background: #000; color: #fff; border: 3px solid #16a34a; box-shadow: 0 3px 10px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center; font-size: 16px; }
    .pin { color: #fff; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 800; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.3); }
    .pin.start { background: #16a34a; }
    .pin.end { background: #dc2626; }
    footer { padding: 6px 14px; font-size: 11px; color: #525252; text-align: center; border-top: 1px solid #e5e5e5; background: #fff; flex-shrink: 0; }
  </style>
</head>
<body>
  <header>
    <div class="hdr-left">
      <div id="drvAvatar" class="avatar">FP</div>
      <div>
        <div id="drvGreeting" class="greeting">FleetPulse Driver</div>
        <div id="drvName" class="drv-title">Sign In</div>
        <div id="drvVeh" class="drv-sub">Driver Workspace</div>
      </div>
    </div>
    <div class="hdr-right">
      <div id="statusBadge" class="pill">Idle</div>
      <button id="drvLogoutBtn" type="button" class="pill" style="display:none;cursor:pointer;border:1px solid #d4d4d4">Sign Out</button>
    </div>
  </header>

  <section id="loginView">
    <div class="card">
      <h2 style="margin:0">Driver Sign In</h2>
      <input id="mobile" value="+15550000002" placeholder="Mobile Number" />
      <input id="pass" type="password" value="Driver@1234" placeholder="Password" />
      <button id="loginBtn" class="btn" type="button">Continue as Driver</button>
      <div id="loginErr" class="muted" style="color:#dc2626"></div>
    </div>
  </section>

  <div id="appShell">
    <section id="homeTab">
      <div id="mapWrap">
        <div id="map"></div>
        <div class="map-pills">
          <div id="gpsPill" class="map-pill ok">GPS Locating</div>
          <div id="netPill" class="map-pill">Online</div>
        </div>
      </div>
      <div class="sheet">
        <div class="handle"></div>
        <div class="sheet-hdr">
          <div>
            <div id="sheetEyebrow" class="eyebrow">READY FOR DISPATCH</div>
            <div id="sheetTitle" class="sheet-title">You are Available</div>
          </div>
          <div id="sheetStatePill" class="pill">Idle</div>
        </div>
        <div id="syncRow" class="muted" style="margin-bottom:6px;display:none">Last synced: <strong id="syncTime">-</strong></div>
        <div id="routeInputs">
          <div class="pickup-row">
            <input id="pickupInput" placeholder="From (village, shop, or leave blank for GPS)" autocomplete="off" style="flex:1" />
            <button id="useGpsBtn" type="button" class="gps-btn" title="Use my current location">⌖</button>
          </div>
          <div class="preset-row">
            <button type="button" class="preset-btn" data-preset-target="pickup" data-preset-kind="home">From: Home</button>
            <button type="button" class="preset-btn" data-preset-target="pickup" data-preset-kind="office">From: Office</button>
            <button type="button" id="swapAddrBtn" class="preset-btn">Swap ⇅</button>
            <button type="button" class="preset-btn" data-preset-target="dest" data-preset-kind="home">To: Home</button>
            <button type="button" class="preset-btn" data-preset-target="dest" data-preset-kind="office">To: Office</button>
          </div>
          <input id="destInput" placeholder="To (village, shop, city e.g. Pune)" autocomplete="off" />
          <div id="suggestions" class="sugg-box"></div>
        </div>
        <div id="routeSummary" class="muted" style="display:none;font-weight:700;color:#111;margin-bottom:10px"></div>
        <button id="startBtn" class="btn" type="button" style="margin-top:8px">START RIDE</button>
        <button id="endBtn" class="btn end" type="button" style="display:none;margin-top:8px">END RIDE</button>
        <div id="msg" class="muted" style="color:#dc2626;margin-top:6px"></div>
      </div>
    </section>

    <section id="profileTab">
      <div class="profile-wrap">
        <div class="card" style="max-width:none">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>Profile, Addresses &amp; Vehicle</strong>
            <button id="editProfBtn" type="button" class="btn sec" style="width:auto;padding:0 12px;min-height:30px">Edit</button>
          </div>
          <div id="profViewRows">
            <div class="row"><span>Full Name</span><strong id="profName">-</strong></div>
            <div class="row"><span>Home Address</span><strong id="profHome">-</strong></div>
            <div class="row"><span>Office Address</span><strong id="profOffice">-</strong></div>
            <div class="row"><span>Vehicle</span><strong id="profVeh">-</strong></div>
            <div class="row"><span>Model / Colour</span><strong id="profModel">-</strong></div>
          </div>
          <div id="profEditForm" style="display:none;flex-direction:column;gap:8px">
            <input id="editFullName" placeholder="Full Name" />
            <input id="editHomeAddr" placeholder="Home Address" />
            <input id="editOfficeAddr" placeholder="Office Address" />
            <input id="editVehReg" placeholder="Vehicle Registration (e.g. MH-12-AB-1234)" />
            <div style="display:flex;gap:8px">
              <input id="editVehModel" placeholder="Model" style="flex:1" />
              <input id="editVehColour" placeholder="Colour" style="flex:1" />
            </div>
            <div style="display:flex;gap:8px">
              <button id="saveProfBtn" type="button" class="btn" style="flex:1;min-height:40px">Save Changes</button>
              <button id="cancelProfBtn" type="button" class="btn sec" style="flex:1">Cancel</button>
            </div>
            <div id="profMsg" class="muted"></div>
          </div>
        </div>
        <div class="card" style="max-width:none">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>Ride History</strong>
            <button id="refreshHistBtn" type="button" class="btn sec" style="width:auto;padding:0 12px;min-height:30px">Refresh</button>
          </div>
          <div id="histList" class="muted">Loading...</div>
        </div>
        <div class="card" style="max-width:none">
          <strong>Privacy &amp; Consent</strong>
          <button id="exportDataBtn" type="button" class="btn sec">Export My Personal Data</button>
          <button id="withdrawConsentBtn" type="button" class="btn sec">Withdraw DPDP Consent</button>
          <button id="deleteAccountBtn" type="button" class="btn sec" style="color:#dc2626">Delete My Account</button>
        </div>
      </div>
    </section>

    <div class="tabbar">
      <button id="navHomeBtn" type="button" class="tab-btn active">Home</button>
      <button id="navProfileBtn" type="button" class="tab-btn">Profile</button>
    </div>
  </div>

  <footer>
    Analytics &amp; Session Replay: <strong id="privState">Disabled (Default)</strong> •
    <a href="/privacy-policy" style="color:#111;font-weight:600">Privacy Policy</a> •
    <a href="/terms-and-conditions" style="color:#111;font-weight:600">Terms</a> •
    <button id="privToggleBtn" type="button" style="background:none;border:none;color:#111;font-weight:700;cursor:pointer;text-decoration:underline;padding:0">Privacy Preferences</button>
  </footer>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script src="/socket.io/socket.io.js"></script>
  <script>
    let analyticsConsent = false;
    let sessionReplayConsent = false;
    const privSubjectKey = localStorage.getItem('fp_priv_key') || ('web-' + Math.random().toString(36).slice(2, 10));
    localStorage.setItem('fp_priv_key', privSubjectKey);
    fetch('/api/compliance/privacy-preferences?subjectKey=' + encodeURIComponent(privSubjectKey))
      .then((r) => r.json())
      .then((j) => {
        if (j && j.data) {
          analyticsConsent = Boolean(j.data.analyticsConsent);
          sessionReplayConsent = Boolean(j.data.sessionReplayConsent);
          document.getElementById('privState').textContent = analyticsConsent ? 'Enabled (Opted In)' : 'Disabled (Default)';
        }
      }).catch(() => {});

    async function togglePrivacyConsent() {
      analyticsConsent = !analyticsConsent;
      sessionReplayConsent = false;
      await fetch('/api/compliance/privacy-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectKey: privSubjectKey, analyticsConsent, sessionReplayConsent })
      });
      document.getElementById('privState').textContent = analyticsConsent ? 'Enabled (Opted In)' : 'Disabled (Default)';
    }

    let token = '';
    let currentDriverUser = null;
    let socket = null;
    let watchId = null;
    let lastPt = null;
    let lastEmit = 0;
    let selectedDestCoords = null;
    let startCoords = null;
    let searchTimer = null;

    const map = L.map('map', { zoomControl: false }).setView([19.88, 74.48], 13);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }).addTo(map);
    const cabIcon = L.divIcon({ className: '', html: '<div class="cab-dot">🚕</div>', iconSize: [34, 34], iconAnchor: [17, 17] });
    const startIcon = L.divIcon({ className: '', html: '<div class="pin start">START</div>', iconSize: [54, 24], iconAnchor: [27, 12] });
    const endIcon = L.divIcon({ className: '', html: '<div class="pin end">END</div>', iconSize: [44, 24], iconAnchor: [22, 12] });
    let cabMarker = null;
    let startMarker = null;
    let destMarker = null;
    let routeLine = null;

    function esc(v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    async function drawRouteOnMap() {
      if (cabMarker && lastPt) cabMarker.setLatLng([lastPt.latitude, lastPt.longitude]);
      else if (lastPt) cabMarker = L.marker([lastPt.latitude, lastPt.longitude], { icon: cabIcon, zIndexOffset: 500 }).addTo(map);

      if (startCoords) {
        if (startMarker) startMarker.setLatLng([startCoords.latitude, startCoords.longitude]);
        else startMarker = L.marker([startCoords.latitude, startCoords.longitude], { icon: startIcon }).addTo(map);
      } else if (startMarker) { map.removeLayer(startMarker); startMarker = null; }

      if (selectedDestCoords) {
        if (destMarker) destMarker.setLatLng([selectedDestCoords.lat, selectedDestCoords.lng]);
        else destMarker = L.marker([selectedDestCoords.lat, selectedDestCoords.lng], { icon: endIcon }).addTo(map);
      } else if (destMarker) { map.removeLayer(destMarker); destMarker = null; }

      const origin = startCoords || lastPt;
      if (origin && selectedDestCoords) {
        try {
          const url = 'https://router.project-osrm.org/route/v1/driving/' + origin.longitude + ',' + origin.latitude + ';' + selectedDestCoords.lng + ',' + selectedDestCoords.lat + '?overview=full&geometries=geojson';
          const res = await fetch(url);
          const json = await res.json();
          const coords = json && json.routes && json.routes[0] && json.routes[0].geometry && json.routes[0].geometry.coordinates;
          if (Array.isArray(coords) && coords.length > 1) {
            const pts = coords.map((c) => [c[1], c[0]]);
            if (routeLine) routeLine.setLatLngs(pts);
            else routeLine = L.polyline(pts, { color: '#2563EB', weight: 5, opacity: 0.9 }).addTo(map);
            map.fitBounds(routeLine.getBounds(), { padding: [36, 36] });
            return;
          }
        } catch (_) {}
      }
      if (lastPt) map.panTo([lastPt.latitude, lastPt.longitude]);
    }

    function searchPlaces(target, query) {
      clearTimeout(searchTimer);
      const box = document.getElementById('suggestions');
      if (!query || query.trim().length < 2) { box.style.display = 'none'; return; }
      searchTimer = setTimeout(async () => {
        try {
          const params = new URLSearchParams({ q: query.trim() });
          if (lastPt) { params.set('lat', String(lastPt.latitude)); params.set('lon', String(lastPt.longitude)); }
          let items = [];
          if (token) {
            const apiRes = await fetch('/api/places/search?' + params.toString(), { headers: { Authorization: 'Bearer ' + token } });
            if (apiRes.ok) {
              const j = await apiRes.json();
              items = (j.data || []).map((x) => ({
                label: x.displayName + (x.distanceKm != null ? ' (' + x.distanceKm + ' km)' : ''),
                lat: x.latitude,
                lon: x.longitude
              }));
            }
          }
          if (!items.length) {
            const near = lastPt ? '&lat=' + lastPt.latitude + '&lon=' + lastPt.longitude + '&location_bias_scale=0.5' : '';
            const phRes = await fetch('https://photon.komoot.io/api/?q=' + encodeURIComponent(query.trim()) + '&limit=8' + near).then((r) => r.ok ? r.json() : null);
            if (phRes && Array.isArray(phRes.features)) {
              phRes.features.forEach((f) => {
                const c = f.geometry && f.geometry.coordinates;
                const p = f.properties || {};
                if (!c || c.length < 2) return;
                const label = [p.name, p.suburb || p.locality || p.village || p.town, p.city || p.county, p.state].filter(Boolean).join(', ');
                if (label) items.push({ label, lat: c[1], lon: c[0] });
              });
            }
          }
          if (!items.length) { box.style.display = 'none'; return; }
          box.innerHTML = '';
          items.slice(0, 12).forEach((item) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'sugg-item';
            btn.textContent = item.label;
            btn.addEventListener('click', () => {
              if (target === 'pickup') {
                document.getElementById('pickupInput').value = item.label;
              } else {
                document.getElementById('destInput').value = item.label;
                selectedDestCoords = { lat: item.lat, lng: item.lon };
                drawRouteOnMap();
              }
              box.style.display = 'none';
            });
            box.appendChild(btn);
          });
          box.style.display = 'flex';
        } catch {}
      }, 180);
    }

    async function loadDriverProfileAndHistory() {
      if (!currentDriverUser) return;
      try {
        const res = await fetch('/api/drivers/' + currentDriverUser.id, { headers: { Authorization: 'Bearer ' + token } });
        if (res.ok) {
          const d = (await res.json()).data;
          if (d) {
            currentDriverUser.homeAddress = d.homeAddress || null;
            currentDriverUser.officeAddress = d.officeAddress || null;
            document.getElementById('profName').textContent = d.fullName || '-';
            document.getElementById('profHome').textContent = d.homeAddress || 'Not set';
            document.getElementById('profOffice').textContent = d.officeAddress || 'Not set';
            document.getElementById('profVeh').textContent = d.vehicleRegistration || 'Not Assigned';
            document.getElementById('profModel').textContent = [d.vehicleModel, d.vehicleColour].filter(Boolean).join(' • ') || '-';
            document.getElementById('editFullName').value = d.fullName || '';
            document.getElementById('editHomeAddr').value = d.homeAddress || '';
            document.getElementById('editOfficeAddr').value = d.officeAddress || '';
            document.getElementById('editVehReg').value = d.vehicleRegistration || '';
            document.getElementById('editVehModel').value = d.vehicleModel || '';
            document.getElementById('editVehColour').value = d.vehicleColour || '';
            if (d.rideStatus === 'RIDE_STARTED') {
              document.getElementById('pickupInput').value = d.pickupAddress || '';
              document.getElementById('destInput').value = d.destinationAddress || '';
              if (d.destinationLatitude && d.destinationLongitude) {
                selectedDestCoords = { lat: d.destinationLatitude, lng: d.destinationLongitude };
              }
              if (d.latitude && d.longitude) {
                lastPt = { latitude: d.latitude, longitude: d.longitude, accuracy: 5, capturedAt: d.capturedAt || new Date().toISOString() };
              }
              setActiveRideUi(true);
              drawRouteOnMap();
            }
          }
        }
      } catch (_) {}

      try {
        const hRes = await fetch('/api/rides/history', { headers: { Authorization: 'Bearer ' + token } });
        if (hRes.ok) {
          const rows = (await hRes.json()).data || [];
          document.getElementById('histList').innerHTML = rows.length === 0
            ? 'No rides recorded yet.'
            : rows.slice(0, 12).map((r) =>
                '<div style="padding:8px 0;border-bottom:1px solid #f0f0f0">' +
                  '<strong style="color:#111">' + esc((r.pickupAddress || 'GPS Start') + (r.destinationAddress ? ' → ' + r.destinationAddress : '')) + '</strong>' +
                  '<div>' + (r.status === 'RIDE_STARTED' ? 'Active' : 'Completed') + ' • ' + esc(new Date(r.startTime).toLocaleString()) + '</div>' +
                '</div>'
              ).join('');
        }
      } catch (_) {}
    }

    function applyDriverSession(u) {
      currentDriverUser = u;
      document.getElementById('drvAvatar').textContent = (u.fullName || 'FP').slice(0, 2).toUpperCase();
      document.getElementById('drvName').textContent = u.fullName;
      document.getElementById('drvVeh').textContent = u.vehicle ? (u.vehicle.registrationNumber + ' • ' + u.vehicle.model) : 'No vehicle';
      document.getElementById('loginView').style.display = 'none';
      document.getElementById('appShell').style.display = 'flex';
      document.getElementById('drvLogoutBtn').style.display = 'inline-block';
      socket = io('/', { auth: { token } });
      setTimeout(() => map.invalidateSize(), 60);
      getPos().then((pt) => { lastPt = pt; document.getElementById('gpsPill').textContent = 'GPS ±' + Math.round(pt.accuracy) + 'm'; drawRouteOnMap(); }).catch(() => {});
      loadDriverProfileAndHistory();
    }

    function logoutDriver() {
      if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
      try { localStorage.removeItem('fp_driver_token'); localStorage.removeItem('fp_driver_user'); } catch (_) {}
      location.reload();
    }

    async function login() {
      const mobileNumber = document.getElementById('mobile').value.trim();
      const password = document.getElementById('pass').value;
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber, password, role: 'DRIVER' })
      });
      const json = await res.json();
      if (!res.ok) {
        document.getElementById('loginErr').textContent = json.message || 'Login failed';
        return;
      }
      token = json.data.token;
      const u = json.data.user;
      try { localStorage.setItem('fp_driver_token', token); localStorage.setItem('fp_driver_user', JSON.stringify(u)); } catch (_) {}
      applyDriverSession(u);
    }

    function getPos() {
      return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy || 10, capturedAt: new Date(p.timestamp).toISOString() }),
          reject,
          { enableHighAccuracy: true, timeout: 10000 }
        );
      });
    }

    function setActiveRideUi(active) {
      const pickupVal = document.getElementById('pickupInput').value.trim() || 'Current GPS';
      const destVal = document.getElementById('destInput').value.trim();
      if (active) {
        document.getElementById('routeInputs').style.display = 'none';
        document.getElementById('routeSummary').textContent = pickupVal + (destVal ? ' → ' + destVal : '');
        document.getElementById('routeSummary').style.display = 'block';
        document.getElementById('startBtn').style.display = 'none';
        document.getElementById('endBtn').style.display = 'block';
        document.getElementById('sheetEyebrow').textContent = 'ACTIVE RIDE';
        document.getElementById('sheetTitle').textContent = 'Live GPS Sharing Active';
        document.getElementById('sheetStatePill').textContent = 'Active';
        document.getElementById('sheetStatePill').className = 'pill live';
        document.getElementById('statusBadge').textContent = 'Live';
        document.getElementById('statusBadge').className = 'pill live';
        document.getElementById('syncRow').style.display = 'block';
      } else {
        document.getElementById('routeInputs').style.display = 'block';
        document.getElementById('routeSummary').style.display = 'none';
        document.getElementById('startBtn').style.display = 'block';
        document.getElementById('endBtn').style.display = 'none';
        document.getElementById('sheetEyebrow').textContent = 'READY FOR DISPATCH';
        document.getElementById('sheetTitle').textContent = 'You are Available';
        document.getElementById('sheetStatePill').textContent = 'Idle';
        document.getElementById('sheetStatePill').className = 'pill';
        document.getElementById('statusBadge').textContent = 'Idle';
        document.getElementById('statusBadge').className = 'pill';
      }
    }

    async function startRide() {
      document.getElementById('msg').textContent = '';
      try {
        const pt = await getPos();
        lastPt = pt;
        startCoords = { latitude: pt.latitude, longitude: pt.longitude };
        const pickupAddress = document.getElementById('pickupInput').value.trim() || 'Current GPS Location';
        const destinationAddress = document.getElementById('destInput').value.trim() || undefined;
        const res = await fetch('/api/rides/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({
            ...pt,
            pickupAddress,
            destinationAddress,
            destinationLatitude: selectedDestCoords ? selectedDestCoords.lat : undefined,
            destinationLongitude: selectedDestCoords ? selectedDestCoords.lng : undefined
          })
        });
        if (!res.ok) {
          const j = await res.json();
          if (res.status !== 409) {
            document.getElementById('msg').textContent = j.message || 'Unable to start ride';
            return;
          }
        }
        setActiveRideUi(true);
        drawRouteOnMap();

        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            const p = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy || 10, capturedAt: new Date(pos.timestamp).toISOString() };
            lastPt = p;
            document.getElementById('gpsPill').textContent = 'GPS ±' + Math.round(p.accuracy) + 'm';
            drawRouteOnMap();
            const now = Date.now();
            if (now - lastEmit >= 3000) {
              lastEmit = now;
              if (socket && socket.connected) socket.emit('driver:location:update', p);
              document.getElementById('syncTime').textContent = new Date().toLocaleTimeString();
            }
          },
          (err) => { document.getElementById('msg').textContent = 'GPS error: ' + err.message; },
          { enableHighAccuracy: true, maximumAge: 2000 }
        );
      } catch (_) {
        document.getElementById('msg').textContent = 'Please allow GPS location access in browser settings.';
      }
    }

    async function endRide() {
      if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
      await fetch('/api/rides/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(lastPt || {})
      });
      startCoords = null;
      if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
      setActiveRideUi(false);
      loadDriverProfileAndHistory();
    }

    document.getElementById('loginBtn').addEventListener('click', login);
    document.getElementById('drvLogoutBtn').addEventListener('click', logoutDriver);
    document.getElementById('startBtn').addEventListener('click', startRide);
    document.getElementById('endBtn').addEventListener('click', endRide);
    document.getElementById('privToggleBtn').addEventListener('click', togglePrivacyConsent);
    document.getElementById('refreshHistBtn').addEventListener('click', loadDriverProfileAndHistory);
    document.getElementById('editProfBtn').addEventListener('click', () => {
      document.getElementById('profViewRows').style.display = 'none';
      document.getElementById('profEditForm').style.display = 'flex';
      document.getElementById('profMsg').textContent = '';
    });
    document.getElementById('cancelProfBtn').addEventListener('click', () => {
      document.getElementById('profEditForm').style.display = 'none';
      document.getElementById('profViewRows').style.display = 'block';
    });
    document.getElementById('saveProfBtn').addEventListener('click', async () => {
      if (!currentDriverUser) return;
      const fullName = document.getElementById('editFullName').value.trim();
      const homeAddress = document.getElementById('editHomeAddr').value.trim();
      const officeAddress = document.getElementById('editOfficeAddr').value.trim();
      const reg = document.getElementById('editVehReg').value.trim();
      const model = document.getElementById('editVehModel').value.trim();
      const colour = document.getElementById('editVehColour').value.trim();
      const msg = document.getElementById('profMsg');
      if (!fullName) { msg.style.color = '#dc2626'; msg.textContent = 'Full name is required.'; return; }
      const payload = { fullName, homeAddress: homeAddress || null, officeAddress: officeAddress || null };
      if (reg && model && colour) payload.vehicle = { registrationNumber: reg, model, colour };
      const res = await fetch('/api/drivers/' + currentDriverUser.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(payload)
      });
      if (!res.ok) { msg.style.color = '#dc2626'; msg.textContent = 'Failed to save changes.'; return; }
      document.getElementById('drvName').textContent = fullName;
      document.getElementById('profEditForm').style.display = 'none';
      document.getElementById('profViewRows').style.display = 'block';
      await loadDriverProfileAndHistory();
    });
    document.getElementById('exportDataBtn').addEventListener('click', async () => {
      const res = await fetch('/api/compliance/my-data', { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) return;
      const json = await res.json();
      const blob = new Blob([JSON.stringify(json.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'fleetpulse-my-data.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
    document.getElementById('withdrawConsentBtn').addEventListener('click', async () => {
      if (!confirm('Withdraw DPDP consent? This will suspend processing and sign you out.')) return;
      await fetch('/api/compliance/consent/withdraw', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: '{}' });
      logoutDriver();
    });
    document.getElementById('deleteAccountBtn').addEventListener('click', async () => {
      if (!confirm('Permanently delete your account and ride history?')) return;
      await fetch('/api/compliance/account', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
      logoutDriver();
    });
    document.getElementById('pickupInput').addEventListener('input', (e) => searchPlaces('pickup', e.target.value));
    document.getElementById('destInput').addEventListener('input', (e) => searchPlaces('dest', e.target.value));
    document.getElementById('navHomeBtn').addEventListener('click', () => {
      document.getElementById('homeTab').style.display = 'flex';
      document.getElementById('profileTab').style.display = 'none';
      document.getElementById('navHomeBtn').classList.add('active');
      document.getElementById('navProfileBtn').classList.remove('active');
      setTimeout(() => map.invalidateSize(), 50);
    });
    document.getElementById('navProfileBtn').addEventListener('click', () => {
      document.getElementById('homeTab').style.display = 'none';
      document.getElementById('profileTab').style.display = 'block';
      document.getElementById('navProfileBtn').classList.add('active');
      document.getElementById('navHomeBtn').classList.remove('active');
      loadDriverProfileAndHistory();
    });
    document.getElementById('useGpsBtn').addEventListener('click', async () => {
      try {
        const pt = await getPos();
        lastPt = pt;
        const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=json&lat=' + pt.latitude + '&lon=' + pt.longitude);
        const j = await r.json();
        document.getElementById('pickupInput').value = (j && j.display_name) || 'Current GPS Location';
        drawRouteOnMap();
      } catch (_) {
        document.getElementById('pickupInput').value = 'Current GPS Location';
      }
    });
    document.getElementById('swapAddrBtn').addEventListener('click', () => {
      const p = document.getElementById('pickupInput');
      const d = document.getElementById('destInput');
      const tmp = p.value;
      p.value = d.value;
      d.value = tmp;
      selectedDestCoords = null;
    });
    document.getElementById('routeInputs').addEventListener('click', async (e) => {
      const btn = e.target.closest('.preset-btn');
      if (!btn || btn.id === 'swapAddrBtn') return;
      const target = btn.getAttribute('data-preset-target');
      const kind = btn.getAttribute('data-preset-kind');
      const addr = currentDriverUser ? (kind === 'home' ? currentDriverUser.homeAddress : currentDriverUser.officeAddress) : '';
      if (!addr) {
        document.getElementById('msg').textContent = (kind === 'home' ? 'Home' : 'Office') + ' address is not set for this driver. Type it manually.';
        return;
      }
      document.getElementById('msg').textContent = '';
      if (target === 'pickup') {
        document.getElementById('pickupInput').value = addr;
      } else {
        document.getElementById('destInput').value = addr;
        try {
          const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(addr));
          const list = await r.json();
          if (list && list[0]) {
            selectedDestCoords = { lat: parseFloat(list[0].lat), lng: parseFloat(list[0].lon) };
            drawRouteOnMap();
          }
        } catch (_) {}
      }
    });

    (function restoreDriverSession() {
      try {
        const savedTok = localStorage.getItem('fp_driver_token');
        const savedUser = localStorage.getItem('fp_driver_user');
        if (savedTok && savedUser) {
          token = savedTok;
          applyDriverSession(JSON.parse(savedUser));
        }
      } catch (_) {}
    })();
  </script>
</body>
</html>`;
