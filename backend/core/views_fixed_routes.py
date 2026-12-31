from django.http import JsonResponse
from .auth import json_body, require_admin, require_auth
from .db import execute, fetch_all, fetch_one


def _hydrate_routes(rows: list[dict]) -> list[dict]:
    for r in rows:
        r["stops"] = fetch_all(
            'SELECT id::text, stop_order AS "stopOrder", stop_name AS "stopName", eta_offset_mins AS "etaOffsetMins" FROM fixed_route_stops WHERE route_id = %s ORDER BY stop_order ASC',
            [r["id"]],
        )
        r["members"] = fetch_all(
            """
            SELECT m.id::text, m.stop_id::text AS "stopId", m.customer_id::text AS "customerId",
                   m.seat_number AS "seatNumber", s.stop_name AS "stopName", s.stop_order AS "stopOrder",
                   c.full_name AS "customerName", c.mobile_number AS "customerMobile"
            FROM fixed_route_members m
            JOIN fixed_route_stops s ON s.id = m.stop_id
            JOIN customers c ON c.id = m.customer_id
            WHERE m.route_id = %s
            ORDER BY s.stop_order ASC, c.full_name ASC
            """,
            [r["id"]],
        )
    return rows


@require_auth
@require_admin
def fixed_routes_collection(request):
    if request.method == "GET":
        rows = fetch_all(
            """
            SELECT fr.id::text, fr.driver_id::text AS "driverId", fr.route_name AS "routeName",
                   fr.origin_name AS "originName", fr.destination_name AS "destinationName",
                   fr.departure_time AS "departureTime", fr.created_at AS "createdAt",
                   d.full_name AS "driverName", d.mobile_number AS "driverMobile",
                   v.registration_number AS "vehicleRegistration", COALESCE(v.car_type, 'Sedan') AS "carType"
            FROM fixed_routes fr
            JOIN drivers d ON d.id = fr.driver_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            ORDER BY fr.created_at DESC
            """
        )
        return JsonResponse({"success": True, "data": _hydrate_routes(rows)})

    if request.method == "POST":
        body = json_body(request)
        driver_id = (body.get("driverId") or "").strip()
        route_name = (body.get("routeName") or "").strip()
        origin_name = (body.get("originName") or "").strip()
        destination_name = (body.get("destinationName") or "").strip()
        departure_time = (body.get("departureTime") or "").strip() or None
        middle_stops = body.get("stops") or []
        if not driver_id or not route_name or not origin_name or not destination_name:
            return JsonResponse(
                {"success": False, "message": "driverId, routeName, originName, and destinationName are required"},
                status=400,
            )

        route = fetch_one(
            """
            INSERT INTO fixed_routes (driver_id, route_name, origin_name, destination_name, departure_time)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id::text, driver_id::text AS "driverId", route_name AS "routeName",
                      origin_name AS "originName", destination_name AS "destinationName", departure_time AS "departureTime"
            """,
            [driver_id, route_name, origin_name, destination_name, departure_time],
        )
        all_stops = [origin_name, *[s.strip() for s in middle_stops if isinstance(s, str) and s.strip()], destination_name]
        for idx, s_name in enumerate(all_stops):
            execute(
                "INSERT INTO fixed_route_stops (route_id, stop_order, stop_name, eta_offset_mins) VALUES (%s, %s, %s, %s)",
                [route["id"], idx + 1, s_name, idx * 15],
            )
        if driver_id:
            from .views_notifications import create_notification
            create_notification(
                "DRIVER",
                driver_id,
                "Fixed Route Assigned",
                f"{route_name}: {origin_name} → {destination_name}" + (f" ({departure_time})" if departure_time else ""),
                "success",
            )
        return JsonResponse({"success": True, "data": _hydrate_routes([route])[0]}, status=201)

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
@require_admin
def fixed_route_detail(request, route_id: str):
    if request.method == "DELETE":
        execute("DELETE FROM fixed_routes WHERE id = %s", [route_id])
        return JsonResponse({"success": True})
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
@require_admin
def fixed_route_members(request, route_id: str):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    customer_id = (body.get("customerId") or "").strip()
    stop_id = (body.get("stopId") or "").strip()
    seat_number = (body.get("seatNumber") or "1A").strip()
    if not customer_id or not stop_id:
        return JsonResponse({"success": False, "message": "customerId and stopId are required"}, status=400)

    member = fetch_one(
        """
        INSERT INTO fixed_route_members (route_id, stop_id, customer_id, seat_number)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (route_id, customer_id) DO UPDATE SET
          stop_id = EXCLUDED.stop_id,
          seat_number = EXCLUDED.seat_number
        RETURNING id::text, route_id::text AS "routeId", stop_id::text AS "stopId", customer_id::text AS "customerId", seat_number AS "seatNumber"
        """,
        [route_id, stop_id, customer_id, seat_number],
    )
    fr = fetch_one("SELECT driver_id::text AS driver_id, route_name FROM fixed_routes WHERE id = %s", [route_id])
    if fr and fr.get("driver_id"):
        from .views_notifications import create_notification
        create_notification(
            "DRIVER",
            fr["driver_id"],
            "Employee Added to Route",
            f"New employee assigned (Seat {seat_number}) on fixed route {fr.get('route_name') or ''}.",
            "info",
        )
    return JsonResponse({"success": True, "data": member}, status=201)


@require_auth
@require_admin
def remove_fixed_route_member(request, member_id: str):
    if request.method != "DELETE":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    execute("DELETE FROM fixed_route_members WHERE id = %s", [member_id])
    return JsonResponse({"success": True})


@require_auth
def driver_fixed_routes(request):
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Driver access required"}, status=403)
    rows = fetch_all(
        """
        SELECT fr.id::text, fr.route_name AS "routeName", fr.origin_name AS "originName",
               fr.destination_name AS "destinationName", fr.departure_time AS "departureTime"
        FROM fixed_routes fr WHERE fr.driver_id = %s ORDER BY fr.created_at DESC
        """,
        [request.auth_user["sub"]],
    )
    return JsonResponse({"success": True, "data": _hydrate_routes(rows)})
