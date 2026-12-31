import json
import os
import secrets
from datetime import datetime, timedelta, timezone
import bcrypt
import requests
from django.http import JsonResponse
from .auth import json_body, require_admin, require_auth
from .db import execute, fetch_all, fetch_one
from .infra import hash_password
from .views_complaints import ensure_complaints_table

_BOOKING_COLS_READY = False
_CUST_SOS_READY = False


def _ensure_booking_payment_cols():
    global _BOOKING_COLS_READY
    if _BOOKING_COLS_READY:
        return
    for col_def in (
        "ALTER TABLE ride_bookings ADD COLUMN payment_method TEXT DEFAULT 'UPI'",
        "ALTER TABLE ride_bookings ADD COLUMN fare_amount INTEGER DEFAULT 250",
    ):
        try:
            execute(col_def)
        except Exception:
            pass
    _BOOKING_COLS_READY = True


def _ensure_customer_sos_cols():
    global _CUST_SOS_READY
    if _CUST_SOS_READY:
        return
    for col_def in (
        "ALTER TABLE customers ADD COLUMN sos_number TEXT",
        "ALTER TABLE customers ADD COLUMN sos_message TEXT",
        "ALTER TABLE customers ADD COLUMN email TEXT",
        "ALTER TABLE customers ADD COLUMN preferred_drop_time TEXT",
        "ALTER TABLE customers ADD COLUMN gender TEXT",
        "ALTER TABLE seat_switch_requests ADD COLUMN target_customer_id TEXT",
        "ALTER TABLE ride_bookings ADD COLUMN rescheduled_time TEXT",
    ):
        try:
            execute(col_def)
        except Exception:
            pass
    _CUST_SOS_READY = True

SEATS_BY_TYPE = {
    "Sedan": ["1A", "2A", "2B", "2C"],
    "Hatchback": ["1A", "2A", "2B", "2C"],
    "SUV": ["1A", "2A", "2B", "2C", "3A", "3B"],
    "7 Seater": ["1A", "2A", "2B", "2C", "3A", "3B"],
    "Bus": [f"{r}{c}" for r in range(1, 9) for c in ("A", "B", "C", "D")],
}


def _parse_list(val):
    if isinstance(val, list):
        return val
    if isinstance(val, str):
        try:
            p = json.loads(val)
            return p if isinstance(p, list) else []
        except Exception:
            return []
    return []


@require_auth
def customer_me(request):
    _ensure_customer_sos_cols()
    if request.auth_user.get("role") != "CUSTOMER":
        return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
    cid = request.auth_user["sub"]
    if request.method == "GET":
        row = fetch_one(
            """
            SELECT id::text, mobile_number AS "mobileNumber", full_name AS "fullName", email, gender,
                   home_address AS "homeAddress", office_address AS "officeAddress",
                   preferred_pickup AS "preferredPickup", preferred_drop AS "preferredDrop",
                   preferred_car_type AS "preferredCarType", preferred_time AS "preferredTime",
                   preferred_drop_time AS "preferredDropTime",
                   sos_number AS "sosNumber", sos_message AS "sosMessage"
            FROM customers WHERE id = %s
            """,
            [cid],
        )
        return JsonResponse({"success": True, "data": row})
    if request.method == "PATCH":
        body = json_body(request)
        execute(
            """
            UPDATE customers
            SET full_name = COALESCE(%s, full_name),
                email = COALESCE(%s, email),
                gender = COALESCE(%s, gender),
                home_address = COALESCE(%s, home_address),
                office_address = COALESCE(%s, office_address),
                preferred_pickup = COALESCE(%s, preferred_pickup),
                preferred_drop = COALESCE(%s, preferred_drop),
                preferred_car_type = COALESCE(%s, preferred_car_type),
                preferred_time = COALESCE(%s, preferred_time),
                preferred_drop_time = COALESCE(%s, preferred_drop_time),
                sos_number = COALESCE(%s, sos_number),
                sos_message = COALESCE(%s, sos_message),
                updated_at = NOW()
            WHERE id = %s
            """,
            [
                body.get("fullName"),
                (body.get("email") or "").strip() or None,
                (body.get("gender") or "").strip() or None,
                body.get("homeAddress"),
                body.get("officeAddress"),
                body.get("preferredPickup"),
                body.get("preferredDrop"),
                body.get("preferredCarType"),
                body.get("preferredTime"),
                body.get("preferredDropTime"),
                body.get("sosNumber"),
                body.get("sosMessage"),
                cid,
            ],
        )
        return JsonResponse({"success": True})
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
def update_active_ride_stops(request):
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Only drivers can update ride stops"}, status=403)
    body = json_body(request)
    stops = body.get("stops") or []
    ride = fetch_one(
        "SELECT id::text, pickup_address, start_latitude, start_longitude, destination_address, destination_latitude, destination_longitude, start_time FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' ORDER BY start_time DESC LIMIT 1",
        [request.auth_user["sub"]],
    )
    if not ride:
        return JsonResponse({"success": False, "message": "No active ride found"}, status=404)
    execute("DELETE FROM ride_stops WHERE ride_id = %s", [ride["id"]])
    base = ride["start_time"] if isinstance(ride["start_time"], datetime) else datetime.now(timezone.utc)
    all_stops = [{"stopName": ride["pickup_address"] or "Origin", "latitude": ride["start_latitude"], "longitude": ride["start_longitude"], "etaTime": base.isoformat()}]
    for i, s in enumerate(stops):
        all_stops.append({"stopName": s["stopName"].strip(), "latitude": s.get("latitude"), "longitude": s.get("longitude"), "etaTime": s.get("etaTime") or (base + timedelta(minutes=(i + 1) * 15)).isoformat()})
    if ride["destination_address"]:
        all_stops.append({"stopName": ride["destination_address"], "latitude": ride["destination_latitude"], "longitude": ride["destination_longitude"], "etaTime": (base + timedelta(minutes=(len(stops) + 1) * 15)).isoformat()})
    for idx, st in enumerate(all_stops):
        execute("INSERT INTO ride_stops (ride_id, stop_order, stop_name, latitude, longitude, eta_time) VALUES (%s, %s, %s, %s, %s, %s)", [ride["id"], idx + 1, st["stopName"], st["latitude"], st["longitude"], st["etaTime"]])
    rows = fetch_all('SELECT id::text, stop_order AS "stopOrder", stop_name AS "stopName", eta_time AS "etaTime", delay_minutes AS "delayMinutes" FROM ride_stops WHERE ride_id = %s ORDER BY stop_order ASC', [ride["id"]])
    return JsonResponse({"success": True, "data": rows})


@require_auth
def get_active_ride_bookings(request):
    _ensure_booking_payment_cols()
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Driver access required"}, status=403)
    ride = fetch_one("SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' ORDER BY start_time DESC LIMIT 1", [request.auth_user["sub"]])
    if not ride:
        return JsonResponse({"success": True, "data": {"stops": [], "bookings": [], "switchRequests": []}})
    stops = fetch_all('SELECT id::text, stop_order AS "stopOrder", stop_name AS "stopName", eta_time AS "etaTime", delay_minutes AS "delayMinutes" FROM ride_stops WHERE ride_id = %s ORDER BY stop_order ASC', [ride["id"]])
    bookings = fetch_all(
        """
        SELECT b.id::text, b.seat_number AS "seatNumber", b.pickup_stop AS "pickupStop", b.drop_stop AS "dropStop",
               b.pickup_stop_order AS "pickupStopOrder", b.drop_stop_order AS "dropStopOrder",
               b.status, b.delay_minutes AS "delayMinutes", b.delay_reason AS "delayReason",
               b.rescheduled_time AS "rescheduledTime",
               b.otp_verified AS "otpVerified",
               COALESCE(b.payment_method, 'UPI') AS "paymentMethod",
               COALESCE(b.fare_amount, 250) AS "fareAmount",
               c.full_name AS "customerName", c.mobile_number AS "customerMobile"
        FROM ride_bookings b JOIN customers c ON c.id = b.customer_id
        WHERE b.ride_id = %s ORDER BY b.created_at DESC
        """,
        [ride["id"]],
    )
    _ensure_customer_sos_cols()
    switches = fetch_all(
        """
        SELECT s.id::text, s.booking_id::text AS "bookingId", s.from_seat AS "fromSeat", s.to_seat AS "toSeat",
               s.reason, s.status, s.resolved_by AS "resolvedBy", s.created_at AS "createdAt",
               c.full_name AS "customerName", tc.full_name AS "targetCustomerName"
        FROM seat_switch_requests s
        JOIN customers c ON c.id = s.requester_customer_id
        LEFT JOIN customers tc ON tc.id::text = s.target_customer_id
        WHERE s.ride_id = %s ORDER BY s.created_at DESC
        """,
        [ride["id"]],
    )
    return JsonResponse({"success": True, "data": {"rideId": ride["id"], "stops": stops, "bookings": bookings, "switchRequests": switches}})


@require_auth
def search_matching_rides(request):
    if request.auth_user.get("role") != "CUSTOMER":
        return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
    pickup_q = (request.GET.get("pickup") or "").strip().lower()
    drop_q = (request.GET.get("drop") or "").strip().lower()
    car_q = (request.GET.get("carType") or "").strip()
    time_q = (request.GET.get("time") or "").strip()

    def _time_mins(t_str: str):
        try:
            parts = t_str.strip()[:5].split(":")
            return int(parts[0]) * 60 + int(parts[1])
        except Exception:
            return None

    target_mins = _time_mins(time_q) if time_q else None

    rides = fetch_all(
        """
        SELECT r.id::text AS "rideId", r.driver_id::text AS "driverId", r.start_time AS "startTime",
               r.pickup_address AS "pickupAddress", r.destination_address AS "destinationAddress",
               d.full_name AS "driverName", d.mobile_number AS "driverMobile",
               v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.colour AS "vehicleColour",
               v.car_type AS "carType", v.total_seats AS "totalSeats", v.occupied_seats AS "occupiedSeats"
        FROM rides r JOIN drivers d ON d.id = r.driver_id LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE r.status = 'RIDE_STARTED' ORDER BY r.start_time DESC
        """
    )
    results = []
    for r in rides:
        stops = fetch_all('SELECT id::text, stop_order AS "stopOrder", stop_name AS "stopName", eta_time AS "etaTime", delay_minutes AS "delayMinutes" FROM ride_stops WHERE ride_id = %s ORDER BY stop_order ASC', [r["rideId"]])
        car_type = r["carType"] or "Sedan"
        layout = SEATS_BY_TYPE.get(car_type, SEATS_BY_TYPE["Sedan"])
        occ = _parse_list(r.get("occupiedSeats"))
        avail = [s for s in layout if s not in occ]
        score = 10 if avail else 0
        p_ord, d_ord = 1, len(stops) or 2
        if pickup_q:
            fp = next((s for s in stops if pickup_q in s["stopName"].lower()), None)
            if fp:
                score += 40
                p_ord = fp["stopOrder"]
            elif pickup_q in (r["pickupAddress"] or "").lower():
                score += 25
        if drop_q:
            fd = next((s for s in stops if drop_q in s["stopName"].lower()), None)
            if fd:
                score += 40
                d_ord = fd["stopOrder"]
            elif drop_q in (r["destinationAddress"] or "").lower():
                score += 25
        if pickup_q and drop_q and p_ord < d_ord:
            score += 20
        if car_q and car_type == car_q:
            score += 15
        ride_t = ""
        if r.get("startTime") and len(str(r["startTime"])) >= 16:
            ride_t = str(r["startTime"])[11:16]
        if target_mins is not None and ride_t:
            rm = _time_mins(ride_t)
            if rm is not None and abs(rm - target_mins) <= 90:
                score += 25
        results.append({**r, "carType": car_type, "totalSeats": len(layout), "occupiedSeats": occ, "availableSeats": avail, "stops": stops, "departureTime": ride_t, "matchScore": score})
    results.sort(key=lambda x: x["matchScore"], reverse=True)

    sched_results = []
    try:
        s_rows = fetch_all(
            """
            SELECT sr.id AS "scheduleId", sr.driver_id::text AS "driverId", sr.pickup_address AS "pickupAddress",
                   sr.destination_address AS "destinationAddress", sr.scheduled_at AS "scheduledAt", sr.notes,
                   d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                   v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.colour AS "vehicleColour",
                   v.car_type AS "carType", v.total_seats AS "totalSeats", v.occupied_seats AS "occupiedSeats"
            FROM scheduled_rides sr
            JOIN drivers d ON d.id::text = sr.driver_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            WHERE sr.status = 'SCHEDULED'
            ORDER BY sr.scheduled_at ASC
            """
        )
        for sr in s_rows:
            ct = sr["carType"] or "Sedan"
            layout = SEATS_BY_TYPE.get(ct, SEATS_BY_TYPE["Sedan"])
            occ = _parse_list(sr.get("occupiedSeats"))
            avail = [s for s in layout if s not in occ]
            dep_t = str(sr["scheduledAt"])[11:16] if sr.get("scheduledAt") and len(str(sr["scheduledAt"])) >= 16 else ""
            diff = abs((_time_mins(dep_t) or 0) - target_mins) if (target_mins is not None and dep_t) else 999
            sched_results.append({**sr, "carType": ct, "totalSeats": len(layout), "occupiedSeats": occ, "availableSeats": avail, "departureTime": dep_t, "timeDiff": diff})
        if target_mins is not None:
            sched_results.sort(key=lambda x: x["timeDiff"])
    except Exception:
        pass

    return JsonResponse({"success": True, "data": results, "scheduledRides": sched_results})


@require_auth
def customer_bookings(request):
    _ensure_booking_payment_cols()
    if request.auth_user.get("role") != "CUSTOMER":
        return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
    cid = request.auth_user["sub"]
    if request.method == "GET":
        rows = fetch_all(
            """
            SELECT b.id::text, b.ride_id::text AS "rideId", b.pickup_stop AS "pickupStop", b.drop_stop AS "dropStop",
                   b.pickup_stop_order AS "pickupStopOrder", b.drop_stop_order AS "dropStopOrder",
                   b.seat_number AS "seatNumber", b.status, b.delay_minutes AS "delayMinutes", b.delay_reason AS "delayReason",
                   b.booking_otp AS "bookingOtp", b.otp_verified AS "otpVerified",
                   b.rescheduled_time AS "rescheduledTime",
                   COALESCE(b.payment_method, 'UPI') AS "paymentMethod",
                   COALESCE(b.fare_amount, 250) AS "fareAmount",
                   r.status AS "rideStatus", d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                   v.registration_number AS "vehicleRegistration", v.model AS "vehicleModel", v.car_type AS "carType",
                   v.occupied_seats AS "occupiedSeats"
            FROM ride_bookings b JOIN rides r ON r.id = b.ride_id JOIN drivers d ON d.id = r.driver_id LEFT JOIN vehicles v ON v.driver_id = d.id
            WHERE b.customer_id = %s ORDER BY b.created_at DESC
            """,
            [cid],
        )
        _ensure_customer_sos_cols()
        for row in rows:
            row["occupiedSeats"] = _parse_list(row.get("occupiedSeats"))
            row["stops"] = fetch_all('SELECT stop_order AS "stopOrder", stop_name AS "stopName", eta_time AS "etaTime", delay_minutes AS "delayMinutes" FROM ride_stops WHERE ride_id = %s ORDER BY stop_order ASC', [row["rideId"]])
            row["switchRequests"] = fetch_all('SELECT id::text, from_seat AS "fromSeat", to_seat AS "toSeat", reason, status, resolved_by AS "resolvedBy", created_at AS "createdAt" FROM seat_switch_requests WHERE booking_id = %s ORDER BY created_at DESC', [row["id"]])
            row["incomingSwitchRequests"] = fetch_all(
                """
                SELECT s.id::text, s.from_seat AS "fromSeat", s.to_seat AS "toSeat", s.reason, s.status,
                       s.created_at AS "createdAt", c.full_name AS "requesterName"
                FROM seat_switch_requests s
                JOIN customers c ON c.id = s.requester_customer_id
                WHERE s.ride_id = %s AND s.target_customer_id = %s AND s.to_seat = %s AND s.status = 'PENDING'
                ORDER BY s.created_at DESC
                """,
                [row["rideId"], cid, row["seatNumber"]],
            )
        return JsonResponse({"success": True, "data": rows})

    if request.method == "POST":
        body = json_body(request)
        ride_id = body.get("rideId")
        schedule_id = body.get("scheduleId")
        seat = (body.get("seatNumber") or "").strip()
        if not ride_id and schedule_id:
            sr = fetch_one("SELECT * FROM scheduled_rides WHERE id = %s AND status = 'SCHEDULED'", [schedule_id])
            if not sr:
                return JsonResponse({"success": False, "message": "Scheduled ride not found"}, status=404)
            existing_r = fetch_one("SELECT id::text FROM rides WHERE id = %s", [schedule_id])
            if not existing_r:
                execute(
                    """
                    INSERT INTO rides (id, driver_id, status, pickup_address, destination_address, start_time)
                    VALUES (%s, %s, 'SCHEDULED', %s, %s, %s)
                    """,
                    [schedule_id, sr["driver_id"], sr["pickup_address"], sr["destination_address"], sr["scheduled_at"]],
                )
            ride_id = schedule_id
            ride = fetch_one(
                "SELECT r.id::text, v.id::text AS vehicle_id, v.car_type, v.occupied_seats FROM rides r LEFT JOIN vehicles v ON v.driver_id = r.driver_id WHERE r.id = %s",
                [ride_id],
            )
        else:
            ride = fetch_one(
                "SELECT r.id::text, v.id::text AS vehicle_id, v.car_type, v.occupied_seats FROM rides r LEFT JOIN vehicles v ON v.driver_id = r.driver_id WHERE r.id = %s AND r.status = 'RIDE_STARTED'",
                [ride_id],
            )
        if not ride or not ride["vehicle_id"]:
            return JsonResponse({"success": False, "message": "Active ride or vehicle not found"}, status=404)
        valid = SEATS_BY_TYPE.get(ride["car_type"] or "Sedan", SEATS_BY_TYPE["Sedan"])
        if seat not in valid:
            return JsonResponse({"success": False, "message": f"Invalid seat {seat}"}, status=400)
        occ = _parse_list(ride.get("occupied_seats"))
        if seat in occ:
            return JsonResponse({"success": False, "message": f"Seat {seat} is already taken"}, status=409)
        otp_code = str(secrets.randbelow(9000) + 1000)
        payment_method = (body.get("paymentMethod") or "UPI").strip()
        fare_amount = int(body.get("fareAmount") or 250)
        execute("UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE id = %s", [json.dumps([*occ, seat]), ride["vehicle_id"]])
        bk = fetch_one(
            """
            INSERT INTO ride_bookings (ride_id, customer_id, pickup_stop, drop_stop, pickup_stop_order, drop_stop_order, seat_number, status, booking_otp, otp_verified, payment_method, fare_amount)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'CONFIRMED', %s, 0, %s, %s)
            ON CONFLICT (ride_id, customer_id) DO UPDATE SET
              pickup_stop = EXCLUDED.pickup_stop, drop_stop = EXCLUDED.drop_stop,
              pickup_stop_order = EXCLUDED.pickup_stop_order, drop_stop_order = EXCLUDED.drop_stop_order,
              seat_number = EXCLUDED.seat_number, status = 'CONFIRMED',
              booking_otp = EXCLUDED.booking_otp, otp_verified = 0,
              payment_method = EXCLUDED.payment_method, fare_amount = EXCLUDED.fare_amount, updated_at = NOW()
            RETURNING id::text, ride_id::text AS "rideId", seat_number AS "seatNumber", status, booking_otp AS "bookingOtp", payment_method AS "paymentMethod", fare_amount AS "fareAmount"
            """,
            [ride_id, cid, body["pickupStop"], body["dropStop"], body.get("pickupStopOrder", 1), body.get("dropStopOrder", 2), seat, otp_code, payment_method, fare_amount],
        )
        return JsonResponse({"success": True, "data": bk}, status=201)
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
def update_booking_status_or_delay(request, booking_id: str):
    _ensure_customer_sos_cols()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "CUSTOMER":
        return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
    body = json_body(request)
    action = body.get("action")
    booking = fetch_one(
        """
        SELECT b.*, b.ride_id::text AS ride_id_txt, v.id::text AS vehicle_id, v.occupied_seats
        FROM ride_bookings b JOIN rides r ON r.id = b.ride_id LEFT JOIN vehicles v ON v.driver_id = r.driver_id
        WHERE b.id = %s AND b.customer_id = %s
        """,
        [booking_id, request.auth_user["sub"]],
    )
    if not booking:
        return JsonResponse({"success": False, "message": "Booking not found"}, status=404)
    if action == "NOT_COMING":
        execute("UPDATE ride_bookings SET status = 'NOT_COMING', updated_at = NOW() WHERE id = %s", [booking_id])
        if booking["vehicle_id"]:
            occ = [s for s in _parse_list(booking.get("occupied_seats")) if s != booking["seat_number"]]
            execute("UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE id = %s", [json.dumps(occ), booking["vehicle_id"]])
        return JsonResponse({"success": True, "data": {"status": "NOT_COMING", "releasedSeat": booking["seat_number"]}})

    if action == "RESCHEDULE":
        new_time = (body.get("rescheduledTime") or "").strip()
        if not new_time:
            return JsonResponse({"success": False, "message": "New time is required"}, status=400)
        reason = (body.get("reason") or "Daily ride time change").strip()
        execute(
            "UPDATE ride_bookings SET status = 'RESCHEDULED_RELEASED', rescheduled_time = %s, delay_reason = %s, updated_at = NOW() WHERE id = %s",
            [new_time, reason, booking_id],
        )
        if booking["vehicle_id"]:
            occ = [s for s in _parse_list(booking.get("occupied_seats")) if s != booking["seat_number"]]
            execute("UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE id = %s", [json.dumps(occ), booking["vehicle_id"]])
        if body.get("updateDailyPreferred", True):
            execute("UPDATE customers SET preferred_time = %s, updated_at = NOW() WHERE id = %s", [new_time, request.auth_user["sub"]])
        return JsonResponse({"success": True, "data": {"status": "RESCHEDULED_RELEASED", "rescheduledTime": new_time, "releasedSeat": booking["seat_number"]}})

    delay_mins = int(body.get("delayMinutes") or 10)
    delta = delay_mins - int(booking.get("delay_minutes") or 0)
    execute("UPDATE ride_bookings SET status = 'DELAYED', delay_minutes = %s, delay_reason = %s, updated_at = NOW() WHERE id = %s", [delay_mins, body.get("reason") or "Employee delayed", booking_id])
    if delta != 0:
        execute(
            "UPDATE ride_stops SET eta_time = eta_time + (%s * INTERVAL '1 minute'), delay_minutes = GREATEST(0, delay_minutes + %s) WHERE ride_id = %s AND stop_order >= %s",
            [delta, delta, booking["ride_id_txt"], booking["pickup_stop_order"]],
        )
    stops = fetch_all('SELECT stop_order AS "stopOrder", stop_name AS "stopName", eta_time AS "etaTime", delay_minutes AS "delayMinutes" FROM ride_stops WHERE ride_id = %s ORDER BY stop_order ASC', [booking["ride_id_txt"]])
    return JsonResponse({"success": True, "data": {"status": "DELAYED", "delayMinutes": delay_mins, "updatedStops": stops}})


@require_auth
def request_seat_switch(request, booking_id: str):
    _ensure_customer_sos_cols()
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "CUSTOMER":
        return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
    body = json_body(request)
    to_seat = (body.get("toSeat") or "").strip()
    reason = (body.get("reason") or "").strip()
    if len(reason) < 3 or not to_seat:
        return JsonResponse({"success": False, "message": "Target seat and reason are required"}, status=400)
    booking = fetch_one(
        "SELECT b.id::text, b.ride_id::text AS ride_id_txt, b.seat_number, v.car_type FROM ride_bookings b JOIN rides r ON r.id = b.ride_id LEFT JOIN vehicles v ON v.driver_id = r.driver_id WHERE b.id = %s AND b.customer_id = %s",
        [booking_id, request.auth_user["sub"]],
    )
    if not booking:
        return JsonResponse({"success": False, "message": "Booking not found"}, status=404)
    if to_seat not in SEATS_BY_TYPE.get(booking["car_type"] or "Sedan", SEATS_BY_TYPE["Sedan"]):
        return JsonResponse({"success": False, "message": f"Invalid target seat {to_seat}"}, status=400)
    target_holder = fetch_one(
        "SELECT b.customer_id::text AS customer_id, c.full_name FROM ride_bookings b JOIN customers c ON c.id = b.customer_id WHERE b.ride_id = %s AND b.seat_number = %s AND b.status IN ('CONFIRMED', 'DELAYED') AND b.id != %s",
        [booking["ride_id_txt"], to_seat, booking["id"]],
    )
    target_cid = target_holder["customer_id"] if target_holder else None
    sw = fetch_one(
        """
        INSERT INTO seat_switch_requests (booking_id, ride_id, requester_customer_id, target_customer_id, from_seat, to_seat, reason, status)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'PENDING')
        RETURNING id::text, from_seat AS "fromSeat", to_seat AS "toSeat", reason, status
        """,
        [booking["id"], booking["ride_id_txt"], request.auth_user["sub"], target_cid, booking["seat_number"], to_seat, reason],
    )
    if target_holder:
        sw["targetCustomerName"] = target_holder["full_name"]
    return JsonResponse({"success": True, "data": sw}, status=201)


@require_auth
def resolve_seat_switch(request, request_id: str):
    _ensure_customer_sos_cols()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    role = request.auth_user.get("role")
    if role not in ("DRIVER", "ADMIN", "CUSTOMER"):
        return JsonResponse({"success": False, "message": "Access denied"}, status=403)
    decision = json_body(request).get("decision")
    if decision not in ("APPROVED", "REJECTED"):
        return JsonResponse({"success": False, "message": "Invalid decision"}, status=400)
    sw = fetch_one(
        "SELECT s.*, s.booking_id::text AS booking_id_txt, s.ride_id::text AS ride_id_txt, r.driver_id::text AS driver_id_txt, v.id::text AS vehicle_id, v.occupied_seats FROM seat_switch_requests s JOIN rides r ON r.id = s.ride_id LEFT JOIN vehicles v ON v.driver_id = r.driver_id WHERE s.id = %s",
        [request_id],
    )
    if not sw:
        return JsonResponse({"success": False, "message": "Seat switch request not found"}, status=404)
    if role == "DRIVER" and sw["driver_id_txt"] != request.auth_user["sub"]:
        return JsonResponse({"success": False, "message": "Unauthorized for this ride"}, status=403)
    if role == "CUSTOMER" and sw.get("target_customer_id") != request.auth_user["sub"]:
        return JsonResponse({"success": False, "message": "Only the target seat passenger can respond"}, status=403)
    if decision == "APPROVED":
        other = fetch_one(
            "SELECT id::text FROM ride_bookings WHERE ride_id = %s AND seat_number = %s AND status IN ('CONFIRMED', 'DELAYED') AND id != %s",
            [sw["ride_id_txt"], sw["to_seat"], sw["booking_id_txt"]],
        )
        if other:
            execute("UPDATE ride_bookings SET seat_number = %s, updated_at = NOW() WHERE id = %s", [sw["from_seat"], other["id"]])
        elif sw["vehicle_id"]:
            occ = [s for s in _parse_list(sw.get("occupied_seats")) if s != sw["from_seat"]]
            if sw["to_seat"] not in occ:
                occ.append(sw["to_seat"])
            execute("UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE id = %s", [json.dumps(occ), sw["vehicle_id"]])
        execute("UPDATE ride_bookings SET seat_number = %s, updated_at = NOW() WHERE id = %s", [sw["to_seat"], sw["booking_id_txt"]])
    execute("UPDATE seat_switch_requests SET status = %s, resolved_by = %s, updated_at = NOW() WHERE id = %s", [decision, role, request_id])
    return JsonResponse({"success": True, "data": {"status": decision}})


@require_auth
@require_admin
def get_admin_overview(request):
    _ensure_booking_payment_cols()
    _ensure_customer_sos_cols()
    ensure_complaints_table()
    customers = fetch_all(
        """
        SELECT c.id::text, c.mobile_number AS "mobileNumber", c.full_name AS "fullName", c.email, c.gender,
               c.date_of_birth AS "dateOfBirth",
               c.home_address AS "homeAddress", c.office_address AS "officeAddress",
               c.preferred_pickup AS "preferredPickup", c.preferred_drop AS "preferredDrop",
               c.preferred_car_type AS "preferredCarType", c.preferred_time AS "preferredTime",
               c.preferred_drop_time AS "preferredDropTime",
               c.sos_number AS "sosNumber", c.sos_message AS "sosMessage",
               c.created_at AS "createdAt",
               (SELECT COUNT(*)::int FROM ride_bookings b WHERE b.customer_id = c.id) AS "bookingCount"
        FROM customers c ORDER BY c.created_at DESC
        """
    )
    bookings = fetch_all(
        """
        SELECT b.id::text, b.ride_id::text AS "rideId", b.pickup_stop AS "pickupStop", b.drop_stop AS "dropStop",
               b.seat_number AS "seatNumber", b.status, b.delay_minutes AS "delayMinutes",
               b.delay_reason AS "delayReason", b.created_at AS "createdAt",
               COALESCE(b.payment_method, 'UPI') AS "paymentMethod",
               COALESCE(b.fare_amount, 250) AS "fareAmount",
               c.full_name AS "customerName", c.mobile_number AS "customerMobile",
               d.id::text AS "driverId", d.full_name AS "driverName",
               v.registration_number AS "vehicleRegistration", v.car_type AS "carType"
        FROM ride_bookings b JOIN customers c ON c.id = b.customer_id JOIN rides r ON r.id = b.ride_id JOIN drivers d ON d.id = r.driver_id LEFT JOIN vehicles v ON v.driver_id = d.id
        ORDER BY b.created_at DESC
        """
    )
    switches = fetch_all(
        """
        SELECT s.id::text, s.booking_id::text AS "bookingId", s.ride_id::text AS "rideId",
               s.from_seat AS "fromSeat", s.to_seat AS "toSeat", s.reason, s.status,
               s.resolved_by AS "resolvedBy", s.created_at AS "createdAt",
               c.full_name AS "customerName", d.full_name AS "driverName", v.registration_number AS "vehicleRegistration"
        FROM seat_switch_requests s JOIN customers c ON c.id = s.requester_customer_id JOIN rides r ON r.id = s.ride_id JOIN drivers d ON d.id = r.driver_id LEFT JOIN vehicles v ON v.driver_id = d.id
        ORDER BY s.created_at DESC
        """
    )
    complaints = fetch_all(
        """
        SELECT id, reporter_id AS "reporterId", reporter_role AS "reporterRole",
               reporter_name AS "reporterName", reporter_mobile AS "reporterMobile",
               category, subject, description, status, admin_note AS "adminNote",
               created_at AS "createdAt", resolved_at AS "resolvedAt"
        FROM complaints ORDER BY created_at DESC
        """
    )
    admins_list = []
    try:
        admins_list = fetch_all(
            """
            SELECT id::text, full_name AS "fullName", mobile_number AS "mobileNumber",
                   COALESCE(admin_role, 'ADMIN') AS "adminRole",
                   COALESCE(company_name, 'FleetPulse') AS "companyName",
                   is_active AS "isActive", created_at AS "createdAt"
            FROM admins ORDER BY created_at ASC
            """
        )
    except Exception:
        admins_list = []
    return JsonResponse({"success": True, "data": {"customers": customers, "bookings": bookings, "switchRequests": switches, "complaints": complaints, "admins": admins_list}})


@require_auth
def verify_booking_otp(request, booking_id: str):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Driver access required"}, status=403)
    otp = (json_body(request).get("otp") or "").strip()
    bk = fetch_one(
        """
        SELECT b.id::text, b.booking_otp, r.driver_id::text AS driver_id_txt
        FROM ride_bookings b JOIN rides r ON r.id = b.ride_id
        WHERE b.id = %s
        """,
        [booking_id],
    )
    if not bk:
        return JsonResponse({"success": False, "message": "Booking not found"}, status=404)
    if bk["driver_id_txt"] != request.auth_user["sub"]:
        return JsonResponse({"success": False, "message": "Unauthorized for this ride"}, status=403)
    if not bk["booking_otp"] or bk["booking_otp"] != otp:
        return JsonResponse({"success": False, "message": "Invalid boarding OTP"}, status=400)
    execute("UPDATE ride_bookings SET otp_verified = 1, updated_at = NOW() WHERE id = %s", [booking_id])
    return JsonResponse({"success": True, "data": {"otpVerified": True}})


@require_auth
def trigger_sos(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "CUSTOMER":
        return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
    _ensure_customer_sos_cols()
    ensure_complaints_table()
    from .views_sos import ensure_sos_table, normalize_phone_last10
    ensure_sos_table()

    cid = request.auth_user["sub"]
    body = json_body(request)
    cust = fetch_one(
        'SELECT full_name, mobile_number, sos_number, sos_message FROM customers WHERE id = %s',
        [cid],
    )
    sos_number = (body.get("sosNumber") or (cust.get("sos_number") if cust else None) or "").strip()
    sos_message = (body.get("sosMessage") or (cust.get("sos_message") if cust else None) or "SOS! I need immediate help.").strip()
    if not sos_number:
        return JsonResponse({"success": False, "message": "Please add an SOS contact number in your Profile first"}, status=400)

    ride_id = body.get("rideId")
    if not ride_id:
        active_bk = fetch_one(
            """
            SELECT b.ride_id::text AS ride_id_txt
            FROM ride_bookings b JOIN rides r ON r.id = b.ride_id
            WHERE b.customer_id = %s AND r.status = 'RIDE_STARTED' AND b.status != 'NOT_COMING'
            ORDER BY b.created_at DESC LIMIT 1
            """,
            [cid],
        )
        ride_id = active_bk["ride_id_txt"] if active_bk else None

    import uuid
    sos_token = secrets.token_urlsafe(24)
    origin = (body.get("origin") or request.build_absolute_uri("/").rstrip("/")).rstrip("/")
    track_url = f"{origin}/sos/{sos_token}"
    now = datetime.now(timezone.utc).isoformat()
    execute(
        """
        INSERT INTO sos_alerts (id, token, customer_id, customer_name, ride_id, allowed_phone, sos_message, customer_lat, customer_lng, is_active, created_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1, %s)
        """,
        [
            str(uuid.uuid4()),
            sos_token,
            cid,
            cust.get("full_name") if cust else "Employee",
            ride_id,
            normalize_phone_last10(sos_number),
            sos_message,
            body.get("latitude"),
            body.get("longitude"),
            now,
        ],
    )

    ride_info = (body.get("rideInfo") or "").strip()
    full_msg = f"{sos_message} Track live: {track_url} {ride_info}".strip()
    execute(
        """
        INSERT INTO complaints (id, reporter_id, reporter_role, reporter_name, reporter_mobile, category, subject, description, status, created_at)
        VALUES (%s, %s, 'CUSTOMER', %s, %s, 'Safety', 'SOS EMERGENCY ALERT', %s, 'OPEN', %s)
        """,
        [
            str(uuid.uuid4()),
            cid,
            cust.get("full_name") if cust else "Employee",
            cust.get("mobile_number") if cust else "",
            f"Sent to {sos_number}: {full_msg}",
            now,
        ],
    )
    from .views_notifications import create_notification
    create_notification("ADMIN", "ALL", "SOS EMERGENCY ALERT", f"{cust.get('full_name') if cust else 'Passenger'} triggered an SOS alert!", "error")

    sms_sent = False
    sms_provider = "none"
    sms_detail = ""
    e164_target = sos_number if sos_number.startswith("+") else f"+91{normalize_phone_last10(sos_number)}"

    tw_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
    tw_tok = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
    tw_from = os.getenv("TWILIO_FROM_NUMBER", "").strip()
    f2s_key = os.getenv("FAST2SMS_API_KEY", "").strip()

    if tw_sid and tw_tok and tw_from:
        try:
            r = requests.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{tw_sid}/Messages.json",
                auth=(tw_sid, tw_tok),
                data={"From": tw_from, "To": e164_target, "Body": full_msg},
                timeout=8,
            )
            sms_sent = r.status_code in (200, 201)
            sms_provider = "twilio"
            if not sms_sent:
                sms_detail = r.text[:160]
        except Exception as exc:
            sms_detail = str(exc)
    elif f2s_key:
        try:
            r = requests.post(
                "https://www.fast2sms.com/dev/bulkV2",
                headers={"authorization": f2s_key},
                json={"route": "q", "message": full_msg, "numbers": normalize_phone_last10(sos_number)},
                timeout=8,
            )
            sms_sent = bool(r.ok and r.json().get("return"))
            sms_provider = "fast2sms"
            if not sms_sent:
                sms_detail = r.text[:160]
        except Exception as exc:
            sms_detail = str(exc)
    else:
        try:
            r = requests.post(
                "https://textbelt.com/text",
                data={"phone": e164_target, "message": full_msg, "key": os.getenv("TEXTBELT_KEY", "textbelt")},
                timeout=8,
            )
            j = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
            sms_sent = bool(j.get("success"))
            sms_provider = "textbelt"
            if not sms_sent:
                sms_detail = j.get("error") or r.text[:160]
        except Exception as exc:
            sms_detail = str(exc)

    wa_sent = False
    wa_token = os.getenv("WHATSAPP_TOKEN", "").strip()
    wa_phone_id = os.getenv("WHATSAPP_PHONE_ID", "").strip()
    if wa_token and wa_phone_id:
        try:
            wr = requests.post(
                f"https://graph.facebook.com/v19.0/{wa_phone_id}/messages",
                headers={"Authorization": f"Bearer {wa_token}", "Content-Type": "application/json"},
                json={
                    "messaging_product": "whatsapp",
                    "to": e164_target.lstrip("+"),
                    "type": "text",
                    "text": {"body": full_msg},
                },
                timeout=8,
            )
            wa_sent = wr.status_code in (200, 201)
        except Exception:
            pass

    return JsonResponse({
        "success": True,
        "data": {
            "sosNumber": sos_number,
            "sosMessage": full_msg,
            "sosToken": sos_token,
            "trackUrl": track_url,
            "waSent": wa_sent,
            "smsSent": sms_sent,
            "smsProvider": sms_provider,
            "smsDetail": sms_detail,
        },
    })


@require_auth
@require_admin
def admin_user_detail(request, customer_id: str):
    _ensure_customer_sos_cols()
    if request.method == "PATCH":
        body = json_body(request)
        pw = body.get("password") or ""
        if pw and len(pw) < 6:
            return JsonResponse({"success": False, "message": "Password must be at least 6 characters"}, status=400)
        execute(
            """
            UPDATE customers
            SET full_name = COALESCE(%s, full_name),
                mobile_number = COALESCE(%s, mobile_number),
                email = COALESCE(%s, email),
                gender = COALESCE(%s, gender),
                date_of_birth = COALESCE(%s, date_of_birth),
                preferred_pickup = COALESCE(%s, preferred_pickup),
                preferred_drop = COALESCE(%s, preferred_drop),
                preferred_car_type = COALESCE(%s, preferred_car_type),
                preferred_time = COALESCE(%s, preferred_time),
                preferred_drop_time = COALESCE(%s, preferred_drop_time),
                updated_at = NOW()
            WHERE id = %s
            """,
            [
                (body.get("fullName") or "").strip() or None,
                (body.get("mobileNumber") or "").strip() or None,
                (body.get("email") or "").strip() or None,
                (body.get("gender") or "").strip() or None,
                body.get("dateOfBirth") or None,
                body.get("preferredPickup") or None,
                body.get("preferredDrop") or None,
                body.get("preferredCarType") or None,
                (body.get("preferredTime") or "").strip() or None,
                (body.get("preferredDropTime") or "").strip() or None,
                customer_id,
            ],
        )
        if pw:
            pw_hash = hash_password(pw)
            execute("UPDATE customers SET password_hash = %s, updated_at = NOW() WHERE id = %s", [pw_hash, customer_id])
        return JsonResponse({"success": True})

    if request.method == "DELETE":
        execute("DELETE FROM seat_switch_requests WHERE requester_customer_id = %s", [customer_id])
        execute("DELETE FROM ride_bookings WHERE customer_id = %s", [customer_id])
        try:
            execute("DELETE FROM fixed_route_members WHERE customer_id = %s", [customer_id])
        except Exception:
            pass
        execute("DELETE FROM customers WHERE id = %s", [customer_id])
        return JsonResponse({"success": True})

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


_RESCHED_TABLE_READY = False


def _ensure_reschedule_table():
    global _RESCHED_TABLE_READY
    if _RESCHED_TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS reschedule_requests (
            id TEXT PRIMARY KEY,
            customer_id TEXT NOT NULL,
            driver_id TEXT,
            pickup_time TEXT NOT NULL,
            drop_time TEXT,
            effective_date TEXT,
            reason TEXT,
            status TEXT NOT NULL DEFAULT 'PENDING',
            resolved_by TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    for col_def in (
        "ALTER TABLE reschedule_requests ADD COLUMN driver_id TEXT",
        "ALTER TABLE reschedule_requests ADD COLUMN pickup_time TEXT",
        "ALTER TABLE reschedule_requests ADD COLUMN drop_time TEXT",
        "ALTER TABLE reschedule_requests ADD COLUMN effective_date TEXT",
        "ALTER TABLE reschedule_requests ADD COLUMN resolved_by TEXT",
    ):
        try:
            execute(col_def)
        except Exception:
            pass
    _RESCHED_TABLE_READY = True


@require_auth
def customer_reschedule_requests(request):
    _ensure_reschedule_table()
    _ensure_customer_sos_cols()
    role = request.auth_user.get("role")
    sub = request.auth_user.get("sub")

    if request.method == "GET":
        if role == "CUSTOMER":
            rows = fetch_all(
                """
                SELECT rr.id, rr.customer_id AS "customerId", rr.driver_id AS "driverId",
                       rr.pickup_time AS "pickupTime", rr.drop_time AS "dropTime",
                       rr.effective_date AS "effectiveDate", rr.reason, rr.status,
                       rr.resolved_by AS "resolvedBy", rr.created_at AS "createdAt",
                       d.full_name AS "driverName"
                FROM reschedule_requests rr
                LEFT JOIN drivers d ON d.id::text = rr.driver_id
                WHERE rr.customer_id = %s ORDER BY rr.created_at DESC
                """,
                [sub],
            )
            return JsonResponse({"success": True, "data": rows})
        if role == "DRIVER":
            rows = fetch_all(
                """
                SELECT rr.id, rr.customer_id AS "customerId", rr.driver_id AS "driverId",
                       rr.pickup_time AS "pickupTime", rr.drop_time AS "dropTime",
                       rr.effective_date AS "effectiveDate", rr.reason, rr.status,
                       rr.resolved_by AS "resolvedBy", rr.created_at AS "createdAt",
                       c.full_name AS "customerName", c.mobile_number AS "customerMobile"
                FROM reschedule_requests rr
                JOIN customers c ON c.id::text = rr.customer_id
                WHERE rr.driver_id = %s
                   OR rr.driver_id IS NULL
                   OR EXISTS (
                       SELECT 1 FROM ride_bookings rb JOIN rides r ON r.id = rb.ride_id
                       WHERE rb.customer_id::text = rr.customer_id AND r.driver_id::text = %s
                   )
                ORDER BY rr.created_at DESC
                """,
                [sub, sub],
            )
            return JsonResponse({"success": True, "data": rows})
        if role in ("ADMIN", "MASTER_ADMIN"):
            rows = fetch_all(
                """
                SELECT rr.id, rr.customer_id AS "customerId", rr.driver_id AS "driverId",
                       rr.pickup_time AS "pickupTime", rr.drop_time AS "dropTime",
                       rr.effective_date AS "effectiveDate", rr.reason, rr.status,
                       rr.resolved_by AS "resolvedBy", rr.created_at AS "createdAt",
                       c.full_name AS "customerName", c.mobile_number AS "customerMobile",
                       d.full_name AS "driverName"
                FROM reschedule_requests rr
                JOIN customers c ON c.id::text = rr.customer_id
                LEFT JOIN drivers d ON d.id::text = rr.driver_id
                ORDER BY rr.created_at DESC
                """
            )
            return JsonResponse({"success": True, "data": rows})
        return JsonResponse({"success": False, "message": "Access denied"}, status=403)

    if request.method == "POST":
        if role != "CUSTOMER":
            return JsonResponse({"success": False, "message": "Employee access required"}, status=403)
        body = json_body(request)
        pickup_time = (body.get("pickupTime") or "").strip()
        drop_time = (body.get("dropTime") or "").strip() or None
        effective_date = (body.get("effectiveDate") or "").strip() or None
        reason = (body.get("reason") or "").strip() or "Daily schedule change"
        if not pickup_time:
            return JsonResponse({"success": False, "message": "New pickup time is required"}, status=400)
        drv = fetch_one(
            """
            SELECT r.driver_id::text AS driver_id
            FROM ride_bookings b JOIN rides r ON r.id = b.ride_id
            WHERE b.customer_id = %s ORDER BY b.created_at DESC LIMIT 1
            """,
            [sub],
        )
        if not drv:
            try:
                drv = fetch_one(
                    """
                    SELECT fr.driver_id::text AS driver_id
                    FROM fixed_route_members frm JOIN fixed_routes fr ON fr.id = frm.route_id
                    WHERE frm.customer_id = %s LIMIT 1
                    """,
                    [sub],
                )
            except Exception:
                drv = None
        rid = f"rr-{secrets.token_hex(6)}"
        now_iso = datetime.now(timezone.utc).isoformat()
        execute(
            """
            INSERT INTO reschedule_requests (id, customer_id, driver_id, pickup_time, drop_time, effective_date, reason, status, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'PENDING', %s)
            """,
            [rid, sub, drv["driver_id"] if drv else None, pickup_time, drop_time, effective_date, reason, now_iso],
        )
        return JsonResponse({"success": True, "data": {"id": rid, "status": "PENDING", "pickupTime": pickup_time, "dropTime": drop_time}}, status=201)

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
def resolve_reschedule_request(request, req_id: str):
    _ensure_reschedule_table()
    _ensure_customer_sos_cols()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    role = request.auth_user.get("role")
    if role not in ("ADMIN", "DRIVER"):
        return JsonResponse({"success": False, "message": "Admin or Driver access required"}, status=403)
    decision = json_body(request).get("decision")
    if decision not in ("APPROVED", "REJECTED"):
        return JsonResponse({"success": False, "message": "Invalid decision"}, status=400)
    rr = fetch_one("SELECT * FROM reschedule_requests WHERE id = %s", [req_id])
    if not rr:
        return JsonResponse({"success": False, "message": "Request not found"}, status=404)
    execute("UPDATE reschedule_requests SET status = %s, resolved_by = %s WHERE id = %s", [decision, role, req_id])
    if decision == "APPROVED":
        execute(
            "UPDATE customers SET preferred_time = %s, preferred_drop_time = COALESCE(%s, preferred_drop_time), updated_at = NOW() WHERE id = %s",
            [rr["pickup_time"], rr["drop_time"], rr["customer_id"]],
        )
        # Release any reserved seats held by this customer on active rides so those seats go free
        active_bks = fetch_all(
            """
            SELECT b.id::text, b.seat_number, v.id::text AS vehicle_id, v.occupied_seats
            FROM ride_bookings b
            JOIN rides r ON r.id = b.ride_id
            LEFT JOIN vehicles v ON v.driver_id = r.driver_id
            WHERE b.customer_id = %s AND r.status = 'RIDE_STARTED' AND b.status IN ('CONFIRMED', 'DELAYED', 'RESCHEDULED')
            """,
            [rr["customer_id"]],
        )
        for bk in active_bks:
            execute("UPDATE ride_bookings SET status = 'RESCHEDULED_RELEASED', updated_at = NOW() WHERE id = %s", [bk["id"]])
            if bk.get("vehicle_id"):
                occ = [s for s in _parse_list(bk.get("occupied_seats")) if s != bk["seat_number"]]
                execute("UPDATE vehicles SET occupied_seats = %s::jsonb, updated_at = NOW() WHERE id = %s", [json.dumps(occ), bk["vehicle_id"]])
        try:
            execute("DELETE FROM fixed_route_members WHERE customer_id = %s", [rr["customer_id"]])
        except Exception:
            pass
    return JsonResponse({"success": True, "data": {"status": decision}})
