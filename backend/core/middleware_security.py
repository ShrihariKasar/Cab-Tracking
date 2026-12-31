class SecurityHeadersMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        response["X-Frame-Options"] = "DENY"
        response["X-Content-Type-Options"] = "nosniff"
        response["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response["Permissions-Policy"] = "camera=(), microphone=(self), payment=(), geolocation=(self)"
        response["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline' https://unpkg.com; "
            "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com; "
            "font-src 'self' data: https://fonts.gstatic.com; "
            "worker-src 'self' blob:; "
            "child-src 'self' blob:; "
            "img-src 'self' data: blob:; "
            "media-src 'self' blob: mediastream:; "
            "connect-src 'self' wss: ws: https://unpkg.com https://api.olamaps.io https://router.project-osrm.org; "
            "frame-ancestors 'none'"
        )
        is_tile_cache = request.path.startswith("/api/places/ola-proxy/") or request.path == "/api/places/ola-style.json"
        if request.path.startswith("/api") and not is_tile_cache:
            response["Cache-Control"] = "private, no-store, max-age=0"
            response["Pragma"] = "no-cache"
            response["X-Robots-Tag"] = "noindex, nofollow"
        return response
