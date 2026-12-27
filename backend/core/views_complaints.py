import uuid
from datetime import datetime, timezone
from django.http import JsonResponse
from .auth import json_body, require_admin, require_auth
from .db import execute, fetch_all, fetch_one

_TABLE_READY = False


def ensure_complaints_table():
    global _TABLE_READY
    if _TABLE_READY:
        return
    execute(
        """
        CREATE TABLE IF NOT EXISTS complaints (
            id TEXT PRIMARY KEY,
            reporter_id TEXT NOT NULL,
            reporter_role TEXT NOT NULL,
            reporter_name TEXT,
            reporter_mobile TEXT,
            category TEXT NOT NULL,
            subject TEXT NOT NULL,
            description TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'OPEN',
            admin_note TEXT,
            created_at TEXT NOT NULL,
            resolved_at TEXT
        )
        """
    )
    for col_def in (
        "ALTER TABLE complaints ADD COLUMN admin_note TEXT",
        "ALTER TABLE complaints ADD COLUMN resolved_at TEXT",
    ):
        try:
            execute(col_def)
        except Exception:
            pass
    _TABLE_READY = True


@require_auth
def complaints_collection(request):
    ensure_complaints_table()
    role = request.auth_user.get("role")
    sub = request.auth_user.get("sub")

    if request.method == "GET":
        if role in ("ADMIN", "MASTER_ADMIN"):
            rows = fetch_all(
                """
                SELECT id, reporter_id AS "reporterId", reporter_role AS "reporterRole",
                       reporter_name AS "reporterName", reporter_mobile AS "reporterMobile",
                       category, subject, description, status, admin_note AS "adminNote",
                       created_at AS "createdAt", resolved_at AS "resolvedAt"
                FROM complaints ORDER BY created_at DESC
                """
            )
            return JsonResponse({"success": True, "data": rows})

        rows = fetch_all(
            """
            SELECT id, reporter_id AS "reporterId", reporter_role AS "reporterRole",
                   reporter_name AS "reporterName", reporter_mobile AS "reporterMobile",
                   category, subject, description, status, admin_note AS "adminNote",
                   created_at AS "createdAt", resolved_at AS "resolvedAt"
            FROM complaints WHERE reporter_id = %s ORDER BY created_at DESC
            """,
            [sub],
        )
        return JsonResponse({"success": True, "data": rows})

    if request.method == "POST":
        if role not in ("CUSTOMER", "DRIVER"):
            return JsonResponse({"success": False, "message": "Only drivers or users can submit complaints"}, status=403)
        body = json_body(request)
        category = (body.get("category") or "Other").strip()
        subject = (body.get("subject") or "").strip()
        description = (body.get("description") or "").strip()
        if len(subject) < 3 or len(description) < 5:
            return JsonResponse({"success": False, "message": "Subject and description are required"}, status=400)

        table_name = "drivers" if role == "DRIVER" else "customers"
        reporter = fetch_one(f"SELECT full_name, mobile_number FROM {table_name} WHERE id = %s", [sub])
        cid = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        execute(
            """
            INSERT INTO complaints (id, reporter_id, reporter_role, reporter_name, reporter_mobile, category, subject, description, status, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'OPEN', %s)
            """,
            [
                cid,
                sub,
                role,
                reporter.get("full_name") if reporter else role,
                reporter.get("mobile_number") if reporter else "",
                category,
                subject,
                description,
                now,
            ],
        )
        row = fetch_one(
            """
            SELECT id, reporter_id AS "reporterId", reporter_role AS "reporterRole",
                   reporter_name AS "reporterName", reporter_mobile AS "reporterMobile",
                   category, subject, description, status, admin_note AS "adminNote",
                   created_at AS "createdAt", resolved_at AS "resolvedAt"
            FROM complaints WHERE id = %s
            """,
            [cid],
        )
        return JsonResponse({"success": True, "data": row}, status=201)

    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


@require_auth
@require_admin
def resolve_complaint(request, complaint_id: str):
    ensure_complaints_table()
    if request.method != "PATCH":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    status = body.get("status") or "RESOLVED"
    if status not in ("OPEN", "RESOLVED"):
        return JsonResponse({"success": False, "message": "Invalid status"}, status=400)
    admin_note = (body.get("adminNote") or "").strip() or None
    resolved_at = datetime.now(timezone.utc).isoformat() if status == "RESOLVED" else None
    execute(
        "UPDATE complaints SET status = %s, admin_note = COALESCE(%s, admin_note), resolved_at = %s WHERE id = %s",
        [status, admin_note, resolved_at, complaint_id],
    )
    return JsonResponse({"success": True, "data": {"status": status}})
