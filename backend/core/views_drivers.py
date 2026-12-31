import json
import os
from datetime import datetime, timezone
from pathlib import Path
import bcrypt
from asgiref.sync import async_to_sync
from django.conf import settings
from django.http import FileResponse, JsonResponse
from .auth import json_body, require_admin, require_auth
from .db import execute, fetch_all, fetch_one
from .infra import hash_password
from .socket_gateway import sio
from .views_auth import calculate_age_years

_DRV_COL_READY = False


def _ensure_driver_license_col():
    global _DRV_COL_READY
    if _DRV_COL_READY:
        return
    for col_def in (
        "ALTER TABLE drivers ADD COLUMN license_number TEXT",
        "ALTER TABLE drivers ADD COLUMN aadhar_number TEXT",
        "ALTER TABLE drivers ADD COLUMN pan_number TEXT",
        "ALTER TABLE drivers ADD COLUMN rc_number TEXT",
        "ALTER TABLE drivers ADD COLUMN kyc_status TEXT DEFAULT 'PENDING'",
        "ALTER TABLE drivers ADD COLUMN kyc_notes TEXT",
        "ALTER TABLE drivers ADD COLUMN kyc_doc_url TEXT",
        "ALTER TABLE drivers ADD COLUMN kyc_docs_json TEXT DEFAULT '{}'",
        "ALTER TABLE drivers ADD COLUMN email TEXT",
    ):
        try:
            execute(col_def)
        except Exception:
            pass
    _DRV_COL_READY = True


def _parse_seats(val):
    if isinstance(val, list):
        return val
    if isinstance(val, str):
        try:
            parsed = json.loads(val)
            return parsed if isinstance(parsed, list) else []
        except Exception:
            return []
    return []


def _parse_kyc_docs(val):
    if isinstance(val, dict):
        return val
    if isinstance(val, str):
        try:
            p = json.loads(val)
            return p if isinstance(p, dict) else {}
        except Exception:
            return {}
    return {}


@require_auth
def drivers_collection(request):
    if request.method == "GET":
        return list_drivers(request)
    if request.method == "POST":
        return create_driver_by_admin(request)
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_admin
def list_drivers(request):
    _ensure_driver_license_col()
    rows = fetch_all(
        """
        SELECT d.id::text, d.mobile_number AS "mobileNumber", d.full_name AS "fullName", d.email, d.photo_url AS "photoUrl",
               d.date_of_birth AS "dateOfBirth", d.created_at AS "createdAt",
               d.home_address AS "homeAddress", d.office_address AS "officeAddress",
               d.license_number AS "licenseNumber", d.aadhar_number AS "aadharNumber",
               d.pan_number AS "panNumber", d.rc_number AS "rcNumber",
               COALESCE(d.kyc_status, 'PENDING') AS "kycStatus", d.kyc_notes AS "kycNotes",
               d.kyc_doc_url AS "kycDocUrl", COALESCE(d.kyc_docs_json, '{}') AS "kycDocs",
               d.account_status AS "accountStatus", d.availability_status AS "availabilityStatus",
               d.internet_connected AS "internetConnected", d.gps_enabled AS "gpsEnabled",
               v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.colour AS "vehicleColour",
               COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats",
               COALESCE(v.occupied_seats, '[]'::jsonb) AS "occupiedSeats",
               dl.latitude, dl.longitude, dl.accuracy, dl.captured_at AS "capturedAt", dl.last_synced_at AS "lastSyncedAt",
               r.id::text AS "activeRideId", r.status AS "rideStatus", r.start_time AS "rideStartTime",
               r.pickup_address AS "pickupAddress", r.destination_address AS "destinationAddress"
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        LEFT JOIN driver_locations dl ON dl.driver_id = d.id
        LEFT JOIN rides r ON r.driver_id = d.id AND r.status = 'RIDE_STARTED'
        ORDER BY d.created_at DESC
        """
    )
    for row in rows:
        row["occupiedSeats"] = _parse_seats(row.get("occupiedSeats"))
        row["kycDocs"] = _parse_kyc_docs(row.get("kycDocs"))

    # Merge live dispatch ride_requests (IN_PROGRESS / ASSIGNED) so Live Vehicle Tracking
    # reflects trips started from the mobile app or web driver portal in real time.
    try:
        active_reqs = fetch_all(
            """
            SELECT id, driver_id AS "driverId", status, pickup_address AS "pickupAddress",
                   drop_address AS "dropAddress", pickup_lat AS "pickupLat", pickup_lng AS "pickupLng",
                   assigned_seats AS "assignedSeats", updated_at AS "updatedAt", created_at AS "createdAt"
            FROM ride_requests
            WHERE driver_id IS NOT NULL AND status IN ('ASSIGNED', 'IN_PROGRESS')
            ORDER BY CASE WHEN status = 'IN_PROGRESS' THEN 0 ELSE 1 END, updated_at DESC
            """
        )
        by_drv: dict[str, list[dict]] = {}
        for rq in active_reqs:
            did = str(rq.get("driverId") or "")
            if did:
                by_drv.setdefault(did, []).append(rq)
        for row in rows:
            did = str(row.get("id") or "")
            rqs = by_drv.get(did) or []
            if not rqs:
                continue
            # Merge occupied seats from active dispatch requests
            merged_seats = list(row["occupiedSeats"])
            for rq in rqs:
                for st in _parse_seats(rq.get("assignedSeats")):
                    if st not in merged_seats:
                        merged_seats.append(st)
            row["occupiedSeats"] = merged_seats
            in_prog = next((rq for rq in rqs if rq.get("status") == "IN_PROGRESS"), None)
            if in_prog:
                row["rideStatus"] = "RIDE_STARTED"
                row["activeRideId"] = row.get("activeRideId") or in_prog.get("id")
                row["rideStartTime"] = row.get("rideStartTime") or in_prog.get("updatedAt") or in_prog.get("createdAt")
                row["pickupAddress"] = row.get("pickupAddress") or in_prog.get("pickupAddress")
                row["destinationAddress"] = row.get("destinationAddress") or in_prog.get("dropAddress")
                row["internetConnected"] = True
                if row.get("latitude") is None and in_prog.get("pickupLat") is not None and in_prog.get("pickupLng") is not None:
                    row["latitude"] = float(in_prog["pickupLat"])
                    row["longitude"] = float(in_prog["pickupLng"])
                    row["gpsEnabled"] = True
    except Exception:
        pass
    return JsonResponse({"success": True, "data": rows})


@require_admin
def create_driver_by_admin(request):
    _ensure_driver_license_col()
    body = json_body(request)
    full_name = (body.get("fullName") or "").strip()
    mobile_number = (body.get("mobileNumber") or "").strip()
    password = body.get("password") or ""
    if len(full_name) < 2 or len(mobile_number) < 6 or len(password) < 6:
        return JsonResponse({"success": False, "message": "Validation error"}, status=400)

    dob = body.get("dateOfBirth")
    if dob:
        calc = calculate_age_years(dob)
        if calc is None or calc < 18 or calc > 120:
            return JsonResponse(
                {"success": False, "message": "Admin-registered drivers must have a valid date of birth (18+ years)."},
                status=400,
            )

    if fetch_one("SELECT id FROM drivers WHERE mobile_number = %s", [mobile_number]):
        return JsonResponse({"success": False, "message": "Mobile number is already registered"}, status=409)

    veh = body.get("vehicle")
    if veh and fetch_one("SELECT id FROM vehicles WHERE registration_number = %s", [veh.get("registrationNumber", "").strip()]):
        return JsonResponse({"success": False, "message": "Vehicle registration number is already assigned"}, status=409)

    pw_hash = hash_password(password)
    drv = fetch_one(
        """
        INSERT INTO drivers (mobile_number, full_name, email, password_hash, date_of_birth, home_address, office_address, account_status, availability_status, consent_status)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'ACTIVE', 'AVAILABLE', 'GRANTED')
        RETURNING id::text, mobile_number AS "mobileNumber", full_name AS "fullName", email,
                  home_address AS "homeAddress", office_address AS "officeAddress",
                  account_status AS "accountStatus", availability_status AS "availabilityStatus"
        """,
        [mobile_number, full_name, (body.get("email") or "").strip() or None, pw_hash, dob or None, (body.get("homeAddress") or "").strip() or None, (body.get("officeAddress") or "").strip() or None],
    )

    created_veh = None
    if veh:
        car_type = veh.get("carType") or "Sedan"
        total_seats = int(veh.get("totalSeats") or (20 if car_type == "Bus" else 6 if car_type in ("SUV", "7 Seater") else 4))
        created_veh = fetch_one(
            """
            INSERT INTO vehicles (driver_id, registration_number, model, colour, car_type, total_seats, occupied_seats)
            VALUES (%s, %s, %s, %s, %s, %s, '[]'::jsonb)
            RETURNING id::text, registration_number AS "registrationNumber", model, colour,
                      car_type AS "carType", total_seats AS "totalSeats", occupied_seats AS "occupiedSeats"
            """,
            [drv["id"], veh["registrationNumber"].strip(), veh["model"].strip(), veh["colour"].strip(), car_type, total_seats],
        )
        if created_veh:
            created_veh["occupiedSeats"] = _parse_seats(created_veh.get("occupiedSeats"))

    return JsonResponse({"success": True, "data": {**drv, "vehicle": created_veh}}, status=201)


@require_auth
def driver_detail(request, driver_id: str):
    _ensure_driver_license_col()
    if request.method == "GET":
        return get_driver_by_id(request, driver_id)
    if request.method == "PATCH":
        return update_driver_profile(request, driver_id)
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


def get_driver_by_id(request, driver_id: str):
    user = request.auth_user
    if user.get("role") != "ADMIN" and user.get("sub") != driver_id:
        return JsonResponse({"success": False, "message": "Access denied"}, status=403)
    row = fetch_one(
        """
        SELECT d.id::text, d.mobile_number AS "mobileNumber", d.full_name AS "fullName", d.email, d.photo_url AS "photoUrl",
               d.date_of_birth AS "dateOfBirth", d.created_at AS "createdAt",
               d.home_address AS "homeAddress", d.office_address AS "officeAddress",
               d.license_number AS "licenseNumber", d.aadhar_number AS "aadharNumber",
               d.pan_number AS "panNumber", d.rc_number AS "rcNumber",
               COALESCE(d.kyc_status, 'PENDING') AS "kycStatus", d.kyc_notes AS "kycNotes",
               d.kyc_doc_url AS "kycDocUrl", COALESCE(d.kyc_docs_json, '{}') AS "kycDocs",
               d.account_status AS "accountStatus", d.availability_status AS "availabilityStatus",
               d.internet_connected AS "internetConnected", d.gps_enabled AS "gpsEnabled",
               v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.colour AS "vehicleColour",
               COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats",
               COALESCE(v.occupied_seats, '[]'::jsonb) AS "occupiedSeats",
               dl.latitude, dl.longitude, dl.accuracy, dl.captured_at AS "capturedAt", dl.last_synced_at AS "lastSyncedAt",
               r.id::text AS "activeRideId", r.status AS "rideStatus", r.start_time AS "rideStartTime",
               r.pickup_address AS "pickupAddress", r.destination_address AS "destinationAddress",
               r.destination_latitude AS "destinationLatitude", r.destination_longitude AS "destinationLongitude"
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        LEFT JOIN driver_locations dl ON dl.driver_id = d.id
        LEFT JOIN rides r ON r.driver_id = d.id AND r.status = 'RIDE_STARTED'
        WHERE d.id = %s
        """,
        [driver_id],
    )
    if not row:
        return JsonResponse({"success": False, "message": "Driver not found"}, status=404)
    row["occupiedSeats"] = _parse_seats(row.get("occupiedSeats"))
    row["kycDocs"] = _parse_kyc_docs(row.get("kycDocs"))
    return JsonResponse({"success": True, "data": row})


def update_driver_profile(request, driver_id: str):
    _ensure_driver_license_col()
    user = request.auth_user
    body = json_body(request)
    if user.get("role") == "ADMIN":
        avail_in = (body.get("availabilityStatus") or "").strip().upper()
        if avail_in in ("AVAILABLE", "UNAVAILABLE", "ON_RIDE") and len([k for k in body.keys() if k != "availabilityStatus"]) == 0:
            execute("UPDATE drivers SET availability_status = %s WHERE id = %s", [avail_in, driver_id])
            return JsonResponse({"success": True, "data": {"id": driver_id, "availabilityStatus": avail_in}})
        pw = body.get("password")
        profile_keys = (
            "fullName",
            "mobileNumber",
            "email",
            "homeAddress",
            "officeAddress",
            "licenseNumber",
            "aadharNumber",
            "panNumber",
            "rcNumber",
        )
        has_profile = any(k in body for k in profile_keys)
        if pw is not None and not has_profile:
            if len(str(pw)) < 6:
                return JsonResponse({"success": False, "message": "Password must be at least 6 characters"}, status=400)
            pw_hash = hash_password(str(pw))
            execute("UPDATE drivers SET password_hash = %s, updated_at = NOW() WHERE id = %s", [pw_hash, driver_id])
            return JsonResponse({"success": True})
        if not has_profile:
            return JsonResponse({"success": False, "message": "No driver fields provided"}, status=400)
        new_mobile = (body.get("mobileNumber") or "").strip() or None
        if new_mobile:
            dup = fetch_one("SELECT id::text AS id FROM drivers WHERE mobile_number = %s AND id::text != %s", [new_mobile, driver_id])
            if dup:
                return JsonResponse({"success": False, "message": "Mobile number is already registered to another driver"}, status=409)
        execute(
            """
            UPDATE drivers
            SET full_name = COALESCE(%s, full_name),
                mobile_number = COALESCE(%s, mobile_number),
                email = %s,
                home_address = %s,
                office_address = %s,
                license_number = %s,
                aadhar_number = %s,
                pan_number = %s,
                rc_number = %s,
                updated_at = NOW()
            WHERE id = %s
            """,
            [
                (body.get("fullName") or "").strip() or None,
                new_mobile,
                (body.get("email") or "").strip() or None,
                (body.get("homeAddress") or "").strip() or None,
                (body.get("officeAddress") or "").strip() or None,
                (body.get("licenseNumber") or "").strip() or None,
                (body.get("aadharNumber") or "").strip() or None,
                (body.get("panNumber") or "").strip() or None,
                (body.get("rcNumber") or "").strip() or None,
                driver_id,
            ],
        )
        return JsonResponse({"success": True})
    if user.get("role") != "DRIVER" or user.get("sub") != driver_id:
        return JsonResponse({"success": False, "message": "Unauthorized profile update"}, status=403)
    execute(
        """
        UPDATE drivers
        SET full_name = COALESCE(%s, full_name),
            email = COALESCE(%s, email),
            photo_url = COALESCE(%s, photo_url),
            home_address = COALESCE(%s, home_address),
            office_address = COALESCE(%s, office_address),
            license_number = COALESCE(%s, license_number),
            aadhar_number = COALESCE(%s, aadhar_number),
            pan_number = COALESCE(%s, pan_number),
            rc_number = COALESCE(%s, rc_number),
            kyc_doc_url = COALESCE(%s, kyc_doc_url),
            kyc_docs_json = COALESCE(%s, kyc_docs_json),
            kyc_status = COALESCE(%s, kyc_status),
            internet_connected = COALESCE(%s, internet_connected),
            gps_enabled = COALESCE(%s, gps_enabled),
            updated_at = NOW()
        WHERE id = %s
        """,
        [
            body.get("fullName"),
            (body.get("email") or "").strip() or None,
            body.get("photoUrl"),
            body.get("homeAddress"),
            body.get("officeAddress"),
            body.get("licenseNumber"),
            body.get("aadharNumber"),
            body.get("panNumber"),
            body.get("rcNumber"),
            body.get("kycDocUrl"),
            json.dumps(body["kycDocs"]) if isinstance(body.get("kycDocs"), dict) else None,
            "PENDING" if any(body.get(k) for k in ("licenseNumber", "aadharNumber", "panNumber", "rcNumber", "kycDocUrl", "kycDocs")) else None,
            body.get("internetConnected"),
            body.get("gpsEnabled"),
            driver_id,
        ],
    )
    veh = body.get("vehicle")
    if veh:
        car_type = veh.get("carType") or "Sedan"
        total_seats = int(veh.get("totalSeats") or (20 if car_type == "Bus" else 6 if car_type in ("SUV", "7 Seater") else 4))
        occ_json = json.dumps(veh.get("occupiedSeats", body.get("occupiedSeats", [])))
        execute(
            """
            INSERT INTO vehicles (driver_id, registration_number, model, colour, car_type, total_seats, occupied_seats)
            VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb)
            ON CONFLICT (driver_id) DO UPDATE SET
              registration_number = EXCLUDED.registration_number,
              model = EXCLUDED.model,
              colour = EXCLUDED.colour,
              car_type = EXCLUDED.car_type,
              total_seats = EXCLUDED.total_seats,
              occupied_seats = COALESCE(%s::jsonb, vehicles.occupied_seats),
              updated_at = NOW()
            """,
            [driver_id, veh["registrationNumber"].strip(), veh["model"].strip(), veh["colour"].strip(), car_type, total_seats, occ_json, occ_json],
        )
    elif "occupiedSeats" in body and isinstance(body["occupiedSeats"], list):
        execute(
            "UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE driver_id = %s",
            [json.dumps(body["occupiedSeats"]), driver_id],
        )
    return JsonResponse({"success": True})


@require_auth
def driver_location_endpoint(request, driver_id: str):
    if request.method == "POST":
        user = request.auth_user
        if user.get("role") != "DRIVER" or user.get("sub") != driver_id:
            return JsonResponse({"success": False, "message": "Drivers can only submit their own location"}, status=403)
        body = json_body(request)
        points = body.get("locations") if isinstance(body.get("locations"), list) else [body]
        active_ride = fetch_one(
            "SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' ORDER BY start_time DESC LIMIT 1",
            [driver_id],
        )
        ride_id = active_ride["id"] if active_ride else None
        latest_synced = None
        last_pt = None
        for pt in points:
            if pt.get("latitude") is None or pt.get("longitude") is None:
                continue
            captured_at = pt.get("capturedAt") or datetime.now(timezone.utc).isoformat()
            row = fetch_one(
                """
                INSERT INTO driver_locations (driver_id, ride_id, latitude, longitude, accuracy, captured_at, last_synced_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, NOW(), NOW())
                ON CONFLICT (driver_id) DO UPDATE SET
                  ride_id = EXCLUDED.ride_id,
                  latitude = EXCLUDED.latitude,
                  longitude = EXCLUDED.longitude,
                  accuracy = EXCLUDED.accuracy,
                  captured_at = EXCLUDED.captured_at,
                  last_synced_at = NOW(),
                  updated_at = NOW()
                RETURNING last_synced_at
                """,
                [driver_id, ride_id, pt["latitude"], pt["longitude"], pt.get("accuracy", 0), captured_at],
            )
            latest_synced = row["last_synced_at"] if row else latest_synced
            last_pt = (pt["latitude"], pt["longitude"], pt.get("accuracy", 0), captured_at)
            if active_ride:
                execute(
                    "INSERT INTO ride_location_history (ride_id, driver_id, latitude, longitude, accuracy, captured_at) VALUES (%s, %s, %s, %s, %s, %s)",
                    [active_ride["id"], driver_id, pt["latitude"], pt["longitude"], pt.get("accuracy", 0), captured_at],
                )
        if last_pt is not None:
            execute("UPDATE drivers SET gps_enabled = TRUE, updated_at = NOW() WHERE id = %s", [driver_id])
            try:
                from .views_dispatch import auto_complete_arrived_drops
                auto_complete_arrived_drops(driver_id, last_pt[0], last_pt[1])
            except Exception:
                pass
            try:
                async_to_sync(sio.emit)(
                    "admin:location:updated",
                    {
                        "driverId": driver_id,
                        "rideId": ride_id,
                        "latitude": last_pt[0],
                        "longitude": last_pt[1],
                        "accuracy": last_pt[2],
                        "capturedAt": last_pt[3],
                        "lastSyncedAt": str(latest_synced or datetime.now(timezone.utc).isoformat()),
                    },
                    room="admins",
                )
                async_to_sync(sio.emit)(
                    "dispatch:updated",
                    {"type": "GPS", "driverId": driver_id, "latitude": last_pt[0], "longitude": last_pt[1]},
                )
            except Exception:
                pass
        return JsonResponse({"success": True, "data": {"syncedCount": len(points), "lastSyncedAt": latest_synced}})

    if request.method == "GET":
        if request.auth_user.get("role") != "ADMIN":
            return JsonResponse({"success": False, "message": "Administrator access required"}, status=403)
        row = fetch_one(
            """
            SELECT dl.driver_id::text AS "driverId", dl.ride_id::text AS "rideId", dl.latitude, dl.longitude, dl.accuracy,
                   dl.captured_at AS "capturedAt", dl.last_synced_at AS "lastSyncedAt",
                   d.full_name AS "driverName", d.mobile_number AS "mobileNumber", d.availability_status AS "availabilityStatus",
                   d.internet_connected AS "internetConnected", d.gps_enabled AS "gpsEnabled",
                   d.home_address AS "homeAddress", d.office_address AS "officeAddress",
                   v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.colour AS "vehicleColour",
                   v.car_type AS "carType", v.total_seats AS "totalSeats", v.occupied_seats AS "occupiedSeats",
                   r.status AS "rideStatus", r.start_time AS "rideStartTime",
                   r.start_latitude AS "startLatitude", r.start_longitude AS "startLongitude",
                   r.pickup_address AS "pickupAddress", r.destination_address AS "destinationAddress",
                   r.destination_latitude AS "destinationLatitude", r.destination_longitude AS "destinationLongitude"
            FROM drivers d
            LEFT JOIN driver_locations dl ON dl.driver_id = d.id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            LEFT JOIN rides r ON r.driver_id = d.id AND r.status = 'RIDE_STARTED'
            WHERE d.id = %s
            """,
            [driver_id],
        )
        if not row:
            return JsonResponse({"success": False, "message": "Driver not found"}, status=404)
        row["occupiedSeats"] = _parse_seats(row.get("occupiedSeats"))
        return JsonResponse({"success": True, "data": row})
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
@require_admin
def admin_update_driver_status(request, driver_id: str):
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    status = body.get("accountStatus")
    if status not in ("ACTIVE", "SUSPENDED"):
        return JsonResponse({"success": False, "message": "Invalid accountStatus"}, status=400)
    r = fetch_one("UPDATE drivers SET account_status = %s, updated_at = NOW() WHERE id = %s RETURNING id::text", [status, driver_id])
    if not r:
        return JsonResponse({"success": False, "message": "Driver not found"}, status=404)
    return JsonResponse({"success": True})


@require_auth
@require_admin
def admin_update_driver_seats(request, driver_id: str):
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    occ = body.get("occupiedSeats")
    if not isinstance(occ, list):
        return JsonResponse({"success": False, "message": "occupiedSeats must be a list"}, status=400)
    r = fetch_one(
        "UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE driver_id = %s RETURNING id::text",
        [json.dumps(occ), driver_id],
    )
    if not r:
        return JsonResponse({"success": False, "message": "Vehicle not found for driver"}, status=404)
    return JsonResponse({"success": True})


_FLEET_VEH_READY = False


def _ensure_fleet_vehicles_table():
    global _FLEET_VEH_READY
    if _FLEET_VEH_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS fleet_vehicles (
            id TEXT PRIMARY KEY,
            registration_number TEXT NOT NULL UNIQUE,
            model TEXT NOT NULL,
            colour TEXT NOT NULL DEFAULT 'White',
            car_type TEXT NOT NULL DEFAULT 'Sedan',
            total_seats INTEGER NOT NULL DEFAULT 4,
            fuel_type TEXT NOT NULL DEFAULT 'Petrol',
            occupied_seats TEXT NOT NULL DEFAULT '[]',
            assigned_driver_id TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    for col_sql in (
        "ALTER TABLE fleet_vehicles ADD COLUMN fuel_type TEXT DEFAULT 'Petrol'",
        "ALTER TABLE vehicles ADD COLUMN fuel_type TEXT DEFAULT 'Petrol'",
    ):
        try:
            execute(col_sql)
        except Exception:
            pass
    _FLEET_VEH_READY = True


@require_auth
@require_admin
def admin_assign_vehicle(request):
    _ensure_fleet_vehicles_table()
    if request.method == "GET":
        assigned = fetch_all(
            """
            SELECT v.id::text AS id, v.driver_id::text AS "driverId", d.full_name AS "driverName",
                   v.registration_number AS "registrationNumber", v.model, v.colour,
                   COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats",
                   COALESCE(v.fuel_type, 'Petrol') AS "fuelType",
                   COALESCE(v.occupied_seats, '[]'::jsonb) AS "occupiedSeats"
            FROM vehicles v
            JOIN drivers d ON d.id = v.driver_id
            ORDER BY v.created_at DESC
            """
        )
        unassigned = fetch_all(
            """
            SELECT id, NULL AS "driverId", NULL AS "driverName",
                   registration_number AS "registrationNumber", model, colour,
                   car_type AS "carType", total_seats AS "totalSeats",
                   COALESCE(fuel_type, 'Petrol') AS "fuelType",
                   occupied_seats AS "occupiedSeats"
            FROM fleet_vehicles
            WHERE assigned_driver_id IS NULL
            ORDER BY created_at DESC
            """
        )
        rows = [*unassigned, *assigned]
        for row in rows:
            row["occupiedSeats"] = _parse_seats(row.get("occupiedSeats"))
        return JsonResponse({"success": True, "data": rows})

    if request.method == "POST":
        body = json_body(request)
        driver_id = (body.get("driverId") or "").strip() or None
        reg_no = (body.get("registrationNumber") or "").strip()
        model = (body.get("model") or "").strip()
        colour = (body.get("colour") or "White").strip()
        car_type = (body.get("carType") or "Sedan").strip()
        fuel_type = (body.get("fuelType") or "Petrol").strip()
        total_seats = int(body.get("totalSeats") or (20 if car_type == "Bus" else 6 if car_type in ("SUV", "7 Seater") else 4))
        if not reg_no or not model:
            return JsonResponse({"success": False, "message": "registrationNumber and model are required"}, status=400)
        if driver_id:
            execute(
                """
                INSERT INTO vehicles (driver_id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats)
                VALUES (%s, %s, %s, %s, %s, %s, %s, '[]'::jsonb)
                ON CONFLICT (driver_id) DO UPDATE SET
                  registration_number = EXCLUDED.registration_number,
                  model = EXCLUDED.model,
                  colour = EXCLUDED.colour,
                  car_type = EXCLUDED.car_type,
                  fuel_type = EXCLUDED.fuel_type,
                  total_seats = EXCLUDED.total_seats,
                  updated_at = NOW()
                """,
                [driver_id, reg_no, model, colour, car_type, fuel_type, total_seats],
            )
            from .views_notifications import create_notification
            create_notification(
                "DRIVER",
                driver_id,
                "Vehicle Assigned",
                f"{model} ({reg_no} · {car_type}, {fuel_type}) has been assigned to you.",
                "success",
            )
            return JsonResponse({"success": True}, status=201)
        import uuid
        from datetime import datetime, timezone
        vid = str(uuid.uuid4())
        execute(
            """
            INSERT INTO fleet_vehicles (id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, '[]', %s)
            """,
            [vid, reg_no, model, colour, car_type, fuel_type, total_seats, datetime.now(timezone.utc).isoformat()],
        )
        return JsonResponse({"success": True, "data": {"id": vid}}, status=201)

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
@require_admin
def admin_reassign_vehicle(request, vehicle_id: str):
    _ensure_fleet_vehicles_table()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    driver_id = (body.get("driverId") or "").strip()
    if not driver_id:
        return JsonResponse({"success": False, "message": "driverId is required"}, status=400)
    fv = fetch_one("SELECT * FROM fleet_vehicles WHERE id = %s", [vehicle_id])
    if fv:
        execute(
            """
            INSERT INTO vehicles (driver_id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            ON CONFLICT (driver_id) DO UPDATE SET
              registration_number = EXCLUDED.registration_number,
              model = EXCLUDED.model,
              colour = EXCLUDED.colour,
              car_type = EXCLUDED.car_type,
              fuel_type = EXCLUDED.fuel_type,
              total_seats = EXCLUDED.total_seats,
              occupied_seats = EXCLUDED.occupied_seats,
              updated_at = NOW()
            """,
            [driver_id, fv["registration_number"], fv["model"], fv["colour"], fv["car_type"], fv.get("fuel_type") or "Petrol", fv["total_seats"], fv["occupied_seats"]],
        )
        execute("UPDATE fleet_vehicles SET assigned_driver_id = %s WHERE id = %s", [driver_id, vehicle_id])
        from .views_notifications import create_notification
        create_notification(
            "DRIVER",
            driver_id,
            "Vehicle Assigned",
            f"{fv['model']} ({fv['registration_number']} · {fv['car_type']}) has been assigned to you.",
            "success",
        )
        return JsonResponse({"success": True})

    v = fetch_one("SELECT * FROM vehicles WHERE id = %s", [vehicle_id])
    if not v:
        return JsonResponse({"success": False, "message": "Vehicle not found"}, status=404)
    execute("DELETE FROM vehicles WHERE id = %s", [vehicle_id])
    execute(
        """
        INSERT INTO vehicles (driver_id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb)
        ON CONFLICT (driver_id) DO UPDATE SET
          registration_number = EXCLUDED.registration_number,
          model = EXCLUDED.model,
          colour = EXCLUDED.colour,
          car_type = EXCLUDED.car_type,
          fuel_type = EXCLUDED.fuel_type,
          total_seats = EXCLUDED.total_seats,
          occupied_seats = EXCLUDED.occupied_seats,
          updated_at = NOW()
        """,
        [driver_id, v["registration_number"], v["model"], v["colour"], v["car_type"], v.get("fuel_type") or "Petrol", v["total_seats"], json.dumps(_parse_seats(v.get("occupied_seats")))],
    )
    from .views_notifications import create_notification
    create_notification(
        "DRIVER",
        driver_id,
        "Vehicle Assigned",
        f"{v['model']} ({v['registration_number']} · {v['car_type']}) has been assigned to you.",
        "success",
    )
    return JsonResponse({"success": True})


@require_auth
@require_admin
def admin_verify_driver_kyc(request, driver_id: str):
    _ensure_driver_license_col()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    row = fetch_one("SELECT COALESCE(kyc_docs_json, '{}') AS kyc_docs_json, COALESCE(kyc_status, 'PENDING') AS kyc_status FROM drivers WHERE id = %s", [driver_id])
    if not row:
        return JsonResponse({"success": False, "message": "Driver not found"}, status=404)

    docs = _parse_kyc_docs(row.get("kyc_docs_json"))
    all_keys = ("drivingLicense", "medicalCertificate", "panCard", "aadharCard", "vehicleRc", "insurance", "profilePhoto")

    if body.get("docKey") and body.get("docStatus"):
        dk = body["docKey"]
        ds = str(body["docStatus"]).upper()
        if ds not in ("PENDING", "VERIFIED", "REJECTED"):
            return JsonResponse({"success": False, "message": "Invalid docStatus"}, status=400)
        entry = docs.get(dk) if isinstance(docs.get(dk), dict) else {}
        entry["status"] = ds
        if body.get("note"):
            entry["note"] = body["note"]
        docs[dk] = entry

    kyc_status = (body.get("kycStatus") or "").strip().upper()
    if kyc_status == "VERIFIED" and not body.get("docKey"):
        for k in all_keys:
            entry = docs.get(k) if isinstance(docs.get(k), dict) else {}
            entry["status"] = "VERIFIED"
            docs[k] = entry
    elif not kyc_status:
        statuses = [docs.get(k, {}).get("status", "PENDING") for k in all_keys]
        if all(st == "VERIFIED" for st in statuses):
            kyc_status = "VERIFIED"
        elif any(st == "REJECTED" for st in statuses):
            kyc_status = "REJECTED"
        else:
            kyc_status = "PENDING"

    if kyc_status not in ("PENDING", "VERIFIED", "REJECTED"):
        return JsonResponse({"success": False, "message": "Invalid kycStatus"}, status=400)
    kyc_notes = (body.get("kycNotes") or "").strip() or None
    execute(
        "UPDATE drivers SET kyc_status = %s, kyc_notes = COALESCE(%s, kyc_notes), kyc_docs_json = %s, updated_at = NOW() WHERE id = %s",
        [kyc_status, kyc_notes, json.dumps(docs), driver_id],
    )
    if kyc_status in ("VERIFIED", "REJECTED"):
        from .views_notifications import create_notification
        create_notification(
            "DRIVER",
            driver_id,
            "KYC Verified" if kyc_status == "VERIFIED" else "KYC Rejected",
            "Your KYC documents have been approved by Admin."
            if kyc_status == "VERIFIED"
            else f"Your KYC was rejected. {kyc_notes or 'Please re-upload valid documents.'}",
            "success" if kyc_status == "VERIFIED" else "error",
        )
    return JsonResponse({"success": True, "data": {"kycStatus": kyc_status, "kycDocs": docs}})


@require_auth
def driver_kyc_upload(request, driver_id: str):
    _ensure_driver_license_col()
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    user = request.auth_user
    if user.get("role") != "ADMIN" and user.get("sub") != driver_id:
        return JsonResponse({"success": False, "message": "Unauthorized"}, status=403)
    doc_key = (request.POST.get("docKey") or "").strip()
    valid_keys = ("drivingLicense", "medicalCertificate", "panCard", "aadharCard", "vehicleRc", "insurance", "profilePhoto")
    if doc_key not in valid_keys:
        return JsonResponse({"success": False, "message": "Invalid docKey"}, status=400)
    up_file = request.FILES.get("file")
    if not up_file:
        return JsonResponse({"success": False, "message": "File is required"}, status=400)

    ext = Path(up_file.name).suffix.lower() or ".png"
    if ext not in (".png", ".jpg", ".jpeg", ".webp", ".pdf"):
        ext = ".png"
    safe_dir = Path(settings.BASE_DIR) / "media" / "kyc" / os.path.basename(driver_id)
    safe_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{doc_key}{ext}"
    dest_path = safe_dir / filename
    with open(dest_path, "wb") as f:
        for chunk in up_file.chunks():
            f.write(chunk)

    row = fetch_one("SELECT COALESCE(kyc_docs_json, '{}') AS kyc_docs_json FROM drivers WHERE id = %s", [driver_id])
    if not row:
        return JsonResponse({"success": False, "message": "Driver not found"}, status=404)
    docs = _parse_kyc_docs(row.get("kyc_docs_json"))
    url = f"/api/kyc-files/{os.path.basename(driver_id)}/{filename}"
    docs[doc_key] = {"url": url, "status": "PENDING", "uploadedAt": datetime.now(timezone.utc).isoformat()}
    execute(
        "UPDATE drivers SET kyc_docs_json = %s, kyc_status = 'PENDING', updated_at = NOW() WHERE id = %s",
        [json.dumps(docs), driver_id],
    )
    return JsonResponse({"success": True, "data": {"url": url, "kycDocs": docs}})


def serve_kyc_file(_request, driver_id: str, filename: str):
    safe_dir = Path(settings.BASE_DIR) / "media" / "kyc" / os.path.basename(driver_id)
    target = safe_dir / os.path.basename(filename)
    if not target.is_file():
        return JsonResponse({"success": False, "message": "File not found"}, status=404)
    return FileResponse(open(target, "rb"))
