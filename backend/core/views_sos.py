import re
from django.http import JsonResponse
from .auth import json_body, require_auth, sign_token
from .db import execute, fetch_all, fetch_one

_SOS_TABLE_READY = False


def ensure_sos_table():
    global _SOS_TABLE_READY
    if _SOS_TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS sos_alerts (
            id TEXT PRIMARY KEY,
            token TEXT NOT NULL UNIQUE,
            customer_id TEXT NOT NULL,
            customer_name TEXT,
            ride_id TEXT,
            allowed_phone TEXT NOT NULL,
            sos_message TEXT NOT NULL,
            customer_lat DOUBLE PRECISION,
            customer_lng DOUBLE PRECISION,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
        """
    )
    _SOS_TABLE_READY = True


def normalize_phone_last10(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    return digits[-10:] if len(digits) > 10 else digits


def verify_sos_viewer(request, token: str):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    ensure_sos_table()
    body = json_body(request)
    entered = normalize_phone_last10(body.get("phone") or "")
    if len(entered) < 6:
        return JsonResponse({"success": False, "message": "Enter a valid emergency contact number"}, status=400)

    alert = fetch_one(
        "SELECT id, token, allowed_phone, is_active FROM sos_alerts WHERE token = %s",
        [token],
    )
    if not alert or not alert.get("is_active"):
        return JsonResponse({"success": False, "message": "SOS link not found or expired"}, status=404)

    expected = normalize_phone_last10(alert.get("allowed_phone") or "")
    if not expected or entered != expected:
        return JsonResponse(
            {"success": False, "message": "Access denied: only the authorized SOS contact number can view this ride."},
            status=403,
        )

    view_token = sign_token({"role": "SOS_VIEWER", "sosToken": token, "sub": alert["id"]})
    return JsonResponse({"success": True, "data": {"viewToken": view_token}})


@require_auth
def sos_live_tracking(request, token: str):
    if request.method != "GET":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    ensure_sos_table()
    auth_user = request.auth_user
    if auth_user.get("role") != "SOS_VIEWER" or auth_user.get("sosToken") != token:
        return JsonResponse({"success": False, "message": "Access denied: isolated SOS viewer token mismatch"}, status=403)

    alert = fetch_one(
        """
        SELECT id, token, customer_name AS "customerName", ride_id AS "rideId",
               sos_message AS "sosMessage", customer_lat AS "customerLat",
               customer_lng AS "customerLng", is_active AS "isActive", created_at AS "createdAt"
        FROM sos_alerts WHERE token = %s
        """,
        [token],
    )
    if not alert or not alert.get("isActive"):
        return JsonResponse({"success": False, "message": "SOS session not found or ended"}, status=404)

    ride_data = None
    if alert.get("rideId"):
        ride_data = fetch_one(
            """
            SELECT r.id::text AS "rideId", r.status AS "rideStatus",
                   r.pickup_address AS "pickupAddress", r.destination_address AS "destinationAddress",
                   r.start_latitude AS "startLatitude", r.start_longitude AS "startLongitude",
                   r.destination_latitude AS "destinationLatitude", r.destination_longitude AS "destinationLongitude",
                   d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                   v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.car_type AS "carType",
                   dl.latitude, dl.longitude, dl.captured_at AS "capturedAt"
            FROM rides r
            JOIN drivers d ON d.id = r.driver_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            LEFT JOIN driver_locations dl ON dl.driver_id = d.id
            WHERE r.id = %s
            """,
            [alert["rideId"]],
        )
        if ride_data:
            ride_data["stops"] = fetch_all(
                'SELECT stop_order AS "stopOrder", stop_name AS "stopName", latitude, longitude FROM ride_stops WHERE ride_id = %s ORDER BY stop_order ASC',
                [alert["rideId"]],
            )

    return JsonResponse({"success": True, "data": {"alert": alert, "ride": ride_data}})
