import math
import re
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote
import requests
from django.conf import settings

PUNE_DEFAULT = {"latitude": 18.5204, "longitude": 73.8567}
_CACHE: dict[str, tuple[float, list[dict]]] = {}
_ROUTE_CACHE: dict[str, tuple[float, dict]] = {}
_CACHE_TTL = 300.0
_ROUTE_CACHE_TTL = 120.0


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _get_json(url: str, timeout: float = 3.5, extra_headers: dict | None = None):
    try:
        headers = {"User-Agent": "FleetPulseCabApp/1.0"}
        if extra_headers:
            headers.update(extra_headers)
        r = requests.get(url, headers=headers, timeout=timeout)
        return r.json() if r.ok else None
    except Exception:
        return None


def _ola_api_key() -> str:
    return (getattr(settings, "OLA_MAPS_API_KEY", "") or "").strip()


def ola_geocode(address: str) -> tuple[float | None, float | None]:
    api_key = _ola_api_key()
    q = (address or "").strip()
    if not api_key or not q:
        return None, None
    try:
        r = requests.get(
            "https://api.olamaps.io/places/v1/geocode",
            params={"address": q, "api_key": api_key},
            headers={"X-Request-Id": str(uuid.uuid4()), "User-Agent": "FleetPulseCabApp/1.0"},
            timeout=4.0,
        )
        if not r.ok:
            return None, None
        data = r.json() or {}
        results = data.get("geocodingResults") or data.get("results") or []
        if results:
            loc = (results[0].get("geometry") or {}).get("location") or {}
            if loc.get("lat") is not None and loc.get("lng") is not None:
                return float(loc["lat"]), float(loc["lng"])
    except Exception:
        pass
    return None, None


def decode_polyline(encoded: str) -> list[list[float]]:
    if not encoded:
        return []
    coords: list[list[float]] = []
    idx = 0
    lat = 0
    lng = 0
    n = len(encoded)
    while idx < n:
        shift = 0
        result = 0
        while idx < n:
            b = ord(encoded[idx]) - 63
            idx += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlat = ~(result >> 1) if (result & 1) else (result >> 1)
        lat += dlat

        shift = 0
        result = 0
        while idx < n:
            b = ord(encoded[idx]) - 63
            idx += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlng = ~(result >> 1) if (result & 1) else (result >> 1)
        lng += dlng
        coords.append([lat / 1e5, lng / 1e5])
    return coords


def compute_route(points: list[tuple[float, float]]) -> dict | None:
    # Deduplicate consecutive identical/near-identical waypoints (~11m) so Ola Maps Directions never fails
    deduped: list[tuple[float, float]] = []
    for lat, lng in points:
        if not deduped:
            deduped.append((lat, lng))
        elif abs(deduped[-1][0] - lat) > 0.0001 or abs(deduped[-1][1] - lng) > 0.0001:
            deduped.append((lat, lng))
    points = deduped
    if len(points) < 2:
        return None
    key = "|".join(f"{lat:.4f},{lng:.4f}" for lat, lng in points)
    cached = _ROUTE_CACHE.get(key)
    if cached and (time.time() - cached[0]) < _ROUTE_CACHE_TTL:
        return cached[1]

    api_key = _ola_api_key()
    if api_key:
        try:
            origin = f"{points[0][0]},{points[0][1]}"
            destination = f"{points[-1][0]},{points[-1][1]}"
            params: dict[str, str] = {
                "origin": origin,
                "destination": destination,
                "api_key": api_key,
            }
            if len(points) > 2:
                params["waypoints"] = "|".join(f"{lat},{lng}" for lat, lng in points[1:-1])
            resp = requests.post(
                "https://api.olamaps.io/routing/v1/directions",
                params=params,
                headers={"X-Request-Id": str(uuid.uuid4()), "User-Agent": "FleetPulseCabApp/1.0"},
                timeout=5.0,
            )
            if resp.ok:
                data = resp.json() or {}
                routes = data.get("routes") or []
                if routes:
                    r0 = routes[0]
                    poly = r0.get("overview_polyline") or ""
                    if isinstance(poly, dict):
                        poly = poly.get("points") or ""
                    coords = decode_polyline(poly) if isinstance(poly, str) else []
                    legs_raw = r0.get("legs") or []
                    legs = []
                    steps = []
                    total_m = 0.0
                    total_s = 0.0
                    for i, lg in enumerate(legs_raw):
                        dm = float(lg.get("distance") or 0)
                        ds = float(lg.get("duration") or 0)
                        total_m += dm
                        total_s += ds
                        legs.append({
                            "from": i + 1,
                            "to": i + 2,
                            "km": round(dm / 1000.0, 1),
                            "min": max(1, round(ds / 60.0)),
                        })
                        for st in (lg.get("steps") or []):
                            instr = re.sub(r"<[^>]+>", "", str(st.get("instructions") or st.get("instruction") or "")).strip()
                            man = str(st.get("maneuver") or "straight").strip().lower()
                            sloc = st.get("start_location") or st.get("end_location") or {}
                            s_dist = int(round(float(st.get("distance") or 0)))
                            s_dur = int(round(float(st.get("duration") or 0)))
                            if not instr:
                                instr = man.replace("-", " ").replace("_", " ").title() or "Continue straight"
                            steps.append({
                                "instruction": instr,
                                "maneuver": man,
                                "distanceMeters": s_dist,
                                "durationSeconds": s_dur,
                                "lat": float(sloc["lat"]) if sloc.get("lat") is not None else None,
                                "lng": float(sloc["lng"]) if sloc.get("lng") is not None else None,
                            })
                    if len(coords) > 1:
                        out = {
                            "provider": "ola",
                            "coordinates": coords,
                            "totalKm": round(total_m / 1000.0, 1),
                            "totalMin": max(1, round(total_s / 60.0)),
                            "legs": legs,
                            "steps": steps,
                        }
                        _ROUTE_CACHE[key] = (time.time(), out)
                        return out
        except Exception:
            pass

    # Automatic free fallback: OSRM
    try:
        coords_str = ";".join(f"{lng},{lat}" for lat, lng in points)
        resp = requests.get(
            f"https://router.project-osrm.org/route/v1/driving/{coords_str}?overview=full&geometries=geojson&steps=true",
            headers={"User-Agent": "FleetPulseCabApp/1.0"},
            timeout=5.0,
        )
        if resp.ok:
            data = resp.json() or {}
            routes = data.get("routes") or []
            if routes:
                r0 = routes[0]
                raw_coords = (r0.get("geometry") or {}).get("coordinates") or []
                if len(raw_coords) > 1:
                    coords = [[float(c[1]), float(c[0])] for c in raw_coords]
                    legs_raw = r0.get("legs") or []
                    steps = []
                    for lg in legs_raw:
                        for st in (lg.get("steps") or []):
                            mv = st.get("maneuver") or {}
                            mtype = str(mv.get("type") or "continue").lower()
                            mmod = str(mv.get("modifier") or "").lower()
                            road = str(st.get("name") or "").strip()
                            if mtype == "arrive":
                                instr = "Arrive at destination"
                                man = "arrive"
                            elif mtype == "depart":
                                instr = f"Head {mmod or 'forward'}" + (f" on {road}" if road else "")
                                man = "straight"
                            elif mtype in ("roundabout", "rotary"):
                                ex = mv.get("exit")
                                instr = f"Take exit {ex} at roundabout" if ex else "Enter roundabout"
                                if road:
                                    instr += f" onto {road}"
                                man = "roundabout"
                            else:
                                action = f"Turn {mmod}" if mmod else "Continue"
                                instr = f"{action} onto {road}" if road else action
                                man = f"turn-{mmod.replace(' ', '-')}" if mmod else "straight"
                            loc = mv.get("location") or []
                            steps.append({
                                "instruction": instr,
                                "maneuver": man,
                                "distanceMeters": int(round(float(st.get("distance") or 0))),
                                "durationSeconds": int(round(float(st.get("duration") or 0))),
                                "lat": float(loc[1]) if len(loc) >= 2 else None,
                                "lng": float(loc[0]) if len(loc) >= 2 else None,
                            })
                    out = {
                        "provider": "osrm",
                        "coordinates": coords,
                        "totalKm": round(float(r0.get("distance") or 0) / 1000.0, 1),
                        "totalMin": max(1, round(float(r0.get("duration") or 0) / 60.0)),
                        "legs": [
                            {
                                "from": i + 1,
                                "to": i + 2,
                                "km": round(float(lg.get("distance") or 0) / 1000.0, 1),
                                "min": max(1, round(float(lg.get("duration") or 0) / 60.0)),
                            }
                            for i, lg in enumerate(legs_raw)
                        ],
                        "steps": steps,
                    }
                    _ROUTE_CACHE[key] = (time.time(), out)
                    return out
    except Exception:
        pass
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
    ola_key = _ola_api_key()
    ola_res = None
    if ola_key:
        ola_url = (
            f"https://api.olamaps.io/places/v1/autocomplete"
            f"?input={requests.utils.quote(trimmed)}&location={lat0},{lon0}&api_key={requests.utils.quote(ola_key)}"
        )
        ola_res = _get_json(ola_url, timeout=3.5, extra_headers={"X-Request-Id": str(uuid.uuid4())})

    # If Ola Maps returned rich results, use them directly (saving fallback calls); otherwise fallback to free stack
    ola_preds = (ola_res.get("predictions") or []) if isinstance(ola_res, dict) else []
    if ola_preds:
        candidates = []
        seen = set()
        for idx, pr in enumerate(ola_preds[:12]):
            loc = (pr.get("geometry") or {}).get("location") or {}
            lat = loc.get("lat")
            lng = loc.get("lng")
            lbl = (pr.get("description") or (pr.get("structured_formatting") or {}).get("main_text") or "").strip()
            if not lbl or lat is None or lng is None:
                continue
            k = f"{float(lat):.4f},{float(lng):.4f}"
            if k in seen:
                continue
            seen.add(k)
            dist = _haversine_km(lat0, lon0, float(lat), float(lng))
            candidates.append({
                "placeId": f"ola-{pr.get('place_id') or idx}",
                "displayName": lbl,
                "category": (pr.get("types") or [None])[0],
                "latitude": float(lat),
                "longitude": float(lng),
                "distanceKm": round(dist, 1),
            })
        if candidates:
            _CACHE[key] = (time.time(), candidates)
            return candidates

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
