import gzip
import secrets
import threading
import time
from collections import defaultdict, deque
from django.http import HttpResponse, JsonResponse
from .infra import cache_get, cache_set, record_request_metric

try:
    import brotli
except Exception:
    brotli = None

_RATE_LOCK = threading.Lock()
_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


class FleetPulseMiddleware:
    """
    Production middleware providing:
    - Distributed Trace IDs (X-Trace-Id / OpenTelemetry traceparent)
    - Sliding-window API Rate Limiting
    - Idempotency-Key deduplication on POST requests
    - Brotli (and gzip fallback) response compression
    - Structured JSON request logging & p95 latency metrics
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        t0 = time.perf_counter()
        trace_id = (
            request.headers.get("X-Trace-Id")
            or request.headers.get("traceparent")
            or secrets.token_hex(16)
        )
        request.trace_id = trace_id

        path = request.path or "/"
        is_api = path.startswith("/api/")

        # 1. API Rate Limiting (#18)
        if is_api:
            ip = (
                request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip()
                or request.META.get("REMOTE_ADDR", "127.0.0.1")
            )
            is_login = path.startswith("/api/auth/login")
            limit = 30 if is_login else 240
            bucket_key = f"{ip}:{'login' if is_login else 'api'}"
            now = time.time()
            with _RATE_LOCK:
                dq = _RATE_BUCKETS[bucket_key]
                while dq and now - dq[0] > 60.0:
                    dq.popleft()
                if len(dq) >= limit:
                    resp = JsonResponse(
                        {"success": False, "message": "Rate limit exceeded. Please retry shortly."},
                        status=429,
                    )
                    resp["Retry-After"] = "60"
                    resp["X-Trace-Id"] = trace_id
                    return resp
                dq.append(now)

        # 2. Idempotency-Key deduplication (#25)
        idem_key = request.headers.get("Idempotency-Key", "").strip()
        if is_api and request.method == "POST" and idem_key:
            cached = cache_get(f"idem:{path}:{idem_key}")
            if cached:
                resp = HttpResponse(
                    cached["body"],
                    status=cached["status"],
                    content_type=cached.get("content_type", "application/json"),
                )
                resp["X-Idempotent-Replay"] = "true"
                resp["X-Trace-Id"] = trace_id
                return resp

        response = self.get_response(request)

        if is_api and request.method == "POST" and idem_key and 200 <= response.status_code < 300:
            try:
                cache_set(
                    f"idem:{path}:{idem_key}",
                    {
                        "status": response.status_code,
                        "content_type": response.get("Content-Type", "application/json"),
                        "body": response.content.decode("utf-8", errors="ignore"),
                    },
                    ttl_seconds=300,
                )
            except Exception:
                pass

        # 3. Brotli Compression (#7)
        accept_enc = request.headers.get("Accept-Encoding", "").lower()
        ctype = (response.get("Content-Type") or "").lower()
        compressible = any(t in ctype for t in ("application/json", "text/html", "text/css", "application/javascript"))
        if (
            compressible
            and not response.has_header("Content-Encoding")
            and getattr(response, "content", None)
            and len(response.content) > 512
        ):
            if "br" in accept_enc and brotli is not None:
                response.content = brotli.compress(response.content, quality=4)
                response["Content-Encoding"] = "br"
                response["Content-Length"] = str(len(response.content))
                response["Vary"] = "Accept-Encoding"
            elif "gzip" in accept_enc:
                response.content = gzip.compress(response.content, compresslevel=5)
                response["Content-Encoding"] = "gzip"
                response["Content-Length"] = str(len(response.content))
                response["Vary"] = "Accept-Encoding"

        duration_ms = (time.perf_counter() - t0) * 1000.0
        response["X-Trace-Id"] = trace_id
        response["X-Response-Time-Ms"] = f"{duration_ms:.2f}"
        if is_api:
            record_request_metric(trace_id, request.method, path, response.status_code, duration_ms)
        return response
