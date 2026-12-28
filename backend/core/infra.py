import json
import logging
import os
import shutil
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import bcrypt
from django.conf import settings

try:
    from argon2 import PasswordHasher, Type as ArgonType
    _ARGON2 = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2, type=ArgonType.ID)
except Exception:
    _ARGON2 = None

try:
    import redis as redis_lib
except Exception:
    redis_lib = None

logger = logging.getLogger("fleetpulse.api")
if not logger.handlers:
    _h = logging.StreamHandler()
    _h.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_h)
    logger.setLevel(logging.INFO)

# ---------------------------------------------------------------------------
# 1. Argon2id Password Hashing (#14) with bcrypt fallback & backwards-compatibility
# ---------------------------------------------------------------------------


def hash_password(plain: str) -> str:
    if _ARGON2 is not None:
        return _ARGON2.hash(plain)
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain: str, stored_hash: str) -> bool:
    if not stored_hash:
        return False
    if stored_hash.startswith("$argon2"):
        if _ARGON2 is None:
            return False
        try:
            return _ARGON2.verify(stored_hash, plain)
        except Exception:
            return False
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), stored_hash.encode("utf-8"))
    except Exception:
        return False


# ---------------------------------------------------------------------------
# 2. Redis Caching (#1) with Thread-Safe In-Memory TTL Fallback
# ---------------------------------------------------------------------------
_MEM_CACHE: dict[str, tuple[float, str]] = {}
_CACHE_LOCK = threading.Lock()
_REDIS_CLIENT = None
_REDIS_CHECKED = False


def _get_redis():
    global _REDIS_CLIENT, _REDIS_CHECKED
    if _REDIS_CHECKED:
        return _REDIS_CLIENT
    _REDIS_CHECKED = True
    url = os.getenv("REDIS_URL", "").strip()
    if url and redis_lib is not None:
        try:
            client = redis_lib.Redis.from_url(url, socket_connect_timeout=1.0, socket_timeout=1.0, decode_responses=True)
            client.ping()
            _REDIS_CLIENT = client
        except Exception:
            _REDIS_CLIENT = None
    return _REDIS_CLIENT


def cache_backend_name() -> str:
    return "redis" if _get_redis() is not None else "memory-fallback"


def cache_get(key: str):
    rc = _get_redis()
    if rc is not None:
        try:
            raw = rc.get(key)
            return json.loads(raw) if raw is not None else None
        except Exception:
            pass
    with _CACHE_LOCK:
        entry = _MEM_CACHE.get(key)
        if not entry:
            return None
        exp, raw = entry
        if time.time() > exp:
            _MEM_CACHE.pop(key, None)
            return None
        return json.loads(raw)


def cache_set(key: str, value, ttl_seconds: int = 30):
    raw = json.dumps(value, default=str)
    rc = _get_redis()
    if rc is not None:
        try:
            rc.setex(key, ttl_seconds, raw)
            return
        except Exception:
            pass
    with _CACHE_LOCK:
        _MEM_CACHE[key] = (time.time() + ttl_seconds, raw)


def cache_delete_prefix(prefix: str):
    rc = _get_redis()
    if rc is not None:
        try:
            for k in rc.scan_iter(f"{prefix}*"):
                rc.delete(k)
        except Exception:
            pass
    with _CACHE_LOCK:
        for k in [k for k in _MEM_CACHE if k.startswith(prefix)]:
            _MEM_CACHE.pop(k, None)


# ---------------------------------------------------------------------------
# 3. Circuit Breaker (#24) for External Services (Geocoding, OSRM, SMS)
# ---------------------------------------------------------------------------
class CircuitBreaker:
    def __init__(self, name: str, failure_threshold: int = 5, reset_timeout: float = 30.0):
        self.name = name
        self.failure_threshold = failure_threshold
        self.reset_timeout = reset_timeout
        self.failures = 0
        self.opened_at: float | None = None
        self._lock = threading.Lock()

    def allow(self) -> bool:
        with self._lock:
            if self.opened_at is None:
                return True
            if time.time() - self.opened_at >= self.reset_timeout:
                self.opened_at = None
                self.failures = 0
                return True
            return False

    def record_success(self):
        with self._lock:
            self.failures = 0
            self.opened_at = None

    def record_failure(self):
        with self._lock:
            self.failures += 1
            if self.failures >= self.failure_threshold:
                self.opened_at = time.time()

    def state(self) -> dict:
        with self._lock:
            is_open = self.opened_at is not None and (time.time() - self.opened_at < self.reset_timeout)
            return {"name": self.name, "state": "OPEN" if is_open else "CLOSED", "failures": self.failures}


GEOCODE_CB = CircuitBreaker("geocoding", failure_threshold=5, reset_timeout=30.0)


# ---------------------------------------------------------------------------
# 4. Background Job Queue (#21) & Automated Backups (#26)
# ---------------------------------------------------------------------------
_JOB_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="fp-bg")


def enqueue_job(fn, *args, **kwargs):
    return _JOB_POOL.submit(fn, *args, **kwargs)


def backup_database() -> str | None:
    db_path = Path(settings.BASE_DIR) / "db.sqlite3"
    if not db_path.exists():
        return None
    backup_dir = Path(settings.BASE_DIR) / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    dest = backup_dir / f"db-{ts}.sqlite3"
    shutil.copy2(db_path, dest)
    # Retain only the 7 most recent backups
    files = sorted(backup_dir.glob("db-*.sqlite3"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in files[7:]:
        try:
            old.unlink()
        except Exception:
            pass
    return str(dest)


# ---------------------------------------------------------------------------
# 5. Structured Logging (#27), Tracing (#28) & p95 Latency Metrics (#32)
# ---------------------------------------------------------------------------
_METRICS_LOCK = threading.Lock()
_LATENCIES: deque[float] = deque(maxlen=1000)
_TOTAL_REQUESTS = 0
_ERROR_REQUESTS = 0


def record_request_metric(trace_id: str, method: str, path: str, status: int, duration_ms: float):
    global _TOTAL_REQUESTS, _ERROR_REQUESTS
    with _METRICS_LOCK:
        _TOTAL_REQUESTS += 1
        if status >= 500:
            _ERROR_REQUESTS += 1
        _LATENCIES.append(duration_ms)
    logger.info(
        json.dumps({
            "ts": datetime.now(timezone.utc).isoformat(),
            "traceId": trace_id,
            "method": method,
            "path": path,
            "status": status,
            "durationMs": round(duration_ms, 2),
        })
    )


def get_metrics_snapshot() -> dict:
    with _METRICS_LOCK:
        vals = sorted(_LATENCIES)
        n = len(vals)
        p50 = vals[int(0.50 * (n - 1))] if n else 0.0
        p95 = vals[int(0.95 * (n - 1))] if n else 0.0
        p99 = vals[int(0.99 * (n - 1))] if n else 0.0
        return {
            "totalRequests": _TOTAL_REQUESTS,
            "errorRequests": _ERROR_REQUESTS,
            "sampleSize": n,
            "p50Ms": round(p50, 2),
            "p95Ms": round(p95, 2),
            "p99Ms": round(p99, 2),
            "cacheBackend": cache_backend_name(),
            "circuitBreakers": [GEOCODE_CB.state()],
        }
