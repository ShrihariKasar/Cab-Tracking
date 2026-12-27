from django.http import JsonResponse
from .auth import require_auth
from .services.place_search import search_maharashtra_places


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
