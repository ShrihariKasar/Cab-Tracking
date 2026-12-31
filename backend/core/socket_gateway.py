import secrets
import time
from datetime import datetime, timezone
import socketio
from asgiref.sync import sync_to_async
from .auth import verify_token
from .db import execute, fetch_one

sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")

ACTIVE_CALLS: dict[str, dict] = {}
USER_ACTIVE_CALL: dict[str, str] = {}


def _user_key(role: str, user_id: str) -> str:
    return f"{(role or '').upper()}:{str(user_id or '')}"


def _room_for(role: str, user_id: str) -> str:
    r = (role or "").upper()
    if r in ("ADMIN", "MASTER_ADMIN"):
        return f"admin:{user_id}"
    if r == "DRIVER":
        return f"driver:{user_id}"
    return f"customer:{user_id}"


def _room_has_members(room: str) -> bool:
    try:
        rooms_map = (getattr(sio.manager, "rooms", {}) or {}).get("/") or {}
        members = rooms_map.get(room)
        return bool(members)
    except Exception:
        return False


def _is_sid_connected(sid: str | None) -> bool:
    if not sid:
        return False
    try:
        rooms_map = (getattr(sio.manager, "rooms", {}) or {}).get("/") or {}
        if sid in (rooms_map.get(None) or {}):
            return True
        return any(sid in (members or {}) for members in rooms_map.values())
    except Exception:
        return False


def _cleanup_call(call_id: str) -> dict | None:
    call = ACTIVE_CALLS.pop(call_id, None)
    if not call:
        return None
    for k in (call.get("callerKey"), call.get("targetKey")):
        if k and USER_ACTIVE_CALL.get(k) == call_id:
            USER_ACTIVE_CALL.pop(k, None)
    return call


def _purge_stale_calls() -> None:
    now = time.time()
    stale_ids: list[str] = []
    for cid, c in list(ACTIVE_CALLS.items()):
        age = now - float(c.get("createdAt") or 0)
        status = c.get("status")
        caller_ok = _is_sid_connected(c.get("callerSid"))
        callee_ok = _is_sid_connected(c.get("calleeSid"))
        if status == "RINGING" and (age > 45 or not caller_ok):
            stale_ids.append(cid)
        elif status == "CONNECTED" and (age > 14400 or not caller_ok or not callee_ok):
            stale_ids.append(cid)
        elif status not in ("RINGING", "CONNECTED") and age > 60:
            stale_ids.append(cid)
    for cid in stale_ids:
        _cleanup_call(cid)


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
            await sio.enter_room(sid, f"admin:{user['sub']}")
        elif user.get("role") == "DRIVER":
            await sio.enter_room(sid, f"driver:{user['sub']}")
        elif user.get("role") == "CUSTOMER":
            await sio.enter_room(sid, f"customer:{user['sub']}")
    except Exception:
        return False


@sio.event
async def disconnect(sid):
    matched = [
        cid for cid, c in list(ACTIVE_CALLS.items())
        if c.get("callerSid") == sid or c.get("calleeSid") == sid
    ]
    for cid in matched:
        call = _cleanup_call(cid)
        if not call:
            continue
        if call.get("callerSid") == sid:
            target = call.get("calleeSid") or call.get("targetRoom")
            if target:
                await sio.emit("call:ended", {"callId": cid, "reason": "DISCONNECTED"}, room=target)
        else:
            caller_sid = call.get("callerSid")
            if caller_sid:
                await sio.emit("call:ended", {"callId": cid, "reason": "DISCONNECTED"}, to=caller_sid)


@sio.on("call:invite")
async def handle_call_invite(sid, data):
    _purge_stale_calls()
    sess = await sio.get_session(sid)
    user = (sess or {}).get("user")
    if not user:
        await sio.emit("call:error", {"message": "Unauthorized"}, to=sid)
        return

    data = data or {}
    caller_role = (user.get("role") or "").upper()
    caller_id = str(user.get("sub") or "")
    target_role = (data.get("targetRole") or "").strip().upper()
    target_id = str(data.get("targetId") or "").strip()
    target_name_in = str(data.get("targetName") or target_role).strip()

    from .views_dispatch import can_initiate_vr_call, get_webrtc_ice_servers
    try:
        ok, err_msg, target_row, caller_name = await sync_to_async(
            can_initiate_vr_call, thread_sensitive=False
        )(caller_role, caller_id, target_role, target_id)
    except Exception as exc:
        print(f"[vr-call] invite permission check failed: {exc}")
        await sio.emit("call:error", {"message": "Unable to start call right now. Please try again."}, to=sid)
        return
    if not ok:
        await sio.emit("call:error", {"message": err_msg}, to=sid)
        return

    target_name = (target_row or {}).get("full_name") or target_name_in
    caller_key = _user_key(caller_role, caller_id)
    target_key = _user_key(target_role, target_id)
    caller_room = _room_for(caller_role, caller_id)
    target_room = _room_for(target_role, target_id)

    if not _room_has_members(target_room):
        try:
            from .views_notifications import create_notification
            await sync_to_async(create_notification, thread_sensitive=False)(
                target_role,
                target_id,
                "Missed VR Call",
                f"{caller_name} tried calling you via FleetPulse VR Voice.",
                "info",
            )
        except Exception:
            pass
        await sio.emit(
            "call:unavailable",
            {"reason": "OFFLINE", "targetName": target_name, "message": f"{target_name} is not online in the FleetPulse app right now. A missed call alert has been sent."},
            to=sid,
        )
        return

    existing_target_cid = USER_ACTIVE_CALL.get(target_key)
    if existing_target_cid:
        ec = ACTIVE_CALLS.get(existing_target_cid)
        if not ec or not _is_sid_connected(ec.get("callerSid")) or (ec.get("status") == "CONNECTED" and not _is_sid_connected(ec.get("calleeSid"))):
            _cleanup_call(existing_target_cid)
        else:
            await sio.emit(
                "call:unavailable",
                {"reason": "BUSY", "targetName": target_name, "message": f"{target_name} is currently on another call."},
                to=sid,
            )
            return

    existing_caller = USER_ACTIVE_CALL.get(caller_key)
    if existing_caller:
        _cleanup_call(existing_caller)

    call_id = f"VR-{secrets.token_hex(4).upper()}"
    ice_servers = get_webrtc_ice_servers()
    ACTIVE_CALLS[call_id] = {
        "callId": call_id,
        "status": "RINGING",
        "createdAt": time.time(),
        "callerSid": sid,
        "calleeSid": None,
        "callerRole": caller_role,
        "callerId": caller_id,
        "callerName": caller_name,
        "callerKey": caller_key,
        "callerRoom": caller_room,
        "targetRole": target_role,
        "targetId": target_id,
        "targetName": target_name,
        "targetKey": target_key,
        "targetRoom": target_room,
        "iceServers": ice_servers,
    }
    USER_ACTIVE_CALL[caller_key] = call_id
    USER_ACTIVE_CALL[target_key] = call_id

    await sio.emit(
        "call:ringing",
        {
            "callId": call_id,
            "targetRole": target_role,
            "targetId": target_id,
            "targetName": target_name,
            "iceServers": ice_servers,
        },
        to=sid,
    )
    await sio.emit(
        "call:incoming",
        {
            "callId": call_id,
            "callerRole": caller_role,
            "callerId": caller_id,
            "callerName": caller_name,
            "iceServers": ice_servers,
        },
        room=target_room,
    )


@sio.on("call:accept")
async def handle_call_accept(sid, data):
    call_id = str((data or {}).get("callId") or "")
    call = ACTIVE_CALLS.get(call_id)
    if not call:
        await sio.emit("call:ended", {"callId": call_id, "reason": "NOT_FOUND"}, to=sid)
        return
    sess = await sio.get_session(sid)
    user = (sess or {}).get("user") or {}
    ukey = _user_key(user.get("role") or "", str(user.get("sub") or ""))
    if ukey != call.get("targetKey"):
        await sio.emit("call:error", {"message": "Not authorized to accept this call"}, to=sid)
        return
    call["status"] = "CONNECTED"
    call["calleeSid"] = sid
    await sio.emit("call:answered_elsewhere", {"callId": call_id}, room=call["targetRoom"], skip_sid=sid)
    await sio.emit("call:accepted", {"callId": call_id}, to=call["callerSid"])


@sio.on("call:offer")
async def handle_call_offer(sid, data):
    data = data or {}
    call_id = str(data.get("callId") or "")
    call = ACTIVE_CALLS.get(call_id)
    if not call or sid != call.get("callerSid") or not call.get("calleeSid"):
        return
    await sio.emit("call:offer", {"callId": call_id, "sdp": data.get("sdp")}, to=call["calleeSid"])


@sio.on("call:answer")
async def handle_call_answer(sid, data):
    data = data or {}
    call_id = str(data.get("callId") or "")
    call = ACTIVE_CALLS.get(call_id)
    if not call or sid != call.get("calleeSid") or not call.get("callerSid"):
        return
    await sio.emit("call:answer", {"callId": call_id, "sdp": data.get("sdp")}, to=call["callerSid"])


@sio.on("call:ice")
async def handle_call_ice(sid, data):
    data = data or {}
    call_id = str(data.get("callId") or "")
    call = ACTIVE_CALLS.get(call_id)
    if not call:
        return
    if sid == call.get("callerSid") and call.get("calleeSid"):
        await sio.emit("call:ice", {"callId": call_id, "candidate": data.get("candidate")}, to=call["calleeSid"])
    elif sid == call.get("calleeSid") and call.get("callerSid"):
        await sio.emit("call:ice", {"callId": call_id, "candidate": data.get("candidate")}, to=call["callerSid"])


@sio.on("call:reject")
async def handle_call_reject(sid, data):
    data = data or {}
    call_id = str(data.get("callId") or "")
    reason = str(data.get("reason") or "DECLINED")
    call = _cleanup_call(call_id)
    if not call:
        return
    await sio.emit("call:rejected", {"callId": call_id, "reason": reason}, to=call["callerSid"])
    await sio.emit("call:ended", {"callId": call_id, "reason": reason}, room=call["targetRoom"], skip_sid=sid)


@sio.on("call:end")
async def handle_call_end(sid, data):
    data = data or {}
    call_id = str(data.get("callId") or "")
    reason = str(data.get("reason") or "ENDED")
    call = _cleanup_call(call_id)
    if not call:
        return
    await sio.emit("call:ended", {"callId": call_id, "reason": reason}, room=call["callerRoom"])
    await sio.emit("call:ended", {"callId": call_id, "reason": reason}, room=call["targetRoom"])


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
    heading = data.get("heading")
    speed = data.get("speed")
    captured = data.get("capturedAt") or datetime.now(timezone.utc).isoformat()
    if lat is None or lng is None:
        return

    now_iso = datetime.now(timezone.utc).isoformat()

    def _persist_gps():
        active_ride = fetch_one(
            "SELECT id::text FROM rides WHERE driver_id = %s AND status = 'RIDE_STARTED' ORDER BY start_time DESC LIMIT 1",
            [driver_id],
        )
        rid = active_ride["id"] if active_ride else None
        execute(
            """
            INSERT INTO driver_locations (driver_id, ride_id, latitude, longitude, accuracy, captured_at, last_synced_at, updated_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (driver_id) DO UPDATE SET
              ride_id = EXCLUDED.ride_id,
              latitude = EXCLUDED.latitude,
              longitude = EXCLUDED.longitude,
              accuracy = EXCLUDED.accuracy,
              captured_at = EXCLUDED.captured_at,
              last_synced_at = EXCLUDED.last_synced_at,
              updated_at = EXCLUDED.updated_at
            """,
            [driver_id, rid, lat, lng, acc, captured, now_iso, now_iso],
        )
        execute("UPDATE drivers SET gps_enabled = TRUE, updated_at = %s WHERE id = %s", [now_iso, driver_id])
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
        return rid

    try:
        ride_id = await sync_to_async(_persist_gps, thread_sensitive=False)()
    except Exception as exc:
        print(f"[gps] persist warning: {exc}")
        ride_id = None
    await sio.emit(
        "admin:location:updated",
        {
            "driverId": driver_id,
            "rideId": ride_id,
            "latitude": lat,
            "longitude": lng,
            "accuracy": acc,
            "heading": heading,
            "speed": speed,
            "capturedAt": captured,
            "lastSyncedAt": now_iso,
        },
        room="admins",
    )
    await sio.emit(
        "dispatch:updated",
        {
            "type": "GPS",
            "driverId": driver_id,
            "latitude": lat,
            "longitude": lng,
            "heading": heading,
            "speed": speed,
        },
    )
