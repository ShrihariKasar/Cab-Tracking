from datetime import datetime, timezone
import socketio
from .auth import verify_token
from .db import execute, fetch_one

sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")


@sio.event
async def connect(sid, environ, auth):
    token = (auth or {}).get("token") or environ.get("HTTP_AUTHORIZATION", "").replace("Bearer ", "")
    if not token:
        return False
    try:
        user = verify_token(token)
        await sio.save_session(sid, {"user": user})
        if user.get("role") in ("ADMIN", "MASTER_ADMIN"):
            await sio.enter_room(sid, "admins")
        elif user.get("role") == "DRIVER":
            await sio.enter_room(sid, f"driver:{user['sub']}")
        elif user.get("role") == "CUSTOMER":
            await sio.enter_room(sid, f"customer:{user['sub']}")
    except Exception:
        return False


@sio.on("driver:location:update")
async def handle_driver_location(sid, data):
    sess = await sio.get_session(sid)
    user = (sess or {}).get("user")
    if not user or user.get("role") != "DRIVER":
        return
    driver_id = user["sub"]
    lat = data.get("latitude")
    lng = data.get("longitude")
    acc = data.get("accuracy", 0)
    captured = data.get("capturedAt") or datetime.now(timezone.utc).isoformat()
    if lat is None or lng is None:
        return

    active_ride = fetch_one(
        "SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' ORDER BY start_time DESC LIMIT 1",
        [driver_id],
    )
    ride_id = active_ride["id"] if active_ride else None

    now_iso = datetime.now(timezone.utc).isoformat()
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
        [driver_id, ride_id, lat, lng, acc, captured],
    )
    execute("UPDATE drivers SET gps_enabled = TRUE, updated_at = NOW() WHERE id = %s", [driver_id])
    if active_ride:
        execute(
            "INSERT INTO ride_location_history (ride_id, driver_id, latitude, longitude, accuracy, captured_at) VALUES (%s, %s, %s, %s, %s, %s)",
            [active_ride["id"], driver_id, lat, lng, acc, captured],
        )
    try:
        from .views_dispatch import auto_complete_arrived_drops
        auto_complete_arrived_drops(driver_id, lat, lng)
    except Exception:
        pass
    await sio.emit(
        "admin:location:updated",
        {
            "driverId": driver_id,
            "rideId": ride_id,
            "latitude": lat,
            "longitude": lng,
            "accuracy": acc,
            "capturedAt": captured,
            "lastSyncedAt": now_iso,
        },
        room="admins",
    )
    await sio.emit(
        "dispatch:updated",
        {"type": "GPS", "driverId": driver_id, "latitude": lat, "longitude": lng},
    )
