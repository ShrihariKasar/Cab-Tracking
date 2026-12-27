import os
import socketio
from django.core.asgi import get_asgi_application
from django.core.management import call_command

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "fleetpulse.settings")
django_app = get_asgi_application()

# Auto-apply idempotent migrations & seed accounts on startup (safe for Render Postgres & SQLite)
if os.getenv("SKIP_AUTO_BOOTSTRAP", "").lower() not in ("1", "true"):
    try:
        call_command("migrate_sql")
    except Exception as exc:
        print(f"[bootstrap] migrate_sql warning: {exc}")
    try:
        call_command("seed_data")
    except Exception as exc:
        print(f"[bootstrap] seed_data warning: {exc}")

from core.socket_gateway import sio  # noqa: E402

application = socketio.ASGIApp(sio, other_asgi_app=django_app)
