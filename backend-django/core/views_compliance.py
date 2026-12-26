import hmac
import hashlib
import bcrypt
from django.conf import settings
from django.http import HttpResponse, JsonResponse
from .auth import json_body, require_admin, require_auth, verify_token
from .db import execute, fetch_all, fetch_one
from .services.marketing_email import build_marketing_email


def verify_parental_consent(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    cid = body.get("consentRecordId")
    code = (body.get("verificationCode") or "").strip()
    rec = fetch_one("SELECT id::text, user_id::text, verification_code_hash, consent_status FROM consent_records WHERE id = %s", [cid])
    if not rec:
        return JsonResponse({"success": False, "message": "Consent record not found"}, status=404)
    if rec["consent_status"] == "GRANTED":
        return JsonResponse({"success": True, "data": {"consentStatus": "GRANTED"}})
    if not rec["verification_code_hash"] or not bcrypt.checkpw(code.encode("utf-8"), rec["verification_code_hash"].encode("utf-8")):
        return JsonResponse({"success": False, "message": "Invalid parental verification code"}, status=400)
    execute("UPDATE consent_records SET consent_status = 'GRANTED', granted_at = NOW(), updated_at = NOW() WHERE id = %s", [cid])
    execute("UPDATE drivers SET account_status = 'ACTIVE', consent_status = 'GRANTED', updated_at = NOW() WHERE id = %s", [rec["user_id"]])
    return JsonResponse({"success": True, "data": {"consentStatus": "GRANTED", "accountStatus": "ACTIVE"}})


def withdraw_consent(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    reason = body.get("reason") or "User requested consent withdrawal"
    auth = request.headers.get("Authorization", "")
    user_id = None
    if auth.startswith("Bearer "):
        try:
            u = verify_token(auth[7:])
            if u.get("role") == "DRIVER":
                user_id = u["sub"]
        except Exception:
            pass
    if user_id:
        execute("UPDATE drivers SET consent_status = 'WITHDRAWN', account_status = 'SUSPENDED', availability_status = 'OFFLINE', updated_at = NOW() WHERE id = %s", [user_id])
        execute("UPDATE consent_records SET consent_status = 'WITHDRAWN', withdrawn_at = NOW(), notes = %s, updated_at = NOW() WHERE user_id = %s AND role = 'DRIVER'", [reason, user_id])
    return JsonResponse({"success": True, "data": {"consentStatus": "WITHDRAWN"}})


def privacy_preferences(request):
    if request.method == "GET":
        key = (request.GET.get("subjectKey") or "anonymous").strip()
        row = fetch_one(
            'SELECT analytics_consent AS "analyticsConsent", session_replay_consent AS "sessionReplayConsent", updated_at AS "updatedAt" FROM privacy_preferences WHERE subject_key = %s',
            [key],
        )
        return JsonResponse({"success": True, "data": row or {"analyticsConsent": False, "sessionReplayConsent": False}})
    if request.method == "POST":
        body = json_body(request)
        key = (body.get("subjectKey") or "anonymous").strip()
        a = bool(body.get("analyticsConsent", False))
        s = bool(body.get("sessionReplayConsent", False)) and a
        execute(
            """
            INSERT INTO privacy_preferences (subject_key, analytics_consent, session_replay_consent, updated_at)
            VALUES (%s, %s, %s, NOW())
            ON CONFLICT (subject_key) DO UPDATE SET
              analytics_consent = EXCLUDED.analytics_consent,
              session_replay_consent = EXCLUDED.session_replay_consent,
              updated_at = NOW()
            """,
            [key, a, s],
        )
        return JsonResponse({"success": True, "data": {"analyticsConsent": a, "sessionReplayConsent": s}})
    return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)


def _sign_email(email: str) -> str:
    return hmac.new(settings.UNSUBSCRIBE_SECRET.encode("utf-8"), email.lower().encode("utf-8"), hashlib.sha256).hexdigest()


def unsubscribe_endpoint(request):
    email = ((request.GET.get("email") if request.method == "GET" else json_body(request).get("email")) or "").strip().lower()
    if not email or "@" not in email:
        return JsonResponse({"success": False, "message": "Valid email required"}, status=400)
    execute(
        "INSERT INTO email_suppression_list (email, reason, unsubscribed_at) VALUES (%s, 'USER_UNSUBSCRIBED', NOW()) ON CONFLICT (email) DO UPDATE SET unsubscribed_at = NOW()",
        [email],
    )
    if request.method == "GET":
        return HttpResponse(f"<html><body><h2>Unsubscribed</h2><p>{email} has been removed from marketing emails.</p></body></html>", content_type="text/html")
    return JsonResponse({"success": True, "data": {"email": email, "unsubscribed": True}})


@require_auth
@require_admin
def check_suppression_status(request):
    email = (request.GET.get("email") or "").strip().lower()
    row = fetch_one("SELECT email, unsubscribed_at FROM email_suppression_list WHERE email = %s", [email])
    return JsonResponse({"success": True, "data": {"email": email, "suppressed": bool(row)}})


@require_auth
@require_admin
def send_marketing_email_endpoint(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    email = (body.get("email") or "").strip().lower()
    subject = (body.get("subject") or "").strip()
    html_body = body.get("bodyHtml") or ""
    if not email or not subject:
        return JsonResponse({"success": False, "message": "Email and subject are required"}, status=400)
    suppressed = fetch_one("SELECT email FROM email_suppression_list WHERE email = %s", [email])
    if suppressed:
        return JsonResponse({"success": False, "message": "Recipient has unsubscribed and is suppressed", "suppressed": True}, status=400)
    preview = build_marketing_email(email, subject, html_body)
    return JsonResponse({"success": True, "data": {"sent": True, "preview": preview}})


@require_auth
def export_my_data(request):
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Only drivers can export driver personal data"}, status=403)
    uid = request.auth_user["sub"]
    profile = fetch_one('SELECT id::text, mobile_number AS "mobileNumber", full_name AS "fullName", consent_status AS "consentStatus" FROM drivers WHERE id = %s', [uid])
    rides = fetch_all('SELECT id::text, status, start_time AS "startTime", end_time AS "endTime" FROM rides WHERE driver_id = %s ORDER BY start_time DESC LIMIT 50', [uid])
    return JsonResponse({"success": True, "data": {"profile": profile, "recentRides": rides}})


@require_auth
def delete_my_account(request):
    if request.method != "DELETE":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    if request.auth_user.get("role") != "DRIVER":
        return JsonResponse({"success": False, "message": "Only drivers can self-delete"}, status=403)
    execute("DELETE FROM drivers WHERE id = %s", [request.auth_user["sub"]])
    return JsonResponse({"success": True, "data": {"deleted": True}})
