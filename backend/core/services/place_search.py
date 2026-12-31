import math
import re
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote
import requests
from django.conf import settings
from .pune_places import search_pune_curated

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
    """Search every place, landmark, society, city, village, and PIN code across India."""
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
    is_pincode = bool(re.fullmatch(r"\d{6}", trimmed))
    key = f"in|{trimmed.lower()}|{origin['latitude']:.2f},{origin['longitude']:.2f}"
    cached = _CACHE.get(key)
    if cached and (time.time() - cached[0]) < _CACHE_TTL:
        return cached[1]

    lat0, lon0 = origin["latitude"], origin["longitude"]
    ola_key = _ola_api_key()
    q_enc = requests.utils.quote(trimmed)
    q_low = trimmed.lower()

    # Keep only a gentle location bias so local areas rank first without hiding other Indian states/cities
    other_india_hints = (
        "mumbai", "navi mumbai", "thane", "delhi", "new delhi", "noida", "gurgaon", "gurugram",
        "ghaziabad", "faridabad", "bengaluru", "bangalore", "hyderabad", "secunderabad", "chennai",
        "kolkata", "howrah", "ahmedabad", "surat", "vadodara", "rajkot", "jaipur", "udaipur",
        "jodhpur", "lucknow", "kanpur", "varanasi", "agra", "indore", "bhopal", "nagpur", "nashik",
        "aurangabad", "chhatrapati sambhajinagar", "kolhapur", "solapur", "satara", "sangli",
        "goa", "panaji", "kochi", "cochin", "thiruvananthapuram", "trivandrum", "coimbatore",
        "madurai", "mysuru", "mysore", "mangaluru", "mangalore", "visakhapatnam", "vizag",
        "vijayawada", "patna", "ranchi", "bhubaneswar", "guwahati", "chandigarh", "amritsar",
        "ludhiana", "dehradun", "shimla", "srinagar", "jammu", "raipur", "kerala", "tamil nadu",
        "karnataka", "telangana", "andhra", "gujarat", "rajasthan", "uttar pradesh", "bihar",
        "west bengal", "odisha", "assam", "punjab", "haryana", "himachal", "uttarakhand",
        "madhya pradesh", "jharkhand", "chhattisgarh", "j&k", "india",
    )
    has_other_city_hint = is_pincode or any(h in q_low for h in other_india_hints)

    candidates: list[dict] = []
    seen: set[str] = set()

    def add_cand(pid, label, lat, lon, cat=None, broad=False, boost=0.0):
        if not label or lat is None or lon is None:
            return
        try:
            flat = float(lat)
            flon = float(lon)
        except Exception:
            return
        if not (-90.0 <= flat <= 90.0 and -180.0 <= flon <= 180.0):
            return
        k = f"{flat:.4f},{flon:.4f}"
        if k in seen:
            return
        seen.add(k)
        dist = _haversine_km(lat0, lon0, flat, flon)
        l_low = label.lower()
        first = l_low.split(",")[0].strip()
        if first == q_low:
            score = 140.0
        elif first.startswith(q_low):
            score = 100.0
        elif q_low in l_low:
            score = 55.0
        else:
            tokens = [t for t in re.split(r"[\s,]+", q_low) if len(t) >= 2]
            matched_toks = sum(1 for t in tokens if t in l_low)
            score = (matched_toks / len(tokens)) * 45.0 if tokens else 0.0
        if broad:
            score -= 22.0
        if not has_other_city_hint:
            score -= min(dist, 500.0) * 0.08
        score += boost
        candidates.append({
            "placeId": pid,
            "displayName": label,
            "category": cat,
            "latitude": flat,
            "longitude": flon,
            "distanceKm": round(dist, 1),
            "_score": score,
        })

    # 0) Instant curated Pune & PCMC directory (covers every Pune area, IT park, station, & office hubs)
    curated_hits = search_pune_curated(trimmed)
    for ch in curated_hits:
        add_cand(
            ch["placeId"],
            ch["displayName"],
            ch["latitude"],
            ch["longitude"],
            ch.get("category"),
            boost=45.0,
        )

    # 1) Primary: Ola Maps Autocomplete (India-first, dropped dead textsearch endpoint to double speed!)
    ola_count = 0
    if ola_key and not is_pincode:
        loc_param = "" if has_other_city_hint else f"&location={lat0},{lon0}&radius=50000"
        ola_auto_url = f"https://api.olamaps.io/places/v1/autocomplete?input={q_enc}{loc_param}&api_key={requests.utils.quote(ola_key)}"
        ola_auto = _get_json(ola_auto_url, 3.5, {"X-Request-Id": str(uuid.uuid4())})

        for idx, pr in enumerate(((ola_auto or {}).get("predictions") or [])[:12]):
            loc = (pr.get("geometry") or {}).get("location") or {}
            lbl = (pr.get("description") or (pr.get("structured_formatting") or {}).get("main_text") or "").strip()
            before = len(candidates)
            add_cand(
                f"ola-{pr.get('place_id') or idx}",
                lbl,
                loc.get("lat"),
                loc.get("lng"),
                (pr.get("types") or [None])[0],
                boost=18.0,
            )
            if len(candidates) > before:
                ola_count += 1

    # 2) For PIN codes, try Ola Geocode directly first alongside Nominatim postal search
    if is_pincode and ola_key:
        ola_lat, ola_lng = ola_geocode(f"{trimmed}, India")
        if ola_lat is not None and ola_lng is not None:
            add_cand(f"olapin-{trimmed}", f"PIN {trimmed}, India", ola_lat, ola_lng, "postcode", boost=20.0)

    # 3) Pan-India parallel fallback/enrichment (Photon + Nominatim India + ArcGIS India + optional Google)
    if ola_count < 6 or is_pincode or has_other_city_hint:
        if is_pincode:
            nom_url = f"https://nominatim.openstreetmap.org/search?format=json&country=India&postalcode={q_enc}&addressdetails=1&limit=10"
        else:
            nom_url = f"https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&addressdetails=1&limit=15&q={q_enc}"
        photon_bias = "" if has_other_city_hint else f"&lat={lat0}&lon={lon0}&location_bias_scale=0.25"
        photon_url = f"https://photon.komoot.io/api/?q={q_enc}&limit=15{photon_bias}"
        arc_loc = "" if has_other_city_hint else f"&location={lon0},{lat0}"
        arc_url = (
            f"https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates"
            f"?f=json&SingleLine={q_enc}{arc_loc}&countryCode=IND&outFields=PlaceName,Place_addr,City,Region,Type&maxLocations=15"
        )

        urls = [photon_url, nom_url, arc_url]
        if getattr(settings, "GOOGLE_MAPS_API_KEY", ""):
            urls.append(
                f"https://maps.googleapis.com/maps/api/place/textsearch/json?query={q_enc}&region=in&key={requests.utils.quote(settings.GOOGLE_MAPS_API_KEY)}"
            )

        with ThreadPoolExecutor(max_workers=4) as ex:
            res_list = list(ex.map(_get_json, urls))

        photon_res = res_list[0]
        nom_res = res_list[1]
        arc_res = res_list[2]
        google_res = res_list[3] if len(res_list) > 3 else None

        if isinstance(photon_res, dict):
            for f in photon_res.get("features") or []:
                c = (f.get("geometry") or {}).get("coordinates") or []
                p = f.get("properties") or {}
                cc = (p.get("countrycode") or "").upper()
                # Filter Photon to India when countrycode is present so unrelated foreign places don't pollute results
                if cc and cc != "IN":
                    continue
                if len(c) >= 2:
                    lbl = ", ".join(dict.fromkeys([
                        x for x in [
                            p.get("name"),
                            p.get("street"),
                            p.get("suburb") or p.get("village") or p.get("locality"),
                            p.get("city") or p.get("county"),
                            p.get("state"),
                            p.get("postcode"),
                        ] if x
                    ]))
                    add_cand(f"ph-{p.get('osm_id', c[1])}", lbl, c[1], c[0], p.get("osm_value"), p.get("osm_key") == "boundary")

        if isinstance(nom_res, list):
            for n in nom_res:
                add_cand(f"nom-{n.get('place_id')}", n.get("display_name"), n.get("lat"), n.get("lon"), n.get("type"), n.get("class") == "boundary")

        if isinstance(arc_res, dict):
            for c in arc_res.get("candidates") or []:
                loc = c.get("location") or {}
                attr = c.get("attributes") or {}
                if loc.get("y") is None or loc.get("x") is None or (c.get("score") is not None and c["score"] < 55):
                    continue
                lbl = attr.get("Place_addr") or c.get("address") or ""
                if attr.get("PlaceName") and lbl and attr["PlaceName"].lower() not in lbl.lower():
                    lbl = f"{attr['PlaceName']}, {lbl}"
                add_cand(
                    f"arc-{loc['y']:.4f}-{loc['x']:.4f}",
                    lbl,
                    loc["y"],
                    loc["x"],
                    attr.get("Type"),
                    attr.get("Type") in ("City", "State", "Region"),
                )

        if isinstance(google_res, dict):
            for g in google_res.get("results") or []:
                loc = (g.get("geometry") or {}).get("location") or {}
                if loc.get("lat") is not None and loc.get("lng") is not None:
                    lbl = ", ".join([x for x in [g.get("name"), g.get("formatted_address")] if x])
                    add_cand(f"g-{g.get('place_id', loc['lat'])}", lbl, loc["lat"], loc["lng"], boost=12.0)

    candidates.sort(key=lambda x: x["_score"], reverse=True)
    out = [{k: v for k, v in item.items() if k != "_score"} for item in candidates[:18]]
    _CACHE[key] = (time.time(), out)
    return out
