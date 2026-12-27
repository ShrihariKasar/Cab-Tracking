from datetime import datetime, timedelta, timezone
from asgiref.sync import async_to_sync
from django.http import JsonResponse
from .auth import json_body, require_admin, require_auth
from .db import execute, fetch_all, fetch_one
from .services.fcm import notify_all_admins
from .socket_gateway import sio


def _save_ride_stops(ride_id: str, origin_name: str, origin_lat, origin_lng, middle_stops: list, dest_name, dest_lat, dest_lng):
    execute("DELETE FROM ride_stops WHERE ride_id = %s", [ride_id])
    base = datetime.now(timezone.utc)
    all_stops = [
        {"stopName": origin_name, "latitude": origin_lat, "longitude": origin_lng, "etaTime": base.isoformat()}
    ]
    for idx, st in enumerate(middle_stops or []):
        name = (st.get("stopName") or "").strip()
        if not name:
            continue
        eta = st.get("etaTime") or (base + timedelta(minutes=(idx + 1) * 15)).isoformat()
        all_stops.append({"stopName": name, "latitude": st.get("latitude"), "longitude": st.get("longitude"), "etaTime": eta})
    if dest_name:
        all_stops.append(
            {
                "stopName": dest_name,
                "latitude": dest_lat,
                "longitude": dest_lng,
                "etaTime": (base + timedelta(minutes=(len(middle_stops or []) + 1) * 15)).isoformat(),
            }
        )
    for idx, st in enumerate(all_stops):
        execute(
            "INSERT INTO ride_stops (ride_id, stop_order, stop_name, latitude, longitude, eta_time) VALUES (%s, %s, %s, %s, %s, %s)",
            [ride_id, idx + 1, st["stopName"], st["latitude"], st["longitude"], st["etaTime"]],
        )


@require_auth
def start_ride(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Only drivers can start a ride"}, status=403)
    driver_id = request.auth_user["sub"]
    body = json_body(request)
    lat = body.get("latitude")
    lng = body.get("longitude")
    if lat is None or lng is None:
        return JsonResponse({"success": False, "message": "Validation error"}, status=400)

    existing = fetch_one("SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' LIMIT 1", [driver_id])
    if existing:
        return JsonResponse({"success": False, "message": "Ride already started", "data": {"rideId": existing["id"]}}, status=409)

    info = fetch_one(
        "SELECT d.full_name, v.id::text AS vehicle_id, v.registration_number FROM drivers d LEFT JOIN vehicles v ON v.driver_id = d.id WHERE d.id = %s",
        [driver_id],
    )
    if not info:
        return JsonResponse({"success": False, "message": "Driver not found"}, status=404)

    pickup_addr = (body.get("pickupAddress") or "").strip() or "Current GPS Location"
    dest_addr = (body.get("destinationAddress") or "").strip() or None
    ride = fetch_one(
        """
        INSERT INTO rides (driver_id, vehicle_id, status, start_time, start_latitude, start_longitude, pickup_address, destination_address, destination_latitude, destination_longitude)
        VALUES (%s, %s, 'RIDE_STARTED', NOW(), %s, %s, %s, %s, %s, %s)
        RETURNING id::text, start_time AS "startTime"
        """,
        [driver_id, info["vehicle_id"], lat, lng, pickup_addr, dest_addr, body.get("destinationLatitude"), body.get("destinationLongitude")],
    )
    _save_ride_stops(
        ride["id"],
        pickup_addr,
        lat,
        lng,
        body.get("stops") or [],
        dest_addr,
        body.get("destinationLatitude"),
        body.get("destinationLongitude"),
    )
    execute("UPDATE drivers SET availability_status = 'ON_RIDE', internet_connected = TRUE, gps_enabled = TRUE, updated_at = NOW() WHERE id = %s", [driver_id])
    captured_at = body.get("capturedAt") or datetime.now(timezone.utc).isoformat()
    execute(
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
        """,
        [driver_id, ride["id"], lat, lng, body.get("accuracy", 0), captured_at],
    )
    event_payload = {
        "rideId": ride["id"],
        "driverId": driver_id,
        "driverName": info["full_name"],
        "vehicleRegistration": info["registration_number"] or "Unassigned",
        "startTime": ride["startTime"].isoformat() if hasattr(ride["startTime"], "isoformat") else str(ride["startTime"]),
        "latitude": lat,
        "longitude": lng,
        "pickupAddress": pickup_addr,
        "destinationAddress": dest_addr,
    }
    try:
        async_to_sync(sio.emit)("driver:ride:started", event_payload, room="admins")
    except Exception:
        pass
    notify_all_admins("Ride Started", f"{info['full_name']} ({info['registration_number'] or 'Cab'}) started a ride.", {"type": "RIDE_STARTED", "driverId": driver_id, "rideId": ride["id"]})
    return JsonResponse({"success": True, "data": event_payload}, status=201)


@require_auth
def end_ride(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Only drivers can end a ride"}, status=403)
    driver_id = request.auth_user["sub"]
    body = json_body(request)
    ride = fetch_one(
        """
        UPDATE rides SET status = 'RIDE_ENDED', end_time = NOW(), end_latitude = %s, end_longitude = %s
        WHERE driver_id = %s AND status = 'RIDE_STARTED'
        RETURNING id::text, end_time AS "endTime"
        """,
        [body.get("latitude"), body.get("longitude"), driver_id],
    )
    if not ride:
        return JsonResponse({"success": False, "message": "No active ride found"}, status=404)
    execute("UPDATE drivers SET availability_status = 'AVAILABLE', updated_at = NOW() WHERE id = %s", [driver_id])
    if body.get("latitude") is not None and body.get("longitude") is not None:
        execute(
            "UPDATE driver_locations SET latitude = %s, longitude = %s, captured_at = NOW(), last_synced_at = NOW(), updated_at = NOW() WHERE driver_id = %s",
            [body["latitude"], body["longitude"], driver_id],
        )
    return JsonResponse({"success": True, "data": {"rideId": ride["id"], "driverId": driver_id, "endTime": ride["endTime"]}})


@require_auth
@require_admin
def get_active_rides(request):
    rows = fetch_all(
        """
        SELECT r.id::text AS "rideId", r.driver_id::text AS "driverId", r.start_time AS "startTime",
               d.full_name AS "driverName", d.mobile_number AS "mobileNumber", d.photo_url AS "photoUrl",
               v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel",
               dl.latitude, dl.longitude, dl.captured_at AS "capturedAt", dl.last_synced_at AS "lastSyncedAt"
        FROM rides r
        JOIN drivers d ON d.id = r.driver_id
        LEFT JOIN vehicles v ON v.id = r.vehicle_id
        LEFT JOIN driver_locations dl ON dl.driver_id = d.id
        WHERE r.status = 'RIDE_STARTED'
        ORDER BY r.start_time DESC
        """
    )
    return JsonResponse({"success": True, "data": rows})


@require_auth
def get_ride_history(request):
    user = request.auth_user
    if user.get("role") == "DRIVER":
        rows = fetch_all(
            """
            SELECT id::text, status, start_time AS "startTime", end_time AS "endTime",
                   pickup_address AS "pickupAddress", destination_address AS "destinationAddress",
                   start_latitude AS "startLat", start_longitude AS "startLng",
                   destination_latitude AS "destinationLat", destination_longitude AS "destinationLng"
            FROM rides WHERE driver_id = %s ORDER BY start_time DESC LIMIT 50
            """,
            [user["sub"]],
        )
        return JsonResponse({"success": True, "data": rows})
    if user.get("role") not in ("ADMIN", "MASTER_ADMIN"):
        return JsonResponse({"success": False, "message": "Access denied"}, status=403)
    start_date = (request.GET.get("startDate") or "").strip()
    end_date = (request.GET.get("endDate") or "").strip()
    conds = []
    params = []
    if start_date:
        conds.append("r.start_time >= %s")
        params.append(start_date)
    if end_date:
        conds.append("r.start_time <= %s")
        params.append(end_date)
    where_sql = ("WHERE " + " AND ".join(conds)) if conds else ""
    rows = fetch_all(
        f"""
        SELECT r.id::text, r.driver_id::text AS "driverId", r.status, r.start_time AS "startTime", r.end_time AS "endTime",
               r.pickup_address AS "pickupAddress", r.destination_address AS "destinationAddress",
               d.full_name AS "driverName", d.mobile_number AS "mobileNumber",
               d.home_address AS "homeAddress", d.office_address AS "officeAddress",
               v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel",
               COALESCE(v.car_type, 'Sedan') AS "carType", COALESCE(v.total_seats, 4) AS "totalSeats",
               COALESCE(v.occupied_seats, '[]'::jsonb) AS "occupiedSeats"
        FROM rides r
        JOIN drivers d ON d.id = r.driver_id
        LEFT JOIN vehicles v ON v.id = r.vehicle_id
        {where_sql}
        ORDER BY r.start_time DESC LIMIT 200
        """,
        params,
    )
    return JsonResponse({"success": True, "data": rows})


@require_auth
@require_admin
def get_ride_route(request, ride_id: str):
    ride = fetch_one(
        """
        SELECT id::text, driver_id::text AS "driverId", status, start_time AS "startTime", end_time AS "endTime",
               start_latitude AS "startLat", start_longitude AS "startLng",
               end_latitude AS "endLat", end_longitude AS "endLng",
               pickup_address AS "pickupAddress", destination_address AS "destinationAddress",
               destination_latitude AS "destinationLat", destination_longitude AS "destinationLng"
        FROM rides WHERE id = %s
        """,
        [ride_id],
    )
    if not ride:
        return JsonResponse({"success": False, "message": "Ride not found"}, status=404)
    pts = fetch_all(
        'SELECT latitude, longitude, captured_at AS "capturedAt" FROM ride_location_history WHERE ride_id = %s ORDER BY captured_at ASC',
        [ride_id],
    )
    return JsonResponse({"success": True, "data": {"ride": ride, "points": pts}})
