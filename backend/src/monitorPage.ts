export const MONITOR_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FleetPulse — Rides Explorer &amp; Live Monitor</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #f3f4f6; color: #111; display: flex; flex-direction: column; height: 100vh; }
    header { background: #0f0f10; color: #fff; padding: 0 24px; height: 54px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-shrink: 0; }
    .brand-group { display: flex; align-items: center; gap: 14px; }
    .brand { font-weight: 800; font-size: 19px; letter-spacing: -0.3px; }
    .brand-sub { color: #d4d4d8; font-size: 14px; font-weight: 500; border-left: 1px solid #3f3f46; padding-left: 14px; }
    .header-right { display: flex; align-items: center; gap: 10px; }
    .nav-tabs { display: flex; background: #27272a; border-radius: 8px; padding: 3px; gap: 4px; }
    .nav-tab { background: transparent; color: #a1a1aa; border: none; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .nav-tab.active { background: #fff; color: #111; }
    .pill { padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #262626; color: #fff; white-space: nowrap; }
    .pill.live { background: #16a34a; color: #fff; }
    .pill.offline { background: #dc2626; color: #fff; }

    /* Auth Overlay / Card */
    #loginSection { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .login-card { width: 100%; max-width: 380px; background: #fff; border: 1px solid #e5e7eb; border-radius: 16px; padding: 24px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
    .login-card h2 { margin: 0 0 6px; font-size: 20px; }
    .login-card p { margin: 0 0 16px; font-size: 13px; color: #6b7280; }
    .field-lbl { display: block; font-size: 11px; font-weight: 700; color: #52525b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 5px; }
    .inp, .sel { width: 100%; height: 38px; padding: 0 12px; border: 1px solid #d4d4d8; border-radius: 8px; font-size: 13px; color: #111; background: #fff; }
    .btn { background: #111; color: #fff; border: none; border-radius: 8px; padding: 0 16px; height: 38px; font-size: 13px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
    .btn:hover { background: #27272a; }
    .btn-light { background: #fff; color: #111; border: 1px solid #d4d4d8; }
    .btn-light:hover { background: #f4f4f5; }
    .btn-sm { height: 30px; padding: 0 10px; font-size: 12px; border-radius: 6px; }

    /* Explorer Workspace */
    #explorerView { flex: 1; display: none; flex-direction: column; overflow: hidden; padding: 16px 24px 0; max-width: 1600px; width: 100%; margin: 0 auto; }
    .top-filters { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
    .filter-group { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; }
    .filter-item { display: flex; flex-direction: column; min-width: 170px; }
    .actions-right { display: flex; align-items: center; gap: 8px; position: relative; }
    .cols-menu { position: absolute; top: 44px; right: 0; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px 12px; box-shadow: 0 10px 25px rgba(0,0,0,0.12); z-index: 50; min-width: 190px; display: none; flex-direction: column; gap: 6px; }
    .cols-menu label { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }

    .summary-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; font-size: 13px; color: #52525b; }
    .summary-count { font-size: 16px; font-weight: 800; color: #111; }

    .search-panel { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px 16px; margin-bottom: 12px; display: flex; flex-direction: row; flex-wrap: nowrap; align-items: flex-end; gap: 12px; }
    .search-box { flex: 2.2; min-width: 0; }
    .filter-row { display: flex; flex: 1.8; flex-wrap: nowrap; gap: 10px; min-width: 0; }
    .filter-row .filter-item { flex: 1; min-width: 0; }

    .table-wrap { flex: 1; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: auto; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; text-align: left; }
    thead th { position: sticky; top: 0; background: #f8fafc; border-bottom: 1px solid #e5e7eb; padding: 11px 14px; font-size: 11px; font-weight: 700; color: #52525b; text-transform: uppercase; letter-spacing: 0.4px; white-space: nowrap; cursor: pointer; user-select: none; }
    thead th:hover { color: #111; }
    tbody td { padding: 13px 14px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; color: #18181b; }
    tbody tr:hover { background: #f9fafb; }
    .state-badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .state-active { background: #dcfce7; color: #15803d; }
    .state-ended { background: #e0f2fe; color: #0369a1; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #52525b; }
    .copy-btn { background: none; border: 1px solid #e5e7eb; border-radius: 5px; padding: 2px 6px; font-size: 11px; cursor: pointer; color: #52525b; margin-left: 4px; }
    .copy-btn:hover { background: #f4f4f5; color: #111; }
    .addr-cell { max-width: 240px; line-height: 1.4; font-size: 12.5px; }

    /* Live Map View */
    #mapView { flex: 1; display: none; min-height: 0; }
    #sidebar { width: 320px; background: #fff; border-right: 1px solid #e5e5e5; padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
    #map { flex: 1; }
    .card { background: #f8fafc; border: 1px solid #e5e5e5; border-radius: 12px; padding: 12px; cursor: pointer; }
    .card.active { border-color: #000; background: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
    .muted { font-size: 12px; color: #717171; }
    .car-icon { background: #000; color: #fff; width: 34px; height: 34px; border-radius: 50%; border: 3px solid #fff; display: flex; align-items: center; justify-content: center; font-size: 16px; box-shadow: 0 3px 10px rgba(0,0,0,0.35); }
    .start-pin { background: #16a34a; color: #fff; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 800; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.25); }

    footer { padding: 6px 24px; font-size: 11px; color: #525252; display: flex; justify-content: space-between; background: #fff; border-top: 1px solid #e5e5e5; flex-shrink: 0; }
    @media (max-width: 768px) {
      #explorerView { padding: 12px; }
      .search-panel { flex-direction: column; align-items: stretch; }
      .filter-row { flex-wrap: wrap; }
      #mapView { flex-direction: column; }
      #sidebar { width: 100%; max-height: 38vh; }
      header { padding: 0 12px; }
      .brand-sub { display: none; }
    }
  </style>
</head>
<body>
  <header>
    <div class="brand-group">
      <div class="brand">FleetPulse</div>
      <div class="brand-sub">Rides Explorer</div>
    </div>
    <div class="header-right">
      <div id="viewSwitcher" class="nav-tabs" style="display:none">
        <button id="tabExplorer" type="button" class="nav-tab active">Rides Explorer</button>
        <button id="tabMap" type="button" class="nav-tab">Live Map</button>
      </div>
      <div id="connBadge" class="pill">Disconnected</div>
      <button id="openRegisterDriverBtn" type="button" class="btn btn-sm" style="display:none;background:#16a34a;color:#fff">+ Register Driver</button>
      <button id="monLogoutBtn" type="button" class="btn btn-sm" style="display:none;background:#27272a;color:#fff;border:1px solid #3f3f46">Sign Out</button>
    </div>
  </header>

  <section id="loginSection">
    <div class="login-card">
      <h2>Admin Sign In</h2>
      <p>Sign in to open Rides Explorer and Live Fleet Monitor.</p>
      <label class="field-lbl" for="mobile">Admin Mobile</label>
      <input id="mobile" class="inp" style="margin-bottom:10px" value="+15550000001" placeholder="Admin Mobile" />
      <label class="field-lbl" for="pass">Password</label>
      <input id="pass" class="inp" style="margin-bottom:14px" type="password" value="Admin@1234" placeholder="Password" />
      <button id="monLoginBtn" type="button" class="btn" style="width:100%">Sign In &amp; Open Explorer</button>
      <div id="loginErr" class="muted" style="color:#dc2626;margin-top:8px"></div>
    </div>
  </section>

  <section id="explorerView">
    <div class="top-filters">
      <div class="filter-group">
        <div class="filter-item">
          <label class="field-lbl" for="productSel">Product</label>
          <select id="productSel" class="sel">
            <option value="ALL">FleetPulse — All Cabs</option>
          </select>
        </div>
        <div class="filter-item">
          <label class="field-lbl" for="startDateInp">Start Date</label>
          <input id="startDateInp" type="date" class="inp" />
        </div>
        <div class="filter-item">
          <label class="field-lbl" for="endDateInp">End Date</label>
          <input id="endDateInp" type="date" class="inp" />
        </div>
        <button id="submitFiltersBtn" type="button" class="btn">Submit</button>
        <button id="resetFiltersBtn" type="button" class="btn btn-light">Reset</button>
      </div>
      <div class="actions-right">
        <button id="downloadCsvBtn" type="button" class="btn btn-light">↓ Download CSV <span id="csvCount">0</span></button>
        <button id="columnsBtn" type="button" class="btn btn-light">Columns ▾</button>
        <div id="columnsMenu" class="cols-menu"></div>
      </div>
    </div>

    <div class="summary-bar">
      <span id="ridesCount" class="summary-count">0 rides</span>
      <span>FleetPulse Live Operations</span>
      <span id="tzLabel"></span>
    </div>

    <div class="search-panel">
      <div class="search-box">
        <label class="field-lbl" for="searchInp">Search</label>
        <input id="searchInp" class="inp" placeholder="Driver name, Mobile, Vehicle Reg, Ride ID, Address — full or partial, comma separated" />
      </div>
      <div class="filter-row">
        <div class="filter-item">
          <label class="field-lbl" for="rideDateFilter">Ride Date</label>
          <select id="rideDateFilter" class="sel"><option value="">All dates</option></select>
        </div>
        <div class="filter-item">
          <label class="field-lbl" for="stateFilter">State</label>
          <select id="stateFilter" class="sel">
            <option value="">All</option>
            <option value="RIDE_STARTED">Active</option>
            <option value="RIDE_ENDED">Completed</option>
          </select>
        </div>
        <div class="filter-item">
          <label class="field-lbl" for="vehicleFilter">Vehicle</label>
          <select id="vehicleFilter" class="sel"><option value="">All vehicles</option></select>
        </div>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead id="ridesThead"></thead>
        <tbody id="ridesTbody"></tbody>
      </table>
    </div>
  </section>

  <main id="mapView">
    <aside id="sidebar">
      <div id="driverDetailPanel" style="display:none;flex-direction:column;gap:10px"></div>
      <div id="driversList" style="display:flex;flex-direction:column;gap:10px"></div>
    </aside>
    <div id="map"></div>
  </main>

  <div id="registerDriverModal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:2000;align-items:center;justify-content:center;padding:16px">
    <div class="login-card" style="max-width:780px;width:100%;max-height:92vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <h2 style="margin:0">Register New Driver</h2>
        <button id="closeRegisterDriverBtn" type="button" class="btn btn-light btn-sm">✕</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px 16px;margin-bottom:14px">
        <div>
          <label class="field-lbl" for="regFullName">Full Name</label>
          <input id="regFullName" class="inp" placeholder="Driver Full Name" />
        </div>
        <div>
          <label class="field-lbl" for="regMobile">Mobile Number</label>
          <input id="regMobile" class="inp" placeholder="+919876543210" />
        </div>
        <div>
          <label class="field-lbl" for="regPass">Password (min 6 chars)</label>
          <input id="regPass" type="password" class="inp" placeholder="Driver password" />
        </div>
        <div>
          <label class="field-lbl" for="regDob">Date of Birth (18+)</label>
          <input id="regDob" type="date" class="inp" />
        </div>
        <div>
          <label class="field-lbl" for="regHomeAddress">Home Address</label>
          <input id="regHomeAddress" class="inp" placeholder="Home address" />
        </div>
        <div>
          <label class="field-lbl" for="regOfficeAddress">Office Address</label>
          <input id="regOfficeAddress" class="inp" placeholder="Office address" />
        </div>
        <div>
          <label class="field-lbl" for="regVehReg">Vehicle Registration</label>
          <input id="regVehReg" class="inp" placeholder="MH-12-AB-1234" />
        </div>
        <div>
          <label class="field-lbl" for="regVehModel">Model</label>
          <input id="regVehModel" class="inp" placeholder="Swift Dzire" />
        </div>
        <div>
          <label class="field-lbl" for="regVehColour">Colour</label>
          <input id="regVehColour" class="inp" placeholder="White" />
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:10px;align-items:center">
        <div id="regDriverMsg" class="muted" style="flex:1"></div>
        <button id="submitRegisterDriverBtn" type="button" class="btn" style="min-width:200px">Create Driver Account</button>
      </div>
    </div>
  </div>

  <footer>
    <span>Analytics &amp; Session Replay: <strong id="monPrivState">Disabled (Default)</strong></span>
    <span><a href="/privacy-policy" style="color:#111;font-weight:600">Privacy Policy</a> • <a href="/terms-and-conditions" style="color:#111;font-weight:600">Terms</a> • <button id="monPrivBtn" type="button" style="background:none;border:none;color:#111;font-weight:700;cursor:pointer;text-decoration:underline;padding:0">Privacy Preferences</button></span>
  </footer>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script src="/socket.io/socket.io.js"></script>
  <script>
    const map = L.map('map').setView([19.88, 74.48], 13);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles © Esri', maxZoom: 19 }).addTo(map);
    const markers = {};
    const startMarkers = {};
    const destMarkers = {};
    const routes = {};
    const plannedLines = {};
    const osrmRouteCache = {};
    let token = '';
    let drivers = [];
    let allRides = [];
    let filteredRides = [];
    let sortKey = 'startTime';
    let sortDir = -1;

    const COLUMNS = [
      { key: 'driverName', label: 'Driver Name', visible: true },
      { key: 'rideDate', label: 'Ride Date', visible: true },
      { key: 'startTime', label: 'Start Time', visible: true },
      { key: 'endTime', label: 'End Time', visible: true },
      { key: 'vehicleRegistration', label: 'Vehicle', visible: true },
      { key: 'id', label: 'Ride ID', visible: true },
      { key: 'pickupAddress', label: 'Pickup Address', visible: true },
      { key: 'destinationAddress', label: 'Destination Address', visible: true },
      { key: 'homeAddress', label: 'Home Address', visible: true },
      { key: 'officeAddress', label: 'Office Address', visible: true },
      { key: 'status', label: 'State', visible: true },
      { key: 'actions', label: 'Action', visible: true }
    ];

    try {
      document.getElementById('tzLabel').textContent = 'times in ' + Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch (_) {}

    const carIcon = L.divIcon({ className: '', html: '<div class="car-icon">🚕</div>', iconSize: [34, 34], iconAnchor: [17, 17] });
    const startIcon = L.divIcon({ className: '', html: '<div class="start-pin">START</div>', iconSize: [54, 24], iconAnchor: [27, 12] });
    const destIcon = L.divIcon({ className: '', html: '<div class="start-pin" style="background:#dc2626">END</div>', iconSize: [48, 24], iconAnchor: [24, 12] });

    function esc(v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function switchView(view) {
      const exp = document.getElementById('explorerView');
      const mapEl = document.getElementById('mapView');
      const tExp = document.getElementById('tabExplorer');
      const tMap = document.getElementById('tabMap');
      try { localStorage.setItem('fp_admin_view', view); } catch (_) {}
      if (view === 'map') {
        exp.style.display = 'none';
        mapEl.style.display = 'flex';
        tExp.classList.remove('active');
        tMap.classList.add('active');
        setTimeout(() => map.invalidateSize(), 60);
      } else {
        mapEl.style.display = 'none';
        exp.style.display = 'flex';
        tMap.classList.remove('active');
        tExp.classList.add('active');
      }
    }

    function logoutAdmin() {
      token = '';
      try {
        localStorage.removeItem('fp_admin_token');
        localStorage.removeItem('fp_admin_view');
        localStorage.removeItem('fp_admin_driver_id');
      } catch (_) {}
      location.reload();
    }

    async function enterAuthenticatedMonitor(viewOverride, driverIdOverride) {
      document.getElementById('loginSection').style.display = 'none';
      document.getElementById('viewSwitcher').style.display = 'flex';
      document.getElementById('openRegisterDriverBtn').style.display = 'inline-flex';
      document.getElementById('monLogoutBtn').style.display = 'inline-flex';
      renderColumnsMenu();
      const targetView = viewOverride || 'explorer';
      switchView(targetView);
      const ok = await loadRides();
      if (!ok) {
        logoutAdmin();
        return;
      }
      await loadDrivers();
      if (targetView === 'map' && driverIdOverride) {
        focusDriver(driverIdOverride);
      }
      connectSocket();
    }

    async function login() {
      const mobileNumber = document.getElementById('mobile').value.trim();
      const password = document.getElementById('pass').value;
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber, password, role: 'ADMIN' })
      });
      const json = await res.json();
      if (!res.ok) {
        document.getElementById('loginErr').textContent = json.message || 'Login failed';
        return;
      }
      token = json.data.token;
      try { localStorage.setItem('fp_admin_token', token); } catch (_) {}
      await enterAuthenticatedMonitor('explorer', null);
    }

    async function loadRides() {
      const sDate = document.getElementById('startDateInp').value;
      const eDate = document.getElementById('endDateInp').value;
      const params = new URLSearchParams();
      if (sDate) params.set('startDate', sDate + 'T00:00:00.000Z');
      if (eDate) params.set('endDate', eDate + 'T23:59:59.999Z');
      const qs = params.toString() ? '?' + params.toString() : '';
      const res = await fetch('/api/rides/history' + qs, { headers: { Authorization: 'Bearer ' + token } });
      if (res.status === 401 || res.status === 403) return false;
      if (!res.ok) return true;
      const json = await res.json();
      allRides = json.data || [];
      populateFilterDropdowns();
      applyFilters();
      return true;
    }

    function fmtDate(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function fmtTime(iso) {
      if (!iso) return '—';
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }

    function populateFilterDropdowns() {
      const dates = Array.from(new Set(allRides.map((r) => fmtDate(r.startTime)))).filter((x) => x !== '—');
      const vehicles = Array.from(new Set(allRides.map((r) => r.vehicleRegistration).filter(Boolean)));
      const dateSel = document.getElementById('rideDateFilter');
      const vehSel = document.getElementById('vehicleFilter');
      const curDate = dateSel.value;
      const curVeh = vehSel.value;
      dateSel.innerHTML = '<option value="">All dates</option>' + dates.map((d) => '<option value="' + esc(d) + '">' + esc(d) + '</option>').join('');
      vehSel.innerHTML = '<option value="">All vehicles</option>' + vehicles.map((v) => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
      dateSel.value = curDate;
      vehSel.value = curVeh;
    }

    function applyFilters() {
      const rawSearch = document.getElementById('searchInp').value.trim().toLowerCase();
      const terms = rawSearch ? rawSearch.split(',').map((s) => s.trim()).filter(Boolean) : [];
      const dateVal = document.getElementById('rideDateFilter').value;
      const stateVal = document.getElementById('stateFilter').value;
      const vehVal = document.getElementById('vehicleFilter').value;

      filteredRides = allRides.filter((r) => {
        if (dateVal && fmtDate(r.startTime) !== dateVal) return false;
        if (stateVal && r.status !== stateVal) return false;
        if (vehVal && r.vehicleRegistration !== vehVal) return false;
        if (terms.length > 0) {
          const hay = [r.driverName, r.mobileNumber, r.vehicleRegistration, r.vehicleModel, r.id, r.pickupAddress, r.destinationAddress, r.homeAddress, r.officeAddress]
            .filter(Boolean).join(' ').toLowerCase();
          if (!terms.some((t) => hay.includes(t))) return false;
        }
        return true;
      });

      filteredRides.sort((a, b) => {
        const av = a[sortKey] || '';
        const bv = b[sortKey] || '';
        if (av < bv) return -1 * sortDir;
        if (av > bv) return 1 * sortDir;
        return 0;
      });

      document.getElementById('ridesCount').textContent = filteredRides.length + (filteredRides.length === 1 ? ' ride' : ' rides');
      document.getElementById('csvCount').textContent = String(filteredRides.length);
      renderTable();
    }

    function renderColumnsMenu() {
      const menu = document.getElementById('columnsMenu');
      menu.innerHTML = COLUMNS.map((c, idx) =>
        '<label><input type="checkbox" data-col-idx="' + idx + '"' + (c.visible ? ' checked' : '') + ' /> ' + esc(c.label) + '</label>'
      ).join('');
    }

    function renderTable() {
      const visibleCols = COLUMNS.filter((c) => c.visible);
      document.getElementById('ridesThead').innerHTML = '<tr>' + visibleCols.map((c) =>
        '<th data-sort-key="' + esc(c.key) + '">' + esc(c.label) + (sortKey === c.key ? (sortDir === 1 ? ' ▲' : ' ▼') : '') + '</th>'
      ).join('') + '</tr>';

      if (filteredRides.length === 0) {
        document.getElementById('ridesTbody').innerHTML = '<tr><td colspan="' + visibleCols.length + '" style="text-align:center;color:#6b7280;padding:32px">No rides match your filters.</td></tr>';
        return;
      }

      document.getElementById('ridesTbody').innerHTML = filteredRides.map((r) => {
        const shortId = (r.id || '').slice(0, 8) + '…' + (r.id || '').slice(-4);
        const cells = {
          driverName: '<strong>' + esc(r.driverName || 'Driver') + '</strong><div class="muted">' + esc(r.mobileNumber || '') + '</div>',
          rideDate: esc(fmtDate(r.startTime)),
          startTime: esc(fmtTime(r.startTime)),
          endTime: esc(fmtTime(r.endTime)),
          vehicleRegistration: '<strong>' + esc(r.vehicleRegistration || '—') + '</strong><div class="muted">' + esc(r.vehicleModel || '') + '</div>',
          id: '<span class="mono">' + esc(shortId) + '</span><button type="button" class="copy-btn" data-copy-id="' + esc(r.id) + '">Copy</button>',
          pickupAddress: '<div class="addr-cell">' + esc(r.pickupAddress || 'Current GPS Location') + '</div>',
          destinationAddress: '<div class="addr-cell">' + esc(r.destinationAddress || '—') + '</div>',
          homeAddress: '<div class="addr-cell">' + esc(r.homeAddress || '—') + '</div>',
          officeAddress: '<div class="addr-cell">' + esc(r.officeAddress || '—') + '</div>',
          status: r.status === 'RIDE_STARTED'
            ? '<span class="state-badge state-active">Active</span>'
            : '<span class="state-badge state-ended">Completed</span>',
          actions: '<button type="button" class="btn btn-light btn-sm" data-watch-driver="' + esc(r.driverId) + '">Live Map</button>'
        };
        return '<tr>' + visibleCols.map((c) => '<td>' + (cells[c.key] || '') + '</td>').join('') + '</tr>';
      }).join('');
    }

    function downloadCsv() {
      const headers = ['Ride ID', 'Driver Name', 'Mobile', 'Vehicle', 'Ride Date', 'Start Time', 'End Time', 'Pickup Address', 'Destination Address', 'Home Address', 'Office Address', 'State'];
      const rows = filteredRides.map((r) => [
        r.id, r.driverName, r.mobileNumber || '', r.vehicleRegistration || '',
        fmtDate(r.startTime), fmtTime(r.startTime), fmtTime(r.endTime),
        r.pickupAddress || '', r.destinationAddress || '', r.homeAddress || '', r.officeAddress || '',
        r.status === 'RIDE_STARTED' ? 'Active' : 'Completed'
      ]);
      const csv = [headers, ...rows].map((row) =>
        row.map((cell) => '"' + String(cell == null ? '' : cell).replace(/"/g, '""') + '"').join(',')
      ).join('\\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fleetpulse-rides-' + new Date().toISOString().slice(0, 10) + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    async function loadDrivers() {
      const res = await fetch('/api/drivers', { headers: { Authorization: 'Bearer ' + token } });
      const json = await res.json();
      drivers = json.data || [];
      renderDrivers();
      for (const d of drivers) {
        if (d.activeRideId) {
          await loadRideRoute(d.id, d.activeRideId);
        }
        if (d.latitude && d.longitude) {
          updateMarker(d.id, d.fullName, d.vehicleRegistration, d.latitude, d.longitude, d.capturedAt);
        }
      }
    }

    async function loadRideRoute(driverId, rideId) {
      const res = await fetch('/api/rides/' + rideId + '/route', { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) return;
      const json = await res.json();
      const r = json.data;
      const coords = [];
      if (r.startLat && r.startLng) {
        coords.push([r.startLat, r.startLng]);
        if (!startMarkers[driverId]) {
          startMarkers[driverId] = L.marker([r.startLat, r.startLng], { icon: startIcon }).addTo(map);
        } else {
          startMarkers[driverId].setLatLng([r.startLat, r.startLng]);
        }
      }
      (r.points || []).forEach((p) => coords.push([p.latitude, p.longitude]));
      if (routes[driverId]) {
        routes[driverId].setLatLngs(coords);
      } else {
        routes[driverId] = L.polyline(coords, { color: '#000000', weight: 4, opacity: 0.85 }).addTo(map);
      }
      if (r.destinationLat && r.destinationLng) {
        if (!destMarkers[driverId]) {
          destMarkers[driverId] = L.marker([r.destinationLat, r.destinationLng], { icon: destIcon }).addTo(map).bindPopup('<b>Destination</b><br/>' + esc(r.destinationAddress || ''));
        } else {
          destMarkers[driverId].setLatLng([r.destinationLat, r.destinationLng]);
        }
        if (r.startLat && r.startLng) {
          const cacheKey = rideId + ':' + r.startLat + ',' + r.startLng + '->' + r.destinationLat + ',' + r.destinationLng;
          let planPts = osrmRouteCache[cacheKey];
          if (!planPts) {
            try {
              const osrmUrl = 'https://router.project-osrm.org/route/v1/driving/' +
                r.startLng + ',' + r.startLat + ';' + r.destinationLng + ',' + r.destinationLat +
                '?overview=full&geometries=geojson';
              const osrmRes = await fetch(osrmUrl);
              if (osrmRes.ok) {
                const osrmJson = await osrmRes.json();
                const coordsGeo = osrmJson && osrmJson.routes && osrmJson.routes[0] && osrmJson.routes[0].geometry && osrmJson.routes[0].geometry.coordinates;
                if (Array.isArray(coordsGeo) && coordsGeo.length > 1) {
                  planPts = coordsGeo.map((c) => [c[1], c[0]]);
                  osrmRouteCache[cacheKey] = planPts;
                }
              }
            } catch (_) {}
          }
          if (!planPts) {
            planPts = [[r.startLat, r.startLng], [r.destinationLat, r.destinationLng]];
          }
          if (plannedLines[driverId]) plannedLines[driverId].setLatLngs(planPts);
          else plannedLines[driverId] = L.polyline(planPts, { color: '#2563EB', weight: 4, opacity: 0.8 }).addTo(map);
        }
      }
    }

    function updateMarker(id, name, reg, lat, lng, ts) {
      const label = '<b>' + esc(name) + '</b><br/>' + esc(reg || '') + '<br/>Updated: ' + esc(new Date(ts).toLocaleTimeString());
      if (markers[id]) {
        markers[id].setLatLng([lat, lng]).setPopupContent(label);
      } else {
        markers[id] = L.marker([lat, lng], { icon: carIcon }).addTo(map).bindPopup(label).openPopup();
      }
      if (routes[id]) {
        routes[id].addLatLng([lat, lng]);
      }
    }

    function renderDrivers() {
      const el = document.getElementById('driversList');
      el.innerHTML = drivers.map((d) => {
        const isLive = d.rideStatus === 'RIDE_STARTED';
        return '<div class="card ' + (isLive ? 'active' : '') + '" data-driver-id="' + esc(d.id) + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center">' +
            '<strong>' + esc(d.fullName) + '</strong>' +
            '<span class="pill ' + (isLive ? 'live' : '') + '">' + (isLive ? 'ACTIVE RIDE' : esc(d.availabilityStatus)) + '</span>' +
          '</div>' +
          '<div class="muted">' + esc(d.vehicleRegistration || 'No Vehicle') + ' • ' + esc(d.vehicleModel || '') + '</div>' +
          (isLive && (d.pickupAddress || d.destinationAddress)
            ? '<div class="muted" style="color:#111;font-weight:600;margin-top:2px">' + esc(d.pickupAddress || 'GPS') + (d.destinationAddress ? ' → ' + esc(d.destinationAddress) : '') + '</div>'
            : '') +
          '<div class="muted">Last GPS: ' + esc(d.capturedAt ? new Date(d.capturedAt).toLocaleTimeString() : 'Waiting...') + '</div>' +
        '</div>';
      }).join('');
    }

    function renderDriverDetail(id) {
      const d = drivers.find((x) => x.id === id);
      const panel = document.getElementById('driverDetailPanel');
      const list = document.getElementById('driversList');
      if (!d) return;

      const driverRides = allRides.filter((r) => r.driverId === id);
      const isLive = d.rideStatus === 'RIDE_STARTED';
      const phone = d.mobileNumber || 'N/A';

      panel.innerHTML =
        '<div style="display:flex;gap:8px">' +
          '<button type="button" id="backToDriversBtn" class="btn btn-light btn-sm" style="flex:1">← All Drivers</button>' +
          '<button type="button" id="backToExplorerBtn" class="btn btn-light btn-sm" style="flex:1">← Rides Explorer</button>' +
        '</div>' +
        '<div class="card active" style="cursor:default">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
            '<strong style="font-size:15px">' + esc(d.fullName) + '</strong>' +
            '<span class="pill ' + (isLive ? 'live' : '') + '">' + (isLive ? 'ACTIVE RIDE' : esc(d.availabilityStatus || 'OFFLINE')) + '</span>' +
          '</div>' +
          '<div class="muted" style="margin-bottom:4px"><strong>Contact:</strong> <a href="tel:' + esc(phone) + '" style="color:#111;font-weight:700;text-decoration:none">' + esc(phone) + '</a></div>' +
          (d.homeAddress ? '<div class="muted" style="margin-bottom:4px"><strong>Home:</strong> ' + esc(d.homeAddress) + '</div>' : '') +
          (d.officeAddress ? '<div class="muted" style="margin-bottom:4px"><strong>Office:</strong> ' + esc(d.officeAddress) + '</div>' : '') +
          '<div class="muted" style="margin-bottom:4px"><strong>Vehicle:</strong> ' + esc(d.vehicleRegistration || 'N/A') + ' • ' + esc(d.vehicleModel || '') + (d.vehicleColour ? ' (' + esc(d.vehicleColour) + ')' : '') + '</div>' +
          '<div class="muted"><strong>Last GPS:</strong> ' + esc(d.capturedAt ? new Date(d.capturedAt).toLocaleString() : 'Waiting...') + '</div>' +
        '</div>' +
        '<div style="font-size:11px;font-weight:800;color:#52525b;text-transform:uppercase;letter-spacing:0.5px;margin-top:4px">Past &amp; Active Rides (' + driverRides.length + ')</div>' +
        (driverRides.length === 0
          ? '<div class="muted">No rides recorded for this driver.</div>'
          : driverRides.slice(0, 15).map((r) =>
              '<div class="card" style="cursor:default;padding:10px">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
                  '<span style="font-size:12px;font-weight:700">' + esc(fmtDate(r.startTime)) + ' • ' + esc(fmtTime(r.startTime)) + (r.endTime ? ' – ' + esc(fmtTime(r.endTime)) : '') + '</span>' +
                  '<span class="state-badge ' + (r.status === 'RIDE_STARTED' ? 'state-active' : 'state-ended') + '">' + (r.status === 'RIDE_STARTED' ? 'Active' : 'Completed') + '</span>' +
                '</div>' +
                '<div class="muted" style="color:#111">' + esc(r.pickupAddress || 'GPS Start') + (r.destinationAddress ? ' → ' + esc(r.destinationAddress) : '') + '</div>' +
              '</div>'
            ).join(''));

      list.style.display = 'none';
      panel.style.display = 'flex';
    }

    function showAllDriversList() {
      try { localStorage.removeItem('fp_admin_driver_id'); } catch (_) {}
      document.getElementById('driverDetailPanel').style.display = 'none';
      document.getElementById('driversList').style.display = 'flex';
    }

    function focusDriver(id) {
      try { localStorage.setItem('fp_admin_driver_id', id); } catch (_) {}
      renderDriverDetail(id);
      if (markers[id]) {
        map.setView(markers[id].getLatLng(), 15);
        markers[id].openPopup();
      }
    }

    function connectSocket() {
      const badge = document.getElementById('connBadge');
      const socket = io('/', { auth: { token } });
      socket.on('connect', () => { badge.textContent = 'LIVE SOCKET'; badge.className = 'pill live'; });
      socket.on('disconnect', () => { badge.textContent = 'DISCONNECTED'; badge.className = 'pill offline'; });
      socket.on('driver:ride:started', () => { loadDrivers(); loadRides(); });
      socket.on('driver:ride:ended', () => { loadDrivers(); loadRides(); });
      socket.on('admin:location:updated', (p) => {
        const d = drivers.find((x) => x.id === p.driverId);
        if (d) {
          d.latitude = p.latitude; d.longitude = p.longitude; d.capturedAt = p.capturedAt;
          renderDrivers();
          updateMarker(d.id, d.fullName, d.vehicleRegistration, p.latitude, p.longitude, p.capturedAt);
        } else {
          loadDrivers();
        }
      });
    }

    let monAnalyticsConsent = false;
    const monPrivKey = localStorage.getItem('fp_priv_key') || ('mon-' + Math.random().toString(36).slice(2, 10));
    localStorage.setItem('fp_priv_key', monPrivKey);
    fetch('/api/compliance/privacy-preferences?subjectKey=' + encodeURIComponent(monPrivKey))
      .then((r) => r.json())
      .then((j) => {
        if (j && j.data) {
          monAnalyticsConsent = Boolean(j.data.analyticsConsent);
          document.getElementById('monPrivState').textContent = monAnalyticsConsent ? 'Enabled (Opted In)' : 'Disabled (Default)';
        }
      }).catch(() => {});
    async function toggleMonitorPrivacy() {
      monAnalyticsConsent = !monAnalyticsConsent;
      await fetch('/api/compliance/privacy-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectKey: monPrivKey, analyticsConsent: monAnalyticsConsent, sessionReplayConsent: false })
      });
      document.getElementById('monPrivState').textContent = monAnalyticsConsent ? 'Enabled (Opted In)' : 'Disabled (Default)';
    }

    document.getElementById('monLoginBtn').addEventListener('click', login);
    document.getElementById('monLogoutBtn').addEventListener('click', logoutAdmin);
    document.getElementById('monPrivBtn').addEventListener('click', toggleMonitorPrivacy);
    document.getElementById('tabExplorer').addEventListener('click', () => switchView('explorer'));
    document.getElementById('tabMap').addEventListener('click', () => switchView('map'));
    document.getElementById('submitFiltersBtn').addEventListener('click', loadRides);
    document.getElementById('resetFiltersBtn').addEventListener('click', () => {
      document.getElementById('startDateInp').value = '';
      document.getElementById('endDateInp').value = '';
      document.getElementById('searchInp').value = '';
      document.getElementById('rideDateFilter').value = '';
      document.getElementById('stateFilter').value = '';
      document.getElementById('vehicleFilter').value = '';
      loadRides();
    });
    document.getElementById('searchInp').addEventListener('input', applyFilters);
    document.getElementById('rideDateFilter').addEventListener('change', applyFilters);
    document.getElementById('stateFilter').addEventListener('change', applyFilters);
    document.getElementById('vehicleFilter').addEventListener('change', applyFilters);
    document.getElementById('downloadCsvBtn').addEventListener('click', downloadCsv);
    document.getElementById('columnsBtn').addEventListener('click', () => {
      const m = document.getElementById('columnsMenu');
      m.style.display = m.style.display === 'flex' ? 'none' : 'flex';
    });
    document.getElementById('columnsMenu').addEventListener('change', (e) => {
      const idx = e.target.getAttribute('data-col-idx');
      if (idx !== null) {
        COLUMNS[Number(idx)].visible = e.target.checked;
        renderTable();
      }
    });
    document.getElementById('ridesThead').addEventListener('click', (e) => {
      const th = e.target.closest('[data-sort-key]');
      if (!th) return;
      const key = th.getAttribute('data-sort-key');
      if (key === 'actions') return;
      if (sortKey === key) sortDir *= -1;
      else { sortKey = key; sortDir = 1; }
      applyFilters();
    });
    document.getElementById('ridesTbody').addEventListener('click', (e) => {
      const copyBtn = e.target.closest('[data-copy-id]');
      if (copyBtn) {
        const id = copyBtn.getAttribute('data-copy-id');
        if (navigator.clipboard) navigator.clipboard.writeText(id).catch(() => {});
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1200);
        return;
      }
      const watchBtn = e.target.closest('[data-watch-driver]');
      if (watchBtn) {
        const drvId = watchBtn.getAttribute('data-watch-driver');
        switchView('map');
        setTimeout(() => focusDriver(drvId), 120);
      }
    });
    document.getElementById('driversList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-driver-id]');
      if (card) focusDriver(card.getAttribute('data-driver-id'));
    });
    document.getElementById('driverDetailPanel').addEventListener('click', (e) => {
      if (e.target.closest('#backToDriversBtn')) showAllDriversList();
      else if (e.target.closest('#backToExplorerBtn')) switchView('explorer');
    });

    document.getElementById('openRegisterDriverBtn').addEventListener('click', () => {
      document.getElementById('regDriverMsg').textContent = '';
      document.getElementById('registerDriverModal').style.display = 'flex';
    });
    document.getElementById('closeRegisterDriverBtn').addEventListener('click', () => {
      document.getElementById('registerDriverModal').style.display = 'none';
    });
    document.getElementById('submitRegisterDriverBtn').addEventListener('click', async () => {
      const msgEl = document.getElementById('regDriverMsg');
      const fullName = document.getElementById('regFullName').value.trim();
      const mobileNumber = document.getElementById('regMobile').value.trim();
      const password = document.getElementById('regPass').value;
      const dateOfBirth = document.getElementById('regDob').value.trim();
      const homeAddress = document.getElementById('regHomeAddress').value.trim();
      const officeAddress = document.getElementById('regOfficeAddress').value.trim();
      const regNo = document.getElementById('regVehReg').value.trim();
      const model = document.getElementById('regVehModel').value.trim();
      const colour = document.getElementById('regVehColour').value.trim();
      msgEl.style.color = '#dc2626';
      if (!fullName || !mobileNumber || password.length < 6) {
        msgEl.textContent = 'Full name, mobile number, and password (6+ chars) are required.';
        return;
      }
      const payload = { fullName, mobileNumber, password };
      if (dateOfBirth) payload.dateOfBirth = dateOfBirth;
      if (homeAddress) payload.homeAddress = homeAddress;
      if (officeAddress) payload.officeAddress = officeAddress;
      if (regNo && model && colour) {
        payload.vehicle = { registrationNumber: regNo, model, colour };
      }
      const res = await fetch('/api/drivers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) {
        msgEl.textContent = json.message || 'Failed to register driver.';
        return;
      }
      msgEl.style.color = '#16a34a';
      msgEl.textContent = 'Driver registered successfully!';
      document.getElementById('regFullName').value = '';
      document.getElementById('regMobile').value = '';
      document.getElementById('regPass').value = '';
      document.getElementById('regDob').value = '';
      document.getElementById('regHomeAddress').value = '';
      document.getElementById('regOfficeAddress').value = '';
      document.getElementById('regVehReg').value = '';
      document.getElementById('regVehModel').value = '';
      document.getElementById('regVehColour').value = '';
      await loadDrivers();
      setTimeout(() => { document.getElementById('registerDriverModal').style.display = 'none'; }, 700);
    });

    (function restoreAdminSession() {
      try {
        const savedToken = localStorage.getItem('fp_admin_token');
        if (savedToken) {
          token = savedToken;
          const savedView = localStorage.getItem('fp_admin_view') || 'explorer';
          const savedDriver = localStorage.getItem('fp_admin_driver_id') || null;
          enterAuthenticatedMonitor(savedView, savedDriver);
        }
      } catch (_) {}
    })();
  </script>
</body>
</html>`;
