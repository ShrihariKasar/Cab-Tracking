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
            "style-src 'self' 'unsafe-inline' https://unpkg.com; "
            "img-src 'self' data: https://server.arcgisonline.com https://*.tile.openstreetmap.org; "
            "media-src 'self' blob: mediastream:; "
            "connect-src 'self' wss: ws: https://unpkg.com https://router.project-osrm.org https://nominatim.openstreetmap.org https://photon.komoot.io https://geocode.arcgis.com; "
            "frame-ancestors 'none'"
        )
        if request.path.startswith("/api"):
            response["Cache-Control"] = "private, no-store, max-age=0"
            response["Pragma"] = "no-cache"
            response["X-Robots-Tag"] = "noindex, nofollow"
        return response
