import uuid
from datetime import datetime, timezone
from django.core.management.base import BaseCommand
from django.db import connection
from core.db import execute, fetch_one
from core.infra import hash_password


NON_ADMIN_TABLES = [
    "ride_requests",
    "ride_bookings",
    "seat_switch_requests",
    "ride_stops",
    "ride_location_history",
    "driver_locations",
    "rides",
    "fixed_route_members",
    "fixed_route_stops",
    "fixed_routes",
    "scheduled_rides",
    "reschedule_requests",
    "notifications",
    "complaints",
    "sos_alerts",
    "fleet_vehicles",
    "vehicles",
    "customers",
    "drivers",
    "consent_records",
    "privacy_preferences",
    "admin_audit_logs",
]


class Command(BaseCommand):
    help = "Ensure clean database with only Admin & Master Admin login accounts (idempotent, SQLite & PostgreSQL)"

    def handle(self, *args, **options):
        is_sqlite = connection.vendor == "sqlite"
        bool_true = 1 if is_sqlite else True
        now_iso = datetime.now(timezone.utc).isoformat()

        # One-time clean slate cleanup so existing databases (local SQLite & Render Postgres)
        # remove all demo drivers/users/rides once, while preserving future real data created by Admin.
        execute(
            """
            CREATE TABLE IF NOT EXISTS app_bootstrap_flags (
                flag_key TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
            )
            """
        )
        if not fetch_one("SELECT flag_key FROM app_bootstrap_flags WHERE flag_key = %s", ["clean_admin_only_v1"]):
            for tbl in NON_ADMIN_TABLES:
                try:
                    execute(f"DELETE FROM {tbl}")
                except Exception:
                    pass
            execute(
                "INSERT INTO app_bootstrap_flags (flag_key, applied_at) VALUES (%s, %s)",
                ["clean_admin_only_v1", now_iso],
            )

        admin_hash = hash_password("Admin@1234")
        master_hash = hash_password("Master@1234")

        execute(
            """
            INSERT INTO admins (id, mobile_number, full_name, password_hash, is_active, admin_role, company_name)
            VALUES (%s, '+15550000001', 'Fleet Operations Admin', %s, %s, 'ADMIN', 'FleetPulse')
            ON CONFLICT (mobile_number) DO UPDATE
            SET full_name = EXCLUDED.full_name,
                password_hash = EXCLUDED.password_hash,
                is_active = EXCLUDED.is_active,
                admin_role = 'ADMIN',
                company_name = 'FleetPulse'
            """,
            [str(uuid.uuid4()), admin_hash, bool_true],
        )
        execute(
            """
            INSERT INTO admins (id, mobile_number, full_name, password_hash, is_active, admin_role, company_name)
            VALUES (%s, '+15550000002', 'Apex Operations Admin', %s, %s, 'ADMIN', 'Apex Mobility')
            ON CONFLICT (mobile_number) DO UPDATE
            SET full_name = EXCLUDED.full_name,
                password_hash = EXCLUDED.password_hash,
                is_active = EXCLUDED.is_active,
                admin_role = 'ADMIN',
                company_name = 'Apex Mobility'
            """,
            [str(uuid.uuid4()), admin_hash, bool_true],
        )
        execute(
            """
            INSERT INTO admins (id, mobile_number, full_name, password_hash, is_active, admin_role, company_name)
            VALUES (%s, '+15550000000', 'Master Admin', %s, %s, 'MASTER_ADMIN', 'All Companies')
            ON CONFLICT (mobile_number) DO UPDATE
            SET full_name = EXCLUDED.full_name,
                password_hash = EXCLUDED.password_hash,
                is_active = EXCLUDED.is_active,
                admin_role = 'MASTER_ADMIN',
                company_name = 'All Companies'
            """,
            [str(uuid.uuid4()), master_hash, bool_true],
        )

        self.stdout.write(self.style.SUCCESS("Seeded clean Admin & Master Admin logins only."))
