import json
import uuid
from datetime import datetime, timezone
from django.http import JsonResponse
from .auth import json_body, require_auth
from .db import execute, fetch_all, fetch_one

_SCHED_TABLE_READY = False


def ensure_schedules_table():
    global _SCHED_TABLE_READY
    if _SCHED_TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS scheduled_rides (
            id TEXT PRIMARY KEY,
            driver_id TEXT NOT NULL,
            pickup_address TEXT NOT NULL,
            destination_address TEXT NOT NULL,
            stops_json TEXT DEFAULT '[]',
            scheduled_at TEXT NOT NULL,
            notes TEXT,
            status TEXT NOT NULL DEFAULT 'SCHEDULED',
            created_by_role TEXT NOT NULL DEFAULT 'ADMIN',
            created_at TEXT NOT NULL
        )
        """
    )
    try:
        execute("ALTER TABLE scheduled_rides ADD COLUMN created_by_role TEXT DEFAULT 'ADMIN'")
    except Exception:
        pass
    _SCHED_TABLE_READY = True


def _parse_stops(raw):
    if isinstance(raw, list):
        return raw
    if isinstance(raw, str):
        try:
            p = json.loads(raw)
            return p if isinstance(p, list) else []
        except Exception:
            return []
    return []


@require_auth
def scheduled_rides_collection(request):
    ensure_schedules_table()
    role = request.auth_user.get("role")
    sub = request.auth_user.get("sub")

    if request.method == "GET":
        if role in ("ADMIN", "MASTER_ADMIN"):
            rows = fetch_all(
                """
                SELECT sr.id, sr.driver_id AS "driverId", sr.pickup_address AS "pickupAddress",
                       sr.destination_address AS "destinationAddress", sr.stops_json AS "stops",
                       sr.scheduled_at AS "scheduledAt", sr.notes, sr.status,
                       sr.created_by_role AS "createdByRole", sr.created_at AS "createdAt",
                       d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                       v.registration_number AS "vehicleRegistration", COALESCE(v.car_type, 'Sedan') AS "carType"
                FROM scheduled_rides sr
                JOIN drivers d ON d.id::text = sr.driver_id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                ORDER BY sr.scheduled_at ASC
                """
            )
        elif role == "DRIVER":
            rows = fetch_all(
                """
                SELECT sr.id, sr.driver_id AS "driverId", sr.pickup_address AS "pickupAddress",
                       sr.destination_address AS "destinationAddress", sr.stops_json AS "stops",
                       sr.scheduled_at AS "scheduledAt", sr.notes, sr.status,
                       sr.created_by_role AS "createdByRole", sr.created_at AS "createdAt",
                       d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                       v.registration_number AS "vehicleRegistration", COALESCE(v.car_type, 'Sedan') AS "carType"
                FROM scheduled_rides sr
                JOIN drivers d ON d.id::text = sr.driver_id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                WHERE sr.driver_id = %s
                ORDER BY sr.scheduled_at ASC
                """,
                [sub],
            )
        else:
            return JsonResponse({"success": False, "message": "Admin or Driver access required"}, status=403)

        for r in rows:
            r["stops"] = _parse_stops(r.get("stops"))
        return JsonResponse({"success": True, "data": rows})

    if request.method == "POST":
        if role not in ("ADMIN", "DRIVER"):
            return JsonResponse({"success": False, "message": "Admin or Driver access required"}, status=403)
        body = json_body(request)
        driver_id = (body.get("driverId") or "").strip() if role == "ADMIN" else sub
        pickup = (body.get("pickupAddress") or "").strip()
        dest = (body.get("destinationAddress") or "").strip()
        scheduled_at = (body.get("scheduledAt") or "").strip()
        notes = (body.get("notes") or "").strip() or None
        stops = [s.strip() for s in (body.get("stops") or []) if isinstance(s, str) and s.strip()]

        if not driver_id or not pickup or not dest or not scheduled_at:
            return JsonResponse(
                {"success": False, "message": "driverId, pickupAddress, destinationAddress, and scheduledAt are required"},
                status=400,
            )

        sid = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        execute(
            """
            INSERT INTO scheduled_rides (id, driver_id, pickup_address, destination_address, stops_json, scheduled_at, notes, status, created_by_role, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'SCHEDULED', %s, %s)
            """,
            [sid, driver_id, pickup, dest, json.dumps(stops), scheduled_at, notes, role, now],
        )
        return JsonResponse({"success": True, "data": {"id": sid, "status": "SCHEDULED"}}, status=201)

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
def scheduled_ride_detail(request, schedule_id: str):
    ensure_schedules_table()
    role = request.auth_user.get("role")
    sub = request.auth_user.get("sub")
    if role not in ("ADMIN", "DRIVER"):
        return JsonResponse({"success": False, "message": "Unauthorized"}, status=403)

    row = fetch_one("SELECT id, driver_id FROM scheduled_rides WHERE id = %s", [schedule_id])
    if not row:
        return JsonResponse({"success": False, "message": "Scheduled ride not found"}, status=404)
    if role == "DRIVER" and row["driver_id"] != sub:
        return JsonResponse({"success": False, "message": "Cannot modify another driver's schedule"}, status=403)

    if request.method == "PATCH":
        body = json_body(request)
        status = (body.get("status") or "").strip().upper() if body.get("status") else None
        if status and status not in ("SCHEDULED", "STARTED", "CANCELLED", "COMPLETED"):
            return JsonResponse({"success": False, "message": "Invalid status"}, status=400)
        if role == "DRIVER" and status == "CANCELLED":
            return JsonResponse({"success": False, "message": "Drivers cannot cancel rides"}, status=403)
        scheduled_at = (body.get("scheduledAt") or "").strip() or None
        if scheduled_at and not status:
            status = "SCHEDULED"
        execute(
            """
            UPDATE scheduled_rides
            SET status = COALESCE(%s, status),
                scheduled_at = COALESCE(%s, scheduled_at),
                pickup_address = COALESCE(%s, pickup_address),
                destination_address = COALESCE(%s, destination_address),
                notes = COALESCE(%s, notes)
            WHERE id = %s
            """,
            [
                status,
                scheduled_at,
                (body.get("pickupAddress") or "").strip() or None,
                (body.get("destinationAddress") or "").strip() or None,
                (body.get("notes") or "").strip() or None,
                schedule_id,
            ],
        )
        return JsonResponse({"success": True, "data": {"status": status, "scheduledAt": scheduled_at}})

    if request.method == "DELETE":
        if role == "DRIVER":
            return JsonResponse({"success": False, "message": "Drivers cannot cancel or delete scheduled rides"}, status=403)
        execute("DELETE FROM scheduled_rides WHERE id = %s", [schedule_id])
        return JsonResponse({"success": True})

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
