import json
import uuid
from datetime import datetime, timedelta, timezone
from django.core.management.base import BaseCommand
from django.db import connection
from core.db import execute, fetch_one
from core.infra import hash_password
from core.views_dispatch import ensure_dispatch_table
from core.views_schedules import ensure_schedules_table, ensure_time_slots_table


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def _local_dt(days_offset: int, hour: int, minute: int) -> datetime:
    now_ist = datetime.now(timezone(timedelta(hours=5, minutes=30)))
    return now_ist.replace(hour=hour, minute=minute, second=0, microsecond=0) + timedelta(days=days_offset)


class Command(BaseCommand):
    help = "Seed rich local QA test data covering ALL FleetPulse features (idempotent; safe for local testing)."

    def handle(self, *args, **options):
        ensure_dispatch_table()
        ensure_schedules_table()
        ensure_time_slots_table()

        is_sqlite = connection.vendor == "sqlite"
        b_true = 1 if is_sqlite else True
        b_false = 0 if is_sqlite else False
        now_utc = datetime.now(timezone.utc)
        now_iso = _iso(now_utc)
        demo_hash = hash_password("123456")

        def upsert_driver(spec):
            row = fetch_one("SELECT id FROM drivers WHERE mobile_number = %s", [spec["mobile"]])
            if row:
                did = str(row["id"])
                execute(
                    """
                    UPDATE drivers
                    SET full_name = %s, kyc_status = %s, account_status = 'ACTIVE',
                        availability_status = %s, internet_connected = %s, gps_enabled = %s,
                        home_address = %s, office_address = %s, license_number = %s,
                        rc_number = %s, aadhar_number = %s, pan_number = %s
                    WHERE id = %s
                    """,
                    [
                        spec["name"], spec["kyc"], spec["avail"],
                        b_true if spec["online"] else b_false,
                        b_true if spec["gps"] else b_false,
                        spec["home"], spec["office"], spec.get("dl"),
                        spec.get("rc"), spec.get("aadhar"), spec.get("pan"), did,
                    ],
                )
            else:
                did = str(uuid.uuid4())
                execute(
                    """
                    INSERT INTO drivers (
                        id, mobile_number, full_name, email, password_hash, date_of_birth,
                        home_address, office_address, license_number, rc_number, aadhar_number, pan_number,
                        kyc_status, account_status, availability_status, internet_connected, gps_enabled, consent_status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'ACTIVE', %s, %s, %s, 'GRANTED')
                    """,
                    [
                        did, spec["mobile"], spec["name"], spec["email"], demo_hash, spec["dob"],
                        spec["home"], spec["office"], spec.get("dl"), spec.get("rc"), spec.get("aadhar"), spec.get("pan"),
                        spec["kyc"], spec["avail"],
                        b_true if spec["online"] else b_false,
                        b_true if spec["gps"] else b_false,
                    ],
                )

            veh_id = None
            if spec.get("reg"):
                vrow = fetch_one("SELECT id FROM vehicles WHERE driver_id = %s", [did])
                if vrow:
                    veh_id = str(vrow["id"])
                    execute(
                        """
                        UPDATE vehicles
                        SET registration_number = %s, model = %s, colour = %s, car_type = %s, fuel_type = %s, total_seats = %s
                        WHERE id = %s
                        """,
                        [spec["reg"], spec["model"], spec["colour"], spec["car_type"], spec["fuel"], spec["seats"], veh_id],
                    )
                else:
                    veh_id = str(uuid.uuid4())
                    execute(
                        """
                        INSERT INTO vehicles (id, driver_id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        [veh_id, did, spec["reg"], spec["model"], spec["colour"], spec["car_type"], spec["fuel"], spec["seats"], "[]"],
                    )
                fv = fetch_one("SELECT id FROM fleet_vehicles WHERE registration_number = %s", [spec["reg"]])
                if fv:
                    execute(
                        "UPDATE fleet_vehicles SET model = %s, colour = %s, car_type = %s, fuel_type = %s, total_seats = %s, assigned_driver_id = %s WHERE id = %s",
                        [spec["model"], spec["colour"], spec["car_type"], spec["fuel"], spec["seats"], did, str(fv["id"])],
                    )
                else:
                    execute(
                        """
                        INSERT INTO fleet_vehicles (id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats, assigned_driver_id, created_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, '[]', %s, %s)
                        """,
                        [str(uuid.uuid4()), spec["reg"], spec["model"], spec["colour"], spec["car_type"], spec["fuel"], spec["seats"], did, now_iso],
                    )

            if spec.get("lat") is not None and spec.get("lng") is not None:
                loc = fetch_one("SELECT driver_id FROM driver_locations WHERE driver_id = %s", [did])
                if loc:
                    execute(
                        "UPDATE driver_locations SET latitude = %s, longitude = %s, accuracy = 8.0, captured_at = %s, last_synced_at = %s, updated_at = %s WHERE driver_id = %s",
                        [spec["lat"], spec["lng"], now_iso, now_iso, now_iso, did],
                    )
                else:
                    execute(
                        "INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, captured_at, last_synced_at, updated_at) VALUES (%s, %s, %s, 8.0, %s, %s, %s)",
                        [did, spec["lat"], spec["lng"], now_iso, now_iso, now_iso],
                    )
            return did, veh_id

        def upsert_customer(spec):
            row = fetch_one("SELECT id FROM customers WHERE mobile_number = %s", [spec["mobile"]])
            if row:
                cid = str(row["id"])
                execute(
                    """
                    UPDATE customers
                    SET full_name = %s, gender = %s, home_address = %s, office_address = %s,
                        preferred_pickup = %s, preferred_drop = %s, preferred_time = %s,
                        preferred_drop_time = %s, preferred_car_type = %s
                    WHERE id = %s
                    """,
                    [
                        spec["name"], spec["gender"], spec["pickup"], spec["drop"],
                        spec["pickup"], spec["drop"], spec["p_time"], spec["d_time"], spec["car_type"], cid,
                    ],
                )
                return cid
            cid = str(uuid.uuid4())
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
                    cid, spec["mobile"], spec["name"], spec["email"], demo_hash, spec["dob"], spec["age"],
                    spec["gender"], spec["pickup"], spec["drop"], spec["pickup"], spec["drop"],
                    spec["p_time"], spec["d_time"], spec["car_type"],
                ],
            )
            return cid

        # 1) Drivers & Vehicles (6 drivers across all fuel types & vehicle types + 1 spare vehicle)
        drivers_spec = [
            {
                "key": "rajesh", "mobile": "9876543210", "name": "Rajesh Patil", "email": "rajesh.patil@fleetpulse.in",
                "dob": "1990-05-14", "home": "Kharadi, Pune, Maharashtra", "office": "Hinjawadi Phase 1, Pune, Maharashtra",
                "dl": "MH12-20160045123", "rc": "MH12FP1001", "aadhar": "4512-7890-1234", "pan": "ABCPP1234F",
                "kyc": "VERIFIED", "avail": "ON_RIDE", "online": True, "gps": True,
                "reg": "MH-12-FP-1001", "model": "Maruti Dzire", "colour": "White", "car_type": "Sedan", "fuel": "Petrol", "seats": 4,
                "lat": 18.5515, "lng": 73.9417,
            },
            {
                "key": "suresh", "mobile": "9876543211", "name": "Suresh Jadhav", "email": "suresh.jadhav@fleetpulse.in",
                "dob": "1988-11-22", "home": "Wakad, Pune, Maharashtra", "office": "Magarpatta Cybercity, Pune, Maharashtra",
                "dl": "MH12-20140098765", "rc": "MH12FP1002", "aadhar": "6789-4321-5678", "pan": "BCDPJ5678K",
                "kyc": "VERIFIED", "avail": "ON_RIDE", "online": True, "gps": True,
                "reg": "MH-12-FP-1002", "model": "Toyota Innova Crysta", "colour": "Silver", "car_type": "SUV", "fuel": "Diesel", "seats": 6,
                "lat": 18.5679, "lng": 73.7798,
            },
            {
                "key": "vikram", "mobile": "9876543212", "name": "Vikram Shinde", "email": "vikram.shinde@fleetpulse.in",
                "dob": "1992-01-19", "home": "Baner, Pune, Maharashtra", "office": "Viman Nagar, Pune, Maharashtra",
                "dl": "MH12-20180011223", "rc": "MH12FP1003", "aadhar": "3344-5566-7788", "pan": "EFGPS4455L",
                "kyc": "VERIFIED", "avail": "AVAILABLE", "online": True, "gps": True,
                "reg": "MH-12-FP-1003", "model": "Maruti WagonR CNG", "colour": "Blue", "car_type": "Hatchback", "fuel": "CNG", "seats": 4,
                "lat": 18.5590, "lng": 73.7868,
            },
            {
                "key": "manoj", "mobile": "9876543213", "name": "Manoj Bhosale", "email": "manoj.bhosale@fleetpulse.in",
                "dob": "1991-07-04", "home": "Magarpatta, Pune, Maharashtra", "office": "Hinjawadi Phase 2, Pune, Maharashtra",
                "dl": "MH12-20170033445", "rc": "MH12FP1004", "aadhar": "9988-7766-5544", "pan": "GHIPB7788M",
                "kyc": "VERIFIED", "avail": "AVAILABLE", "online": True, "gps": True,
                "reg": "MH-12-FP-1004", "model": "BYD e6 / Ertiga EV", "colour": "White", "car_type": "7 Seater", "fuel": "Electric (EV)", "seats": 6,
                "lat": 18.5158, "lng": 73.9272,
            },
            {
                "key": "ganesh", "mobile": "9876543214", "name": "Ganesh Pawar", "email": "ganesh.pawar@fleetpulse.in",
                "dob": "1986-09-30", "home": "Hadapsar, Pune, Maharashtra", "office": "Hinjawadi Phase 1, Pune, Maharashtra",
                "dl": "MH12-20120077889", "rc": "MH12FP1005", "aadhar": "1122-3344-5566", "pan": "JKLPP9900N",
                "kyc": "VERIFIED", "avail": "AVAILABLE", "online": False, "gps": False,
                "reg": "MH-12-FP-1005", "model": "Tata Starbus Urban", "colour": "Yellow", "car_type": "Bus", "fuel": "Diesel", "seats": 20,
                "lat": None, "lng": None,
            },
            {
                "key": "amit", "mobile": "9876543215", "name": "Amit Kale", "email": "amit.kale@fleetpulse.in",
                "dob": "1995-03-11", "home": "Pimpri, Pune, Maharashtra", "office": "Kharadi, Pune, Maharashtra",
                "dl": "MH14-20210055667", "rc": None, "aadhar": "2233-4455-6677", "pan": "MNOPK1122P",
                "kyc": "PENDING", "avail": "AVAILABLE", "online": False, "gps": False,
                "reg": None,
            },
        ]

        drv_map = {}
        veh_map = {}
        for d in drivers_spec:
            did, vid = upsert_driver(d)
            drv_map[d["key"]] = did
            veh_map[d["key"]] = vid

        # Spare unassigned vehicle for testing Driver<->Vehicle assignment
        if not fetch_one("SELECT id FROM fleet_vehicles WHERE registration_number = %s", ["MH-12-FP-1099"]):
            execute(
                """
                INSERT INTO fleet_vehicles (id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats, assigned_driver_id, created_at)
                VALUES (%s, 'MH-12-FP-1099', 'Tata Tiago EV', 'Teal', 'Hatchback', 'Electric (EV)', 4, '[]', NULL, %s)
                """,
                [str(uuid.uuid4()), now_iso],
            )

        # 2) Employees (10 total — Male & Female, Night-Shift Females, 3 Pune Pickup Clusters!)
        customers_spec = [
            {
                "key": "aarav", "mobile": "9123456780", "name": "Aarav Deshmukh", "email": "aarav.deshmukh@fleetpulse.in",
                "dob": "1996-03-18", "age": 30, "gender": "Male",
                "pickup": "Kharadi EON IT Park, Pune, Maharashtra", "drop": "Hinjawadi Phase 1, Pune, Maharashtra",
                "p_lat": 18.5515, "p_lng": 73.9510, "d_lat": 18.5913, "d_lng": 73.7389,
                "p_time": "09:00", "d_time": "18:00", "car_type": "Sedan",
            },
            {
                "key": "priya", "mobile": "9123456781", "name": "Priya Kulkarni", "email": "priya.kulkarni@fleetpulse.in",
                "dob": "1998-08-09", "age": 28, "gender": "Female",
                "pickup": "Baner High Street, Pune, Maharashtra", "drop": "Magarpatta Cybercity, Pune, Maharashtra",
                "p_lat": 18.5590, "p_lng": 73.7868, "d_lat": 18.5158, "d_lng": 73.9272,
                "p_time": "09:30", "d_time": "21:30", "car_type": "SUV",
            },
            # Cluster A: Wakad / Baner / Hinjawadi -> Kharadi EON
            {
                "key": "rohan", "mobile": "9123456782", "name": "Rohan Joshi", "email": "rohan.joshi@fleetpulse.in",
                "dob": "1994-12-01", "age": 32, "gender": "Male",
                "pickup": "Wakad Datta Mandir Road, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5987, "p_lng": 73.7611, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "09:00", "d_time": "18:00", "car_type": "Sedan",
            },
            {
                "key": "sneha", "mobile": "9123456783", "name": "Sneha Patil", "email": "sneha.patil@fleetpulse.in",
                "dob": "1997-06-25", "age": 29, "gender": "Female",
                "pickup": "Baner Balewadi Phata, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5670, "p_lng": 73.7810, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "09:00", "d_time": "21:00", "car_type": "SUV",
            },
            {
                "key": "siddharth", "mobile": "9123456784", "name": "Siddharth Nair", "email": "siddharth.nair@fleetpulse.in",
                "dob": "1993-02-14", "age": 33, "gender": "Male",
                "pickup": "Hinjawadi Phase 1 Chowk, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5913, "p_lng": 73.7389, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "09:00", "d_time": "18:00", "car_type": "Sedan",
            },
            # Cluster B: Viman Nagar / Kharadi / Wagholi -> Hinjawadi Phase 2
            {
                "key": "neha", "mobile": "9123456785", "name": "Neha Deshpande", "email": "neha.deshpande@fleetpulse.in",
                "dob": "1999-04-03", "age": 27, "gender": "Female",
                "pickup": "Viman Nagar Phoenix Mall, Pune, Maharashtra", "drop": "Hinjawadi Phase 2, Pune, Maharashtra",
                "p_lat": 18.5679, "p_lng": 73.9143, "d_lat": 18.5872, "d_lng": 73.7294,
                "p_time": "09:30", "d_time": "22:00", "car_type": "Sedan",
            },
            {
                "key": "omkar", "mobile": "9123456786", "name": "Omkar More", "email": "omkar.more@fleetpulse.in",
                "dob": "1995-10-17", "age": 31, "gender": "Male",
                "pickup": "Kharadi World Trade Center, Pune, Maharashtra", "drop": "Hinjawadi Phase 2, Pune, Maharashtra",
                "p_lat": 18.5522, "p_lng": 73.9498, "d_lat": 18.5872, "d_lng": 73.7294,
                "p_time": "09:30", "d_time": "18:30", "car_type": "7 Seater",
            },
            {
                "key": "tanvi", "mobile": "9123456787", "name": "Tanvi Gokhale", "email": "tanvi.gokhale@fleetpulse.in",
                "dob": "1996-11-29", "age": 30, "gender": "Female",
                "pickup": "Wagholi Kesnand Phata, Pune, Maharashtra", "drop": "Hinjawadi Phase 2, Pune, Maharashtra",
                "p_lat": 18.5808, "p_lng": 73.9787, "d_lat": 18.5872, "d_lng": 73.7294,
                "p_time": "09:30", "d_time": "19:30", "car_type": "SUV",
            },
            # Cluster C: Magarpatta / Hadapsar -> Baner Balewadi
            {
                "key": "kunal", "mobile": "9123456788", "name": "Kunal Mehta", "email": "kunal.mehta@fleetpulse.in",
                "dob": "1992-08-21", "age": 34, "gender": "Male",
                "pickup": "Magarpatta Cybercity Main Gate, Pune, Maharashtra", "drop": "Balewadi High Street, Pune, Maharashtra",
                "p_lat": 18.5158, "p_lng": 73.9272, "d_lat": 18.5760, "d_lng": 73.7798,
                "p_time": "10:00", "d_time": "19:00", "car_type": "Sedan",
            },
            {
                "key": "pooja", "mobile": "9123456789", "name": "Pooja Sawant", "email": "pooja.sawant@fleetpulse.in",
                "dob": "1998-01-12", "age": 28, "gender": "Female",
                "pickup": "Hadapsar Gadital, Pune, Maharashtra", "drop": "Balewadi High Street, Pune, Maharashtra",
                "p_lat": 18.5089, "p_lng": 73.9260, "d_lat": 18.5760, "d_lng": 73.7798,
                "p_time": "10:00", "d_time": "21:30", "car_type": "Hatchback",
            },
        ]

        cust_map = {}
        cust_by_key = {}
        for c in customers_spec:
            cid = upsert_customer(c)
            cust_map[c["key"]] = cid
            cust_by_key[c["key"]] = c

        # 3) Available Time Slots (Login & Logout shifts including Night Guard slots)
        slots_spec = [
            ("Early Login Shift", "07:30", "PICKUP"),
            ("Morning Login 1", "08:30", "PICKUP"),
            ("Morning Login 2", "09:00", "PICKUP"),
            ("General Shift Login", "10:00", "PICKUP"),
            ("Evening Logout 1", "18:00", "DROP"),
            ("Evening Logout 2", "19:30", "DROP"),
            ("Night Guard Logout 1", "21:00", "DROP"),
            ("Night Guard Logout 2", "22:30", "DROP"),
        ]
        for lbl, stime, stype in slots_spec:
            if not fetch_one("SELECT id FROM available_time_slots WHERE slot_time = %s AND label = %s", [stime, lbl]):
                execute(
                    "INSERT INTO available_time_slots (id, label, slot_time, slot_type, max_capacity, is_active, created_at) VALUES (%s, %s, %s, %s, 0, %s, %s)",
                    [str(uuid.uuid4()), lbl, stime, stype, b_true, now_iso],
                )

        # Helper for idempotent QA ride_requests (uses qa-* deterministic IDs)
        def put_rr(rid, cust_key, drv_key, status, req_type, sched_dt, seats_req, seats_arr, **kw):
            c = cust_by_key[cust_key]
            cid = cust_map[cust_key]
            did = drv_map.get(drv_key) if drv_key else None
            vid = veh_map.get(drv_key) if drv_key else None
            p_addr = kw.get("pickup_address", c["pickup"])
            d_addr = kw.get("drop_address", c["drop"])
            p_lat = kw.get("p_lat", c["p_lat"])
            p_lng = kw.get("p_lng", c["p_lng"])
            d_lat = kw.get("d_lat", c["d_lat"])
            d_lng = kw.get("d_lng", c["d_lng"])
            existing_rr = fetch_one("SELECT id FROM ride_requests WHERE id = %s", [rid])
            if existing_rr:
                if kw.get("update_if_pending") and status == "PENDING":
                    execute(
                        """
                        UPDATE ride_requests
                        SET pickup_address = %s, drop_address = %s,
                            pickup_lat = %s, pickup_lng = %s, drop_lat = %s, drop_lng = %s,
                            scheduled_at = %s, notes = %s, updated_at = %s
                        WHERE id = %s AND status = 'PENDING'
                        """,
                        [p_addr, d_addr, p_lat, p_lng, d_lat, d_lng, _iso(sched_dt), kw.get("notes"), now_iso, rid],
                    )
                return
            execute(
                """
                INSERT INTO ride_requests (
                    id, customer_id, pickup_address, drop_address,
                    pickup_lat, pickup_lng, drop_lat, drop_lng,
                    request_type, scheduled_at, seats_requested, notes,
                    status, driver_id, last_driver_id, vehicle_id, assigned_seats,
                    attendance_status, cancelled_by_role, cancel_reason, cancelled_at,
                    boarding_otp, otp_verified, driver_accepted, driver_accepted_at,
                    actual_pickup_at, actual_arrived_at, actual_drop_at, was_reassigned,
                    created_at, updated_at
                )
                VALUES (
                    %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s
                )
                """,
                [
                    rid, cid, p_addr, d_addr,
                    p_lat, p_lng, d_lat, d_lng,
                    req_type, _iso(sched_dt), seats_req, kw.get("notes"),
                    status,
                    None if status in ("CANCELLED", "NOT_COMING") else did,
                    did if status in ("CANCELLED", "NOT_COMING") else kw.get("last_driver_id"),
                    None if status in ("CANCELLED", "NOT_COMING") else vid,
                    json.dumps(seats_arr),
                    kw.get("attendance", "COMING"),
                    kw.get("cancelled_by"),
                    kw.get("cancel_reason"),
                    _iso(kw["cancelled_at"]) if kw.get("cancelled_at") else None,
                    kw.get("otp"),
                    kw.get("otp_verified", 0),
                    kw.get("driver_accepted", 0),
                    _iso(kw["accepted_at"]) if kw.get("accepted_at") else None,
                    _iso(kw["actual_pickup_at"]) if kw.get("actual_pickup_at") else None,
                    _iso(kw["actual_arrived_at"]) if kw.get("actual_arrived_at") else None,
                    _iso(kw["actual_drop_at"]) if kw.get("actual_drop_at") else None,
                    kw.get("was_reassigned", 0),
                    _iso(kw.get("created_at", sched_dt - timedelta(hours=2))),
                    _iso(kw.get("updated_at", now_utc)),
                ],
            )

        # 4) 8 PENDING Requests (Wave 1) — tightly clustered in groups of 4 (<= 2.6 km) so Auto-Club groups 4 users together at 3 km!
        # Club 2 (Wakad / Hinjawadi -> Kharadi EON IT Park)
        put_rr(
            "qa-pend-a1", "rohan", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Wakad Datta Mandir Road, Pune, Maharashtra", p_lat=18.5987, p_lng=73.7611,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 2: Wakad -> Kharadi EON", update_if_pending=True,
        )
        put_rr(
            "qa-pend-a2", "sneha", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Wakad Bhumkar Chowk, Pune, Maharashtra", p_lat=18.6061, p_lng=73.7512,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 2: Bhumkar Chowk -> Kharadi EON", update_if_pending=True,
        )
        put_rr(
            "qa-pend-a3", "siddharth", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Wakad Kaspate Wasti, Pune, Maharashtra", p_lat=18.5978, p_lng=73.7530,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 2: Kaspate Wasti -> Kharadi EON", update_if_pending=True,
        )

        # Club 3 (Viman Nagar / Kalyani Nagar -> Hinjawadi Phase 2)
        put_rr(
            "qa-pend-b1", "neha", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Viman Nagar Phoenix Mall, Pune, Maharashtra", p_lat=18.5679, p_lng=73.9143,
            drop_address="Hinjawadi Phase 2, Pune, Maharashtra", d_lat=18.5872, d_lng=73.7294,
            notes="QA Club 3: Viman Nagar -> Hinjawadi Ph2", update_if_pending=True,
        )
        put_rr(
            "qa-pend-b2", "omkar", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Viman Nagar Symbiosis Road, Pune, Maharashtra", p_lat=18.5632, p_lng=73.9082,
            drop_address="Hinjawadi Phase 2, Pune, Maharashtra", d_lat=18.5872, d_lng=73.7294,
            notes="QA Club 3: Viman Nagar Symbiosis -> Hinjawadi Ph2", update_if_pending=True,
        )
        put_rr(
            "qa-pend-b3", "tanvi", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Wadgaon Sheri Somnath Nagar, Pune, Maharashtra", p_lat=18.5553, p_lng=73.9242,
            drop_address="Hinjawadi Phase 2, Pune, Maharashtra", d_lat=18.5872, d_lng=73.7294,
            notes="QA Club 3: Wadgaon Sheri -> Hinjawadi Ph2", update_if_pending=True,
        )

        # Club 4 (4th member) & Club 5 (4th member)
        put_rr(
            "qa-pend-c1", "kunal", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Pimpri Camp Main Market, Pune, Maharashtra", p_lat=18.6245, p_lng=73.8021,
            drop_address="Magarpatta Cybercity, Pune, Maharashtra", d_lat=18.5158, d_lng=73.9272,
            notes="QA Club 4: Pimpri Camp -> Magarpatta", update_if_pending=True,
        )
        put_rr(
            "qa-pend-c2", "pooja", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Dhankawadi Bharti Vidyapeeth, Pune, Maharashtra", p_lat=18.4572, p_lng=73.8508,
            drop_address="Hinjawadi Phase 1, Pune, Maharashtra", d_lat=18.5913, d_lng=73.7389,
            notes="QA Club 5: Dhankawadi -> Hinjawadi Ph1", update_if_pending=True,
        )

        # 5) Active IN_PROGRESS Shared SUV (Logout 21:00, VC reassigned badge + Night Guard female!)
        put_rr(
            "qa-live-1", "priya", "suresh", "IN_PROGRESS", "SCHEDULED", _local_dt(0, 21, 0), 1, ["1A"],
            otp="7428", otp_verified=1, driver_accepted=1, was_reassigned=1,
            accepted_at=_local_dt(0, 20, 48), actual_pickup_at=_local_dt(0, 21, 6),
            notes="Shared Logout Cab — Reassigned from Rajesh to Suresh",
        )
        put_rr(
            "qa-live-2", "aarav", "suresh", "IN_PROGRESS", "SCHEDULED", _local_dt(0, 21, 0), 1, ["2A"],
            otp="3195", otp_verified=1, driver_accepted=1, was_reassigned=1,
            accepted_at=_local_dt(0, 20, 48), actual_pickup_at=_local_dt(0, 21, 1),
            notes="Shared Logout Cab — On-time boarding",
        )

        # 6) Assigned NOT STARTED Sedan (Driver Rajesh can tap Accept Ride + verify OTP 4521!)
        put_rr(
            "qa-assigned-1", "kunal", "rajesh", "ASSIGNED", "SCHEDULED", _local_dt(0, 9, 0), 1, ["1A"],
            otp="4521", otp_verified=0, driver_accepted=0,
            notes="Ready for Driver Accept Ride & OTP Boarding test",
        )

        # 7) Completed Rides (Actual Pickup / Reached / Drop timestamps — On-time & Delayed!)
        put_rr(
            "qa-done-1", "rohan", "vikram", "COMPLETED", "SCHEDULED", _local_dt(0, 9, 0), 1, ["1A"],
            otp="6210", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 8, 45),
            actual_pickup_at=_local_dt(0, 9, 10),
            actual_arrived_at=_local_dt(0, 9, 54),
            actual_drop_at=_local_dt(0, 9, 56),
            updated_at=_local_dt(0, 9, 56),
            notes="Completed Morning Login (Delayed pickup demo)",
        )
        put_rr(
            "qa-done-2", "sneha", "vikram", "COMPLETED", "SCHEDULED", _local_dt(0, 9, 0), 1, ["2A"],
            otp="8841", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 8, 45),
            actual_pickup_at=_local_dt(0, 9, 2),
            actual_arrived_at=_local_dt(0, 9, 50),
            actual_drop_at=_local_dt(0, 9, 50),
            updated_at=_local_dt(0, 9, 50),
            notes="Completed Morning Login (On-time demo)",
        )
        put_rr(
            "qa-done-3", "omkar", "manoj", "COMPLETED", "SCHEDULED", _local_dt(0, 18, 30), 1, ["1A"],
            otp="5512", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 18, 15),
            actual_pickup_at=_local_dt(0, 18, 30),
            actual_arrived_at=_local_dt(0, 19, 14),
            actual_drop_at=_local_dt(0, 19, 15),
            updated_at=_local_dt(0, 19, 15),
            notes="Completed Evening EV Trip",
        )

        # 8) Cancelled & No-Show Rides (Red Avatars + Red X Badge + Reason & Timestamp!)
        put_rr(
            "qa-cancel-1", "neha", "vikram", "CANCELLED", "SCHEDULED", _local_dt(0, 9, 30), 1, [],
            cancelled_by="CUSTOMER", cancel_reason="Work from home / Leave",
            cancelled_at=_local_dt(0, 8, 10),
        )
        put_rr(
            "qa-noshow-1", "pooja", "rajesh", "NOT_COMING", "SCHEDULED", _local_dt(0, 21, 30), 1, [],
            attendance="NOT_COMING", cancelled_by="CUSTOMER", cancel_reason="Taking personal vehicle",
            cancelled_at=_local_dt(0, 20, 40),
        )

        # 9) Scheduled Rides (3 upcoming trips)
        for sid, dkey, pick, drop, stops, dt, notes in [
            ("qa-sched-1", "ganesh", "Hadapsar Gadital, Pune", "Hinjawadi Phase 1, Pune", ["Magarpatta", "Swargate", "Wakad"], _local_dt(1, 8, 30), "Corporate Bus Morning Route"),
            ("qa-sched-2", "manoj", "Kharadi EON IT Park, Pune", "Baner High Street, Pune", ["Viman Nagar", "Aundh"], _local_dt(1, 18, 0), "EV Evening Shuttle"),
            ("qa-sched-3", "vikram", "Wakad, Pune", "Magarpatta Cybercity, Pune", ["Baner", "Koregaon Park"], _local_dt(1, 9, 0), "CNG Shared Login Cab"),
        ]:
            if not fetch_one("SELECT id FROM scheduled_rides WHERE id = %s", [sid]):
                execute(
                    """
                    INSERT INTO scheduled_rides (id, driver_id, pickup_address, destination_address, stops_json, scheduled_at, notes, status, created_by_role, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'SCHEDULED', 'ADMIN', %s)
                    """,
                    [sid, drv_map[dkey], pick, drop, json.dumps(stops), _iso(dt), notes, now_iso],
                )

        # 10) Pending Reschedule Requests (2 ready to Approve / Reject)
        for rrid, ckey, dkey, ptime, dtime, reason in [
            ("qa-resched-1", "tanvi", "manoj", "10:00", "19:30", "Doctor appointment in morning"),
            ("qa-resched-2", "aarav", "suresh", "08:30", "18:00", "Early client call with UK team"),
        ]:
            if not fetch_one("SELECT id FROM reschedule_requests WHERE id = %s", [rrid]):
                execute(
                    """
                    INSERT INTO reschedule_requests (id, customer_id, driver_id, pickup_time, drop_time, effective_date, reason, status, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'PENDING', %s)
                    """,
                    [rrid, cust_map[ckey], drv_map[dkey], ptime, dtime, _local_dt(1, 9, 0).strftime("%Y-%m-%d"), reason, now_iso],
                )

        # 11) Fixed Routes with Stops & Members
        if not fetch_one("SELECT id FROM fixed_routes WHERE id = %s", ["qa-fr-1"]):
            execute(
                "INSERT INTO fixed_routes (id, driver_id, route_name, origin_name, destination_name, departure_time, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                ["qa-fr-1", drv_map["ganesh"], "East Pune IT Express (Bus)", "Hadapsar Gadital, Pune", "Hinjawadi Phase 2, Pune", "08:15", now_iso],
            )
        for idx, (sname, offset_mins) in enumerate([
            ("Magarpatta Main Gate", 10),
            ("Kharadi EON IT Park", 25),
            ("Viman Nagar Phoenix Mall", 38),
        ], start=1):
            st_id = f"qa-frs-{idx}"
            if not fetch_one("SELECT id FROM fixed_route_stops WHERE id = %s", [st_id]):
                execute(
                    "INSERT INTO fixed_route_stops (id, route_id, stop_order, stop_name, eta_offset_mins) VALUES (%s, %s, %s, %s, %s)",
                    [st_id, "qa-fr-1", idx, sname, offset_mins],
                )
        for idx, (ckey, stop_id, seat) in enumerate([
            ("kunal", "qa-frs-1", "1A"),
            ("omkar", "qa-frs-2", "1B"),
            ("neha", "qa-frs-3", "2A"),
        ], start=1):
            mid = f"qa-frm-{idx}"
            if not fetch_one("SELECT id FROM fixed_route_members WHERE id = %s", [mid]):
                execute(
                    "INSERT INTO fixed_route_members (id, route_id, stop_id, customer_id, seat_number, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
                    [mid, "qa-fr-1", stop_id, cust_map[ckey], seat, now_iso],
                )

        # 12) Sample Complaints & Activity Logs
        if not fetch_one("SELECT id FROM complaints WHERE id = %s", ["qa-comp-1"]):
            execute(
                """
                INSERT INTO complaints (id, reporter_id, reporter_role, reporter_name, reporter_mobile, category, subject, description, status, created_at)
                VALUES (%s, %s, 'CUSTOMER', 'Rohan Joshi', '9123456782', 'DELAY', 'Cab arrived 10 min late', 'Traffic near Wakad flyover caused a 10-minute pickup delay.', 'OPEN', %s)
                """,
                ["qa-comp-1", cust_map["rohan"], now_iso],
            )

        for nid, role, rid, title, msg, kind in [
            ("qa-notif-1", "ADMIN", "ALL", "Ride Reassigned", "2 employee ride(s) moved from Rajesh Patil → Suresh Jadhav (MH-12-FP-1002) · Reason: Vehicle check.", "info"),
            ("qa-notif-2", "ADMIN", "ALL", "Passenger Boarded", "Priya Kulkarni has got into the car (MH-12-FP-1002 · Driver: Suresh Jadhav).", "success"),
            ("qa-notif-3", "ADMIN", "ALL", "Ride Cancelled", "Neha Deshpande cancelled ride (Viman Nagar → Hinjawadi Ph2) · Reason: Work from home / Leave", "warning"),
            ("qa-notif-4", "ADMIN", "ALL", "New Ride Request", "8 employee requests ready for Location-Based Auto-Clubbing.", "info"),
            ("qa-notif-5", "DRIVER", drv_map["rajesh"], "New Ride Assigned — Accept Now", "Seat 1A: Magarpatta → Balewadi (Kunal Mehta). Tap Accept Ride in app.", "success"),
            ("qa-notif-6", "CUSTOMER", cust_map["priya"], "OTP Verified — Boarded", "Your boarding OTP was verified by Suresh Jadhav. Have a safe ride!", "success"),
        ]:
            if not fetch_one("SELECT id FROM notifications WHERE id = %s", [nid]):
                execute(
                    "INSERT INTO notifications (id, recipient_role, recipient_id, title, message, kind, is_read, is_cleared, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    [nid, role, rid, title, msg, kind, b_false, b_false, now_iso],
                )

        # Ensure live driver_locations for Suresh/Rajesh show active ride state nicely
        execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [json.dumps(["1A", "2A"]), veh_map["suresh"]])
        execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [json.dumps(["1A"]), veh_map["rajesh"]])

        # --- WAVE 2: Expanded QA dataset (+4 drivers, +10 employees, +12 pending requests, +9 rides, +3 schedules, +1 fixed route) ---
        wave2_drivers = [
            {
                "key": "sandeep", "mobile": "9876543216", "name": "Sandeep Gaikwad", "email": "sandeep.gaikwad@fleetpulse.in",
                "dob": "1989-04-12", "home": "Kothrud, Pune, Maharashtra", "office": "Kharadi EON IT Park, Pune, Maharashtra",
                "dl": "MH12-20150066111", "rc": "MH12FP1006", "aadhar": "5112-8899-1100", "pan": "PQRSG1122A",
                "kyc": "VERIFIED", "avail": "ON_RIDE", "online": True, "gps": True,
                "reg": "MH-12-FP-1006", "model": "Mahindra XUV700", "colour": "Midnight Blue", "car_type": "SUV", "fuel": "Diesel", "seats": 6,
                "lat": 18.5074, "lng": 73.8077,
            },
            {
                "key": "deepak", "mobile": "9876543217", "name": "Deepak Chavan", "email": "deepak.chavan@fleetpulse.in",
                "dob": "1993-08-27", "home": "Pimpri, Pune, Maharashtra", "office": "Magarpatta Cybercity, Pune, Maharashtra",
                "dl": "MH14-20190022444", "rc": "MH12FP1007", "aadhar": "6223-7788-2211", "pan": "RSTPC2233B",
                "kyc": "VERIFIED", "avail": "AVAILABLE", "online": True, "gps": True,
                "reg": "MH-12-FP-1007", "model": "Honda Amaze CNG", "colour": "Grey", "car_type": "Sedan", "fuel": "CNG", "seats": 4,
                "lat": 18.6298, "lng": 73.7997,
            },
            {
                "key": "nitin", "mobile": "9876543218", "name": "Nitin Salunkhe", "email": "nitin.salunkhe@fleetpulse.in",
                "dob": "1987-02-16", "home": "Katraj, Pune, Maharashtra", "office": "Hinjawadi Phase 1, Pune, Maharashtra",
                "dl": "MH12-20130088999", "rc": "MH12FP1008", "aadhar": "7334-6677-3322", "pan": "TUVPS3344C",
                "kyc": "VERIFIED", "avail": "ON_RIDE", "online": True, "gps": True,
                "reg": "MH-12-FP-1008", "model": "Maruti XL6 Hybrid", "colour": "Pearl White", "car_type": "7 Seater", "fuel": "Hybrid", "seats": 6,
                "lat": 18.4575, "lng": 73.8677,
            },
            {
                "key": "pramod", "mobile": "9876543219", "name": "Pramod More", "email": "pramod.more@fleetpulse.in",
                "dob": "1994-10-08", "home": "Swargate, Pune, Maharashtra", "office": "Viman Nagar, Pune, Maharashtra",
                "dl": "MH12-20220033777", "rc": None, "aadhar": "8445-5566-4433", "pan": "VWXPM4455D",
                "kyc": "PENDING", "avail": "AVAILABLE", "online": False, "gps": False,
                "reg": None,
            },
        ]
        for d in wave2_drivers:
            did, vid = upsert_driver(d)
            drv_map[d["key"]] = did
            veh_map[d["key"]] = vid

        if not fetch_one("SELECT id FROM fleet_vehicles WHERE registration_number = %s", ["MH-12-FP-1098"]):
            execute(
                """
                INSERT INTO fleet_vehicles (id, registration_number, model, colour, car_type, fuel_type, total_seats, occupied_seats, assigned_driver_id, created_at)
                VALUES (%s, 'MH-12-FP-1098', 'Hyundai Aura CNG', 'Silver', 'Sedan', 'CNG', 4, '[]', NULL, %s)
                """,
                [str(uuid.uuid4()), now_iso],
            )

        wave2_customers = [
            # Cluster D: Kothrud / Deccan / Shivajinagar -> Kharadi EON
            {
                "key": "ananya", "mobile": "9123456790", "name": "Ananya Joshi", "email": "ananya.joshi@fleetpulse.in",
                "dob": "1997-02-14", "age": 29, "gender": "Female",
                "pickup": "Kothrud Karve Statue, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5074, "p_lng": 73.8077, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "08:30", "d_time": "21:00", "car_type": "SUV",
            },
            {
                "key": "aditya", "mobile": "9123456791", "name": "Aditya Kulkarni", "email": "aditya.kulkarni@fleetpulse.in",
                "dob": "1993-07-19", "age": 33, "gender": "Male",
                "pickup": "Deccan Gymkhana, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5167, "p_lng": 73.8414, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "08:30", "d_time": "18:00", "car_type": "Sedan",
            },
            {
                "key": "meera", "mobile": "9123456792", "name": "Meera Shah", "email": "meera.shah@fleetpulse.in",
                "dob": "1998-05-06", "age": 28, "gender": "Female",
                "pickup": "Shivajinagar JM Road, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5308, "p_lng": 73.8475, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "08:30", "d_time": "19:30", "car_type": "SUV",
            },
            {
                "key": "varun", "mobile": "9123456793", "name": "Varun Deshmukh", "email": "varun.deshmukh@fleetpulse.in",
                "dob": "1995-11-23", "age": 31, "gender": "Male",
                "pickup": "Kothrud Vanaz Metro, Pune, Maharashtra", "drop": "Kharadi EON IT Park, Pune, Maharashtra",
                "p_lat": 18.5106, "p_lng": 73.8042, "d_lat": 18.5515, "d_lng": 73.9510,
                "p_time": "08:30", "d_time": "18:00", "car_type": "Sedan",
            },
            # Cluster E: Pimpri / Chinchwad / Ravet -> Magarpatta Cybercity
            {
                "key": "divya", "mobile": "9123456794", "name": "Divya Patwardhan", "email": "divya.patwardhan@fleetpulse.in",
                "dob": "1996-09-10", "age": 30, "gender": "Female",
                "pickup": "Pimpri Finolex Chowk, Pune, Maharashtra", "drop": "Magarpatta Cybercity, Pune, Maharashtra",
                "p_lat": 18.6298, "p_lng": 73.7997, "d_lat": 18.5158, "d_lng": 73.9272,
                "p_time": "09:00", "d_time": "22:30", "car_type": "Sedan",
            },
            {
                "key": "nikhil", "mobile": "9123456795", "name": "Nikhil Bhosale", "email": "nikhil.bhosale@fleetpulse.in",
                "dob": "1994-03-28", "age": 32, "gender": "Male",
                "pickup": "Chinchwad Station Road, Pune, Maharashtra", "drop": "Magarpatta Cybercity, Pune, Maharashtra",
                "p_lat": 18.6279, "p_lng": 73.7868, "d_lat": 18.5158, "d_lng": 73.9272,
                "p_time": "09:00", "d_time": "18:00", "car_type": "Sedan",
            },
            {
                "key": "riya", "mobile": "9123456796", "name": "Riya Gokhale", "email": "riya.gokhale@fleetpulse.in",
                "dob": "1999-07-04", "age": 27, "gender": "Female",
                "pickup": "Ravet Mukai Chowk, Pune, Maharashtra", "drop": "Magarpatta Cybercity, Pune, Maharashtra",
                "p_lat": 18.6492, "p_lng": 73.7453, "d_lat": 18.5158, "d_lng": 73.9272,
                "p_time": "09:00", "d_time": "21:30", "car_type": "Hatchback",
            },
            # Cluster F: Katraj / Kondhwa / Swargate -> Hinjawadi Phase 1
            {
                "key": "harshvardhan", "mobile": "9123456797", "name": "Harshvardhan Rane", "email": "harsh.rane@fleetpulse.in",
                "dob": "1991-12-15", "age": 35, "gender": "Male",
                "pickup": "Katraj Snake Park Chowk, Pune, Maharashtra", "drop": "Hinjawadi Phase 1, Pune, Maharashtra",
                "p_lat": 18.4575, "p_lng": 73.8677, "d_lat": 18.5913, "d_lng": 73.7389,
                "p_time": "09:30", "d_time": "18:30", "car_type": "7 Seater",
            },
            {
                "key": "kavita", "mobile": "9123456798", "name": "Kavita Iyer", "email": "kavita.iyer@fleetpulse.in",
                "dob": "1997-04-22", "age": 29, "gender": "Female",
                "pickup": "Kondhwa NIBM Road, Pune, Maharashtra", "drop": "Hinjawadi Phase 1, Pune, Maharashtra",
                "p_lat": 18.4695, "p_lng": 73.8890, "d_lat": 18.5913, "d_lng": 73.7389,
                "p_time": "09:30", "d_time": "21:00", "car_type": "7 Seater",
            },
            {
                "key": "pranav", "mobile": "9123456799", "name": "Pranav Shinde", "email": "pranav.shinde@fleetpulse.in",
                "dob": "1996-01-30", "age": 30, "gender": "Male",
                "pickup": "Swargate ST Stand, Pune, Maharashtra", "drop": "Hinjawadi Phase 1, Pune, Maharashtra",
                "p_lat": 18.5018, "p_lng": 73.8636, "d_lat": 18.5913, "d_lng": 73.7389,
                "p_time": "09:30", "d_time": "18:30", "car_type": "Sedan",
            },
        ]
        for c in wave2_customers:
            cid = upsert_customer(c)
            cust_map[c["key"]] = cid
            cust_by_key[c["key"]] = c

        # +12 more PENDING requests completing 5 clean Pune clubs x 4 users = 20 total pending (all <= 2.6 km per club!)
        # Club 1 (Deccan / Shivajinagar / FC Rd / Prabhat Rd -> Kharadi EON IT Park, 4 users)
        put_rr(
            "qa-pend-d1", "ananya", None, "PENDING", "SCHEDULED", _local_dt(1, 8, 30), 1, [],
            pickup_address="Deccan Gymkhana Bus Stop, Pune, Maharashtra", p_lat=18.5167, p_lng=73.8414,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 1: Deccan -> Kharadi EON", update_if_pending=True,
        )
        put_rr(
            "qa-pend-d2", "aditya", None, "PENDING", "SCHEDULED", _local_dt(1, 8, 30), 1, [],
            pickup_address="FC Road Goodluck Chowk, Pune, Maharashtra", p_lat=18.5177, p_lng=73.8421,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 1: FC Road -> Kharadi EON", update_if_pending=True,
        )
        put_rr(
            "qa-pend-d3", "meera", None, "PENDING", "SCHEDULED", _local_dt(1, 8, 30), 1, [],
            pickup_address="Shivajinagar JM Road, Pune, Maharashtra", p_lat=18.5308, p_lng=73.8475,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 1: Shivajinagar -> Kharadi EON", update_if_pending=True,
        )
        put_rr(
            "qa-pend-d4", "varun", None, "PENDING", "SCHEDULED", _local_dt(1, 8, 30), 1, [],
            pickup_address="Prabhat Road Lane 5, Pune, Maharashtra", p_lat=18.5142, p_lng=73.8339,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 1: Prabhat Road -> Kharadi EON", update_if_pending=True,
        )

        # Club 4 (PCMC -> Magarpatta Cybercity, 3 here + qa-pend-c1 = 4 users)
        put_rr(
            "qa-pend-e1", "divya", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Pimpri Finolex Chowk, Pune, Maharashtra", p_lat=18.6298, p_lng=73.7997,
            drop_address="Magarpatta Cybercity, Pune, Maharashtra", d_lat=18.5158, d_lng=73.9272,
            notes="QA Club 4: Pimpri -> Magarpatta", update_if_pending=True,
        )
        put_rr(
            "qa-pend-e2", "nikhil", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Chinchwad Station Road, Pune, Maharashtra", p_lat=18.6279, p_lng=73.7868,
            drop_address="Magarpatta Cybercity, Pune, Maharashtra", d_lat=18.5158, d_lng=73.9272,
            notes="QA Club 4: Chinchwad -> Magarpatta", update_if_pending=True,
        )
        put_rr(
            "qa-pend-e3", "riya", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Sant Tukaram Nagar Metro, Pune, Maharashtra", p_lat=18.6212, p_lng=73.8110,
            drop_address="Magarpatta Cybercity, Pune, Maharashtra", d_lat=18.5158, d_lng=73.9272,
            notes="QA Club 4: Sant Tukaram Nagar -> Magarpatta", update_if_pending=True,
        )

        # Club 5 (Katraj / Kondhwa / Bibwewadi -> Hinjawadi Phase 1, 3 here + qa-pend-c2 = 4 users)
        put_rr(
            "qa-pend-f1", "harshvardhan", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Katraj Snake Park Chowk, Pune, Maharashtra", p_lat=18.4575, p_lng=73.8677,
            drop_address="Hinjawadi Phase 1, Pune, Maharashtra", d_lat=18.5913, d_lng=73.7389,
            notes="QA Club 5: Katraj -> Hinjawadi Ph1", update_if_pending=True,
        )
        put_rr(
            "qa-pend-f2", "kavita", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Katraj Kondhwa Gokul Nagar, Pune, Maharashtra", p_lat=18.4525, p_lng=73.8732,
            drop_address="Hinjawadi Phase 1, Pune, Maharashtra", d_lat=18.5913, d_lng=73.7389,
            notes="QA Club 5: Gokul Nagar -> Hinjawadi Ph1", update_if_pending=True,
        )
        put_rr(
            "qa-pend-f3", "pranav", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 30), 1, [],
            pickup_address="Bibwewadi Upper Depot, Pune, Maharashtra", p_lat=18.4748, p_lng=73.8648,
            drop_address="Hinjawadi Phase 1, Pune, Maharashtra", d_lat=18.5913, d_lng=73.7389,
            notes="QA Club 5: Bibwewadi -> Hinjawadi Ph1", update_if_pending=True,
        )

        # Club 2 (4th member) & Club 3 (4th member, Night Guard female!)
        put_rr(
            "qa-pend-f4", "aarav", None, "PENDING", "SCHEDULED", _local_dt(1, 9, 0), 1, [],
            pickup_address="Tathawade Dange Chowk, Pune, Maharashtra", p_lat=18.6132, p_lng=73.7652,
            drop_address="Kharadi EON IT Park, Pune, Maharashtra", d_lat=18.5515, d_lng=73.9510,
            notes="QA Club 2: Dange Chowk -> Kharadi EON", update_if_pending=True,
        )
        put_rr(
            "qa-pend-f5", "priya", None, "PENDING", "SCHEDULED", _local_dt(1, 21, 30), 1, [],
            pickup_address="Chandan Nagar Bypass, Pune, Maharashtra", p_lat=18.5612, p_lng=73.9301,
            drop_address="Hinjawadi Phase 2, Pune, Maharashtra", d_lat=18.5872, d_lng=73.7294,
            notes="QA Club 3: Chandan Nagar -> Hinjawadi Ph2 (Night Guard)", update_if_pending=True,
        )

        # Active IN_PROGRESS 4-passenger SUV (Sandeep, Logout 21:00 — tests crowded car + Guard + Reassign!)
        put_rr(
            "qa-live-3", "ananya", "sandeep", "IN_PROGRESS", "SCHEDULED", _local_dt(0, 21, 0), 1, ["1A"],
            otp="9011", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 20, 40), actual_pickup_at=_local_dt(0, 21, 3),
        )
        put_rr(
            "qa-live-4", "aditya", "sandeep", "IN_PROGRESS", "SCHEDULED", _local_dt(0, 21, 0), 1, ["2A"],
            otp="9012", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 20, 40), actual_pickup_at=_local_dt(0, 21, 8),
        )
        put_rr(
            "qa-live-5", "meera", "sandeep", "IN_PROGRESS", "SCHEDULED", _local_dt(0, 21, 0), 1, ["2B"],
            otp="9013", otp_verified=0, driver_accepted=1,
            accepted_at=_local_dt(0, 20, 40),
        )
        put_rr(
            "qa-live-6", "varun", "sandeep", "IN_PROGRESS", "SCHEDULED", _local_dt(0, 21, 0), 1, ["2C"],
            otp="9014", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 20, 40), actual_pickup_at=_local_dt(0, 21, 12),
        )

        # Assigned NOT STARTED 7-Seater Hybrid (Nitin, Login 08:30 — 3 employees awaiting boarding!)
        put_rr("qa-assigned-2", "harshvardhan", "nitin", "ASSIGNED", "SCHEDULED", _local_dt(0, 8, 30), 1, ["1A"], otp="3401", otp_verified=0, driver_accepted=1, accepted_at=_local_dt(0, 8, 12))
        put_rr("qa-assigned-3", "kavita", "nitin", "ASSIGNED", "SCHEDULED", _local_dt(0, 8, 30), 1, ["2A"], otp="3402", otp_verified=0, driver_accepted=0)
        put_rr("qa-assigned-4", "pranav", "nitin", "ASSIGNED", "SCHEDULED", _local_dt(0, 8, 30), 1, ["2B"], otp="3403", otp_verified=0, driver_accepted=0)

        # Completed CNG Sedan (Deepak, Logout 18:00 — 3 employees with mixed on-time/delayed timestamps!)
        put_rr(
            "qa-done-4", "divya", "deepak", "COMPLETED", "SCHEDULED", _local_dt(0, 18, 0), 1, ["1A"],
            otp="7711", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 17, 45), actual_pickup_at=_local_dt(0, 18, 2),
            actual_arrived_at=_local_dt(0, 18, 46), actual_drop_at=_local_dt(0, 18, 48), updated_at=_local_dt(0, 18, 48),
        )
        put_rr(
            "qa-done-5", "nikhil", "deepak", "COMPLETED", "SCHEDULED", _local_dt(0, 18, 0), 1, ["2A"],
            otp="7712", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 17, 45), actual_pickup_at=_local_dt(0, 18, 11),
            actual_arrived_at=_local_dt(0, 18, 55), actual_drop_at=_local_dt(0, 18, 58), updated_at=_local_dt(0, 18, 58),
        )
        put_rr(
            "qa-done-6", "riya", "deepak", "COMPLETED", "SCHEDULED", _local_dt(0, 18, 0), 1, ["2B"],
            otp="7713", otp_verified=1, driver_accepted=1,
            accepted_at=_local_dt(0, 17, 45), actual_pickup_at=_local_dt(0, 18, 0),
            actual_arrived_at=_local_dt(0, 18, 41), actual_drop_at=_local_dt(0, 18, 42), updated_at=_local_dt(0, 18, 42),
        )

        # More Cancelled & No-Show rides (Male & Female red avatars!)
        put_rr(
            "qa-cancel-2", "aditya", "deepak", "CANCELLED", "SCHEDULED", _local_dt(0, 18, 0), 1, [],
            cancelled_by="CUSTOMER", cancel_reason="Late office meeting — booked cab later",
            cancelled_at=_local_dt(0, 17, 25),
        )
        put_rr(
            "qa-noshow-2", "harshvardhan", "nitin", "NOT_COMING", "SCHEDULED", _local_dt(0, 22, 30), 1, [],
            attendance="NOT_COMING", cancelled_by="CUSTOMER", cancel_reason="Emergency at home",
            cancelled_at=_local_dt(0, 21, 50),
        )

        # More Scheduled Rides
        for sid, dkey, pick, drop, stops, dt, notes in [
            ("qa-sched-4", "sandeep", "Kothrud, Pune", "Kharadi EON IT Park, Pune", ["Deccan", "Shivajinagar"], _local_dt(2, 8, 30), "West-to-East SUV Shuttle"),
            ("qa-sched-5", "deepak", "Pimpri, Pune", "Magarpatta Cybercity, Pune", ["Chinchwad", "Yerawada"], _local_dt(2, 9, 0), "PCMC CNG Express"),
            ("qa-sched-6", "nitin", "Katraj, Pune", "Hinjawadi Phase 1, Pune", ["Swargate", "Wakad"], _local_dt(2, 9, 30), "South Pune Hybrid Cab"),
        ]:
            if not fetch_one("SELECT id FROM scheduled_rides WHERE id = %s", [sid]):
                execute(
                    """
                    INSERT INTO scheduled_rides (id, driver_id, pickup_address, destination_address, stops_json, scheduled_at, notes, status, created_by_role, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'SCHEDULED', 'ADMIN', %s)
                    """,
                    [sid, drv_map[dkey], pick, drop, json.dumps(stops), _iso(dt), notes, now_iso],
                )

        # More Pending Reschedule Requests
        for rrid, ckey, dkey, ptime, dtime, reason in [
            ("qa-resched-3", "ananya", "sandeep", "09:30", "19:30", "Work shifted to late slot"),
            ("qa-resched-4", "divya", "deepak", "10:00", "21:00", "Client visit in morning"),
        ]:
            if not fetch_one("SELECT id FROM reschedule_requests WHERE id = %s", [rrid]):
                execute(
                    """
                    INSERT INTO reschedule_requests (id, customer_id, driver_id, pickup_time, drop_time, effective_date, reason, status, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'PENDING', %s)
                    """,
                    [rrid, cust_map[ckey], drv_map[dkey], ptime, dtime, _local_dt(2, 9, 0).strftime("%Y-%m-%d"), reason, now_iso],
                )

        # 2nd Fixed Route (West Pune Tech Shuttle)
        if not fetch_one("SELECT id FROM fixed_routes WHERE id = %s", ["qa-fr-2"]):
            execute(
                "INSERT INTO fixed_routes (id, driver_id, route_name, origin_name, destination_name, departure_time, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                ["qa-fr-2", drv_map["sandeep"], "West Pune Tech Shuttle (SUV)", "Kothrud Karve Statue, Pune", "Kharadi EON IT Park, Pune", "08:30", now_iso],
            )
        for idx, (sname, offset_mins) in enumerate([
            ("Deccan Gymkhana", 12),
            ("Shivajinagar JM Road", 22),
            ("Koregaon Park North Main Rd", 38),
        ], start=1):
            st_id = f"qa-fr2s-{idx}"
            if not fetch_one("SELECT id FROM fixed_route_stops WHERE id = %s", [st_id]):
                execute(
                    "INSERT INTO fixed_route_stops (id, route_id, stop_order, stop_name, eta_offset_mins) VALUES (%s, %s, %s, %s, %s)",
                    [st_id, "qa-fr-2", idx, sname, offset_mins],
                )
        for idx, (ckey, stop_id, seat) in enumerate([
            ("ananya", "qa-fr2s-1", "1A"),
            ("aditya", "qa-fr2s-2", "2A"),
            ("meera", "qa-fr2s-3", "2B"),
        ], start=1):
            mid = f"qa-fr2m-{idx}"
            if not fetch_one("SELECT id FROM fixed_route_members WHERE id = %s", [mid]):
                execute(
                    "INSERT INTO fixed_route_members (id, route_id, stop_id, customer_id, seat_number, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
                    [mid, "qa-fr-2", stop_id, cust_map[ckey], seat, now_iso],
                )

        # Extra Complaints & Logs
        for cid_k, ckey, rname, rmob, cat, subj, desc, st in [
            ("qa-comp-2", "divya", "Divya Patwardhan", "9123456794", "AC", "AC cooling weak during afternoon", "Rear AC vent in Honda Amaze felt low around 1 PM.", "OPEN"),
            ("qa-comp-3", "kunal", "Kunal Mehta", "9123456788", "BEHAVIOUR", "Smooth & punctual ride", "Appreciation for driver Vikram Shinde being on time.", "RESOLVED"),
        ]:
            if not fetch_one("SELECT id FROM complaints WHERE id = %s", [cid_k]):
                execute(
                    """
                    INSERT INTO complaints (id, reporter_id, reporter_role, reporter_name, reporter_mobile, category, subject, description, status, created_at)
                    VALUES (%s, %s, 'CUSTOMER', %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [cid_k, cust_map[ckey], rname, rmob, cat, subj, desc, st, now_iso],
                )

        for nid, role, rid, title, msg, kind in [
            ("qa-notif-7", "ADMIN", "ALL", "Passenger Boarded", "Ananya Joshi boarded MH-12-FP-1006 (Driver: Sandeep Gaikwad).", "success"),
            ("qa-notif-8", "ADMIN", "ALL", "Night Shift Guard Required", "Female employee Meera Shah assigned on 21:00 Logout trip (MH-12-FP-1006).", "warning"),
            ("qa-notif-9", "ADMIN", "ALL", "Driver KYC Pending", "Pramod More submitted DL document for review.", "info"),
            ("qa-notif-10", "ADMIN", "ALL", "Trip Completed", "Deepak Chavan completed Evening Logout trip (3 employees dropped).", "success"),
        ]:
            if not fetch_one("SELECT id FROM notifications WHERE id = %s", [nid]):
                execute(
                    "INSERT INTO notifications (id, recipient_role, recipient_id, title, message, kind, is_read, is_cleared, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    [nid, role, rid, title, msg, kind, b_false, b_false, now_iso],
                )

        execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [json.dumps(["1A", "2A", "2B", "2C"]), veh_map["sandeep"]])
        execute("UPDATE vehicles SET occupied_seats = %s WHERE id = %s", [json.dumps(["1A", "2A", "2B"]), veh_map["nitin"]])

        self.stdout.write(self.style.SUCCESS(
            "Local QA seed (Expanded Wave 1 + Wave 2) complete! "
            "Drivers: 10 (9876543210-9876543219, pw: 123456) | "
            "Employees: 20 (9123456780-9123456799, pw: 123456) | "
            "Pending Requests: 20 (6 Pune clubs) | "
            "Active/Completed/Cancelled/No-Show Rides: 19 | "
            "Scheduled: 6 | Reschedule Reqs: 4 | Fixed Routes: 2 | Spare Vehicles: 2"
        ))
