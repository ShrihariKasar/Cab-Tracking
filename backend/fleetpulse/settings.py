import os
from pathlib import Path
from urllib.parse import urlparse
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

SECRET_KEY = os.getenv("JWT_ACCESS_SECRET", "dev-only-jwt-secret-change-in-production")
DEBUG = os.getenv("NODE_ENV", "development") != "production"
ALLOWED_HOSTS = ["*"]

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.staticfiles",
    "corsheaders",
    "core",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "core.middleware.FleetPulseMiddleware",
    "core.middleware_security.SecurityHeadersMiddleware",
]

ROOT_URLCONF = "fleetpulse.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": []},
    }
]
WSGI_APPLICATION = "fleetpulse.wsgi.application"
ASGI_APPLICATION = "fleetpulse.asgi.application"

DATABASE_URL = os.getenv("DATABASE_URL", "")
_parsed = urlparse(DATABASE_URL) if DATABASE_URL else None

if _parsed and _parsed.scheme.startswith("postgres") and _parsed.hostname and _parsed.hostname != ".":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": _parsed.path.lstrip("/") or "cab_tracking",
            "USER": _parsed.username or "cab_admin",
            "PASSWORD": _parsed.password or "",
            "HOST": _parsed.hostname,
            "PORT": str(_parsed.port or 5432),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

CORS_ALLOW_ALL_ORIGINS = os.getenv("CORS_ORIGINS", "*") == "*"
if not CORS_ALLOW_ALL_ORIGINS:
    CORS_ALLOWED_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

JWT_SECRET = SECRET_KEY
JWT_EXPIRES_IN = os.getenv("JWT_EXPIRES_IN", "7d")
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "https://fleetpulse-backend-w864.onrender.com")
COMPANY_NAME = os.getenv("COMPANY_NAME", "FleetPulse Operations Inc.")
COMPANY_POSTAL_ADDRESS = os.getenv(
    "COMPANY_POSTAL_ADDRESS", "548 Market St, PMB 00000, San Francisco, CA 94104, USA"
)

# Secure Cookie & Security Headers (#19)
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
MARKETING_FROM_EMAIL = os.getenv("MARKETING_FROM_EMAIL", "updates@fleetpulse.example.com")
UNSUBSCRIBE_SECRET = os.getenv("UNSUBSCRIBE_SECRET", JWT_SECRET)
GOOGLE_MAPS_API_KEY = os.getenv("GOOGLE_MAPS_API_KEY", "")
OLA_MAPS_API_KEY = os.getenv("OLA_MAPS_API_KEY", "").strip()

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
STATIC_URL = "/static/"
