import uuid
from datetime import datetime, timedelta, timezone
from django.http import JsonResponse
from .auth import json_body, require_auth
from .db import execute, fetch_all, fetch_one

_NOTIF_TABLE_READY = False


def ensure_notifications_table():
    global _NOTIF_TABLE_READY
    if _NOTIF_TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY,
            recipient_role TEXT NOT NULL,
            recipient_id TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'info',
            is_read INTEGER NOT NULL DEFAULT 0,
            is_cleared INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )
        """
    )
    try:
        execute("ALTER TABLE notifications ADD COLUMN is_cleared INTEGER NOT NULL DEFAULT 0")
    except Exception:
        pass
    _NOTIF_TABLE_READY = True


def create_notification(recipient_role: str, recipient_id: str, title: str, message: str, kind: str = "info"):
    try:
        ensure_notifications_table()
        now_dt = datetime.now(timezone.utc)
        cutoff_iso = (now_dt - timedelta(minutes=5)).isoformat()
        existing = fetch_one(
            """
            SELECT id FROM notifications
            WHERE recipient_role = %s AND recipient_id = %s AND title = %s AND message = %s
              AND (is_read = 0 OR created_at >= %s)
            LIMIT 1
            """,
            [recipient_role, str(recipient_id), title, message, cutoff_iso],
        )
        if existing:
            return
        nid = f"ntf-{uuid.uuid4().hex[:10]}"
        created_iso = now_dt.isoformat()
        execute(
            """
            INSERT INTO notifications (id, recipient_role, recipient_id, title, message, kind, is_read, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, 0, %s)
            """,
            [
                nid,
                recipient_role,
                str(recipient_id),
                title,
                message,
                kind,
                created_iso,
            ],
        )
        try:
            from asgiref.sync import async_to_sync
            from .socket_gateway import sio

            role_u = (recipient_role or "").upper()
            room = (
                "admins"
                if role_u in ("ADMIN", "MASTER_ADMIN")
                else f"driver:{recipient_id}"
                if role_u == "DRIVER"
                else f"customer:{recipient_id}"
            )
            async_to_sync(sio.emit)(
                "notification:new",
                {
                    "id": nid,
                    "recipientRole": recipient_role,
                    "recipientId": str(recipient_id),
                    "title": title,
                    "message": message,
                    "kind": kind,
                    "isRead": 0,
                    "createdAt": created_iso,
                },
                room=room,
            )
        except Exception:
            pass
    except Exception:
        pass


@require_auth
def notifications_list(request):
    if request.method != "GET":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    ensure_notifications_table()
    role = request.auth_user.get("role")
    sub = str(request.auth_user.get("sub") or "")
    target_role = "ADMIN" if role == "MASTER_ADMIN" else role
    try:
        limit = min(300, max(1, int(request.GET.get("limit") or 40)))
    except Exception:
        limit = 40
    include_cleared = str(request.GET.get("includeCleared") or "").strip().lower() in ("1", "true", "yes")
    cleared_clause = "" if include_cleared else "AND COALESCE(is_cleared, 0) = 0"
    rows = fetch_all(
        f"""
        SELECT id, recipient_role AS "recipientRole", recipient_id AS "recipientId",
               title, message, kind, is_read AS "isRead", COALESCE(is_cleared, 0) AS "isCleared", created_at AS "createdAt"
        FROM notifications
        WHERE recipient_role = %s AND (recipient_id = %s OR recipient_id = 'ALL') {cleared_clause}
        ORDER BY created_at DESC
        LIMIT %s
        """,
        [target_role, sub, limit],
    )
    unread = sum(1 for r in rows if not r.get("isRead"))
    return JsonResponse({"success": True, "data": {"items": rows, "unreadCount": unread}})


@require_auth
def notifications_mark_read(request):
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    ensure_notifications_table()
    role = request.auth_user.get("role")
    if role == "MASTER_ADMIN":
        return JsonResponse({"success": False, "message": "Master Admin has read-only access"}, status=403)
    sub = str(request.auth_user.get("sub") or "")
    body = json_body(request)
    nid = (body.get("id") or "").strip()
    if body.get("clear"):
        execute(
            "UPDATE notifications SET is_read = 1, is_cleared = 1 WHERE recipient_role = %s AND (recipient_id = %s OR recipient_id = 'ALL')",
            [role, sub],
        )
    elif body.get("all"):
        execute(
            "UPDATE notifications SET is_read = 1 WHERE recipient_role = %s AND (recipient_id = %s OR recipient_id = 'ALL')",
            [role, sub],
        )
    elif nid:
        execute(
            "UPDATE notifications SET is_read = 1 WHERE id = %s AND recipient_role = %s AND (recipient_id = %s OR recipient_id = 'ALL')",
            [nid, role, sub],
        )
    return JsonResponse({"success": True})
