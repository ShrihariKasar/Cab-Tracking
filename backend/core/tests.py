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

    def test_vr_call_driver_to_employee_and_turn_ice(self):
        from unittest.mock import patch
        from core.views_dispatch import get_webrtc_ice_servers

        ice = get_webrtc_ice_servers()
        self.assertTrue(any("stun:" in str(s) for s in ice))
        with patch.dict("os.environ", {"TURN_URL": "turn:standard.relay.metered.ca:443", "TURN_USERNAME": "u", "TURN_CREDENTIAL": "p"}):
            ice_turn = get_webrtc_ice_servers()
            self.assertTrue(any("turn:standard.relay.metered.ca:443" in str(s) for s in ice_turn))

        c = Client()
        drv_tok = sign_token({"sub": "d-1", "role": "DRIVER", "mobileNumber": "+15550001111", "fullName": "Driver 1"})

        def fake_fetch_allowed(sql, params=None):
            if "FROM ride_requests" in sql and params == ["d-1", "d-1", "u-1"]:
                self.assertIn("COMPLETED", sql)
                return {"id": "rr-1"}
            if "FROM customers" in sql:
                return {"id": "u-1", "full_name": "Aarav Deshmukh"}
            if "FROM drivers" in sql:
                return {"full_name": "Rajesh Patil"}
            return None

        with patch("core.views_dispatch.fetch_one", side_effect=fake_fetch_allowed):
            ok_resp = c.post(
                "/api/dispatch/vr-call",
                data=json.dumps({"targetRole": "CUSTOMER", "targetId": "u-1", "targetName": "Aarav"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {drv_tok}",
            )
        self.assertEqual(ok_resp.status_code, 200)
        d = ok_resp.json()["data"]
        self.assertEqual(d["mode"], "WEBRTC")
        self.assertNotIn("mobileNumber", d)
        self.assertTrue(any("stun:" in str(s) for s in d["iceServers"]))

        with patch("core.views_dispatch.fetch_one", return_value=None):
            deny_resp = c.post(
                "/api/dispatch/vr-call",
                data=json.dumps({"targetRole": "CUSTOMER", "targetId": "u-unrelated", "targetName": "Other"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {drv_tok}",
            )
        self.assertEqual(deny_resp.status_code, 403)

        bridge = c.get("/vr-voice-bridge")
        self.assertEqual(bridge.status_code, 200)
        html = bridge.content.decode("utf-8")
        self.assertIn("iceCandidatePoolSize", html)
        self.assertIn("MediaStream([ev.track])", html)

    def test_ola_maps_polyline_route_and_autocomplete(self):
        from unittest.mock import MagicMock, patch
        from django.test import override_settings
        from core.services.place_search import decode_polyline, _CACHE, _ROUTE_CACHE

        _CACHE.clear()
        _ROUTE_CACHE.clear()

        # Standard Google/Ola precision-5 polyline for [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)]
        pts = decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
        self.assertEqual(len(pts), 3)
        self.assertAlmostEqual(pts[0][0], 38.5, places=4)
        self.assertAlmostEqual(pts[0][1], -120.2, places=4)

        c = Client()
        tok = sign_token({"sub": "a-1", "role": "ADMIN", "mobileNumber": "+15550000001", "fullName": "Admin"})

        fake_route_resp = MagicMock(ok=True)
        fake_route_resp.json.return_value = {
            "routes": [
                {
                    "overview_polyline": "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
                    "legs": [
                        {
                            "distance": 12400,
                            "duration": 1500,
                            "steps": [
                                {
                                    "instructions": "Turn right onto Baner Road",
                                    "maneuver": "turn-right",
                                    "distance": 350,
                                    "duration": 45,
                                    "start_location": {"lat": 18.559, "lng": 73.7868},
                                }
                            ],
                        }
                    ],
                }
            ]
        }
        fake_auto_resp = MagicMock(ok=True)
        fake_auto_resp.json.return_value = {
            "predictions": [
                {
                    "place_id": "p-123",
                    "description": "Hinjawadi Phase 1, Pune, Maharashtra",
                    "geometry": {"location": {"lat": 18.5913, "lng": 73.7389}},
                }
            ]
        }

        with override_settings(OLA_MAPS_API_KEY="test-ola-key"):
            with patch("core.services.place_search.requests.post", return_value=fake_route_resp) as mock_post:
                resp = c.post(
                    "/api/places/route",
                    data=json.dumps({"points": [{"lat": 18.5204, "lng": 73.8567}, {"lat": 18.5913, "lng": 73.7389}]}),
                    content_type="application/json",
                    HTTP_AUTHORIZATION=f"Bearer {tok}",
                )
            self.assertEqual(resp.status_code, 200)
            body = resp.json()["data"]
            self.assertEqual(body["provider"], "ola")
            self.assertEqual(len(body["coordinates"]), 3)
            self.assertEqual(body["totalKm"], 12.4)
            self.assertEqual(body["totalMin"], 25)
            self.assertEqual(len(body["legs"]), 1)
            self.assertEqual(len(body["steps"]), 1)
            self.assertEqual(body["steps"][0]["distanceMeters"], 350)
            self.assertEqual(body["steps"][0]["maneuver"], "turn-right")
            self.assertTrue(mock_post.called)

            with (
                patch("core.services.place_search.search_pune_curated", return_value=[]),
                patch("core.services.place_search.requests.get", return_value=fake_auto_resp) as mock_get,
            ):
                sresp = c.get(
                    "/api/places/search?q=Hinjawadi",
                    HTTP_AUTHORIZATION=f"Bearer {tok}",
                )
            self.assertEqual(sresp.status_code, 200)
            items = sresp.json()["data"]
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["placeId"], "ola-p-123")
            self.assertIn("Hinjawadi", items[0]["displayName"])
            self.assertTrue(mock_get.called)

            # Test Ola Maps vector style & tile proxy
            from core.views_places import _OLA_STYLE_CACHE
            _OLA_STYLE_CACHE.clear()
            fake_style = MagicMock(ok=True, status_code=200)
            fake_style.content = json.dumps({
                "version": 8,
                "sources": {"planet": {"url": "https://api.olamaps.io/tiles/vector/v1/data/planet.json"}},
                "layers": [{"id": "bg", "type": "background"}, {"id": "bldg3d", "type": "3d_model"}],
            }).encode("utf-8")
            with patch("core.views_places._OLA_SESSION.get", return_value=fake_style):
                st_resp = c.get("/api/places/ola-style.json")
            self.assertEqual(st_resp.status_code, 200)
            st_json = json.loads(st_resp.content.decode("utf-8"))
            self.assertIn("/api/places/ola-proxy/tiles/vector/v1/data/planet.json", st_json["sources"]["planet"]["url"])
            self.assertEqual(len(st_json["layers"]), 1)

            # Forbidden non-tile proxy path must be blocked
            forb = c.get("/api/places/ola-proxy/routing/v1/directions")
            self.assertEqual(forb.status_code, 403)

    def test_time_slots_crud_and_employee_access(self):
        from unittest.mock import patch
        c = Client()
        admin_tok = sign_token({"sub": "a-1", "role": "ADMIN", "mobileNumber": "+15550000001", "fullName": "Admin"})
        emp_tok = sign_token({"sub": "u-1", "role": "CUSTOMER", "mobileNumber": "+15550001111", "fullName": "Emp"})

        sample_slots = [
            {"id": "s-1", "label": "Morning Shift 1", "slotTime": "08:00", "slotType": "PICKUP", "maxCapacity": 0, "isActive": True, "createdAt": "2026-12-31T00:00:00Z"}
        ]
        with patch("core.views_schedules.ensure_time_slots_table"), patch("core.views_schedules.fetch_all", return_value=sample_slots), patch("core.views_schedules.execute"):
            # Employee can read active slots
            g_emp = c.get("/api/time-slots", HTTP_AUTHORIZATION=f"Bearer {emp_tok}")
            self.assertEqual(g_emp.status_code, 200)
            self.assertEqual(len(g_emp.json()["data"]), 1)
            # Employee cannot create a slot
            p_emp = c.post(
                "/api/time-slots",
                data=json.dumps({"slotTime": "11:00", "label": "Late Morning", "slotType": "PICKUP"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {emp_tok}",
            )
            self.assertEqual(p_emp.status_code, 403)
            # Admin can create a slot
            p_adm = c.post(
                "/api/time-slots",
                data=json.dumps({"slotTime": "11:00", "label": "Late Morning", "slotType": "PICKUP"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {admin_tok}",
            )
            self.assertEqual(p_adm.status_code, 201)
            self.assertEqual(p_adm.json()["data"]["slotTime"], "11:00")

    def test_reassign_driver_ride(self):
        from unittest.mock import patch
        c = Client()
        admin_tok = sign_token({"sub": "a-1", "role": "ADMIN", "mobileNumber": "+15550000001", "fullName": "Admin"})
        drv_tok = sign_token({"sub": "d-1", "role": "DRIVER", "mobileNumber": "+15550001111", "fullName": "Driver 1"})

        # Non-admin gets 403
        forb = c.post(
            "/api/dispatch/reassign-driver",
            data=json.dumps({"fromDriverId": "d-1", "toDriverId": "d-2"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {drv_tok}",
        )
        self.assertEqual(forb.status_code, 403)

        # Same driver gets 400
        with patch("core.views_dispatch.ensure_dispatch_table"):
            same = c.post(
                "/api/dispatch/reassign-driver",
                data=json.dumps({"fromDriverId": "d-1", "toDriverId": "d-1"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {admin_tok}",
            )
        self.assertEqual(same.status_code, 400)

        def fake_fetch_one(sql, params=None):
            if "FROM drivers d" in sql and params == ["d-1"]:
                return {"id": "d-1", "full_name": "Rajesh Patil", "registration_number": "MH-12-FP-1001"}
            if "FROM drivers d" in sql and params == ["d-2"]:
                return {
                    "id": "d-2",
                    "full_name": "Suresh Jadhav",
                    "vehicle_id": "v-2",
                    "registration_number": "MH-12-FP-1002",
                    "car_type": "SUV",
                    "total_seats": 6,
                }
            return None

        def fake_fetch_all(sql, params=None):
            if "SELECT * FROM ride_requests" in sql:
                return [
                    {
                        "id": "rr-1",
                        "customer_id": "u-1",
                        "seats_requested": 1,
                        "boarding_otp": "4321",
                        "otp_verified": 0,
                    }
                ]
            return []

        exec_calls = []
        notifs = []
        with (
            patch("core.views_dispatch.ensure_dispatch_table"),
            patch("core.views_dispatch.fetch_one", side_effect=fake_fetch_one),
            patch("core.views_dispatch.fetch_all", side_effect=fake_fetch_all),
            patch("core.views_dispatch.execute", side_effect=lambda sql, params=None: exec_calls.append((sql, params))),
            patch("core.views_notifications.create_notification", side_effect=lambda *a, **kw: notifs.append(a)),
            patch("core.views_dispatch._emit_dispatch_update"),
        ):
            resp = c.post(
                "/api/dispatch/reassign-driver",
                data=json.dumps({"fromDriverId": "d-1", "toDriverId": "d-2", "reason": "Vehicle breakdown"}),
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {admin_tok}",
            )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()["data"]
        self.assertEqual(data["reassignedCount"], 1)
        self.assertEqual(data["toDriverId"], "d-2")
        self.assertEqual(data["newDriverName"], "Suresh Jadhav")
        self.assertTrue(any("driver_accepted = 0" in sql for sql, _ in exec_calls))
        # Notifies customer, old driver, new driver, and admin log
        roles_notified = [n[0] for n in notifs]
        self.assertIn("CUSTOMER", roles_notified)
        self.assertEqual(roles_notified.count("DRIVER"), 2)
        self.assertIn("ADMIN", roles_notified)
