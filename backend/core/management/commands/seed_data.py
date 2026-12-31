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
    help = "Reset database cleanly with Admin logins + 2 Drivers & 2 Users (password 123456), idempotent on SQLite & PostgreSQL"

    def handle(self, *args, **options):
        is_sqlite = connection.vendor == "sqlite"
        bool_true = 1 if is_sqlite else True
        now_iso = datetime.now(timezone.utc).isoformat()

        execute(
            """
            CREATE TABLE IF NOT EXISTS app_bootstrap_flags (
                flag_key TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
            )
            """
        )

        # One-time clean reset: remove all current non-admin data and seed 2 drivers + 2 users (password: 123456)
        if not fetch_one("SELECT flag_key FROM app_bootstrap_flags WHERE flag_key = %s", ["reset_demo_2d_2u_v1"]):
            for tbl in NON_ADMIN_TABLES:
                try:
                    execute(f"DELETE FROM {tbl}")
                except Exception:
                    pass

            demo_hash = hash_password("123456")

            demo_drivers = [
                {
                    "id": str(uuid.uuid4()),
                    "mobile": "9876543210",
                    "name": "Rajesh Patil",
                    "email": "rajesh.patil@fleetpulse.in",
                    "dob": "1990-05-14",
                    "home": "Kharadi, Pune, Maharashtra",
                    "office": "Hinjawadi Phase 1, Pune, Maharashtra",
                    "license": "MH12-20160045123",
                    "reg": "MH-12-FP-1001",
                    "model": "Maruti Dzire",
                    "colour": "White",
                    "car_type": "Sedan",
                    "seats": 4,
                },
                {
                    "id": str(uuid.uuid4()),
                    "mobile": "9876543211",
                    "name": "Suresh Jadhav",
                    "email": "suresh.jadhav@fleetpulse.in",
                    "dob": "1988-11-22",
                    "home": "Wakad, Pune, Maharashtra",
                    "office": "Magarpatta Cybercity, Pune, Maharashtra",
                    "license": "MH12-20140098765",
                    "reg": "MH-12-FP-1002",
                    "model": "Toyota Innova Crysta",
                    "colour": "Silver",
                    "car_type": "SUV",
                    "seats": 6,
                },
            ]

            for drv in demo_drivers:
                execute(
                    """
                    INSERT INTO drivers (
                        id, mobile_number, full_name, email, password_hash, date_of_birth,
                        home_address, office_address, license_number, kyc_status,
                        account_status, availability_status, consent_status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'VERIFIED', 'ACTIVE', 'AVAILABLE', 'GRANTED')
                    """,
                    [
                        drv["id"],
                        drv["mobile"],
                        drv["name"],
                        drv["email"],
                        demo_hash,
                        drv["dob"],
                        drv["home"],
                        drv["office"],
                        drv["license"],
                    ],
                )
                veh_id = str(uuid.uuid4())
                execute(
                    """
                    INSERT INTO vehicles (id, driver_id, registration_number, model, colour, car_type, total_seats, occupied_seats)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, '[]'::jsonb)
                    """,
                    [veh_id, drv["id"], drv["reg"], drv["model"], drv["colour"], drv["car_type"], drv["seats"]],
                )
                execute(
                    """
                    INSERT INTO fleet_vehicles (id, registration_number, model, colour, car_type, total_seats, occupied_seats, assigned_driver_id, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, '[]', %s, %s)
                    """,
                    [str(uuid.uuid4()), drv["reg"], drv["model"], drv["colour"], drv["car_type"], drv["seats"], drv["id"], now_iso],
                )

            demo_users = [
                {
                    "id": str(uuid.uuid4()),
                    "mobile": "9123456780",
                    "name": "Aarav Deshmukh",
                    "email": "aarav.deshmukh@fleetpulse.in",
                    "dob": "1996-03-18",
                    "age": 30,
                    "gender": "Male",
                    "pickup": "Kharadi, Pune, Maharashtra",
                    "drop": "Hinjawadi Phase 1, Pune, Maharashtra",
                    "pickup_time": "09:00",
                    "drop_time": "18:30",
                    "car_type": "Sedan",
                },
                {
                    "id": str(uuid.uuid4()),
                    "mobile": "9123456781",
                    "name": "Priya Kulkarni",
                    "email": "priya.kulkarni@fleetpulse.in",
                    "dob": "1998-08-09",
                    "age": 28,
                    "gender": "Female",
                    "pickup": "Baner, Pune, Maharashtra",
                    "drop": "Magarpatta Cybercity, Pune, Maharashtra",
                    "pickup_time": "09:30",
                    "drop_time": "19:00",
                    "car_type": "SUV",
                },
            ]

            for usr in demo_users:
                execute(
                    """
                    INSERT INTO customers (
                        id, mobile_number, full_name, email, password_hash, date_of_birth, age_years,
                        gender, home_address, office_address, preferred_pickup, preferred_drop,
                        preferred_time, preferred_drop_time, preferred_car_type
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        usr["id"],
                        usr["mobile"],
                        usr["name"],
                        usr["email"],
                        demo_hash,
                        usr["dob"],
                        usr["age"],
                        usr["gender"],
                        usr["pickup"],
                        usr["drop"],
                        usr["pickup"],
                        usr["drop"],
                        usr["pickup_time"],
                        usr["drop_time"],
                        usr["car_type"],
                    ],
                )

            execute(
                "INSERT INTO app_bootstrap_flags (flag_key, applied_at) VALUES (%s, %s)",
                ["reset_demo_2d_2u_v1", now_iso],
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

        self.stdout.write(self.style.SUCCESS("Seeded Admin/Master Admin logins + 2 Drivers & 2 Users (password: 123456)."))
