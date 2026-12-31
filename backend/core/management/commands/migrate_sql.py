from pathlib import Path
from django.core.management.base import BaseCommand
from django.db import connection


EXTRA_TABLES = [
    """
    CREATE TABLE IF NOT EXISTS ride_requests (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        pickup_address TEXT NOT NULL,
        drop_address TEXT NOT NULL,
        pickup_lat DOUBLE PRECISION,
        pickup_lng DOUBLE PRECISION,
        drop_lat DOUBLE PRECISION,
        drop_lng DOUBLE PRECISION,
        request_type TEXT NOT NULL DEFAULT 'NOW',
        scheduled_at TEXT,
        seats_requested INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        attendance_status TEXT DEFAULT 'COMING',
        driver_id TEXT,
        last_driver_id TEXT,
        vehicle_id TEXT,
        assigned_seats TEXT DEFAULT '[]',
        cancelled_by_role TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_role TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'info',
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS complaints (
        id TEXT PRIMARY KEY,
        reporter_id TEXT,
        reporter_role TEXT,
        reporter_name TEXT,
        reporter_mobile TEXT,
        category TEXT,
        subject TEXT,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        admin_note TEXT,
        resolution_notes TEXT,
        created_at TEXT,
        resolved_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS sos_alerts (
        id TEXT PRIMARY KEY,
        token TEXT NOT NULL UNIQUE,
        customer_id TEXT NOT NULL,
        customer_name TEXT,
        ride_id TEXT,
        allowed_phone TEXT NOT NULL,
        sos_message TEXT NOT NULL,
        customer_lat DOUBLE PRECISION,
        customer_lng DOUBLE PRECISION,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS scheduled_rides (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL,
        pickup_address TEXT NOT NULL,
        destination_address TEXT NOT NULL,
        stops_json TEXT DEFAULT '[]',
        scheduled_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'SCHEDULED',
        notes TEXT,
        created_by_role TEXT NOT NULL DEFAULT 'ADMIN',
        created_at TEXT,
        updated_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS fleet_vehicles (
        id TEXT PRIMARY KEY,
        registration_number TEXT NOT NULL UNIQUE,
        model TEXT NOT NULL,
        colour TEXT NOT NULL,
        car_type TEXT NOT NULL DEFAULT 'Sedan',
        total_seats INTEGER NOT NULL DEFAULT 4,
        occupied_seats TEXT DEFAULT '[]',
        assigned_driver_id TEXT,
        created_at TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS reschedule_requests (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        driver_id TEXT,
        booking_id TEXT,
        ride_id TEXT,
        pickup_time TEXT,
        drop_time TEXT,
        effective_date TEXT,
        requested_time TEXT,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        resolved_by TEXT,
        created_at TEXT,
        updated_at TEXT
    )
    """,
]

EXTRA_COLUMNS = [
    ("admins", "admin_role", "TEXT DEFAULT 'ADMIN'"),
    ("admins", "company_name", "TEXT DEFAULT 'FleetPulse'"),
    ("customers", "email", "TEXT"),
    ("customers", "gender", "TEXT"),
    ("customers", "preferred_drop_time", "TEXT"),
    ("customers", "sos_number", "TEXT"),
    ("customers", "sos_message", "TEXT"),
    ("drivers", "email", "TEXT"),
    ("drivers", "license_number", "TEXT"),
    ("drivers", "aadhar_number", "TEXT"),
    ("drivers", "pan_number", "TEXT"),
    ("drivers", "rc_number", "TEXT"),
    ("drivers", "kyc_status", "TEXT DEFAULT 'PENDING'"),
    ("drivers", "kyc_notes", "TEXT"),
    ("drivers", "kyc_doc_url", "TEXT"),
    ("drivers", "kyc_docs_json", "TEXT"),
    ("vehicles", "fuel_type", "TEXT DEFAULT 'Petrol'"),
    ("fleet_vehicles", "fuel_type", "TEXT DEFAULT 'Petrol'"),
    ("ride_requests", "driver_accepted", "INTEGER DEFAULT 0"),
    ("ride_bookings", "payment_method", "TEXT DEFAULT 'UPI'"),
    ("ride_bookings", "fare_amount", "DOUBLE PRECISION DEFAULT 250"),
    ("ride_bookings", "rescheduled_time", "TEXT"),
    ("seat_switch_requests", "target_customer_id", "TEXT"),
    ("complaints", "admin_note", "TEXT"),
    ("complaints", "resolved_at", "TEXT"),
    ("scheduled_rides", "created_by_role", "TEXT DEFAULT 'ADMIN'"),
    ("reschedule_requests", "driver_id", "TEXT"),
    ("reschedule_requests", "pickup_time", "TEXT"),
    ("reschedule_requests", "drop_time", "TEXT"),
    ("reschedule_requests", "effective_date", "TEXT"),
    ("reschedule_requests", "resolved_by", "TEXT"),
    ("ride_requests", "last_driver_id", "TEXT"),
    ("ride_requests", "cancelled_by_role", "TEXT"),
]


class Command(BaseCommand):
    help = "Apply idempotent SQL migrations from core/migrations_sql"

    def handle(self, *args, **options):
        mig_dir = Path(__file__).resolve().parents[2] / "migrations_sql"
        is_sqlite = connection.vendor == "sqlite"

        if is_sqlite:
            schema_sql = (mig_dir / "sqlite_schema.sql").read_text(encoding="utf-8")
            with connection.cursor() as cur:
                for stmt in [s.strip() for s in schema_sql.split(";") if s.strip()]:
                    try:
                        cur.execute(stmt)
                    except Exception:
                        pass
        else:
            files = sorted(f for f in mig_dir.iterdir() if f.suffix == ".sql" and f.name != "sqlite_schema.sql")
            for f in files:
                sql = f.read_text(encoding="utf-8")
                try:
                    with connection.cursor() as cur:
                        cur.execute(sql)
                except Exception as exc:
                    msg = str(exc).lower()
                    if any(k in msg for k in ("already exists", "duplicate", "does not exist")):
                        # Re-run statement-by-statement so non-conflicting statements still apply
                        for stmt in [s.strip() for s in sql.split(";") if s.strip()]:
                            try:
                                with connection.cursor() as cur:
                                    cur.execute(stmt)
                            except Exception:
                                pass
                    else:
                        self.stderr.write(f"Migration warning ({f.name}): {exc}")

        for tbl_sql in EXTRA_TABLES:
            try:
                with connection.cursor() as cur:
                    cur.execute(tbl_sql)
            except Exception as exc:
                self.stderr.write(f"Table ensure warning: {exc}")

        for tbl, col, col_def in EXTRA_COLUMNS:
            try:
                with connection.cursor() as cur:
                    if is_sqlite:
                        cur.execute(f"ALTER TABLE {tbl} ADD COLUMN {col} {col_def}")
                    else:
                        cur.execute(f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS {col} {col_def}")
            except Exception:
                pass

        self.stdout.write(self.style.SUCCESS(f"Migrations applied successfully ({connection.vendor})."))
