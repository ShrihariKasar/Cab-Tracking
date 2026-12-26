# FleetPulse — Cab Live Tracking & Ride-Sharing Platform

Corporate cab live GPS tracking and ride-sharing platform built with **Django 5 + `python-socketio` + Uvicorn ASGI** (`backend-django/`), **React 18 + TypeScript + Vite** (`admin/` web portals for Admin, Driver, and Passenger), and **React Native + TypeScript** (`mobile/` Android & iOS app).

## Live Hosted Links (Production Backend — Render)

- **Admin Live Monitor:** https://fleetpulse-backend-w864.onrender.com/monitor
- **Driver Web Portal:** https://fleetpulse-backend-w864.onrender.com/driver
- **User / Passenger Portal:** https://fleetpulse-backend-w864.onrender.com/user
- **API Base URL:** `https://fleetpulse-backend-w864.onrender.com/api` (default in the mobile app)
- **Health Check:** https://fleetpulse-backend-w864.onrender.com/api/health
- **Privacy Policy:** https://fleetpulse-backend-w864.onrender.com/privacy-policy
- **Terms & Conditions:** https://fleetpulse-backend-w864.onrender.com/terms-and-conditions

## Monorepo Structure

- `backend-django/` — Django 5 + ASGI (`uvicorn`) + `python-socketio` backend: REST API, real-time GPS & ride WebSocket events, SQLite/PostgreSQL database, JWT authentication, and dynamic serving of the built `admin/dist/` web portals
- `admin/` — React 18 + TypeScript + Vite web application providing three portals:
  - `/monitor` — Admin Fleet Console (sidebar navigation, dashboard, live vehicle map, driver registration, fixed route management, seat & booking management, ride history)
  - `/driver` — Driver Web Portal (live GPS ride tracking, multi-stop & fixed routes, home/office address presets, car type & seat availability management, passenger OTP verification, ride history, editable profile)
  - `/user` — Passenger Web Portal (stop-aware ride search, visual car seat layout, seat booking with OTP confirmation, seat-switch requests, delay / not-coming status updates, ride history, editable profile)
- `mobile/` — Shared React Native + TypeScript app (Android & iOS, Driver & Admin roles, background GPS tracking, offline queue, Keychain/Keystore token storage, road-following maps, place search, ride history, profile & vehicle editing)
- `scripts/` — Helper scripts such as `start-field-test.ps1`
- `screenshots/` — Mobile UI (`375×812`) and live field-test screenshots
- `documentation/` — Setup, API, database, GPS tracking, security, and deployment documentation

## Key Features

- **Real-Time Live Tracking:** Live GPS streaming over Socket.IO with road-following OSRM routes, moving vehicle markers, driver contact details, and recent ride history.
- **Multi-Stop & Fixed Routes:** Drivers and admins can configure start/end points, middle stops, and fixed recurring routes with assigned stop members; passengers can search rides matching their pickup and drop-off stops.
- **Visual Seat Layout & OTP Verification:** Interactive car seat map (with right-hand driver orientation) showing open/taken seats. Confirming a seat generates a passenger OTP to share with the driver for boarding verification.
- **Passenger Ride Controls:** Delay (`+10m`) and `Not Coming` notifications, plus seat-switch requests with reasons.
- **Persistent Sessions & Tabs:** Login sessions and active portal tabs (`Active`, `Ride History`, `Profile`, and Admin sidebar views) persist across browser refreshes.

## Quick Start (Local Development & LAN Field Test)

### 1. Build the Web Portals (`admin/`)
`backend-django` serves the compiled bundle from `admin/dist/`:
```powershell
cd admin
npm install
npm run build
```

### 2. Configure, Migrate & Run Backend (`backend-django/`)
```powershell
cd backend-django
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

python manage.py migrate
python manage.py migrate_sql
python manage.py seed_data

.\.venv\Scripts\uvicorn.exe fleetpulse.asgi:application --host 0.0.0.0 --port 4000
```

Seeded test accounts:
- **Admin:** `+15550000001` / `Admin@1234`
- **Driver:** `+15550000002` / `Driver@1234` (`KA-01-AB-1234`)

### 3. Open Local or LAN Portals
- **Admin Monitor:** `http://localhost:4000/monitor` (or `http://<YOUR_LAN_IP>:4000/monitor`)
- **Driver Portal:** `http://localhost:4000/driver` (or `http://<YOUR_LAN_IP>:4000/driver`)
- **User Portal:** `http://localhost:4000/user` (or `http://<YOUR_LAN_IP>:4000/user`)

## Additional Commands

### Web Frontend Dev Server (`admin/`)
```powershell
cd admin
npm run dev
npm run typecheck
```

### Mobile App (`mobile/`)
```powershell
cd mobile
npm install --legacy-peer-deps
npm start
# In another terminal:
npm run android
# Or on macOS for iOS:
npm run ios
```

### Mobile Typecheck & Tests
```powershell
cd mobile
npm run typecheck
npm test
```

## Live Field-Test Screenshots

| Laptop Admin Monitor (receiving live 4G GPS from phone) | Road-Following OSRM Route (`https://fleetpulse-backend-w864.onrender.com/monitor`) |
| :---: | :---: |
| <img src="screenshots/live-field-test-monitor.jpg" width="460" alt="Live Field Test Admin Monitor" /> | <img src="screenshots/live-route-osrm-monitor.jpg" width="460" alt="Live Admin Monitor Road-Following Route" /> |

## Mobile App Screenshots (`375×812`)

### Authentication & Driver App

| Login & Registration | Distance-Ranked Place Search | Active Ride (Start to End + Live Vehicle) |
| :---: | :---: | :---: |
| <img src="screenshots/mobile-login-updated.png" width="240" alt="Updated Login Screen" /> | <img src="screenshots/mobile-driver-search-updated.png" width="240" alt="Updated Place Search with Distance" /> | <img src="screenshots/mobile-active-ride-start-to-end.png" width="240" alt="Updated Active Ride Start to End with Live Vehicle" /> |

| Driver Profile, Vehicle Edit & Ride History |
| :---: |
| <img src="screenshots/mobile-profile-privacy-updated.jpg" width="240" alt="Updated Driver Profile, Vehicle Edit and Privacy" /> |

### Admin Fleet & Live Tracking

| Fleet & Driver List | Active Rides | Driver Details |
| :---: | :---: | :---: |
| <img src="screenshots/admin-drivers.png" width="240" alt="Admin Drivers" /> | <img src="screenshots/admin-active-rides.png" width="240" alt="Admin Active Rides" /> | <img src="screenshots/admin-driver-details.png" width="240" alt="Admin Driver Details" /> |

| Admin Live Map (Start to End + Moving Cab) | Admin Profile |
| :---: | :---: |
| <img src="screenshots/mobile-admin-live-map-updated.png" width="240" alt="Updated Admin Live Map Start to End" /> | <img src="screenshots/admin-profile.png" width="240" alt="Admin Profile" /> |

## Documentation

- [MVP Setup & Testing Report](documentation/MVP_SETUP_AND_TESTING_REPORT.md)
- [API Documentation](documentation/API_DOCUMENTATION.md)
- [Database Schema](documentation/DATABASE_SCHEMA.md)
- [GPS Tracking Architecture](documentation/GPS_TRACKING.md)
- [Security Architecture](documentation/SECURITY.md)
- [Deployment & Release Checklist](documentation/DEPLOYMENT.md)
