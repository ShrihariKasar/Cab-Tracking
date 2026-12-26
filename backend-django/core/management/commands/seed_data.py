import bcrypt
from django.core.management.base import BaseCommand
from core.db import execute, fetch_one


class Command(BaseCommand):
    help = "Seed default admin, demo driver, sample customer, and sample ride"

    def handle(self, *args, **options):
        admin_hash = bcrypt.hashpw(b"Admin@1234", bcrypt.gensalt(10)).decode("utf-8")
        drv_hash = bcrypt.hashpw(b"Driver@1234", bcrypt.gensalt(10)).decode("utf-8")
        cust_hash = bcrypt.hashpw(b"Customer@1234", bcrypt.gensalt(10)).decode("utf-8")

        execute(
            """
            INSERT INTO admins (mobile_number, full_name, password_hash)
            VALUES ('+15550000001', 'Fleet Operations Admin', %s)
            ON CONFLICT (mobile_number) DO NOTHING
            """,
            [admin_hash],
        )
        drv = fetch_one(
            """
            INSERT INTO drivers (mobile_number, full_name, password_hash, home_address, office_address, account_status, availability_status, consent_status)
            VALUES ('+15550000002', 'Rajesh Kumar', %s, 'Biroba Chawk, Sanvatsar', 'Kopargaon Stand, Maharashtra', 'ACTIVE', 'AVAILABLE', 'GRANTED')
            ON CONFLICT (mobile_number) DO UPDATE SET full_name = EXCLUDED.full_name
            RETURNING id::text
            """,
            [drv_hash],
        )
        veh = None
        if drv:
            veh = fetch_one(
                """
                INSERT INTO vehicles (driver_id, registration_number, model, colour, car_type, total_seats, occupied_seats)
                VALUES (%s, 'KA-01-AB-1234', 'Toyota Innova Crysta', 'White', 'SUV', 6, '["2A"]'::jsonb)
                ON CONFLICT (driver_id) DO UPDATE SET model = EXCLUDED.model
                RETURNING id::text
                """,
                [drv["id"]],
            )
        cust = fetch_one(
            """
            INSERT INTO customers (mobile_number, full_name, password_hash, date_of_birth, age_years, preferred_pickup, preferred_drop, preferred_car_type, preferred_time)
            VALUES ('+15550000003', 'Aarav Sharma', %s, '1996-04-12', 30, 'Kharadi', 'Hinjewadi', 'SUV', '09:00 AM')
            ON CONFLICT (mobile_number) DO UPDATE SET full_name = EXCLUDED.full_name
            RETURNING id::text
            """,
            [cust_hash],
        )
        if drv and veh and not fetch_one("SELECT id FROM rides LIMIT 1"):
            ride = fetch_one(
                """
                INSERT INTO rides (driver_id, vehicle_id, status, start_time, end_time, start_latitude, start_longitude, pickup_address, destination_address)
                VALUES (%s, %s, 'RIDE_ENDED', NOW(), NOW(), 18.551, 73.941, 'Kharadi, Pune', 'Hinjewadi, Pune')
                RETURNING id::text
                """,
                [drv["id"], veh["id"]],
            )
            if ride and cust:
                execute(
                    """
                    INSERT INTO ride_bookings (ride_id, customer_id, pickup_stop, drop_stop, pickup_stop_order, drop_stop_order, seat_number, status)
                    VALUES (%s, %s, 'Kharadi', 'Hinjewadi', 1, 2, '2A', 'CONFIRMED')
                    ON CONFLICT (ride_id, customer_id) DO NOTHING
                    """,
                    [ride["id"], cust["id"]],
                )
        self.stdout.write(self.style.SUCCESS("Seeded default admin, driver, customer, and sample ride"))
