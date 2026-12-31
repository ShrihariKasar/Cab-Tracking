import json
import math
import os
import secrets
from datetime import datetime, timedelta, timezone
import requests as http_requests
from asgiref.sync import async_to_sync
from django.http import JsonResponse
from .auth import json_body, require_admin, require_auth
from .db import execute, fetch_all, fetch_one
from .infra import GEOCODE_CB, cache_get, cache_set
from .socket_gateway import sio

_DISPATCH_TABLE_READY = False
_APP_TZ = timezone(timedelta(minutes=int(os.getenv("APP_TZ_OFFSET_MINUTES", "330"))))


def _now_app_tz() -> datetime:
    return datetime.now(_APP_TZ)


def _haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))


def auto_complete_arrived_drops(driver_id: str, lat: float, lng: float, radius_m: float = 150.0):
    """Automatically complete individual boarded passengers when driver reaches their drop."""
    if not driver_id or lat is None or lng is None:
        return []
    try:
        ensure_dispatch_table()
        rows = fetch_all(
            """
            SELECT rr.id, rr.customer_id, rr.drop_address, rr.drop_lat, rr.drop_lng,
                   c.full_name AS customer_name
            FROM ride_requests rr
            LEFT JOIN customers c ON c.id::text = rr.customer_id
            WHERE rr.driver_id = %s
              AND rr.status = 'IN_PROGRESS'
              AND COALESCE(rr.otp_verified, 0) = 1
              AND rr.drop_lat IS NOT NULL AND rr.drop_lng IS NOT NULL
            """,
            [driver_id],
        )
        if not rows:
            return []
        drv_row = fetch_one(
            "SELECT d.full_name, v.registration_number FROM drivers d LEFT JOIN vehicles v ON v.driver_id = d.id WHERE d.id = %s",
            [driver_id],
        )
        drv_name = (drv_row or {}).get("full_name") or "Driver"
        veh_reg = (drv_row or {}).get("registration_number") or "Assigned Car"
        now_iso = datetime.now(timezone.utc).isoformat()
        completed_ids: list[str] = []
        from .views_notifications import create_notification

        for rr in rows:
            dist = _haversine_m(float(lat), float(lng), float(rr["drop_lat"]), float(rr["drop_lng"]))
            if dist <= radius_m:
                execute(
                    """
                    UPDATE ride_requests
                    SET status = 'COMPLETED',
                        actual_arrived_at = COALESCE(actual_arrived_at, %s),
                        actual_drop_at = COALESCE(actual_drop_at, %s),
                        updated_at = %s
                    WHERE id = %s
                    """,
                    [now_iso, now_iso, now_iso, rr["id"]],
                )
                cust_name = rr.get("customer_name") or "Passenger"
                drop_addr = rr.get("drop_address") or "Drop Location"
                create_notification(
                    "ADMIN",
                    "ALL",
                    "Passenger Dropped — Trip Completed",
                    f"{cust_name} reached drop ({drop_addr}) · {veh_reg} (Driver: {drv_name}). Seat freed.",
                    "success",
                )
                create_notification(
                    "CUSTOMER",
                    rr["customer_id"],
                    "Trip Completed — Reached Drop",
                    f"You have reached your drop location ({drop_addr}). Thank you for riding with FleetPulse!",
                    "success",
                )
                create_notification(
                    "DRIVER",
                    driver_id,
                    "Passenger Dropped",
                    f"{cust_name} reached drop ({drop_addr}). Seat freed.",
                    "success",
                )
                _emit_dispatch_update("STATUS_CHANGED", {"requestId": rr["id"], "status": "COMPLETED", "customerId": rr["customer_id"], "driverId": driver_id})
                completed_ids.append(rr["id"])

        if completed_ids:
            still_live = fetch_one(
                "SELECT id FROM ride_requests WHERE driver_id = %s AND status = 'IN_PROGRESS' LIMIT 1",
                [driver_id],
            )
            if not still_live:
                execute("UPDATE drivers SET availability_status = 'AVAILABLE' WHERE id = %s", [driver_id])
        return completed_ids
    except Exception:
        return []


def _sync_driver_vehicle_seats(driver_id: str | None) -> list[str]:
    """Recompute active occupied_seats for a driver's vehicle & fleet_vehicles row."""
    if not driver_id:
        return []
    active_rows = fetch_all(
        "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
        [driver_id],
    )
    used: list[str] = []
    for row in active_rows:
        used.extend(_parse_seats(row.get("assigned_seats")))
    used_json = json.dumps(used)
    veh = fetch_one("SELECT id::text AS id, registration_number FROM vehicles WHERE driver_id = %s", [driver_id])
    if veh:
        execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [used_json, veh["id"]])
        if veh.get("registration_number"):
            execute("UPDATE fleet_vehicles SET occupied_seats = %s WHERE registration_number = %s", [used_json, veh["registration_number"]])
    return used


def _emit_dispatch_update(kind: str, meta: dict | None = None):
    try:
        async_to_sync(sio.emit)("dispatch:updated", {"kind": kind, **(meta or {})})
    except Exception:
        pass

SEATS_BY_TYPE = {
    "Sedan": ["1A", "2A", "2B", "2C"],
    "Hatchback": ["1A", "2A", "2B", "2C"],
    "SUV": ["1A", "2A", "2B", "2C", "3A", "3B"],
    "7 Seater": ["1A", "2A", "2B", "2C", "3A", "3B"],
    "Bus": [f"{r}{c}" for r in range(1, 16) for c in ("A", "B", "C", "D")],
}


def ensure_dispatch_table():
    global _DISPATCH_TABLE_READY
    if _DISPATCH_TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS ride_requests (
            id TEXT PRIMARY KEY,
            customer_id TEXT NOT NULL,
            pickup_address TEXT NOT NULL,
            drop_address TEXT NOT NULL,
            pickup_lat REAL,
            pickup_lng REAL,
            drop_lat REAL,
            drop_lng REAL,
            request_type TEXT NOT NULL DEFAULT 'NOW',
            scheduled_at TEXT,
            seats_requested INTEGER NOT NULL DEFAULT 1,
            notes TEXT,
            status TEXT NOT NULL DEFAULT 'PENDING',
            driver_id TEXT,
            vehicle_id TEXT,
            assigned_seats TEXT DEFAULT '[]',
            attendance_status TEXT DEFAULT 'COMING',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    for col_def in (
        "ALTER TABLE ride_requests ADD COLUMN attendance_status TEXT DEFAULT 'COMING'",
        "ALTER TABLE ride_requests ADD COLUMN last_driver_id TEXT",
        "ALTER TABLE ride_requests ADD COLUMN cancelled_by_role TEXT",
        "ALTER TABLE ride_requests ADD COLUMN cancel_reason TEXT",
        "ALTER TABLE ride_requests ADD COLUMN cancelled_at TEXT",
        "ALTER TABLE ride_requests ADD COLUMN boarding_otp TEXT",
        "ALTER TABLE ride_requests ADD COLUMN otp_verified INTEGER DEFAULT 0",
        "ALTER TABLE ride_requests ADD COLUMN driver_accepted INTEGER DEFAULT 0",
        "ALTER TABLE ride_requests ADD COLUMN actual_pickup_at TEXT",
        "ALTER TABLE ride_requests ADD COLUMN actual_arrived_at TEXT",
        "ALTER TABLE ride_requests ADD COLUMN actual_drop_at TEXT",
        "ALTER TABLE ride_requests ADD COLUMN driver_accepted_at TEXT",
        "ALTER TABLE ride_requests ADD COLUMN was_reassigned INTEGER DEFAULT 0",
    ):
        try:
            execute(col_def)
        except Exception:
            pass
    _DISPATCH_TABLE_READY = True


def _parse_seats(raw):
    if isinstance(raw, list):
        return raw
    if isinstance(raw, str):
        try:
            p = json.loads(raw)
            return p if isinstance(p, list) else []
        except Exception:
            return []
    return []


def _geocode_place(query: str):
    q = (query or "").strip()
    if not q:
        return None, None
    cache_key = f"geo:{q.lower()}"
    cached = cache_get(cache_key)
    if isinstance(cached, list) and len(cached) == 2:
        return cached[0], cached[1]
    if not GEOCODE_CB.allow():
        return None, None
    try:
        from .services.place_search import ola_geocode
        ola_lat, ola_lng = ola_geocode(q)
        if ola_lat is not None and ola_lng is not None:
            GEOCODE_CB.record_success()
            cache_set(cache_key, [ola_lat, ola_lng], ttl_seconds=86400)
            return ola_lat, ola_lng
    except Exception:
        pass
    try:
        r = http_requests.get(
            "https://photon.komoot.io/api/",
            params={"q": q, "limit": 1},
            timeout=4,
            headers={"User-Agent": "FleetPulse/1.0"},
        )
        feats = r.json().get("features") or []
        if feats:
            coords = feats[0].get("geometry", {}).get("coordinates") or []
            if len(coords) >= 2:
                lat, lng = float(coords[1]), float(coords[0])
                GEOCODE_CB.record_success()
                cache_set(cache_key, [lat, lng], ttl_seconds=86400)
                return lat, lng
    except Exception:
        GEOCODE_CB.record_failure()
    try:
        r = http_requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": q, "format": "json", "limit": 1},
            timeout=4,
            headers={"User-Agent": "FleetPulse/1.0"},
        )
        arr = r.json() or []
        if arr:
            lat, lng = float(arr[0]["lat"]), float(arr[0]["lon"])
            GEOCODE_CB.record_success()
            cache_set(cache_key, [lat, lng], ttl_seconds=86400)
            return lat, lng
    except Exception:
        GEOCODE_CB.record_failure()
    return None, None


def _car_stops_for_driver(driver_id: str):
    rows = fetch_all(
        """
        SELECT rr.id, rr.customer_id AS "customerId", rr.pickup_address AS "pickupAddress",
               rr.drop_address AS "dropAddress", rr.pickup_lat AS "pickupLat", rr.pickup_lng AS "pickupLng",
               rr.drop_lat AS "dropLat", rr.drop_lng AS "dropLng", rr.request_type AS "requestType",
               rr.scheduled_at AS "scheduledAt", rr.seats_requested AS "seatsRequested",
               rr.assigned_seats AS "assignedSeats", rr.status, rr.notes,
               CASE WHEN rr.boarding_otp IS NOT NULL AND rr.boarding_otp != '' THEN 1 ELSE 0 END AS "otpRequired",
               COALESCE(rr.otp_verified, 0) AS "otpVerified",
               COALESCE(rr.driver_accepted, 0) AS "driverAccepted",
               c.full_name AS "customerName", c.gender AS "customerGender"
        FROM ride_requests rr
        JOIN customers c ON c.id::text = rr.customer_id
        WHERE rr.driver_id = %s AND rr.status IN ('ASSIGNED', 'IN_PROGRESS')
        ORDER BY rr.created_at ASC
        """,
        [driver_id],
    )
    stops = []
    used_seats = []
    for r in rows:
        seats = _parse_seats(r.get("assignedSeats"))
        used_seats.extend(seats)
        r["assignedSeats"] = seats
        stops.append({
            "requestId": r["id"],
            "customerName": r["customerName"],
            "seats": seats,
            "kind": "PICKUP",
            "label": r["pickupAddress"],
            "lat": r["pickupLat"],
            "lng": r["pickupLng"],
            "scheduledAt": r["scheduledAt"],
            "status": r["status"],
        })
        stops.append({
            "requestId": r["id"],
            "customerName": r["customerName"],
            "seats": seats,
            "kind": "DROP",
            "label": r["dropAddress"],
            "lat": r["dropLat"],
            "lng": r["dropLng"],
            "scheduledAt": r["scheduledAt"],
            "status": r["status"],
        })
    return rows, stops, used_seats


@require_auth
def dispatch_requests(request):
    ensure_dispatch_table()
    role = request.auth_user.get("role")
    sub = request.auth_user.get("sub")

    if request.method == "GET":
        if role == "CUSTOMER":
            rows = fetch_all(
                """
                SELECT rr.id, rr.pickup_address AS "pickupAddress", rr.drop_address AS "dropAddress",
                       rr.pickup_lat AS "pickupLat", rr.pickup_lng AS "pickupLng",
                       rr.drop_lat AS "dropLat", rr.drop_lng AS "dropLng",
                       rr.request_type AS "requestType", rr.scheduled_at AS "scheduledAt",
                       rr.seats_requested AS "seatsRequested", rr.notes, rr.status,
                       COALESCE(rr.attendance_status, 'COMING') AS "attendanceStatus",
                       rr.driver_id AS "driverId", rr.assigned_seats AS "assignedSeats",
                       rr.boarding_otp AS "boardingOtp", COALESCE(rr.otp_verified, 0) AS "otpVerified",
                       COALESCE(rr.driver_accepted, 0) AS "driverAccepted",
                       rr.created_at AS "createdAt",
                       c.gender AS "customerGender",
                       d.full_name AS "driverName",
                       v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel",
                       COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats",
                       dl.latitude AS "driverLat", dl.longitude AS "driverLng"
                FROM ride_requests rr
                JOIN customers c ON c.id::text = rr.customer_id
                LEFT JOIN drivers d ON d.id::text = rr.driver_id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                LEFT JOIN driver_locations dl ON dl.driver_id = d.id
                WHERE rr.customer_id = %s
                ORDER BY rr.created_at DESC
                """,
                [sub],
            )
            car_cache: dict[str, tuple] = {}
            for r in rows:
                r["assignedSeats"] = _parse_seats(r.get("assignedSeats"))
                did = r.get("driverId")
                if did:
                    if did not in car_cache:
                        car_cache[did] = _car_stops_for_driver(did)
                    _, car_stops, used_seats = car_cache[did]
                    r["carStops"] = car_stops
                    r["carFilledSeats"] = len(used_seats)
                else:
                    r["carStops"] = []
                    r["carFilledSeats"] = 0
            page = max(1, int(request.GET.get("page") or 1))
            limit = min(100, max(1, int(request.GET.get("limit") or 50)))
            start = (page - 1) * limit
            return JsonResponse({"success": True, "data": rows[start : start + limit], "pagination": {"page": page, "limit": limit, "total": len(rows)}})

        if role == "DRIVER":
            reqs, car_stops, used_seats = _car_stops_for_driver(sub)
            drv = fetch_one(
                """
                SELECT d.id::text, d.full_name AS "fullName", d.mobile_number AS "mobileNumber",
                       v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel",
                       COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats",
                       dl.latitude, dl.longitude
                FROM drivers d
                LEFT JOIN vehicles v ON v.driver_id = d.id
                LEFT JOIN driver_locations dl ON dl.driver_id = d.id
                WHERE d.id = %s
                """,
                [sub],
            )
            history = fetch_all(
                """
                SELECT rr.id, rr.customer_id AS "customerId", rr.pickup_address AS "pickupAddress", rr.drop_address AS "dropAddress",
                       rr.request_type AS "requestType", rr.scheduled_at AS "scheduledAt",
                       rr.seats_requested AS "seatsRequested", rr.assigned_seats AS "assignedSeats",
                       rr.status, rr.updated_at AS "updatedAt",
                       c.full_name AS "customerName", c.gender AS "customerGender"
                FROM ride_requests rr
                JOIN customers c ON c.id::text = rr.customer_id
                WHERE (rr.driver_id = %s OR rr.last_driver_id = %s) AND rr.status IN ('COMPLETED', 'CANCELLED', 'NOT_COMING')
                ORDER BY rr.updated_at DESC LIMIT 50
                """,
                [sub, sub],
            )
            for h in history:
                h["assignedSeats"] = _parse_seats(h.get("assignedSeats"))
            return JsonResponse({
                "success": True,
                "data": {
                    "driver": drv,
                    "requests": reqs,
                    "carStops": car_stops,
                    "filledSeats": len(used_seats),
                    "totalSeats": (drv or {}).get("totalSeats", 4),
                    "history": history,
                },
            })

        if role in ("ADMIN", "MASTER_ADMIN"):
            rows = fetch_all(
                """
                SELECT rr.id, rr.customer_id AS "customerId",
                       rr.pickup_address AS "pickupAddress", rr.drop_address AS "dropAddress",
                       rr.pickup_lat AS "pickupLat", rr.pickup_lng AS "pickupLng",
                       rr.drop_lat AS "dropLat", rr.drop_lng AS "dropLng",
                       rr.request_type AS "requestType", rr.scheduled_at AS "scheduledAt",
                       rr.seats_requested AS "seatsRequested", rr.notes, rr.status,
                       COALESCE(rr.attendance_status, 'COMING') AS "attendanceStatus",
                       rr.driver_id AS "driverId", rr.last_driver_id AS "lastDriverId",
                       rr.assigned_seats AS "assignedSeats", rr.cancelled_by_role AS "cancelledByRole",
                       rr.cancel_reason AS "cancelReason", rr.cancelled_at AS "cancelledAt",
                       COALESCE(rr.otp_verified, 0) AS "otpVerified",
                       COALESCE(rr.driver_accepted, 0) AS "driverAccepted",
                       COALESCE(rr.was_reassigned, 0) AS "wasReassigned",
                       rr.driver_accepted_at AS "driverAcceptedAt",
                       rr.actual_pickup_at AS "actualPickupAt",
                       rr.actual_arrived_at AS "actualArrivedAt",
                       rr.actual_drop_at AS "actualDropAt",
                       rr.created_at AS "createdAt", rr.updated_at AS "updatedAt",
                       c.full_name AS "customerName", c.mobile_number AS "customerMobile", c.gender AS "customerGender",
                       c.preferred_time AS "scheduledPickupTime", c.preferred_drop_time AS "scheduledDropTime",
                       d.full_name AS "driverName", d.mobile_number AS "driverMobile", d.photo_url AS "driverPhotoUrl",
                       COALESCE(d.internet_connected, TRUE) AS "driverInternetConnected",
                       COALESCE(d.gps_enabled, FALSE) AS "driverGpsEnabled",
                       dl.latitude AS "driverLat", dl.longitude AS "driverLng", dl.last_synced_at AS "driverLastSyncedAt",
                       v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel",
                       COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats"
                FROM ride_requests rr
                JOIN customers c ON c.id::text = rr.customer_id
                LEFT JOIN drivers d ON d.id::text = COALESCE(rr.driver_id, rr.last_driver_id)
                LEFT JOIN driver_locations dl ON dl.driver_id = d.id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                WHERE COALESCE(rr.attendance_status, 'COMING') != 'ABSENT_HIDDEN'
                ORDER BY rr.created_at DESC
                """
            )
            for r in rows:
                r["assignedSeats"] = _parse_seats(r.get("assignedSeats"))
            cancelled_rows = fetch_all(
                """
                SELECT rr.id, rr.customer_id AS "customerId",
                       rr.pickup_address AS "pickupAddress", rr.drop_address AS "dropAddress",
                       rr.pickup_lat AS "pickupLat", rr.pickup_lng AS "pickupLng",
                       rr.drop_lat AS "dropLat", rr.drop_lng AS "dropLng",
                       rr.request_type AS "requestType", rr.scheduled_at AS "scheduledAt",
                       rr.seats_requested AS "seatsRequested", rr.notes, rr.status,
                       COALESCE(rr.attendance_status, 'COMING') AS "attendanceStatus",
                       COALESCE(rr.driver_id, rr.last_driver_id) AS "driverId",
                       rr.assigned_seats AS "assignedSeats", rr.cancelled_by_role AS "cancelledByRole",
                       rr.cancel_reason AS "cancelReason", rr.cancelled_at AS "cancelledAt",
                       COALESCE(rr.otp_verified, 0) AS "otpVerified",
                       COALESCE(rr.driver_accepted, 0) AS "driverAccepted",
                       COALESCE(rr.was_reassigned, 0) AS "wasReassigned",
                       rr.driver_accepted_at AS "driverAcceptedAt",
                       rr.actual_pickup_at AS "actualPickupAt",
                       rr.actual_arrived_at AS "actualArrivedAt",
                       rr.actual_drop_at AS "actualDropAt",
                       rr.created_at AS "createdAt", rr.updated_at AS "updatedAt",
                       c.full_name AS "customerName", c.mobile_number AS "customerMobile", c.gender AS "customerGender",
                       c.preferred_time AS "scheduledPickupTime", c.preferred_drop_time AS "scheduledDropTime",
                       d.full_name AS "driverName", d.mobile_number AS "driverMobile", d.photo_url AS "driverPhotoUrl",
                       COALESCE(d.internet_connected, TRUE) AS "driverInternetConnected",
                       COALESCE(d.gps_enabled, FALSE) AS "driverGpsEnabled",
                       dl.latitude AS "driverLat", dl.longitude AS "driverLng", dl.last_synced_at AS "driverLastSyncedAt",
                       v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel",
                       COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats"
                FROM ride_requests rr
                JOIN customers c ON c.id::text = rr.customer_id
                LEFT JOIN drivers d ON d.id::text = COALESCE(rr.driver_id, rr.last_driver_id)
                LEFT JOIN driver_locations dl ON dl.driver_id = d.id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                WHERE rr.status IN ('CANCELLED', 'NOT_COMING') OR COALESCE(rr.attendance_status, 'COMING') = 'ABSENT_HIDDEN'
                ORDER BY rr.updated_at DESC
                """
            )
            for r in cancelled_rows:
                r["assignedSeats"] = _parse_seats(r.get("assignedSeats"))
            cars = fetch_all(
                """
                SELECT d.id::text AS "driverId", d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                       d.availability_status AS "availabilityStatus", d.internet_connected AS "internetConnected",
                       v.id::text AS "vehicleId", v.registration_number AS "vehicleRegistration",
                       v.model AS "vehicleModel", COALESCE(v.car_type, 'Sedan') AS "carType",
                       COALESCE(v.total_seats, 4) AS "totalSeats",
                       dl.latitude, dl.longitude
                FROM drivers d
                LEFT JOIN vehicles v ON v.driver_id = d.id
                LEFT JOIN driver_locations dl ON dl.driver_id = d.id
                ORDER BY d.full_name ASC
                """
            )
            for c in cars:
                reqs_c, car_stops, used_seats = _car_stops_for_driver(c["driverId"])
                c["filledSeats"] = len(used_seats)
                c["usedSeats"] = used_seats
                c["carStops"] = car_stops
                c["activeRequests"] = reqs_c
            return JsonResponse({"success": True, "data": {"requests": rows, "cancelledRequests": cancelled_rows, "cars": cars}})

        return JsonResponse({"success": False, "message": "Access denied"}, status=403)

    if request.method == "POST":
        if role not in ("CUSTOMER", "ADMIN"):
            return JsonResponse({"success": False, "message": "Employee or Admin access required"}, status=403)
        body = json_body(request)
        is_admin_booking = role == "ADMIN"
        target_customer_id = (body.get("customerId") or "").strip() if is_admin_booking else sub
        if not target_customer_id:
            return JsonResponse({"success": False, "message": "Please select an employee"}, status=400)
        pickup = (body.get("pickupAddress") or "").strip()
        drop = (body.get("dropAddress") or "").strip()
        req_type = (body.get("requestType") or "NOW").strip().upper()
        if req_type not in ("NOW", "SCHEDULED"):
            req_type = "NOW"
        scheduled_at = (body.get("scheduledAt") or "").strip() or None
        seats_req = max(1, min(6, int(body.get("seatsRequested") or 1)))
        notes = (body.get("notes") or "").strip() or None
        cust_row = fetch_one(
            "SELECT full_name, preferred_pickup, preferred_drop, home_address, office_address, preferred_time, preferred_drop_time FROM customers WHERE id = %s",
            [target_customer_id],
        )
        if not cust_row:
            return JsonResponse({"success": False, "message": "Employee not found"}, status=404)
        assigned_pickup = ((cust_row or {}).get("preferred_pickup") or (cust_row or {}).get("home_address") or "").strip()
        assigned_drop = ((cust_row or {}).get("preferred_drop") or (cust_row or {}).get("office_address") or "").strip()
        assigned_time = ((cust_row or {}).get("preferred_time") or "").strip()
        if is_admin_booking:
            pickup = pickup or assigned_pickup
            drop = drop or assigned_drop
        else:
            if assigned_pickup and assigned_drop:
                pickup = assigned_pickup
                drop = assigned_drop
        if not pickup or not drop:
            return JsonResponse({"success": False, "message": "Pickup and Drop locations are required"}, status=400)
        if req_type == "SCHEDULED" and not scheduled_at:
            return JsonResponse({"success": False, "message": "Schedule date & time is required"}, status=400)
        if not is_admin_booking and req_type == "SCHEDULED" and scheduled_at and assigned_time:
            scheduled_at = f"{scheduled_at[:10]}T{assigned_time[:5]}"

        now_local = _now_app_tz()
        today_local_str = now_local.strftime("%Y-%m-%d")
        if not is_admin_booking and now_local.hour >= 18:
            if req_type == "NOW":
                return JsonResponse(
                    {"success": False, "message": "Same-day ride booking is closed after 6:00 PM IST. Please schedule for a future date."},
                    status=400,
                )
            if scheduled_at and scheduled_at[:10] <= today_local_str:
                return JsonResponse(
                    {"success": False, "message": "Same-day ride booking is closed after 6:00 PM IST. Please select tomorrow or a future date."},
                    status=400,
                )

        target_date = scheduled_at[:10] if (req_type == "SCHEDULED" and scheduled_at) else today_local_str
        if not is_admin_booking:
            existing = fetch_one(
                """
                SELECT id, request_type AS "requestType", scheduled_at AS "scheduledAt", status, notes
                FROM ride_requests
                WHERE customer_id = %s
                  AND status IN ('PENDING', 'ASSIGNED', 'IN_PROGRESS')
                  AND LOWER(TRIM(pickup_address)) = LOWER(TRIM(%s))
                  AND LOWER(TRIM(drop_address)) = LOWER(TRIM(%s))
                  AND (
                    (request_type = 'NOW' AND %s = 'NOW')
                    OR SUBSTR(COALESCE(scheduled_at, created_at), 1, 10) = %s
                  )
                ORDER BY created_at DESC
                LIMIT 1
                """,
                [target_customer_id, pickup, drop, req_type, target_date],
            )
            if existing:
                return JsonResponse(
                    {
                        "success": False,
                        "code": "DUPLICATE_ROUTE_RIDE",
                        "message": "You already have an active ride for this route on this date. Please reschedule your existing ride instead.",
                        "data": {
                            "existingRequestId": existing["id"],
                            "requestType": existing.get("requestType"),
                            "scheduledAt": existing.get("scheduledAt"),
                            "status": existing.get("status"),
                            "notes": existing.get("notes"),
                        },
                    },
                    status=409,
                )

        p_lat = body.get("pickupLat")
        p_lng = body.get("pickupLng")
        if p_lat is None or p_lng is None:
            p_lat, p_lng = _geocode_place(pickup)

        d_lat = body.get("dropLat")
        d_lng = body.get("dropLng")
        if d_lat is None or d_lng is None:
            d_lat, d_lng = _geocode_place(drop)

        rid = f"req-{secrets.token_hex(6)}"
        now_iso = datetime.now(timezone.utc).isoformat()
        optional_driver_id = (body.get("driverId") or "").strip() if is_admin_booking else ""
        allocated_seats: list[str] = []
        boarding_otp = None
        veh_id_assigned = None
        drv_name_assigned = ""
        final_status = "PENDING"

        if optional_driver_id:
            drv = fetch_one(
                """
                SELECT d.id::text, d.full_name, v.id::text AS vehicle_id,
                       COALESCE(v.car_type, 'Sedan') AS car_type, COALESCE(v.total_seats, 4) AS total_seats
                FROM drivers d
                LEFT JOIN vehicles v ON v.driver_id = d.id
                WHERE d.id = %s
                """,
                [optional_driver_id],
            )
            if not drv or not drv.get("vehicle_id"):
                return JsonResponse({"success": False, "message": "Selected driver has no vehicle assigned"}, status=400)
            total_seats = int(drv["total_seats"] or 4)
            layout = SEATS_BY_TYPE.get(drv["car_type"], SEATS_BY_TYPE["Sedan"])[:total_seats]
            active_other = fetch_all(
                "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
                [optional_driver_id],
            )
            used = []
            for o in active_other:
                used.extend(_parse_seats(o.get("assigned_seats")))
            free_seats = [s for s in layout if s not in used]
            if len(free_seats) < seats_req:
                return JsonResponse(
                    {"success": False, "message": f"Selected car only has {len(free_seats)} free seat(s)."},
                    status=400,
                )
            allocated_seats = free_seats[:seats_req]
            boarding_otp = f"{1000 + secrets.randbelow(9000)}"
            veh_id_assigned = drv["vehicle_id"]
            drv_name_assigned = drv["full_name"]
            final_status = "ASSIGNED"

        execute(
            """
            INSERT INTO ride_requests
            (id, customer_id, pickup_address, drop_address, pickup_lat, pickup_lng, drop_lat, drop_lng,
             request_type, scheduled_at, seats_requested, notes,
             driver_id, vehicle_id, assigned_seats, boarding_otp, otp_verified, driver_accepted,
             status, created_at, updated_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 0, 0, %s, %s, %s)
            """,
            [
                rid,
                target_customer_id,
                pickup,
                drop,
                p_lat,
                p_lng,
                d_lat,
                d_lng,
                req_type,
                scheduled_at,
                seats_req,
                notes,
                optional_driver_id or None,
                veh_id_assigned,
                json.dumps(allocated_seats),
                boarding_otp,
                final_status,
                now_iso,
                now_iso,
            ],
        )
        from .views_notifications import create_notification
        cust_name = (cust_row or {}).get("full_name") or request.auth_user.get("fullName") or "Employee"
        if is_admin_booking:
            if optional_driver_id:
                seats_txt = ", ".join(allocated_seats)
                create_notification(
                    "CUSTOMER",
                    target_customer_id,
                    "Ride Created & Cab Assigned",
                    f"Admin booked your ride with {drv_name_assigned} • Seat(s): {seats_txt} • Boarding OTP: {boarding_otp}",
                    "success",
                )
                create_notification(
                    "DRIVER",
                    optional_driver_id,
                    "New Ride Assigned — Accept Now",
                    f"Seat(s) {seats_txt}: {pickup} → {drop}. Open app and tap Accept Ride.",
                    "success",
                )
            else:
                create_notification(
                    "CUSTOMER",
                    target_customer_id,
                    "Ride Created by Admin",
                    f"Admin created a {req_type} ride for you ({pickup} → {drop}). Cab assignment in progress.",
                    "info",
                )
            create_notification(
                "ADMIN",
                "ALL",
                "Ride Created by Admin",
                f"Booked for {cust_name} ({req_type}): {pickup} → {drop}" + (f" · Assigned to {drv_name_assigned}" if drv_name_assigned else ""),
                "success",
            )
        else:
            create_notification("ADMIN", "ALL", "New Ride Request", f"{cust_name} ({req_type}): {pickup} → {drop}", "info")
        _emit_dispatch_update("REQUEST_CREATED", {"requestId": rid, "customerId": target_customer_id, "driverId": optional_driver_id or None})
        return JsonResponse(
            {"success": True, "data": {"id": rid, "status": final_status, "assignedSeats": allocated_seats, "boardingOtp": boarding_otp}},
            status=201,
        )

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
@require_admin
def assign_car_to_request(request, req_id: str):
    ensure_dispatch_table()
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    driver_id = (body.get("driverId") or "").strip()
    if not driver_id:
        return JsonResponse({"success": False, "message": "Driver / Car selection is required"}, status=400)

    rr = fetch_one("SELECT * FROM ride_requests WHERE id = %s", [req_id])
    if not rr:
        return JsonResponse({"success": False, "message": "Ride request not found"}, status=404)

    drv = fetch_one(
        """
        SELECT d.id::text, d.full_name, v.id::text AS vehicle_id,
               COALESCE(v.car_type, 'Sedan') AS car_type, COALESCE(v.total_seats, 4) AS total_seats
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE d.id = %s
        """,
        [driver_id],
    )
    if not drv:
        return JsonResponse({"success": False, "message": "Driver not found"}, status=404)
    if not drv.get("vehicle_id"):
        return JsonResponse({"success": False, "message": "Selected driver has no car assigned"}, status=400)

    total_seats = int(drv["total_seats"] or 4)
    layout = SEATS_BY_TYPE.get(drv["car_type"], SEATS_BY_TYPE["Sedan"])[:total_seats]

    # Check seats already used on this car (excluding current request if reassigning)
    active_other = fetch_all(
        "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS') AND id != %s",
        [driver_id, req_id],
    )
    used = []
    for o in active_other:
        used.extend(_parse_seats(o.get("assigned_seats")))

    free_seats = [s for s in layout if s not in used]
    needed = int(rr["seats_requested"] or 1)
    if len(free_seats) < needed:
        return JsonResponse(
            {"success": False, "message": f"Car capacity full ({len(used)}/{total_seats} seats used). Only {len(free_seats)} seat(s) free."},
            status=400,
        )

    allocated = free_seats[:needed]
    boarding_otp = f"{1000 + secrets.randbelow(9000)}"
    now_iso = datetime.now(timezone.utc).isoformat()
    execute(
        """
        UPDATE ride_requests
        SET driver_id = %s, vehicle_id = %s, assigned_seats = %s,
            boarding_otp = %s, otp_verified = 0, driver_accepted = 0,
            status = 'ASSIGNED', updated_at = %s
        WHERE id = %s
        """,
        [driver_id, drv["vehicle_id"], json.dumps(allocated), boarding_otp, now_iso, req_id],
    )
    from .views_notifications import create_notification
    seats_txt = ", ".join(allocated)
    create_notification("CUSTOMER", rr["customer_id"], "Cab Assigned", f"{drv['full_name']} assigned • Seat(s): {seats_txt} • Boarding OTP: {boarding_otp}", "success")
    create_notification("DRIVER", driver_id, "New Ride Assigned — Accept Now", f"Seat(s) {seats_txt}: {rr['pickup_address']} → {rr['drop_address']}. Open app and tap Accept Ride.", "success")
    _emit_dispatch_update("ASSIGNED", {"requestId": req_id, "driverId": driver_id, "customerId": rr["customer_id"]})
    return JsonResponse({"success": True, "data": {"driverId": driver_id, "assignedSeats": allocated, "boardingOtp": boarding_otp, "status": "ASSIGNED"}})


@require_auth
def update_dispatch_status(request, req_id: str):
    ensure_dispatch_table()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    role = request.auth_user.get("role")
    sub = request.auth_user.get("sub")
    body = json_body(request)
    action = (body.get("action") or "").strip().upper()
    status = (body.get("status") or "").strip().upper()
    rr = fetch_one("SELECT * FROM ride_requests WHERE id = %s", [req_id])
    if not rr:
        return JsonResponse({"success": False, "message": "Ride request not found"}, status=404)

    now_iso = datetime.now(timezone.utc).isoformat()
    if role == "CUSTOMER":
        if rr["customer_id"] != sub:
            return JsonResponse({"success": False, "message": "Unauthorized"}, status=403)
        if action == "RESCHEDULE":
            if rr.get("status") in ("COMPLETED", "CANCELLED"):
                return JsonResponse({"success": False, "message": "Completed or cancelled rides cannot be rescheduled"}, status=400)
            sched_at = (body.get("scheduledAt") or "").strip()
            if not sched_at:
                return JsonResponse({"success": False, "message": "New date & time is required"}, status=400)
            cur_sched_norm = str(rr.get("scheduled_at") or "").strip().replace(" ", "T")[:16]
            new_sched_norm = sched_at.replace(" ", "T")[:16]
            if cur_sched_norm and new_sched_norm and cur_sched_norm == new_sched_norm:
                return JsonResponse(
                    {"success": False, "message": "This ride is already scheduled for that date & time."},
                    status=400,
                )
            notes = (body.get("notes") or rr.get("notes") or "").strip() or None
            prev_driver_id = rr.get("driver_id")
            execute(
                """
                UPDATE ride_requests
                SET request_type = 'SCHEDULED', scheduled_at = %s, notes = %s,
                    status = 'PENDING', driver_id = NULL, vehicle_id = NULL, assigned_seats = '[]', updated_at = %s
                WHERE id = %s
                """,
                [sched_at, notes, now_iso, req_id],
            )
            from .views_notifications import create_notification
            create_notification("ADMIN", "ALL", "Ride Rescheduled", f"Ride {req_id} rescheduled to {sched_at} ({rr['pickup_address']}).", "warning")
            if prev_driver_id:
                create_notification("DRIVER", prev_driver_id, "Passenger Rescheduled", f"Passenger rescheduled ride ({rr['pickup_address']}). Seat freed.", "warning")
            _emit_dispatch_update("RESCHEDULED", {"requestId": req_id, "customerId": rr["customer_id"], "driverId": prev_driver_id})
            return JsonResponse({"success": True, "data": {"status": "PENDING", "scheduledAt": sched_at}})
        if action == "ATTENDANCE":
            att = (body.get("attendance") or "").strip().upper()
            if att not in ("COMING", "NOT_COMING"):
                return JsonResponse({"success": False, "message": "Invalid attendance value"}, status=400)
            if att == "COMING":
                if (rr.get("attendance_status") or "").upper() == "COMING" and rr.get("status") in ("PENDING", "ASSIGNED", "IN_PROGRESS"):
                    return JsonResponse({"success": True, "data": {"attendanceStatus": "COMING", "hiddenFromAdmin": False}})
                execute(
                    "UPDATE ride_requests SET attendance_status = 'COMING', updated_at = %s WHERE id = %s",
                    [now_iso, req_id],
                )
                from .views_notifications import create_notification
                create_notification("ADMIN", "ALL", "Passenger Coming", f"Passenger confirmed COMING for ride {req_id}.", "success")
                if rr.get("driver_id"):
                    create_notification("DRIVER", rr["driver_id"], "Passenger Coming", f"Passenger confirmed COMING ({rr['pickup_address']}).", "success")
                _emit_dispatch_update("ATTENDANCE", {"requestId": req_id, "attendance": "COMING", "customerId": rr["customer_id"], "driverId": rr.get("driver_id")})
                return JsonResponse({"success": True, "data": {"attendanceStatus": "COMING", "hiddenFromAdmin": False}})
            # Evaluate 2-hour rule before scheduled_at
            is_before_2h = False
            sched_str = (rr.get("scheduled_at") or "").strip()
            if sched_str:
                try:
                    sched_dt = datetime.fromisoformat(sched_str.replace("Z", "+00:00"))
                    if sched_dt.tzinfo is None:
                        sched_dt = sched_dt.replace(tzinfo=_APP_TZ)
                    now_cmp = datetime.now(sched_dt.tzinfo)
                    if (sched_dt - now_cmp).total_seconds() >= 7200:
                        is_before_2h = True
                except Exception:
                    is_before_2h = False
            prev_driver_id = rr.get("driver_id")
            freed_seats = _parse_seats(rr.get("assigned_seats"))
            freed_lbl = f"Seat {', '.join(freed_seats)}" if freed_seats else "Seat"
            cust_row = fetch_one("SELECT full_name FROM customers WHERE id = %s", [rr["customer_id"]])
            cust_name = (cust_row or {}).get("full_name") or "Passenger"
            route_txt = f"{rr.get('pickup_address') or 'Pickup'} → {rr.get('drop_address') or 'Drop'}"
            if is_before_2h:
                reason_txt = (body.get("cancelReason") or body.get("reason") or "Marked No Show (>2h before trip)").strip()
                execute(
                    """
                    UPDATE ride_requests
                    SET attendance_status = 'ABSENT_HIDDEN', status = 'CANCELLED',
                        last_driver_id = COALESCE(driver_id, last_driver_id),
                        cancelled_by_role = 'CUSTOMER',
                        cancel_reason = %s,
                        cancelled_at = %s,
                        driver_id = NULL, vehicle_id = NULL, assigned_seats = '[]', updated_at = %s
                    WHERE id = %s
                    """,
                    [reason_txt, now_iso, now_iso, req_id],
                )
                _sync_driver_vehicle_seats(prev_driver_id)
                from .views_notifications import create_notification
                create_notification(
                    "ADMIN",
                    "ALL",
                    f"{freed_lbl} Empty — Booking Cancelled",
                    f"{cust_name} marked No Show (>2h notice) ({route_txt}) · {freed_lbl} is now empty · Reason: {reason_txt}",
                    "warning",
                )
                if prev_driver_id:
                    create_notification(
                        "DRIVER",
                        prev_driver_id,
                        f"{freed_lbl} Empty — No Show",
                        f"{cust_name} marked No Show ({rr['pickup_address']}) · Reason: {reason_txt}. {freed_lbl} is now empty.",
                        "warning",
                    )
                _emit_dispatch_update("ATTENDANCE", {"requestId": req_id, "attendance": "ABSENT_HIDDEN", "customerId": rr["customer_id"], "driverId": prev_driver_id, "seatEmpty": True, "freedSeats": freed_seats})
                return JsonResponse({"success": True, "data": {"attendanceStatus": "ABSENT_HIDDEN", "hiddenFromAdmin": True, "seatEmpty": True, "freedSeats": freed_seats}})
            reason_txt = (body.get("cancelReason") or body.get("reason") or "Marked No Show (<2h notice)").strip()
            execute(
                """
                UPDATE ride_requests
                SET attendance_status = 'NOT_COMING', status = 'NOT_COMING',
                    last_driver_id = COALESCE(driver_id, last_driver_id),
                    cancelled_by_role = 'CUSTOMER',
                    cancel_reason = %s,
                    cancelled_at = %s,
                    driver_id = NULL, vehicle_id = NULL, assigned_seats = '[]', updated_at = %s
                WHERE id = %s
                """,
                [reason_txt, now_iso, now_iso, req_id],
            )
            _sync_driver_vehicle_seats(prev_driver_id)
            from .views_notifications import create_notification
            create_notification(
                "ADMIN",
                "ALL",
                f"{freed_lbl} Empty — No Show",
                f"{cust_name} marked No Show (<2h notice) ({route_txt}) · {freed_lbl} is now empty · Reason: {reason_txt}",
                "warning",
            )
            if prev_driver_id:
                create_notification(
                    "DRIVER",
                    prev_driver_id,
                    f"{freed_lbl} Empty — No Show",
                    f"{cust_name} marked No Show ({rr['pickup_address']}) · Reason: {reason_txt}. {freed_lbl} is now empty.",
                    "warning",
                )
            _emit_dispatch_update("ATTENDANCE", {"requestId": req_id, "attendance": "NOT_COMING", "customerId": rr["customer_id"], "driverId": prev_driver_id, "seatEmpty": True, "freedSeats": freed_seats})
            return JsonResponse({"success": True, "data": {"attendanceStatus": "NOT_COMING", "hiddenFromAdmin": False, "seatEmpty": True, "freedSeats": freed_seats}})
        if status != "CANCELLED":
            return JsonResponse({"success": False, "message": "Employees can only cancel or reschedule their own request"}, status=403)
    elif role == "DRIVER":
        if rr.get("driver_id") != sub:
            return JsonResponse({"success": False, "message": "Invalid driver status update"}, status=403)
        if action == "ACCEPT_RIDE":
            execute(
                "UPDATE ride_requests SET driver_accepted = 1, driver_accepted_at = COALESCE(driver_accepted_at, %s), updated_at = %s WHERE id = %s",
                [now_iso, now_iso, req_id],
            )
            cust_row = fetch_one("SELECT full_name FROM customers WHERE id = %s", [rr["customer_id"]])
            drv_row = fetch_one("SELECT full_name FROM drivers WHERE id = %s", [sub])
            cust_name = (cust_row or {}).get("full_name") or "Employee"
            drv_name = (drv_row or {}).get("full_name") or "Driver"
            from .views_notifications import create_notification
            create_notification(
                "ADMIN",
                "ALL",
                "Driver Accepted Ride",
                f"{drv_name} accepted assigned ride for {cust_name} ({rr.get('pickup_address') or 'Pickup'} → {rr.get('drop_address') or 'Drop'}).",
                "success",
            )
            create_notification(
                "CUSTOMER",
                rr["customer_id"],
                "Driver Accepted Your Ride",
                f"{drv_name} has accepted your ride and will head to your pickup stop.",
                "success",
            )
            _emit_dispatch_update("DRIVER_ACCEPTED", {"requestId": req_id, "customerId": rr["customer_id"], "driverId": sub})
            return JsonResponse({"success": True, "data": {"driverAccepted": True, "status": rr.get("status")}})
        if action == "VERIFY_OTP":
            expected_otp = str(rr.get("boarding_otp") or "").strip()
            supplied_otp = str(body.get("otp") or "").strip()
            if expected_otp and supplied_otp != expected_otp:
                return JsonResponse(
                    {"success": False, "message": "Invalid 4-digit boarding OTP. Ask the passenger for their OTP."},
                    status=400,
                )
            execute(
                "UPDATE ride_requests SET otp_verified = 1, actual_pickup_at = COALESCE(actual_pickup_at, %s), status = 'IN_PROGRESS', updated_at = %s WHERE id = %s",
                [now_iso, now_iso, req_id],
            )
            cust_row = fetch_one("SELECT full_name FROM customers WHERE id = %s", [rr["customer_id"]])
            drv_row = fetch_one(
                "SELECT d.full_name, v.registration_number FROM drivers d LEFT JOIN vehicles v ON v.driver_id = d.id WHERE d.id = %s",
                [sub],
            )
            cust_name = (cust_row or {}).get("full_name") or "Passenger"
            drv_name = (drv_row or {}).get("full_name") or "Driver"
            veh_reg = (drv_row or {}).get("registration_number") or "Assigned Car"
            from .views_notifications import create_notification
            create_notification(
                "ADMIN",
                "ALL",
                "Passenger Boarded",
                f"{cust_name} has got into the car ({veh_reg} · Driver: {drv_name}).",
                "success",
            )
            create_notification(
                "CUSTOMER",
                rr["customer_id"],
                "OTP Verified — Boarded",
                f"Your boarding OTP was verified by {drv_name}. Have a safe ride!",
                "success",
            )
            try:
                execute(
                    "UPDATE drivers SET availability_status = 'ON_RIDE', internet_connected = TRUE, gps_enabled = TRUE WHERE id = %s",
                    [sub],
                )
            except Exception:
                pass
            _emit_dispatch_update("OTP_VERIFIED", {"requestId": req_id, "customerId": rr["customer_id"], "driverId": sub})
            return JsonResponse({"success": True, "data": {"otpVerified": True, "status": "IN_PROGRESS"}})
        if status not in ("IN_PROGRESS", "COMPLETED"):
            return JsonResponse({"success": False, "message": "Invalid driver status update"}, status=403)
    elif role == "ADMIN":
        if status not in ("PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"):
            return JsonResponse({"success": False, "message": "Invalid status"}, status=400)
    else:
        return JsonResponse({"success": False, "message": "Access denied"}, status=403)

    if status == "CANCELLED":
        prev_driver_id = rr.get("driver_id")
        freed_seats = _parse_seats(rr.get("assigned_seats"))
        freed_lbl = f"Seat {', '.join(freed_seats)}" if freed_seats else "Seat"
        cancel_reason = (body.get("cancelReason") or body.get("reason") or "").strip()
        if not cancel_reason:
            cancel_reason = "Cancelled by Passenger" if role == "CUSTOMER" else f"Cancelled by {role.title()}"
        execute(
            """
            UPDATE ride_requests
            SET status = 'CANCELLED',
                last_driver_id = COALESCE(driver_id, last_driver_id),
                cancelled_by_role = %s,
                cancel_reason = %s,
                cancelled_at = %s,
                driver_id = NULL, vehicle_id = NULL, assigned_seats = '[]', updated_at = %s
            WHERE id = %s
            """,
            [role, cancel_reason, now_iso, now_iso, req_id],
        )
        _sync_driver_vehicle_seats(prev_driver_id)
        from .views_notifications import create_notification
        cust_row = fetch_one("SELECT full_name FROM customers WHERE id = %s", [rr["customer_id"]])
        cust_name = (cust_row or {}).get("full_name") or "Passenger"
        route_txt = f"{rr.get('pickup_address') or 'Pickup'} → {rr.get('drop_address') or 'Drop'}"
        create_notification(
            "ADMIN",
            "ALL",
            f"{freed_lbl} Empty — Booking Cancelled",
            f"{cust_name} cancelled booking ({route_txt}) · {freed_lbl} is now empty · Reason: {cancel_reason}",
            "warning",
        )
        if prev_driver_id:
            create_notification(
                "DRIVER",
                prev_driver_id,
                f"{freed_lbl} Empty — Booking Cancelled",
                f"{cust_name} cancelled booking ({rr['pickup_address']}) · Reason: {cancel_reason}. {freed_lbl} is now empty.",
                "warning",
            )
    else:
        if status == "IN_PROGRESS" and rr.get("driver_id"):
            execute(
                "UPDATE ride_requests SET status = 'IN_PROGRESS', actual_pickup_at = COALESCE(actual_pickup_at, %s), updated_at = %s WHERE driver_id = %s AND status = 'ASSIGNED'",
                [now_iso, now_iso, rr.get("driver_id")],
            )
        elif status == "COMPLETED":
            execute(
                "UPDATE ride_requests SET status = 'COMPLETED', actual_arrived_at = COALESCE(actual_arrived_at, %s), actual_drop_at = COALESCE(actual_drop_at, %s), updated_at = %s WHERE id = %s",
                [now_iso, now_iso, now_iso, req_id],
            )
        else:
            execute("UPDATE ride_requests SET status = %s, updated_at = %s WHERE id = %s", [status, now_iso, req_id])
        from .views_notifications import create_notification
        drv_id = rr.get("driver_id")
        if status == "IN_PROGRESS":
            create_notification("CUSTOMER", rr["customer_id"], "Trip Started", "Your driver has started the trip and is heading to your stop.", "success")
            create_notification("ADMIN", "ALL", "Live Trip Started", f"Driver started trip ({rr.get('pickup_address') or 'Pickup'} → {rr.get('drop_address') or 'Drop'}).", "success")
            if drv_id:
                try:
                    execute(
                        "UPDATE drivers SET availability_status = 'ON_RIDE', internet_connected = TRUE, gps_enabled = TRUE WHERE id = %s",
                        [drv_id],
                    )
                    existing_loc = fetch_one("SELECT latitude, longitude FROM driver_locations WHERE driver_id = %s", [drv_id])
                    lat = existing_loc["latitude"] if existing_loc and existing_loc.get("latitude") is not None else rr.get("pickup_lat")
                    lng = existing_loc["longitude"] if existing_loc and existing_loc.get("longitude") is not None else rr.get("pickup_lng")
                    if lat is not None and lng is not None:
                        if not existing_loc or existing_loc.get("latitude") is None:
                            execute(
                                """
                                INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, captured_at, last_synced_at)
                                VALUES (%s, %s, %s, %s, %s, %s)
                                ON CONFLICT (driver_id) DO UPDATE
                                SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
                                    captured_at = EXCLUDED.captured_at, last_synced_at = EXCLUDED.last_synced_at
                                """,
                                [drv_id, float(lat), float(lng), 25.0, now_iso, now_iso],
                            )
                        from .socket_gateway import emit_sync
                        emit_sync("admin:location:updated", {
                            "driverId": drv_id,
                            "latitude": float(lat),
                            "longitude": float(lng),
                            "capturedAt": now_iso,
                        }, room="admins")
                except Exception:
                    pass
        elif status == "COMPLETED":
            cust_row = fetch_one("SELECT full_name FROM customers WHERE id = %s", [rr["customer_id"]])
            drv_row = fetch_one(
                "SELECT d.full_name, v.registration_number FROM drivers d LEFT JOIN vehicles v ON v.driver_id = d.id WHERE d.id = %s",
                [drv_id],
            ) if drv_id else None
            cust_name = (cust_row or {}).get("full_name") or "Passenger"
            drv_name = (drv_row or {}).get("full_name") or "Driver"
            veh_reg = (drv_row or {}).get("registration_number") or "Assigned Car"
            drop_addr = rr.get("drop_address") or "Drop Location"
            create_notification(
                "ADMIN",
                "ALL",
                "Passenger Dropped — Trip Completed",
                f"{cust_name} reached drop ({drop_addr}) · {veh_reg} (Driver: {drv_name}). Seat freed.",
                "success",
            )
            create_notification(
                "CUSTOMER",
                rr["customer_id"],
                "Trip Completed — Reached Drop",
                f"You have reached your drop location ({drop_addr}). Thank you for riding with FleetPulse!",
                "success",
            )
            if drv_id:
                try:
                    still_live = fetch_one(
                        "SELECT id FROM ride_requests WHERE driver_id = %s AND status = 'IN_PROGRESS' LIMIT 1",
                        [drv_id],
                    )
                    if not still_live:
                        execute("UPDATE drivers SET availability_status = 'AVAILABLE' WHERE id = %s", [drv_id])
                except Exception:
                    pass
    _emit_dispatch_update("STATUS_CHANGED", {"requestId": req_id, "status": status, "customerId": rr["customer_id"], "driverId": rr.get("driver_id")})
    return JsonResponse({"success": True, "data": {"status": status}})


@require_auth
@require_admin
def assign_club_to_car(request):
    ensure_dispatch_table()
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    driver_id = (body.get("driverId") or "").strip()
    req_ids = body.get("requestIds") or []
    if not driver_id or not isinstance(req_ids, list) or len(req_ids) == 0:
        return JsonResponse({"success": False, "message": "driverId and requestIds are required"}, status=400)

    drv = fetch_one(
        """
        SELECT d.id::text, d.full_name, v.id::text AS vehicle_id,
               COALESCE(v.car_type, 'Sedan') AS car_type, COALESCE(v.total_seats, 4) AS total_seats
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE d.id = %s
        """,
        [driver_id],
    )
    if not drv or not drv.get("vehicle_id"):
        return JsonResponse({"success": False, "message": "Selected driver has no car assigned"}, status=400)

    total_seats = int(drv["total_seats"] or 4)
    layout = SEATS_BY_TYPE.get(drv["car_type"], SEATS_BY_TYPE["Sedan"])[:total_seats]
    active_other = fetch_all(
        "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
        [driver_id],
    )
    used = []
    for o in active_other:
        used.extend(_parse_seats(o.get("assigned_seats")))
    free_seats = [s for s in layout if s not in used]

    assigned_count = 0
    skipped_count = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    for rid in req_ids:
        rr = fetch_one("SELECT * FROM ride_requests WHERE id = %s AND status = 'PENDING'", [rid])
        if not rr:
            continue
        needed = int(rr["seats_requested"] or 1)
        if len(free_seats) < needed:
            skipped_count += 1
            continue
        allocated = free_seats[:needed]
        free_seats = free_seats[needed:]
        boarding_otp = f"{1000 + secrets.randbelow(9000)}"
        execute(
            """
            UPDATE ride_requests
            SET driver_id = %s, vehicle_id = %s, assigned_seats = %s,
                boarding_otp = %s, otp_verified = 0, driver_accepted = 0,
                status = 'ASSIGNED', updated_at = %s
            WHERE id = %s
            """,
            [driver_id, drv["vehicle_id"], json.dumps(allocated), boarding_otp, now_iso, rid],
        )
        from .views_notifications import create_notification
        seats_txt = ", ".join(allocated)
        create_notification("CUSTOMER", rr["customer_id"], "Cab Assigned", f"{drv['full_name']} assigned • Seat(s): {seats_txt}", "success")
        assigned_count += 1

    if assigned_count == 0:
        return JsonResponse(
            {"success": False, "message": f"Car capacity full ({len(used)}/{total_seats} seats used). No requests assigned."},
            status=400,
        )
    from .views_notifications import create_notification
    create_notification("DRIVER", driver_id, "New Ride Assigned — Accept Now", f"{assigned_count} employee stop(s) assigned to your vehicle. Open app and tap Accept Ride.", "success")
    _emit_dispatch_update("CLUB_ASSIGNED", {"driverId": driver_id, "assignedCount": assigned_count})
    return JsonResponse({"success": True, "data": {"assignedCount": assigned_count, "skippedCount": skipped_count}})


@require_auth
@require_admin
def reassign_driver_ride(request):
    ensure_dispatch_table()
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)

    body = json_body(request)
    from_driver_id = (body.get("fromDriverId") or "").strip()
    to_driver_id = (body.get("toDriverId") or "").strip()
    req_ids = body.get("requestIds")
    reason = (body.get("reason") or "").strip()
    mark_failed = bool(body.get("markFailed"))

    if not from_driver_id or not to_driver_id:
        return JsonResponse({"success": False, "message": "fromDriverId and toDriverId are required"}, status=400)
    if from_driver_id == to_driver_id:
        return JsonResponse({"success": False, "message": "Please select a different driver to reassign the ride"}, status=400)

    old_drv = fetch_one(
        """
        SELECT d.id::text, d.full_name, v.id::text AS vehicle_id, v.registration_number
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE d.id = %s
        """,
        [from_driver_id],
    )
    old_name = (old_drv.get("full_name") if old_drv else None) or "Previous Driver"

    new_drv = fetch_one(
        """
        SELECT d.id::text, d.full_name, v.id::text AS vehicle_id, v.registration_number,
               COALESCE(v.car_type, 'Sedan') AS car_type, COALESCE(v.total_seats, 4) AS total_seats
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE d.id = %s
        """,
        [to_driver_id],
    )
    if not new_drv:
        return JsonResponse({"success": False, "message": "Target driver not found"}, status=404)
    if not new_drv.get("vehicle_id"):
        return JsonResponse({"success": False, "message": "Selected driver has no vehicle assigned"}, status=400)

    if isinstance(req_ids, list) and len(req_ids) > 0:
        clean_ids = [str(rid).strip() for rid in req_ids if str(rid).strip()]
        placeholders = ", ".join(["%s"] * len(clean_ids))
        target_reqs = fetch_all(
            f"SELECT * FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS') AND id IN ({placeholders})",
            [from_driver_id, *clean_ids],
        )
    else:
        target_reqs = fetch_all(
            "SELECT * FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
            [from_driver_id],
        )

    active_ride = fetch_one(
        "SELECT id::text, driver_id::text, vehicle_id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' ORDER BY start_time DESC LIMIT 1",
        [from_driver_id],
    )

    if not target_reqs and not active_ride:
        return JsonResponse({"success": False, "message": "No active ride found for this driver to reassign"}, status=400)

    total_seats = int(new_drv["total_seats"] or 4)
    base_layout = list(SEATS_BY_TYPE.get(new_drv["car_type"], SEATS_BY_TYPE["Sedan"]))
    if len(base_layout) < total_seats:
        base_layout.extend([f"S{i}" for i in range(len(base_layout) + 1, total_seats + 1)])
    layout = base_layout[:total_seats]

    existing_on_new = fetch_all(
        "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
        [to_driver_id],
    )
    used: list[str] = []
    for o in existing_on_new:
        used.extend(_parse_seats(o.get("assigned_seats")))

    free_seats = [s for s in layout if s not in used]
    total_needed = sum(int(rr.get("seats_requested") or 1) for rr in target_reqs)
    if total_needed > len(free_seats):
        return JsonResponse(
            {"success": False, "message": f"Target vehicle only has {len(free_seats)} free seat(s), needs {total_needed}."},
            status=400,
        )

    new_reg = new_drv.get("registration_number") or "Assigned Vehicle"
    now_iso = datetime.now(timezone.utc).isoformat()
    from .views_notifications import create_notification

    for rr in target_reqs:
        needed = int(rr.get("seats_requested") or 1)
        allocated = free_seats[:needed]
        free_seats = free_seats[needed:]
        otp = rr.get("boarding_otp") or f"{1000 + secrets.randbelow(9000)}"
        new_status = "IN_PROGRESS" if rr.get("otp_verified") == 1 else "ASSIGNED"
        execute(
            """
            UPDATE ride_requests
            SET driver_id = %s, vehicle_id = %s, assigned_seats = %s,
                boarding_otp = %s, driver_accepted = 0, was_reassigned = 1, status = %s, updated_at = %s
            WHERE id = %s
            """,
            [to_driver_id, new_drv["vehicle_id"], json.dumps(allocated), otp, new_status, now_iso, rr["id"]],
        )
        seats_txt = ", ".join(allocated)
        emp_msg = f"Your ride has been reassigned from {old_name} to {new_drv['full_name']} ({new_reg}) • Seat(s): {seats_txt}"
        if reason:
            emp_msg += f" · Reason: {reason}"
        create_notification("CUSTOMER", rr["customer_id"], "Driver Reassigned", emp_msg, "warning")

    # Sync occupied_seats on both old and new vehicles (so seat counts stay accurate immediately)
    remaining_old_reqs = fetch_all(
        "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
        [from_driver_id],
    )
    old_used: list[str] = []
    for o in remaining_old_reqs:
        old_used.extend(_parse_seats(o.get("assigned_seats")))
    if old_drv and old_drv.get("vehicle_id"):
        execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [json.dumps(old_used), old_drv["vehicle_id"]])
        if old_drv.get("registration_number"):
            execute("UPDATE fleet_vehicles SET occupied_seats = %s WHERE registration_number = %s", [json.dumps(old_used), old_drv["registration_number"]])

    new_all_reqs = fetch_all(
        "SELECT assigned_seats FROM ride_requests WHERE driver_id = %s AND status IN ('ASSIGNED', 'IN_PROGRESS')",
        [to_driver_id],
    )
    new_used: list[str] = []
    for o in new_all_reqs:
        new_used.extend(_parse_seats(o.get("assigned_seats")))
    execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [json.dumps(new_used), new_drv["vehicle_id"]])
    if new_drv.get("registration_number"):
        execute("UPDATE fleet_vehicles SET occupied_seats = %s WHERE registration_number = %s", [json.dumps(new_used), new_drv["registration_number"]])

    # Only move or close the active `rides` row when no passengers remain on the old driver
    if active_ride and len(remaining_old_reqs) == 0:
        new_drv_active = fetch_one(
            "SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' LIMIT 1",
            [to_driver_id],
        )
        if not new_drv_active:
            execute(
                "UPDATE rides SET driver_id = %s, vehicle_id = %s WHERE id = %s",
                [to_driver_id, new_drv["vehicle_id"], active_ride["id"]],
            )
        else:
            execute(
                "UPDATE rides SET status = 'RIDE_ENDED', end_time = %s WHERE id = %s",
                [now_iso, active_ride["id"]],
            )
    elif active_ride and len(remaining_old_reqs) > 0:
        # Partial split: ensure the new driver also has an active ride record if needed
        new_drv_active = fetch_one(
            "SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' LIMIT 1",
            [to_driver_id],
        )
        if not new_drv_active:
            execute(
                "INSERT INTO rides (id, driver_id, vehicle_id, status, start_time) VALUES (%s, %s, %s, 'RIDE_STARTED', %s)",
                [str(uuid.uuid4()), to_driver_id, new_drv["vehicle_id"], now_iso],
            )

    if mark_failed:
        execute("UPDATE drivers SET availability_status = 'UNAVAILABLE' WHERE id = %s", [from_driver_id])
    elif len(remaining_old_reqs) == 0:
        execute("UPDATE drivers SET availability_status = 'AVAILABLE' WHERE id = %s", [from_driver_id])

    execute("UPDATE drivers SET availability_status = 'ON_RIDE' WHERE id = %s", [to_driver_id])

    count = len(target_reqs)
    remaining_count = len(remaining_old_reqs)
    reason_suffix = f" · Reason: {reason}" if reason else ""
    fail_suffix = " (Previous vehicle marked Out of Service)" if mark_failed else ""
    create_notification(
        "DRIVER",
        from_driver_id,
        "Vehicle Breakdown — Ride Reassigned" if mark_failed else "Ride Reassigned by Admin",
        f"{count} employee ride(s) reassigned to {new_drv['full_name']} ({new_reg}).{reason_suffix}{fail_suffix}",
        "warning",
    )
    create_notification(
        "DRIVER",
        to_driver_id,
        "Ride Reassigned to You — Accept Now",
        f"{count} employee ride(s) reassigned from {old_name}. Open app and tap Accept Ride.{reason_suffix}",
        "success",
    )
    create_notification(
        "ADMIN",
        "ALL",
        "Car Failed — Users Reassigned" if mark_failed else "Ride Reassigned",
        f"{count} employee ride(s) moved from {old_name} → {new_drv['full_name']} ({new_reg}).{reason_suffix}{fail_suffix}",
        "warning" if mark_failed else "info",
    )
    try:
        from asgiref.sync import async_to_sync
        from .socket_gateway import sio

        async_to_sync(sio.emit)(
            "dispatch:assigned",
            {
                "driverId": to_driver_id,
                "fromDriverId": from_driver_id,
                "fromDriverName": old_name,
                "vehicleRegistration": new_reg,
                "reassignedCount": count,
                "reason": reason or ("Vehicle breakdown" if mark_failed else "Reassigned by admin"),
                "requiresAccept": True,
                "createdAt": now_iso,
            },
            room=f"driver:{to_driver_id}",
        )
    except Exception:
        pass
    _emit_dispatch_update("REASSIGNED", {
        "fromDriverId": from_driver_id,
        "toDriverId": to_driver_id,
        "reassignedCount": count,
        "remainingCount": remaining_count,
        "markFailed": mark_failed,
    })
    return JsonResponse({
        "success": True,
        "data": {
            "fromDriverId": from_driver_id,
            "toDriverId": to_driver_id,
            "newDriverName": new_drv["full_name"],
            "newVehicleRegistration": new_reg,
            "reassignedCount": count,
            "remainingCount": remaining_count,
            "markFailed": mark_failed,
            "newDriverNotified": True,
        },
    })


def get_webrtc_ice_servers() -> list[dict]:
    servers: list[dict] = [
        {"urls": ["stun:stun.relay.metered.ca:80"]},
        {"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun2.l.google.com:19302"]},
        {"urls": ["stun:stun.cloudflare.com:3478"]},
    ]
    turn_url = (os.getenv("TURN_URL") or "").strip()
    if turn_url:
        turn_urls = [u.strip() for u in turn_url.split(",") if u.strip()]
        if turn_urls:
            entry: dict = {"urls": turn_urls}
            turn_user = (os.getenv("TURN_USERNAME") or "").strip()
            turn_cred = (os.getenv("TURN_CREDENTIAL") or "").strip()
            if turn_user:
                entry["username"] = turn_user
            if turn_cred:
                entry["credential"] = turn_cred
            servers.append(entry)
    return servers


def can_initiate_vr_call(
    caller_role: str,
    caller_id: str,
    target_role: str,
    target_id: str,
) -> tuple[bool, str, dict | None, str]:
    c_role = (caller_role or "").strip().upper()
    c_id = str(caller_id or "").strip()
    t_role = (target_role or "").strip().upper()
    t_id = str(target_id or "").strip()

    if t_role not in ("DRIVER", "CUSTOMER") or not t_id:
        return False, "Valid targetRole and targetId are required", None, ""

    if c_role == "CUSTOMER":
        if t_role != "DRIVER":
            return False, "Employees can only call their assigned driver", None, ""
        assigned = fetch_one(
            """
            SELECT id FROM ride_requests
            WHERE customer_id = %s
              AND (driver_id = %s OR last_driver_id = %s)
              AND status IN ('ASSIGNED', 'IN_PROGRESS', 'COMPLETED')
            LIMIT 1
            """,
            [c_id, t_id, t_id],
        )
        if not assigned:
            try:
                assigned = fetch_one(
                    """
                    SELECT rb.id FROM ride_bookings rb
                    JOIN rides r ON r.id::text = rb.ride_id::text
                    WHERE rb.customer_id = %s AND r.driver_id = %s
                      AND r.status IN ('RIDE_STARTED', 'ASSIGNED')
                      AND rb.status NOT IN ('NOT_COMING', 'CANCELLED', 'RESCHEDULED_RELEASED')
                    LIMIT 1
                    """,
                    [c_id, t_id],
                )
            except Exception:
                assigned = None
        if not assigned:
            try:
                assigned = fetch_one(
                    """
                    SELECT frm.id FROM fixed_route_members frm
                    JOIN fixed_routes fr ON fr.id::text = frm.route_id::text
                    WHERE frm.customer_id::text = %s AND fr.driver_id::text = %s
                    LIMIT 1
                    """,
                    [c_id, t_id],
                )
            except Exception:
                assigned = None
        if not assigned:
            return False, "Driver is not assigned to your active ride", None, ""
    elif c_role == "DRIVER":
        if t_role != "CUSTOMER":
            return False, "Drivers can only call their assigned passengers", None, ""
        assigned = fetch_one(
            """
            SELECT id FROM ride_requests
            WHERE (driver_id = %s OR last_driver_id = %s)
              AND customer_id = %s
              AND status IN ('ASSIGNED', 'IN_PROGRESS', 'COMPLETED')
            LIMIT 1
            """,
            [c_id, c_id, t_id],
        )
        if not assigned:
            try:
                assigned = fetch_one(
                    """
                    SELECT rb.id FROM ride_bookings rb
                    JOIN rides r ON r.id::text = rb.ride_id::text
                    WHERE r.driver_id = %s AND rb.customer_id = %s
                      AND r.status IN ('RIDE_STARTED', 'ASSIGNED')
                      AND rb.status NOT IN ('NOT_COMING', 'CANCELLED', 'RESCHEDULED_RELEASED')
                    LIMIT 1
                    """,
                    [c_id, t_id],
                )
            except Exception:
                assigned = None
        if not assigned:
            try:
                assigned = fetch_one(
                    """
                    SELECT frm.id FROM fixed_route_members frm
                    JOIN fixed_routes fr ON fr.id::text = frm.route_id::text
                    WHERE fr.driver_id::text = %s AND frm.customer_id::text = %s
                    LIMIT 1
                    """,
                    [c_id, t_id],
                )
            except Exception:
                assigned = None
        if not assigned:
            return False, "Passenger is not assigned to your active ride", None, ""
    elif c_role not in ("ADMIN", "MASTER_ADMIN"):
        return False, "Access denied", None, ""

    tbl = "drivers" if t_role == "DRIVER" else "customers"
    target_row = fetch_one(f"SELECT id::text, full_name FROM {tbl} WHERE id = %s", [t_id])
    if not target_row:
        return False, "Recipient not found", None, ""

    caller_fallback = "Fleet Admin" if c_role in ("ADMIN", "MASTER_ADMIN") else ("Driver" if c_role == "DRIVER" else "Passenger")
    caller_name = caller_fallback
    try:
        if c_role == "CUSTOMER":
            crow = fetch_one("SELECT full_name FROM customers WHERE id = %s", [c_id])
            caller_name = (crow or {}).get("full_name") or caller_fallback
        elif c_role == "DRIVER":
            crow = fetch_one("SELECT full_name FROM drivers WHERE id = %s", [c_id])
            caller_name = (crow or {}).get("full_name") or caller_fallback
        elif c_role in ("ADMIN", "MASTER_ADMIN"):
            crow = fetch_one("SELECT full_name FROM admins WHERE id = %s", [c_id])
            caller_name = (crow or {}).get("full_name") or caller_fallback
    except Exception:
        caller_name = caller_fallback

    return True, "", target_row, caller_name


@require_auth
def initiate_vr_call(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    target_role = (body.get("targetRole") or "").strip().upper()
    target_id = (body.get("targetId") or "").strip()
    target_name = (body.get("targetName") or target_role).strip()

    caller_role = (request.auth_user.get("role") or "").upper()
    caller_id = str(request.auth_user.get("sub") or "")
    ok, err_msg, target_row, _caller_name = can_initiate_vr_call(caller_role, caller_id, target_role, target_id)
    if not ok:
        status_code = 400 if "required" in err_msg.lower() else (404 if "not found" in err_msg.lower() else 403)
        return JsonResponse({"success": False, "message": err_msg}, status=status_code)

    bridge_id = f"VR-{secrets.token_hex(4).upper()}"
    bridge_override = (os.getenv("VR_BRIDGE_NUMBER") or "").strip()
    payload = {
        "bridgeId": bridge_id,
        "targetName": (target_row or {}).get("full_name") or target_name,
        "targetRole": target_role,
        "mode": "WEBRTC",
        "maskedLine": "FleetPulse Free Encrypted VR Voice",
        "iceServers": get_webrtc_ice_servers(),
        "status": "READY",
    }
    if bridge_override:
        dial_number = "".join(ch for ch in bridge_override if ch.isdigit() or ch == "+")
        if dial_number:
            payload["dialNumber"] = dial_number
    return JsonResponse({"success": True, "data": payload})
