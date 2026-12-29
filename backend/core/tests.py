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

    def test_vr_voice_bridge_page(self):
        c = Client()
        resp = c.get("/vr-voice-bridge")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("text/html", resp.get("Content-Type", ""))
        self.assertIn("microphone=(self)", resp.get("Permissions-Policy", ""))
        self.assertNotIn("microphone=()", resp.get("Permissions-Policy", ""))
        body = resp.content.decode("utf-8")
        self.assertIn("RTCPeerConnection", body)
        self.assertIn("__fpRtcCommand", body)

    def test_vr_call_endpoint_returns_webrtc_without_phone_leak(self):
        from unittest.mock import patch
        c = Client()
        admin_tok = sign_token({"sub": "a-1", "role": "ADMIN", "mobileNumber": "+15550000001", "fullName": "Admin"})

        def fake_fetch_one(sql, params=None):
            if "FROM drivers" in sql:
                return {"id": "d-1", "full_name": "Ranjit Shinde"}
            if "FROM admins" in sql:
                return {"full_name": "Fleet Admin"}
            return None

        with patch("core.views_dispatch.fetch_one", side_effect=fake_fetch_one), patch.dict("os.environ", {"VR_BRIDGE_NUMBER": ""}, clear=False):
            resp = c.post(
                "/api/dispatch/vr-call",
                data=json.dumps({"targetRole": "DRIVER", "targetId": "d-1", "targetName": "Ranjit Shinde"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {admin_tok}",
            )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()["data"]
        self.assertEqual(data["mode"], "WEBRTC")
        self.assertNotIn("dialNumber", data)
        self.assertNotIn("mobileNumber", data)
        self.assertIsInstance(data["iceServers"], list)
        self.assertTrue(any("stun.l.google.com" in str(s) for s in data["iceServers"]))
