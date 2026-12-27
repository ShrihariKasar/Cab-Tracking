import uuid
from datetime import datetime, timezone
from django.core.management.base import BaseCommand
from django.db import connection
from core.db import execute, fetch_one
from core.infra import hash_password


CORE_DRIVERS = [
    ("Rajesh Kumar", "+15550000002", "rajesh.kumar@fleetpulse.in", "Kothrud Depot, Pune", "Hinjewadi Phase 2, Pune", "KA-01-AB-1234", "Toyota Innova Crysta", "White", "SUV", 6),
    ("Vikram Deshmukh", "+918605662671", "vikram.deshmukh@fleetpulse.in", "Katraj Chowk, Pune", "Kharadi EON IT Park, Pune", "MH-12-DR-1002", "Maruti Dzire", "Silver", "Sedan", 4),
    ("Suresh Kulkarni", "+918605662672", "suresh.kulkarni@fleetpulse.in", "Pimpri Chowk, Pune", "Magarpatta City, Pune", "MH-12-DR-1003", "Honda Amaze", "Grey", "Sedan", 4),
    ("Amol Jadhav", "1234567890", "amol.jadhav@fleetpulse.in", "Sinhagad Road, Pune", "Baner Balewadi High Street, Pune", "MH-12-1234", "Tata Tiago", "White", "Hatchback", 4),
]

PUNE_DRIVERS = [
    ("Nitin Sawant", "+919822100101", "nitin.sawant@fleetpulse.in", "Undri Chowk, Pune", "Viman Nagar Phoenix, Pune", "MH-12-PQ-4101", "Maruti Dzire", "White", "Sedan", 4),
    ("Mahesh Pawar", "+919822100102", "mahesh.pawar@fleetpulse.in", "Karve Nagar, Pune", "Hinjewadi Phase 1, Pune", "MH-12-PQ-4102", "Toyota Innova Crysta", "Silver", "SUV", 6),
    ("Ganesh Bhosale", "+919822100103", "ganesh.bhosale@fleetpulse.in", "Hadapsar Gadital, Pune", "Kharadi EON IT Park, Pune", "MH-12-PQ-4103", "Tata Tiago", "Grey", "Hatchback", 4),
    ("Prakash Shinde", "+919822100104", "prakash.shinde@fleetpulse.in", "Aundh Parihar Chowk, Pune", "Magarpatta City, Pune", "MH-14-AB-5204", "Kia Carens", "Blue", "7 Seater", 6),
    ("Santosh More", "+919822100105", "santosh.more@fleetpulse.in", "Nigdi Pradhikaran, Pune", "Hinjewadi Phase 2, Pune", "MH-14-AB-5205", "Force Traveller Bus", "White", "Bus", 20),
    ("Deepak Chavan", "+919822100106", "deepak.chavan@fleetpulse.in", "Kondhwa Khurd, Pune", "Camp MG Road, Pune", "MH-12-PQ-4106", "Honda City", "Black", "Sedan", 4),
    ("Sachin Salunkhe", "+919822100107", "sachin.salunkhe@fleetpulse.in", "Pashan Sus Road, Pune", "Baner Balewadi High Street, Pune", "MH-12-PQ-4107", "Mahindra XUV700", "White", "SUV", 6),
    ("Ramesh Mane", "+919822100108", "ramesh.mane@fleetpulse.in", "Kalyani Nagar, Pune", "Viman Nagar Phoenix, Pune", "MH-12-PQ-4108", "Hyundai i20", "Red", "Hatchback", 4),
    ("Ajay Thorat", "+919822100109", "ajay.thorat@fleetpulse.in", "Bhosari MIDC, Pune", "Shivajinagar, Pune", "MH-14-AB-5209", "Maruti Ertiga", "Silver", "7 Seater", 6),
    ("Kiran Gokhale", "+919822100110", "kiran.gokhale@fleetpulse.in", "Bibwewadi, Pune", "Kharadi EON IT Park, Pune", "MH-12-PQ-4110", "Tata Tigor EV", "White", "Sedan", 4),
]

CORE_USERS = [
    ("Aarav Sharma", "+15550000003", "aarav.sharma@fleetpulse.in", "Male", "Vanaz Corner, Kothrud, Pune", "Hinjewadi Phase 2, Pune", "08:30", "18:00", "SUV"),
    ("Pranav Patil", "+155500000011", "pranav.patil@fleetpulse.in", "Male", "Chandni Chowk, Bavdhan, Pune", "Hinjewadi Phase 2, Pune", "08:30", "18:00", "SUV"),
    ("Sneha Joshi", "+15550000004", "sneha.joshi@fleetpulse.in", "Female", "Wakad Bridge, Pune", "Hinjewadi Phase 2, Pune", "08:45", "19:30", "SUV"),
    ("Ranjit Shinde", "84599919404", "ranjit.shinde@fleetpulse.in", "Male", "Katraj Chowk, Pune", "Kharadi EON IT Park, Pune", "09:00", "18:30", "Sedan"),
    ("Pooja Kulkarni", "9881440947", "pooja.kulkarni@fleetpulse.in", "Female", "Swargate Bus Stand, Pune", "Kharadi EON IT Park, Pune", "09:00", "20:00", "Sedan"),
]

PUNE_USERS = [
    ("Rohan Kulkarni", "+919823000001", "Male", "Vanaz Corner, Kothrud, Pune", "Hinjewadi Phase 2, Pune", "08:30", "18:00", "SUV"),
    ("Ananya Deshpande", "+919823000002", "Female", "Chandni Chowk, Bavdhan, Pune", "Hinjewadi Phase 2, Pune", "08:30", "18:30", "SUV"),
    ("Siddharth Gokhale", "+919823000003", "Male", "Wakad Bridge, Pune", "Hinjewadi Phase 2, Pune", "08:45", "19:30", "SUV"),
    ("Meera Patwardhan", "+919823000004", "Female", "Hinjewadi Phase 1 Chowk, Pune", "Hinjewadi Phase 2, Pune", "08:50", "18:00", "Bus"),
    ("Aditya Chitale", "+919823000005", "Male", "Vanaz Corner, Kothrud, Pune", "Hinjewadi Phase 2, Pune", "08:30", "20:00", "Bus"),
    ("Neha Kulkarni", "+919823000006", "Female", "Chandni Chowk, Bavdhan, Pune", "Hinjewadi Phase 2, Pune", "08:35", "18:00", "Sedan"),
    ("Omkar Phadke", "+919823000007", "Male", "Katraj Chowk, Pune", "Kharadi EON IT Park, Pune", "09:00", "18:30", "Sedan"),
    ("Priya Sathe", "+919823000008", "Female", "Swargate Bus Stand, Pune", "Kharadi EON IT Park, Pune", "09:05", "19:45", "Sedan"),
    ("Kunal Bhave", "+919823000009", "Male", "Hadapsar Gadital, Pune", "Kharadi EON IT Park, Pune", "09:15", "18:30", "Hatchback"),
    ("Tanvi Apte", "+919823000010", "Female", "Magarpatta City Main Gate, Pune", "Kharadi EON IT Park, Pune", "09:20", "20:15", "Hatchback"),
    ("Harshad Marathe", "+919823000011", "Male", "Katraj Chowk, Pune", "Kharadi EON IT Park, Pune", "09:00", "18:30", "SUV"),
    ("Divya Karandikar", "+919823000012", "Female", "Hadapsar Gadital, Pune", "Kharadi EON IT Park, Pune", "09:15", "18:30", "SUV"),
    ("Tejaswini Oak", "+919823000013", "Female", "Pimpri Chowk, Pune", "Magarpatta City, Pune", "08:45", "18:15", "7 Seater"),
    ("Nikhil Ranade", "+919823000014", "Male", "Nashik Phata, Kasarwadi, Pune", "Magarpatta City, Pune", "08:55", "19:30", "7 Seater"),
    ("Shruti Bapat", "+919823000015", "Female", "Vishrantwadi Chowk, Pune", "Magarpatta City, Pune", "09:05", "18:15", "7 Seater"),
    ("Varun Kelkar", "+919823000016", "Male", "Kalyani Nagar, Pune", "Magarpatta City, Pune", "09:15", "20:00", "7 Seater"),
    ("Aditi Lele", "+919823000017", "Female", "Pimpri Chowk, Pune", "Magarpatta City, Pune", "08:45", "18:15", "Sedan"),
    ("Prathamesh Limaye", "+919823000018", "Male", "Vishrantwadi Chowk, Pune", "Magarpatta City, Pune", "09:05", "18:15", "Sedan"),
    ("Gauri Godbole", "+919823000019", "Female", "Sinhagad Road, Vadgaon Budruk, Pune", "Baner Balewadi High Street, Pune", "09:00", "18:30", "SUV"),
    ("Saurabh Abhyankar", "+919823000020", "Male", "Deccan Gymkhana, Pune", "Baner Balewadi High Street, Pune", "09:10", "19:45", "SUV"),
    ("Rutuja Pendse", "+919823000021", "Female", "Shivajinagar Station, Pune", "Baner Balewadi High Street, Pune", "09:15", "18:30", "SUV"),
    ("Yashwant Tambe", "+919823000022", "Male", "University Circle, Pune", "Baner Balewadi High Street, Pune", "09:25", "20:30", "Sedan"),
    ("Pallavi Datar", "+919823000023", "Female", "Deccan Gymkhana, Pune", "Baner Balewadi High Street, Pune", "09:10", "18:30", "Sedan"),
    ("Chinmay Dixit", "+919823000024", "Male", "University Circle, Pune", "Baner Balewadi High Street, Pune", "09:25", "18:30", "Hatchback"),
    ("Kalyani Paranjape", "+919823000025", "Female", "Undri Chowk, Pune", "Viman Nagar Phoenix, Pune", "09:15", "18:45", "Sedan"),
    ("Manish Sabnis", "+919823000026", "Male", "NIBM Road, Kondhwa, Pune", "Viman Nagar Phoenix, Pune", "09:20", "19:50", "Sedan"),
    ("Revati Jog", "+919823000027", "Female", "Camp MG Road, Pune", "Viman Nagar Phoenix, Pune", "09:30", "18:45", "Hatchback"),
    ("Akash Sane", "+919823000028", "Male", "Koregaon Park Lane 7, Pune", "Viman Nagar Phoenix, Pune", "09:40", "20:10", "Hatchback"),
    ("Swati Modak", "+919823000029", "Female", "Undri Chowk, Pune", "Viman Nagar Phoenix, Pune", "09:15", "18:45", "7 Seater"),
    ("Mayur Damle", "+919823000030", "Male", "Camp MG Road, Pune", "Viman Nagar Phoenix, Pune", "09:30", "18:45", "7 Seater"),
]


class Command(BaseCommand):
    help = "Seed Admin, Master Admin, 14 Drivers, and 35 Users (idempotent, SQLite & PostgreSQL)"

    def handle(self, *args, **options):
        is_sqlite = connection.vendor == "sqlite"
        bool_true = 1 if is_sqlite else True
        now_iso = datetime.now(timezone.utc).isoformat()

        admin_hash = hash_password("Admin@1234")
        master_hash = hash_password("Master@1234")
        common_hash = hash_password("Fleet@1234")

        # 1. Admins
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

        # 2. Drivers (4 core + 10 Pune = 14) with Fleet@1234
        for idx, (name, mob, email, home, office, reg, model, colour, ctype, seats) in enumerate(
            CORE_DRIVERS + PUNE_DRIVERS, start=1
        ):
            existing = fetch_one("SELECT id::text AS id FROM drivers WHERE mobile_number = %s", [mob])
            did = existing["id"] if existing else str(uuid.uuid4())
            execute(
                """
                INSERT INTO drivers (id, mobile_number, full_name, email, password_hash, home_address, office_address,
                                     account_status, availability_status, consent_status, kyc_status, license_number, rc_number)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'ACTIVE', 'AVAILABLE', 'GRANTED', 'VERIFIED', %s, %s)
                ON CONFLICT (mobile_number) DO UPDATE
                SET full_name = EXCLUDED.full_name,
                    email = EXCLUDED.email,
                    password_hash = EXCLUDED.password_hash,
                    home_address = EXCLUDED.home_address,
                    office_address = EXCLUDED.office_address,
                    account_status = 'ACTIVE',
                    consent_status = 'GRANTED',
                    kyc_status = 'VERIFIED'
                """,
                [did, mob, name, email, common_hash, home, office, f"MH12-2016-{100000 + idx}", reg],
            )
            drv_row = fetch_one("SELECT id::text AS id FROM drivers WHERE mobile_number = %s", [mob])
            if drv_row:
                driver_id = drv_row["id"]
                if not fetch_one("SELECT id::text AS id FROM vehicles WHERE driver_id = %s OR registration_number = %s", [driver_id, reg]):
                    execute(
                        """
                        INSERT INTO vehicles (id, driver_id, registration_number, model, colour, car_type, total_seats, occupied_seats)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, '[]'::jsonb)
                        ON CONFLICT (registration_number) DO NOTHING
                        """,
                        [str(uuid.uuid4()), driver_id, reg, model, colour, ctype, seats],
                    )
                if not fetch_one("SELECT id FROM fleet_vehicles WHERE registration_number = %s", [reg]):
                    try:
                        execute(
                            """
                            INSERT INTO fleet_vehicles (id, registration_number, model, colour, car_type, total_seats, occupied_seats, assigned_driver_id, created_at)
                            VALUES (%s, %s, %s, %s, %s, %s, '[]', %s, %s)
                            ON CONFLICT (registration_number) DO NOTHING
                            """,
                            [str(uuid.uuid4()), reg, model, colour, ctype, seats, driver_id, now_iso],
                        )
                    except Exception:
                        pass

        # 3. Customers (5 core + 30 Pune = 35) with Fleet@1234
        all_users = [
            *CORE_USERS,
            *[
                (uname, mob, f"{uname.lower().replace(' ', '.')}@fleetpulse.in", gender, pick, drop, pt, dt, ctype)
                for (uname, mob, gender, pick, drop, pt, dt, ctype) in PUNE_USERS
            ],
        ]
        for name, mob, email, gender, pick, drop, pt, dt, ctype in all_users:
            execute(
                """
                INSERT INTO customers (id, mobile_number, full_name, email, gender, password_hash, date_of_birth, age_years,
                                       consent_status, home_address, office_address, preferred_pickup, preferred_drop,
                                       preferred_car_type, preferred_time, preferred_drop_time, sos_number, sos_message)
                VALUES (%s, %s, %s, %s, %s, %s, '1995-08-18', 31, 'GRANTED', %s, %s, %s, %s, %s, %s, %s, '+919822000999', 'SOS! I need immediate help.')
                ON CONFLICT (mobile_number) DO UPDATE
                SET full_name = EXCLUDED.full_name,
                    email = EXCLUDED.email,
                    gender = EXCLUDED.gender,
                    password_hash = EXCLUDED.password_hash,
                    home_address = EXCLUDED.home_address,
                    office_address = EXCLUDED.office_address,
                    preferred_pickup = EXCLUDED.preferred_pickup,
                    preferred_drop = EXCLUDED.preferred_drop,
                    preferred_car_type = EXCLUDED.preferred_car_type,
                    preferred_time = EXCLUDED.preferred_time,
                    preferred_drop_time = EXCLUDED.preferred_drop_time
                """,
                [str(uuid.uuid4()), mob, name, email, gender, common_hash, pick, drop, pick, drop, ctype, pt, dt],
            )

        self.stdout.write(self.style.SUCCESS("Seeded Admin, Master Admin, 14 Drivers, and 35 Users (Fleet@1234)."))
