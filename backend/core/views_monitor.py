import mimetypes
import os
import re
from pathlib import Path
import requests as http_requests
from django.http import HttpResponse, HttpResponseNotFound, JsonResponse
from .infra import cache_get, cache_set

_ADMIN_DIST_DIR = Path(__file__).resolve().parents[2] / "admin" / "dist"
_PORTAL_DIST_DIR = Path(__file__).resolve().parents[1] / "portal_dist"
_GITHUB_RELEASES_URL = "https://api.github.com/repos/ShrihariKasar/Cab-Tracking/releases/latest"


def _resolve_dist_dir() -> Path:
    if (_ADMIN_DIST_DIR / "index.html").exists():
        return _ADMIN_DIST_DIR
    return _PORTAL_DIST_DIR


def monitor_portal(_request):
    idx = _resolve_dist_dir() / "index.html"
    if not idx.exists():
        return HttpResponseNotFound("Admin React build not found. Run npm run build in admin/.")
    return HttpResponse(idx.read_text(encoding="utf-8"), content_type="text/html")


def monitor_asset(_request, asset_path: str):
    dist_dir = _resolve_dist_dir()
    target = (dist_dir / "assets" / asset_path).resolve()
    assets_root = (dist_dir / "assets").resolve()
    if not str(target).startswith(str(assets_root)) or not target.is_file():
        return HttpResponseNotFound("Asset not found")
    ctype, _ = mimetypes.guess_type(str(target))
    return HttpResponse(target.read_bytes(), content_type=ctype or "application/octet-stream")


def app_version(_request):
    env_code = (os.getenv("APP_LATEST_VERSION_CODE") or "").strip()
    env_url = (os.getenv("APP_APK_URL") or "").strip()
    if env_code.isdigit() and env_url:
        return JsonResponse({
            "success": True,
            "data": {
                "versionCode": int(env_code),
                "versionName": (os.getenv("APP_LATEST_VERSION_NAME") or f"1.0.{max(0, int(env_code) - 10)}").strip(),
                "apkUrl": env_url,
                "notes": (os.getenv("APP_RELEASE_NOTES") or "").strip(),
            },
        })

    cache_key = "app_latest_release_v1"
    cached = cache_get(cache_key)
    if cached is not None:
        return JsonResponse({"success": True, "data": cached})

    data = {"versionCode": 0, "versionName": "", "apkUrl": "", "notes": ""}
    try:
        resp = http_requests.get(
            _GITHUB_RELEASES_URL,
            headers={"Accept": "application/vnd.github+json", "User-Agent": "FleetPulse-Backend"},
            timeout=4,
        )
        if resp.ok:
            rel = resp.json()
            tag = str(rel.get("tag_name") or "").strip()
            m = re.match(r"^v?(\d+)\.(\d+)\.(\d+)$", tag)
            if m:
                build_num = int(m.group(3))
                data["versionName"] = f"{m.group(1)}.{m.group(2)}.{build_num}"
                data["versionCode"] = 10 + build_num
            for asset in rel.get("assets") or []:
                name = str(asset.get("name") or "").lower()
                if name.endswith(".apk") and asset.get("browser_download_url"):
                    data["apkUrl"] = str(asset["browser_download_url"])
                    break
            data["notes"] = str(rel.get("body") or "")[:300]
    except Exception:
        pass

    cache_set(cache_key, data, 300)
    return JsonResponse({"success": True, "data": data})


def service_worker(_request):
    js = """self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/monitor';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if (targetUrl && 'navigate' in client && !client.url.endsWith(targetUrl)) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
"""
    resp = HttpResponse(js, content_type="application/javascript")
    resp["Service-Worker-Allowed"] = "/"
    resp["Cache-Control"] = "no-cache"
    return resp


def web_manifest(_request):
    manifest = {
        "name": "FleetPulse Admin & Mobility",
        "short_name": "FleetPulse",
        "start_url": "/monitor",
        "display": "standalone",
        "theme_color": "#090D16",
        "background_color": "#090D16",
        "icons": [
            {"src": "/favicon.ico", "sizes": "64x64 192x192 512x512", "type": "image/svg+xml", "purpose": "any"}
        ],
    }
    resp = JsonResponse(manifest)
    resp["Content-Type"] = "application/manifest+json"
    return resp
