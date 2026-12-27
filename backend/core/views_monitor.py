import mimetypes
from pathlib import Path
from django.http import HttpResponse, HttpResponseNotFound

_DIST_DIR = Path(__file__).resolve().parents[2] / "admin" / "dist"


def monitor_portal(_request):
    idx = _DIST_DIR / "index.html"
    if not idx.exists():
        return HttpResponseNotFound("Admin React build not found. Run npm run build in admin/.")
    return HttpResponse(idx.read_text(encoding="utf-8"), content_type="text/html")


def monitor_asset(_request, asset_path: str):
    target = (_DIST_DIR / "assets" / asset_path).resolve()
    assets_root = (_DIST_DIR / "assets").resolve()
    if not str(target).startswith(str(assets_root)) or not target.is_file():
        return HttpResponseNotFound("Asset not found")
    ctype, _ = mimetypes.guess_type(str(target))
    return HttpResponse(target.read_bytes(), content_type=ctype or "application/octet-stream")
