import json
from django.test import Client, SimpleTestCase
from core.views_auth import calculate_age_years
from core.auth import sign_token, verify_token


class DjangoCoreUnitTests(SimpleTestCase):
    def test_age_calculation_and_jwt(self):
        self.assertGreaterEqual(calculate_age_years("1995-05-10"), 18)
        self.assertIsNone(calculate_age_years("invalid"))
        tok = sign_token({"sub": "u-1", "role": "CUSTOMER", "mobileNumber": "+15550001111", "fullName": "Cust"})
        decoded = verify_token(tok)
        self.assertEqual(decoded["sub"], "u-1")
        self.assertEqual(decoded["role"], "CUSTOMER")

    def test_api_auth_guards(self):
        c = Client()
        unauth = c.get("/api/drivers")
        self.assertEqual(unauth.status_code, 401)

        drv_tok = sign_token({"sub": "d-1", "role": "DRIVER", "mobileNumber": "+1555", "fullName": "Drv"})
        forbidden = c.get("/api/admin/overview", HTTP_AUTHORIZATION=f"Bearer {drv_tok}")
        self.assertEqual(forbidden.status_code, 403)
        patch_other = c.patch(
            "/api/drivers/d-2",
            data=json.dumps({"fullName": "X"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {drv_tok}",
        )
        self.assertEqual(patch_other.status_code, 403)
