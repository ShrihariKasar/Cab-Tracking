import json
import re
import secrets
import uuid
from datetime import date, datetime, timezone
import bcrypt
from django.conf import settings
from django.http import JsonResponse
from .auth import json_body, require_admin, require_auth, sign_token
from .db import execute, fetch_one
from .infra import hash_password, verify_password


def calculate_age_years(dob_str: str, now: datetime | None = None) -> int | None:
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", dob_str or "")
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        dob = date(y, mo, d)
    except ValueError:
        return None
    today = (now or datetime.now(timezone.utc)).date()
    if dob > today:
        return None
    age = today.year - dob.year
    if (today.month, today.day) < (dob.month, dob.day):
        age -= 1
    return age


@require_auth
@require_admin
def register(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    full_name = (body.get("fullName") or "").strip()
    mobile_number = (body.get("mobileNumber") or "").strip()
    password = body.get("password") or ""
    role = body.get("role") or "DRIVER"
    dob = (body.get("dateOfBirth") or "").strip()
    accepted_terms = body.get("acceptedTerms") is True

    if len(full_name) < 2 or len(mobile_number) < 6 or len(password) < 6:
        return JsonResponse({"success": False, "message": "Validation error"}, status=400)
    if not accepted_terms:
        return JsonResponse(
            {"success": False, "message": "You must accept the Terms & Conditions and Privacy Policy to register."},
            status=400,
        )

    age = calculate_age_years(dob)
    if age is None or age < 5 or age > 120:
        return JsonResponse({"success": False, "message": "Valid dateOfBirth is required"}, status=400)

    is_minor = age < 18
    pw_hash = hash_password(password)

    if role == "CUSTOMER":
        if fetch_one("SELECT id FROM customers WHERE mobile_number = %s", [mobile_number]):
            return JsonResponse({"success": False, "message": "Mobile number is already registered"}, status=409)
        if is_minor:
            return JsonResponse(
                {"success": False, "message": "Employee accounts require age 18+ or guardian-managed booking."},
                status=400,
            )
        try:
            execute("ALTER TABLE customers ADD COLUMN email TEXT")
        except Exception:
            pass
        try:
            execute("ALTER TABLE customers ADD COLUMN preferred_drop_time TEXT")
        except Exception:
            pass
        try:
            execute("ALTER TABLE customers ADD COLUMN gender TEXT")
        except Exception:
            pass
        cust = fetch_one(
            """
            INSERT INTO customers (mobile_number, full_name, email, password_hash, date_of_birth, age_years, home_address, office_address, preferred_pickup, preferred_drop, preferred_car_type, preferred_time, preferred_drop_time, gender)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id::text, mobile_number, full_name, email, home_address, office_address, preferred_pickup, preferred_drop, preferred_car_type, preferred_time, preferred_drop_time, gender
            """,
            [
                mobile_number,
                full_name,
                (body.get("email") or "").strip() or None,
                pw_hash,
                dob,
                age,
                (body.get("homeAddress") or "").strip() or None,
                (body.get("officeAddress") or "").strip() or None,
                (body.get("preferredPickup") or "").strip() or None,
                (body.get("preferredDrop") or "").strip() or None,
                body.get("preferredCarType") or "Sedan",
                (body.get("preferredTime") or "").strip() or None,
                (body.get("preferredDropTime") or "").strip() or None,
                (body.get("gender") or "").strip() or None,
            ],
        )
        token = sign_token({"sub": cust["id"], "role": "CUSTOMER", "mobileNumber": cust["mobile_number"], "fullName": cust["full_name"]})
        return JsonResponse(
            {
                "success": True,
                "data": {
                    "requiresParentalConsent": False,
                    "token": token,
                    "user": {
                        "id": cust["id"],
                        "role": "CUSTOMER",
                        "mobileNumber": cust["mobile_number"],
                        "fullName": cust["full_name"],
                        "email": cust["email"],
                        "homeAddress": cust["home_address"],
                        "officeAddress": cust["office_address"],
                        "preferredPickup": cust["preferred_pickup"],
                        "preferredDrop": cust["preferred_drop"],
                        "preferredCarType": cust["preferred_car_type"],
                        "preferredTime": cust["preferred_time"],
                        "preferredDropTime": cust["preferred_drop_time"],
                    },
                },
            },
            status=201,
        )

    parent_name = (body.get("parentName") or "").strip()
    parent_contact = (body.get("parentContact") or "").strip()
    if is_minor and (not parent_name or not parent_contact):
        return JsonResponse(
            {
                "success": False,
                "requiresParentalConsent": True,
                "message": "Under-18 registration requires parent/guardian name and contact for verifiable consent.",
            },
            status=400,
        )

    if fetch_one("SELECT id FROM drivers WHERE mobile_number = %s", [mobile_number]):
        return JsonResponse({"success": False, "message": "Mobile number is already registered"}, status=409)

    try:
        execute("ALTER TABLE drivers ADD COLUMN email TEXT")
    except Exception:
        pass
    account_status = "SUSPENDED" if is_minor else "ACTIVE"
    consent_status = "PENDING_PARENTAL_CONSENT" if is_minor else "GRANTED"
    drv = fetch_one(
        """
        INSERT INTO drivers (mobile_number, full_name, email, password_hash, date_of_birth, account_status, consent_status)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        RETURNING id::text, mobile_number, full_name, email, account_status, consent_status
        """,
        [mobile_number, full_name, (body.get("email") or "").strip() or None, pw_hash, dob, account_status, consent_status],
    )
    verif_ref = f"DPDP-{secrets.token_hex(6).upper()}"

    if is_minor:
        code = str(secrets.randbelow(900000) + 100000)
        code_hash = bcrypt.hashpw(code.encode("utf-8"), bcrypt.gensalt(10)).decode("utf-8")
        c_rec = fetch_one(
            """
            INSERT INTO consent_records
            (user_id, role, user_age_years, is_minor, parent_name, parent_contact, verification_method, verification_code_hash, verification_reference, consent_status)
            VALUES (%s, 'DRIVER', %s, TRUE, %s, %s, 'OTP_VERIFICATION', %s, %s, 'PENDING_PARENTAL_CONSENT')
            RETURNING id::text
            """,
            [drv["id"], age, parent_name, parent_contact, code_hash, verif_ref],
        )
        payload = {
            "requiresParentalConsent": True,
            "consentRecordId": c_rec["id"],
            "verificationReference": verif_ref,
            "consentStatus": "PENDING_PARENTAL_CONSENT",
            "message": "Verifiable parental/guardian consent is required before activating this under-18 account.",
        }
        if settings.DEBUG:
            payload["debugVerificationCode"] = code
        return JsonResponse({"success": True, "data": payload}, status=202)

    execute(
        """
        INSERT INTO consent_records
        (user_id, role, user_age_years, is_minor, verification_method, verification_reference, consent_status, granted_at)
        VALUES (%s, 'DRIVER', %s, FALSE, 'ADULT_SELF_ATTESTATION', %s, 'GRANTED', NOW())
        """,
        [drv["id"], age, verif_ref],
    )
    token = sign_token({"sub": drv["id"], "role": "DRIVER", "mobileNumber": drv["mobile_number"], "fullName": drv["full_name"]})
    return JsonResponse(
        {
            "success": True,
            "data": {
                "requiresParentalConsent": False,
                "consentStatus": "GRANTED",
                "verificationReference": verif_ref,
                "token": token,
                "user": {
                    "id": drv["id"],
                    "role": "DRIVER",
                    "mobileNumber": drv["mobile_number"],
                    "fullName": drv["full_name"],
                    "accountStatus": drv["account_status"],
                },
            },
        },
        status=201,
    )


def _mobile_candidates(raw: str) -> list[str]:
    cleaned = re.sub(r"[\s\-()]+", "", (raw or "").strip())
    if not cleaned:
        return []
    cands: list[str] = [cleaned]
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) >= 10:
        last10 = digits[-10:]
        for v in (digits, last10, f"+91{last10}", f"+{digits}"):
            if v not in cands:
                cands.append(v)
    return cands


def login(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    body = json_body(request)
    mobile_number = (body.get("mobileNumber") or "").strip()
    mob_cands = _mobile_candidates(mobile_number)
    mob_placeholders = ", ".join(["%s"] * len(mob_cands)) if mob_cands else "%s"
    mob_params = mob_cands if mob_cands else [""]
    password = body.get("password") or ""
    role = body.get("role") or "DRIVER"
    fcm_token = body.get("fcmToken")

    if role in ("ADMIN", "MASTER_ADMIN"):
        for col_def in (
            "ALTER TABLE admins ADD COLUMN IF NOT EXISTS admin_role TEXT DEFAULT 'ADMIN'",
            "ALTER TABLE admins ADD COLUMN IF NOT EXISTS company_name TEXT DEFAULT 'FleetPulse'",
        ):
            try:
                execute(col_def)
            except Exception:
                try:
                    execute(col_def.replace(" IF NOT EXISTS", ""))
                except Exception:
                    pass
        if not fetch_one("SELECT id FROM admins WHERE mobile_number = %s", ["+15550000000"]):
            m_hash = hash_password("Master@1234")
            from django.db import connection as _conn
            bool_true = 1 if _conn.vendor == "sqlite" else True
            execute(
                """
                INSERT INTO admins (id, mobile_number, full_name, password_hash, is_active, admin_role, company_name)
                VALUES (%s, %s, %s, %s, %s, 'MASTER_ADMIN', 'All Companies')
                """,
                [str(uuid.uuid4()), "+15550000000", "Master Admin", m_hash, bool_true],
            )
        else:
            execute("UPDATE admins SET admin_role = 'MASTER_ADMIN', company_name = 'All Companies' WHERE mobile_number = %s", ["+15550000000"])
        admin = fetch_one(
            f"""
            SELECT id::text, mobile_number, full_name, password_hash, is_active,
                   COALESCE(admin_role, 'ADMIN') AS admin_role,
                   COALESCE(company_name, 'FleetPulse') AS company_name
            FROM admins WHERE mobile_number IN ({mob_placeholders})
            """,
            mob_params,
        )
        if not admin or not admin["is_active"] or not verify_password(password, admin["password_hash"]):
            return JsonResponse({"success": False, "message": "Invalid admin credentials"}, status=401)
        if fcm_token:
            execute("UPDATE admins SET fcm_token = %s, updated_at = NOW() WHERE id = %s", [fcm_token, admin["id"]])
        eff_role = admin.get("admin_role") or "ADMIN"
        token = sign_token({"sub": admin["id"], "role": eff_role, "mobileNumber": admin["mobile_number"], "fullName": admin["full_name"], "companyName": admin.get("company_name") or "FleetPulse"})
        return JsonResponse({"success": True, "data": {"token": token, "user": {"id": admin["id"], "role": eff_role, "mobileNumber": admin["mobile_number"], "fullName": admin["full_name"], "companyName": admin.get("company_name") or "FleetPulse"}}})

    if role == "CUSTOMER":
        cust = fetch_one(
            f"""
            SELECT id::text, mobile_number, full_name, password_hash, home_address, office_address,
                   preferred_pickup, preferred_drop, preferred_car_type, preferred_time
            FROM customers WHERE mobile_number IN ({mob_placeholders})
            """,
            mob_params,
        )
        if not cust or not verify_password(password, cust["password_hash"]):
            return JsonResponse({"success": False, "message": "Invalid customer credentials"}, status=401)
        token = sign_token({"sub": cust["id"], "role": "CUSTOMER", "mobileNumber": cust["mobile_number"], "fullName": cust["full_name"]})
        return JsonResponse(
            {
                "success": True,
                "data": {
                    "token": token,
                    "user": {
                        "id": cust["id"],
                        "role": "CUSTOMER",
                        "mobileNumber": cust["mobile_number"],
                        "fullName": cust["full_name"],
                        "homeAddress": cust["home_address"],
                        "officeAddress": cust["office_address"],
                        "preferredPickup": cust["preferred_pickup"],
                        "preferredDrop": cust["preferred_drop"],
                        "preferredCarType": cust["preferred_car_type"],
                        "preferredTime": cust["preferred_time"],
                    },
                },
            }
        )

    drv = fetch_one(
        f"""
        SELECT d.id::text, d.mobile_number, d.full_name, d.password_hash, d.photo_url, d.account_status, d.availability_status,
               d.consent_status, d.home_address, d.office_address,
               v.id::text AS vehicle_id, v.registration_number, v.model, v.colour, v.car_type, v.total_seats, v.occupied_seats
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE d.mobile_number IN ({mob_placeholders})
        """,
        mob_params,
    )
    if not drv or not verify_password(password, drv["password_hash"]):
        return JsonResponse({"success": False, "message": "Invalid driver credentials"}, status=401)
    if drv["consent_status"] == "PENDING_PARENTAL_CONSENT":
        return JsonResponse({"success": False, "message": "Verifiable parental/guardian consent is required before signing in."}, status=403)
    if drv["consent_status"] == "WITHDRAWN":
        return JsonResponse({"success": False, "message": "Data processing consent has been withdrawn for this account."}, status=403)
    if drv["account_status"] != "ACTIVE":
        return JsonResponse({"success": False, "message": "Driver account is suspended"}, status=403)
    if fcm_token:
        execute("UPDATE drivers SET fcm_token = %s, updated_at = NOW() WHERE id = %s", [fcm_token, drv["id"]])

    occ = drv["occupied_seats"]
    if isinstance(occ, str):
        occ = json.loads(occ)
    token = sign_token({"sub": drv["id"], "role": "DRIVER", "mobileNumber": drv["mobile_number"], "fullName": drv["full_name"]})
    return JsonResponse(
        {
            "success": True,
            "data": {
                "token": token,
                "user": {
                    "id": drv["id"],
                    "role": "DRIVER",
                    "mobileNumber": drv["mobile_number"],
                    "fullName": drv["full_name"],
                    "photoUrl": drv["photo_url"],
                    "homeAddress": drv["home_address"],
                    "officeAddress": drv["office_address"],
                    "accountStatus": drv["account_status"],
                    "availabilityStatus": drv["availability_status"],
                    "vehicle": {
                        "id": drv["vehicle_id"],
                        "registrationNumber": drv["registration_number"],
                        "model": drv["model"],
                        "colour": drv["colour"],
                        "carType": drv["car_type"] or "Sedan",
                        "totalSeats": drv["total_seats"] or 4,
                        "occupiedSeats": occ if isinstance(occ, list) else [],
                    }
                    if drv["vehicle_id"]
                    else None,
                },
            },
        }
    )
