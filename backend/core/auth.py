import json
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Any
import jwt
from django.conf import settings
from django.http import JsonResponse


def _parse_expiry_seconds(expr: str) -> int:
    expr = (expr or "7d").strip().lower()
    if expr.endswith("d"):
        return int(expr[:-1]) * 86400
    if expr.endswith("h"):
        return int(expr[:-1]) * 3600
    if expr.endswith("m"):
        return int(expr[:-1]) * 60
    return 7 * 86400


def sign_token(user: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        **user,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=_parse_expiry_seconds(settings.JWT_EXPIRES_IN))).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def verify_token(token: str) -> dict[str, Any]:
    return jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])


def json_body(request) -> dict[str, Any]:
    if not request.body:
        return {}
    return json.loads(request.body.decode("utf-8"))


def require_auth(view_fn):
    @wraps(view_fn)
    def wrapper(request, *args, **kwargs):
        auth = request.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return JsonResponse({"success": False, "message": "Authentication required"}, status=401)
        try:
            request.auth_user = verify_token(auth[7:])
        except Exception:
            return JsonResponse({"success": False, "message": "Invalid or expired token"}, status=401)
        return view_fn(request, *args, **kwargs)

    return wrapper


def require_admin(view_fn):
    @wraps(view_fn)
    def wrapper(request, *args, **kwargs):
        role = getattr(request, "auth_user", {}).get("role")
        if role == "MASTER_ADMIN":
            if request.method != "GET":
                return JsonResponse({"success": False, "message": "Master Admin has read-only access"}, status=403)
            return view_fn(request, *args, **kwargs)
        if role != "ADMIN":
            return JsonResponse({"success": False, "message": "Administrator access required"}, status=403)
        return view_fn(request, *args, **kwargs)

    return wrapper
