import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote
import requests
from django.conf import settings

PUNE_DEFAULT = {"latitude": 18.5204, "longitude": 73.8567}
_CACHE: dict[str, tuple[float, list[dict]]] = {}
_CACHE_TTL = 300.0


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _get_json(url: str, timeout: float = 3.5):
    try:
        r = requests.get(url, headers={"User-Agent": "FleetPulseCabApp/1.0"}, timeout=timeout)
        return r.json() if r.ok else None
    except Exception:
        return None


def search_maharashtra_places(query: str, near: dict | None = None) -> list[dict]:
    trimmed = (query or "").strip()
    if len(trimmed) < 2:
        return []

    m = re.search(r"(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})", trimmed)
    if m:
        lat, lon = float(m.group(1)), float(m.group(2))
        if -90 <= lat <= 90 and -180 <= lon <= 180:
            slug_m = re.search(r"/place/([^/@]+)", trimmed, re.I)
            name = unquote(slug_m.group(1).replace("+", " ")).strip() if slug_m else f"Pinned Location ({lat:.5f}, {lon:.5f})"
            return [{"placeId": f"pin-{lat:.5f}-{lon:.5f}", "displayName": name, "category": "pin", "latitude": lat, "longitude": lon, "distanceKm": 0}]

    origin = near or PUNE_DEFAULT
    key = f"{trimmed.lower()}|{origin['latitude']:.2f},{origin['longitude']:.2f}"
    cached = _CACHE.get(key)
    if cached and (time.time() - cached[0]) < _CACHE_TTL:
        return cached[1]

    lat0, lon0 = origin["latitude"], origin["longitude"]
    photon_url = f"https://photon.komoot.io/api/?q={requests.utils.quote(trimmed)}&limit=12&lat={lat0}&lon={lon0}&location_bias_scale=0.6"
    nom_url = f"https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&addressdetails=1&limit=12&q={requests.utils.quote(trimmed)}"
    arc_q = trimmed if "maharashtra" in trimmed.lower() else f"{trimmed}, Maharashtra"
    arc_url = f"https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&SingleLine={requests.utils.quote(arc_q)}&location={lon0},{lat0}&countryCode=IND&outFields=PlaceName,Place_addr,City,Region,Type&maxLocations=12"

    urls = [photon_url, nom_url, arc_url]
    if getattr(settings, "GOOGLE_MAPS_API_KEY", ""):
        urls.append(
            f"https://maps.googleapis.com/maps/api/place/textsearch/json?query={requests.utils.quote(trimmed)}&location={lat0},{lon0}&radius=50000&region=in&key={requests.utils.quote(settings.GOOGLE_MAPS_API_KEY)}"
        )

    with ThreadPoolExecutor(max_workers=4) as ex:
        res_list = list(ex.map(_get_json, urls))

    photon_res = res_list[0]
    nom_res = res_list[1]
    arc_res = res_list[2]
    google_res = res_list[3] if len(res_list) > 3 else None

    candidates = []
    seen = set()
    q_low = trimmed.lower()

    def add_cand(pid, label, lat, lon, cat=None, broad=False):
        if not label or lat is None or lon is None:
            return
        k = f"{lat:.4f},{lon:.4f}"
        if k in seen:
            return
        seen.add(k)
        dist = _haversine_km(lat0, lon0, lat, lon)
        l_low = label.lower()
        first = l_low.split(",")[0].strip()
        score = 130 if first == q_low else (90 if first.startswith(q_low) else (40 if q_low in l_low else 0))
        if broad:
            score -= 45
        score -= min(dist, 600) * 0.25
        candidates.append({"placeId": pid, "displayName": label, "category": cat, "latitude": lat, "longitude": lon, "distanceKm": round(dist, 1), "_score": score})

    if isinstance(photon_res, dict):
        for f in photon_res.get("features") or []:
            c = (f.get("geometry") or {}).get("coordinates") or []
            p = f.get("properties") or {}
            if len(c) >= 2:
                lbl = ", ".join(dict.fromkeys([x for x in [p.get("name"), p.get("street"), p.get("suburb") or p.get("village"), p.get("city") or p.get("county"), p.get("state")] if x]))
                add_cand(f"ph-{p.get('osm_id', c[1])}", lbl, c[1], c[0], p.get("osm_value"), p.get("osm_key") == "boundary")

    if isinstance(nom_res, list):
        for n in nom_res:
            add_cand(f"nom-{n.get('place_id')}", n.get("display_name"), float(n["lat"]), float(n["lon"]), n.get("type"), n.get("class") == "boundary")

    if isinstance(arc_res, dict):
        for c in arc_res.get("candidates") or []:
            loc = c.get("location") or {}
            attr = c.get("attributes") or {}
            if loc.get("y") is None or loc.get("x") is None or (c.get("score") is not None and c["score"] < 60):
                continue
            lbl = attr.get("Place_addr") or c.get("address") or ""
            add_cand(f"arc-{loc['y']:.4f}-{loc['x']:.4f}", lbl, loc["y"], loc["x"], attr.get("Type"), attr.get("Type") in ("City", "State", "Region"))

    if isinstance(google_res, dict):
        for g in google_res.get("results") or []:
            loc = (g.get("geometry") or {}).get("location") or {}
            if loc.get("lat") is not None and loc.get("lng") is not None:
                lbl = ", ".join([x for x in [g.get("name"), g.get("formatted_address")] if x])
                add_cand(f"g-{g.get('place_id', loc['lat'])}", lbl, loc["lat"], loc["lng"])

    candidates.sort(key=lambda x: x["_score"], reverse=True)
    out = [{k: v for k, v in item.items() if k != "_score"} for item in candidates[:15]]
    _CACHE[key] = (time.time(), out)
    return out
