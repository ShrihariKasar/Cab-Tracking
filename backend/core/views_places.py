import json
import time
import uuid
import requests
from django.conf import settings
from django.http import HttpResponse, JsonResponse
from .auth import json_body, require_auth
from .services.place_search import compute_route, search_maharashtra_places

_OLA_SESSION = requests.Session()
_OLA_STYLE_CACHE: dict[str, tuple[float, bytes]] = {}
_OLA_STYLE_TTL = 600.0


def _ola_api_key() -> str:
    return (getattr(settings, "OLA_MAPS_API_KEY", "") or "").strip()


def _proxy_base_url(request) -> str:
    proto = request.META.get("HTTP_X_FORWARDED_PROTO") or request.scheme or "http"
    host = request.get_host()
    return f"{proto}://{host}/api/places/ola-proxy/"


def _rewrite_ola_json(raw_bytes: bytes, proxy_base: str, strip_3d: bool = False) -> bytes:
    text = raw_bytes.decode("utf-8", errors="replace")
    text = text.replace("https://api.olamaps.io/", proxy_base)
    if strip_3d:
        try:
            obj = json.loads(text)
            if isinstance(obj, dict) and isinstance(obj.get("layers"), list):
                obj["layers"] = [ly for ly in obj["layers"] if not (isinstance(ly, dict) and ly.get("type") == "3d_model")]
            return json.dumps(obj).encode("utf-8")
        except Exception:
            pass
    return text.encode("utf-8")


def ola_style_endpoint(request):
    api_key = _ola_api_key()
    if not api_key:
        return JsonResponse(
            {"success": False, "message": "OLA_MAPS_API_KEY is not configured in backend environment"},
            status=503,
        )
    theme = "default-dark-standard" if (request.GET.get("theme") or "").lower() == "dark" else "default-light-standard"
    proxy_base = _proxy_base_url(request)
    cache_key = f"{theme}|{proxy_base}"
    cached = _OLA_STYLE_CACHE.get(cache_key)
    if cached and (time.time() - cached[0]) < _OLA_STYLE_TTL:
        resp = HttpResponse(cached[1], content_type="application/json")
        resp["Cache-Control"] = "public, max-age=600"
        resp["Access-Control-Allow-Origin"] = "*"
        return resp

    upstream_url = f"https://api.olamaps.io/tiles/vector/v1/styles/{theme}/style.json"
    try:
        r = _OLA_SESSION.get(
            upstream_url,
            params={"api_key": api_key},
            headers={"X-Request-Id": str(uuid.uuid4()), "User-Agent": "FleetPulseCabApp/1.0"},
            timeout=8.0,
        )
        if not r.ok:
            return JsonResponse(
                {"success": False, "message": f"Ola Maps style error ({r.status_code})"},
                status=502,
            )
        rewritten = _rewrite_ola_json(r.content, proxy_base, strip_3d=True)
        _OLA_STYLE_CACHE[cache_key] = (time.time(), rewritten)
        resp = HttpResponse(rewritten, content_type="application/json")
        resp["Cache-Control"] = "public, max-age=600"
        resp["Access-Control-Allow-Origin"] = "*"
        return resp
    except Exception as exc:
        return JsonResponse({"success": False, "message": f"Ola Maps style fetch failed: {exc}"}, status=502)


def ola_proxy_endpoint(request, subpath: str):
    api_key = _ola_api_key()
    if not api_key:
        return JsonResponse({"success": False, "message": "OLA_MAPS_API_KEY not configured"}, status=503)
    clean_path = (subpath or "").lstrip("/")
    if not clean_path.startswith("tiles/"):
        return JsonResponse({"success": False, "message": "Forbidden proxy path"}, status=403)

    params = dict(request.GET.items())
    params["api_key"] = api_key
    upstream_url = f"https://api.olamaps.io/{clean_path}"
    try:
        r = _OLA_SESSION.get(
            upstream_url,
            params=params,
            headers={"X-Request-Id": str(uuid.uuid4()), "User-Agent": "FleetPulseCabApp/1.0"},
            timeout=10.0,
        )
        ctype = r.headers.get("Content-Type", "application/octet-stream")
        body = r.content
        if r.ok and ("json" in ctype.lower() or clean_path.endswith(".json")):
            body = _rewrite_ola_json(body, _proxy_base_url(request), strip_3d=False)
        resp = HttpResponse(body, status=r.status_code, content_type=ctype)
        if r.ok:
            resp["Cache-Control"] = "public, max-age=3600"
        resp["Access-Control-Allow-Origin"] = "*"
        return resp
    except Exception as exc:
        return JsonResponse({"success": False, "message": f"Ola Maps tile proxy error: {exc}"}, status=502)


@require_auth
def search_places_endpoint(request):
    q = (request.GET.get("q") or "").strip()
    if len(q) < 2:
        return JsonResponse({"success": False, "message": "Query q (min 2 chars) is required"}, status=400)
    lat = request.GET.get("lat")
    lon = request.GET.get("lon")
    near = {"latitude": float(lat), "longitude": float(lon)} if lat and lon else None
    data = search_maharashtra_places(q, near)
    return JsonResponse({"success": True, "data": data})


@require_auth
def compute_route_endpoint(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    raw_points = body.get("points") or []
    pts: list[tuple[float, float]] = []
    for p in raw_points:
        if isinstance(p, dict) and p.get("lat") is not None and p.get("lng") is not None:
            pts.append((float(p["lat"]), float(p["lng"])))
    if len(pts) < 2:
        return JsonResponse({"success": False, "message": "At least 2 points (lat, lng) are required"}, status=400)
    route_data = compute_route(pts)
    if not route_data:
        return JsonResponse({"success": False, "message": "Unable to compute route"}, status=502)
    return JsonResponse({"success": True, "data": route_data})
