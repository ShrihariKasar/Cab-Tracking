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
        if driver_id:
            from .views_notifications import create_notification
            create_notification(
                "DRIVER",
                driver_id,
                "New Scheduled Ride",
                f"Scheduled ride assigned: {pickup} → {dest} at {scheduled_at}.",
                "success",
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


_SLOTS_TABLE_READY = False

_DEFAULT_SLOTS = [
    ("Morning Shift 1", "08:00", "PICKUP"),
    ("Morning Shift 2", "09:00", "PICKUP"),
    ("General Shift", "10:00", "PICKUP"),
    ("Evening Drop 1", "18:00", "DROP"),
    ("Evening Drop 2", "19:30", "DROP"),
    ("Late Shift Drop", "21:00", "DROP"),
]


def ensure_time_slots_table():
    global _SLOTS_TABLE_READY
    if _SLOTS_TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS available_time_slots (
            id TEXT PRIMARY KEY,
            label TEXT NOT NULL,
            slot_time TEXT NOT NULL,
            slot_type TEXT NOT NULL DEFAULT 'BOTH',
            max_capacity INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TEXT NOT NULL
        )
        """
    )
    existing = fetch_one("SELECT COUNT(*) AS cnt FROM available_time_slots")
    if not existing or int(existing.get("cnt") or 0) == 0:
        now = datetime.now(timezone.utc).isoformat()
        for lbl, stime, stype in _DEFAULT_SLOTS:
            execute(
                """
                INSERT INTO available_time_slots (id, label, slot_time, slot_type, max_capacity, is_active, created_at)
                VALUES (%s, %s, %s, %s, 0, TRUE, %s)
                """,
                [str(uuid.uuid4()), lbl, stime, stype, now],
            )
    _SLOTS_TABLE_READY = True


@require_auth
def time_slots_collection(request):
    ensure_time_slots_table()
    role = request.auth_user.get("role")

    if request.method == "GET":
        if role in ("ADMIN", "MASTER_ADMIN"):
            rows = fetch_all(
                """
                SELECT id, label, slot_time AS "slotTime", slot_type AS "slotType",
                       max_capacity AS "maxCapacity", is_active AS "isActive", created_at AS "createdAt"
                FROM available_time_slots
                ORDER BY slot_time ASC, label ASC
                """
            )
        else:
            rows = fetch_all(
                """
                SELECT id, label, slot_time AS "slotTime", slot_type AS "slotType",
                       max_capacity AS "maxCapacity", is_active AS "isActive", created_at AS "createdAt"
                FROM available_time_slots
                WHERE is_active = TRUE
                ORDER BY slot_time ASC, label ASC
                """
            )
        return JsonResponse({"success": True, "data": rows})

    if request.method == "POST":
        if role != "ADMIN":
            return JsonResponse({"success": False, "message": "Admin access required"}, status=403)
        body = json_body(request)
        slot_time = (body.get("slotTime") or "").strip()
        label = (body.get("label") or "").strip()
        slot_type = (body.get("slotType") or "BOTH").strip().upper()
        if slot_type not in ("PICKUP", "DROP", "BOTH"):
            slot_type = "BOTH"
        try:
            max_cap = max(0, int(body.get("maxCapacity") or 0))
        except Exception:
            max_cap = 0

        if not slot_time:
            return JsonResponse({"success": False, "message": "slotTime (HH:MM) is required"}, status=400)
        if not label:
            label = f"{slot_type.title()} Slot ({slot_time})"

        sid = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        execute(
            """
            INSERT INTO available_time_slots (id, label, slot_time, slot_type, max_capacity, is_active, created_at)
            VALUES (%s, %s, %s, %s, %s, TRUE, %s)
            """,
            [sid, label, slot_time, slot_type, max_cap, now],
        )
        return JsonResponse(
            {
                "success": True,
                "data": {
                    "id": sid,
                    "label": label,
                    "slotTime": slot_time,
                    "slotType": slot_type,
                    "maxCapacity": max_cap,
                    "isActive": True,
                    "createdAt": now,
                },
            },
            status=201,
        )

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
def time_slot_detail(request, slot_id: str):
    ensure_time_slots_table()
    role = request.auth_user.get("role")
    if role != "ADMIN":
        return JsonResponse({"success": False, "message": "Admin access required"}, status=403)

    row = fetch_one("SELECT id FROM available_time_slots WHERE id = %s", [slot_id])
    if not row:
        return JsonResponse({"success": False, "message": "Time slot not found"}, status=404)

    if request.method == "PATCH":
        body = json_body(request)
        label = (body.get("label") or "").strip() or None
        slot_time = (body.get("slotTime") or "").strip() or None
        slot_type = (body.get("slotType") or "").strip().upper() or None
        if slot_type and slot_type not in ("PICKUP", "DROP", "BOTH"):
            slot_type = None
        is_active = body.get("isActive")
        max_cap = body.get("maxCapacity")
        if max_cap is not None:
            try:
                max_cap = max(0, int(max_cap))
            except Exception:
                max_cap = None
        execute(
            """
            UPDATE available_time_slots
            SET label = COALESCE(%s, label),
                slot_time = COALESCE(%s, slot_time),
                slot_type = COALESCE(%s, slot_type),
                max_capacity = COALESCE(%s, max_capacity),
                is_active = COALESCE(%s, is_active)
            WHERE id = %s
            """,
            [label, slot_time, slot_type, max_cap, is_active if isinstance(is_active, bool) else None, slot_id],
        )
        return JsonResponse({"success": True})

    if request.method == "DELETE":
        execute("DELETE FROM available_time_slots WHERE id = %s", [slot_id])
        return JsonResponse({"success": True})

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
