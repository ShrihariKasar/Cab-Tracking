# FleetPulse — Corporate Cab Dispatch, Live Tracking & Mobility Platform

Corporate cab dispatch, live GPS tracking, and employee commute platform built with **Django 5 + `python-socketio` + Uvicorn ASGI** (`backend/`), **React 18 + TypeScript + Vite** (`admin/` web portals for Admin, Master Admin, Driver, and Passenger), and **React Native 0.75 + TypeScript** (`mobile/` Android & iOS app).

## Live Hosted Links (Production — Render)

- **Admin & Master Admin Console:** https://fleetpulse-backend-w864.onrender.com/monitor
- **Driver Web Portal:** https://fleetpulse-backend-w864.onrender.com/driver
- **User / Passenger Portal:** https://fleetpulse-backend-w864.onrender.com/user
- **API Base URL:** `https://fleetpulse-backend-w864.onrender.com/api`
- **Health Check:** https://fleetpulse-backend-w864.onrender.com/api/health
- **Latest Android APK Releases:** https://github.com/ShrihariKasar/Cab-Tracking/releases/latest

## Monorepo Structure

- `backend/` — Django 5 + ASGI (`uvicorn`) + `python-socketio` backend: REST API, real-time Socket.IO dispatch & GPS sync, SQLite/PostgreSQL migrations & seeders, Argon2id password hashing, RBAC (`ADMIN`, `MASTER_ADMIN`, `DRIVER`, `CUSTOMER`), Service Worker (`/sw.js`), Web Manifest (`/manifest.webmanifest`), and static serving of the compiled web portals (`admin/dist/` / `backend/portal_dist/`).
- `admin/` — React 18 + TypeScript + Vite web application providing three portals:
  - `/monitor` — Admin & Master Admin Fleet Command Center (Executive KPIs, Read-Only Master Overview & company switcher, Ride Requests & Location-Based User Clubbing, Live Vehicle Tracking, Vehicles with 2D Car & 2+2 Bus Seat Maps, Users, Drivers, Fixed Routes, Notifications)
  - `/driver` — Driver Cockpit (live GPS sharing, seat occupancy bar, stop-wise route map, assigned passenger stops, VR Call, Start Trip & Complete & Free Seat, Trip History with status filters, Profile)
  - `/user` — Passenger Portal (Book Now & Schedule Calendar with Weekly/Monthly views, Scheduled Rides list, Admin-assigned pickup/drop, 2-hour attendance rule, Reschedule & Cancel confirmations, Night Guard badge, Emergency SOS with live link, Ride History with filters, VR Call, Profile)
- `mobile/` — React Native + TypeScript Android & iOS app (User & Driver roles, map-first Dribbble-inspired UI, real-time Socket.IO sync with Web portals, Android system notification tray alerts, in-place APK update banner via GitHub Releases, background GPS tracking, VR Call, SOS).
- `screenshots/` — Latest Web Portal, Mobile App, and live field-test screenshots.
- `documentation/` — Setup, API, database, GPS tracking, security, and deployment documentation.
- `FleetPulse_Login_Details.pdf` — Printable directory of all seeded Admin, Master Admin, Driver, and User login credentials.

## Key Features

- **Real-Time Bi-Directional Sync (Mobile ↔ Web):** Ride requests, car assignments, trip starts/completions, reschedules, attendance updates, and live GPS stream instantly across Mobile App, Web Admin, Web Driver, and Web User via Socket.IO (`dispatch:updated` & `admin:location:updated`).
- **Location-Based User Clubbing & 2D Seat Maps:** Admin clubs passengers sharing the same corridor and assigns Hatchbacks, Sedans, SUVs, 7-Seaters, or 2+2 Buses with visual seat occupancy maps.
- **Commute Rules & Safety:**
  - Admin-assigned Pickup & Drop locations (read-only for passengers).
  - Duplicate same-route ride prevention with one-tap **Reschedule Existing Ride** prompt.
  - 6:00 PM same-day booking cutoff and 2-hour attendance rule (`I am Coming` / `Not Coming`).
  - Automatic **Guard Assigned** safety tag for female passengers travelling between 7:00 PM and 7:00 AM.
  - **VR Call** virtual bridge icon (raw mobile numbers stay hidden on ride cards) and **Emergency SOS** with live tracking link.
- **Cross-Device Notifications:**
  - **Android Mobile App:** Native Android system notification panel alerts (`LocalNotificationModule`).
  - **Desktop / Laptop & Mobile Browsers:** Root Service Worker (`/sw.js`) + Web App Manifest (`/manifest.webmanifest`) delivering OS notifications on desktop Chrome/Edge/Firefox and Android Chrome mobile browsers, plus sound chime and unread tab counter.
- **In-Place Mobile App Updates:** GitHub Actions publishes versioned `.apk` files directly to GitHub Releases; the app checks `/api/app/version` and lets users update in-place without uninstalling or losing login data.
- **RBAC & Security:** Login-only portals (Admin-managed accounts & password changes), Read-Only `MASTER_ADMIN` overview across all admins/companies, Argon2id password hashing, rate limiting, and security headers.

## Quick Start (Local Development)

### 1. Build the Web Portals (`admin/`)
`npm run build` compiles `admin/dist/` and mirrors it into `backend/portal_dist/` for Render deploys:
```powershell
cd admin
npm install
npm run build
```

### 2. Configure, Migrate & Run Backend (`backend/`)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

python manage.py migrate_sql
python manage.py seed_data

python -m uvicorn fleetpulse.asgi:application --host 0.0.0.0 --port 4000
```

### Seeded Test Accounts (Full List in `FleetPulse_Login_Details.pdf`)
- **Admin:** `+15550000001` / `Admin@1234`
- **Master Admin (Read-Only):** `+15550000000` / `Master@1234`
- **Drivers (14 Pune accounts):** `+15550000002` (and 13 more) / `Fleet@1234`
- **Users (35 Pune accounts):** `+15550000003` (and 34 more) / `Fleet@1234`

### 3. Open Local Portals
- **Admin Console:** `http://localhost:4000/monitor`
- **Driver Portal:** `http://localhost:4000/driver`
- **User Portal:** `http://localhost:4000/user`

## Mobile App Commands (`mobile/`)

```powershell
cd mobile
npm install --legacy-peer-deps
npm run typecheck
npm test
npm start
# In another terminal:
npm run android
```

---

## Latest Web Portal Screenshots

| Admin Console — Ride Requests, KPIs & Location-Based User Clubbing | User Portal — Schedule Ride & Active Rides |
| :---: | :---: |
| <img src="screenshots/web-admin-dispatch-latest.png" width="460" alt="Admin Console Ride Requests and Location-Based Clubbing" /> | <img src="screenshots/web-user-schedule-latest.png" width="460" alt="User Portal Schedule Ride and Active Rides" /> |

| User Portal — Book a Ride & Ride Status | Live Field-Test Road-Following Route (`/monitor`) |
| :---: | :---: |
| <img src="screenshots/web-user-rides-latest.png" width="460" alt="User Portal Book a Ride" /> | <img src="screenshots/live-route-osrm-monitor.jpg" width="460" alt="Live Admin Monitor Road-Following Route" /> |

## Latest Mobile App Screenshots

| Schedule Pickup (Weekly / Monthly Calendar) | Book & Schedule Ride (Admin-Assigned Route) | Active Rides & Assigned Vehicle |
| :---: | :---: | :---: |
| <img src="screenshots/mobile-schedule-pickup-latest.jpg" width="240" alt="Mobile Schedule Pickup Calendar" /> | <img src="screenshots/mobile-book-ride-latest.jpg" width="240" alt="Mobile Book and Schedule Ride" /> | <img src="screenshots/mobile-active-rides-latest.jpg" width="240" alt="Mobile Active Rides and Assigned Vehicle" /> |

| Live Field-Test Admin Monitor (4G GPS) | Active Ride Live Map | Driver Profile & Privacy |
| :---: | :---: | :---: |
| <img src="screenshots/live-field-test-monitor.jpg" width="260" alt="Live Field Test Monitor" /> | <img src="screenshots/mobile-active-ride-start-to-end.png" width="220" alt="Mobile Active Ride Map" /> | <img src="screenshots/mobile-profile-privacy-updated.jpg" width="220" alt="Mobile Driver Profile and Privacy" /> |

## Documentation

- [Login Credentials PDF](FleetPulse_Login_Details.pdf)
- [MVP Setup & Testing Report](documentation/MVP_SETUP_AND_TESTING_REPORT.md)
- [API Documentation](documentation/API_DOCUMENTATION.md)
- [Database Schema](documentation/DATABASE_SCHEMA.md)
- [GPS Tracking Architecture](documentation/GPS_TRACKING.md)
- [Security Architecture](documentation/SECURITY.md)
- [Deployment & Release Checklist](documentation/DEPLOYMENT.md)
