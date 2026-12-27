import os
import socketio
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "fleetpulse.settings")
django_app = get_asgi_application()

from core.socket_gateway import sio  # noqa: E402

application = socketio.ASGIApp(sio, other_asgi_app=django_app)
